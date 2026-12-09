'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Client } = require('pg');
const { runBootstrap } = require('../src/bootstrap');
const { runMigrations } = require('../src/migrate');

const DATABASE_NAME = 'brain_existing_volume_acceptance';
const EXPECTED_MIGRATIONS = [
  '000_legacy_memory_baseline',
  '001_idempotency',
  '002_brain_entries_contract'
];

async function closeClient(client) {
  if (!client) return;
  try {
    await client.end();
  } catch {
    // Cleanup continues so the disposable database can still be dropped.
  }
}

function databaseUrlFor(baseUrl, databaseName) {
  const url = new URL(baseUrl);
  url.pathname = '/' + databaseName;
  return url.toString();
}

test('existing-volume bootstrap preserves legacy rows and adopts least-privilege ownership', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const adminClient = new Client({
    connectionString: process.env.DATABASE_ADMIN_URL
  });
  await adminClient.connect();

  let fixtureClient;
  let sequenceAuditClient;
  let runtimeClient;
  let migratorClient;

  t.after(async () => {
    await closeClient(fixtureClient);
    await closeClient(sequenceAuditClient);
    await closeClient(runtimeClient);
    await closeClient(migratorClient);
    await adminClient.query(
      `SELECT pg_terminate_backend(pid)
       FROM pg_stat_activity
       WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [DATABASE_NAME]
    );
    await adminClient.query('DROP DATABASE IF EXISTS ' + DATABASE_NAME);
    await adminClient.end();
  });

  await adminClient.query(
    `SELECT pg_terminate_backend(pid)
     FROM pg_stat_activity
     WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [DATABASE_NAME]
  );
  await adminClient.query('DROP DATABASE IF EXISTS ' + DATABASE_NAME);
  await adminClient.query('CREATE DATABASE ' + DATABASE_NAME);

  const adminUrl = databaseUrlFor(process.env.DATABASE_ADMIN_URL, DATABASE_NAME);
  const migratorUrl = databaseUrlFor(process.env.MIGRATOR_DATABASE_URL, DATABASE_NAME);
  const runtimeUrl = databaseUrlFor(process.env.DATABASE_URL, DATABASE_NAME);

  fixtureClient = new Client({ connectionString: adminUrl });
  await fixtureClient.connect();
  const fixture = await fs.readFile(
    path.resolve(__dirname, 'fixtures', 'legacy-existing-volume.sql'),
    'utf8'
  );
  await fixtureClient.query(fixture);
  // Simulate a legacy-owned sequence attached to a second managed table.
  await fixtureClient.query('ALTER TABLE public.memory_idempotency ADD COLUMN legacy_sequence_id integer');
  await fixtureClient.query('CREATE SEQUENCE public.memory_idempotency_legacy_sequence');
  await fixtureClient.query('ALTER SEQUENCE public.memory_idempotency_legacy_sequence OWNED BY public.memory_idempotency.legacy_sequence_id');
  await fixtureClient.query('GRANT ALL PRIVILEGES ON SEQUENCE public.memory_idempotency_legacy_sequence TO brain_migrator');
  await closeClient(fixtureClient);
  fixtureClient = null;

  await runBootstrap({ databaseAdminUrl: adminUrl });
  sequenceAuditClient = new Client({ connectionString: adminUrl });
  await sequenceAuditClient.connect();
  const staleSequenceGrant = await sequenceAuditClient.query(
    `SELECT has_sequence_privilege(
       'brain_migrator',
       'public.memory_idempotency_legacy_sequence',
       'USAGE'
     ) AS has_usage`,
  );
  assert.equal(
    staleSequenceGrant.rows[0].has_usage,
    false,
    'bootstrap must revoke stale Migrator grants on sequences owned by every managed table'
  );
  const managedSequenceAccess = await sequenceAuditClient.query(
    `SELECT pg_get_userbyid(sequence_class.relowner) AS owner,
            has_sequence_privilege(
              'brain_runtime',
              'public.memory_idempotency_legacy_sequence',
              'USAGE'
            ) AS runtime_usage,
            has_sequence_privilege(
              'brain_migrator',
              'public.memory_idempotency_legacy_sequence',
              'USAGE'
            ) AS migrator_usage
     FROM pg_class sequence_class
     WHERE sequence_class.oid = 'public.memory_idempotency_legacy_sequence'::regclass`
  );
  assert.deepEqual(managedSequenceAccess.rows[0], {
    owner: 'brain_owner',
    runtime_usage: true,
    migrator_usage: false
  });
  const migrationResult = await runMigrations({ connectionString: migratorUrl });
  assert.deepEqual(migrationResult, {
    applied: EXPECTED_MIGRATIONS,
    skipped: []
  });

  migratorClient = new Client({ connectionString: migratorUrl });
  await migratorClient.connect();
  await migratorClient.query('SET ROLE brain_owner');

  const ledger = await migratorClient.query(
    `SELECT migration_id, status
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );
  assert.deepEqual(ledger.rows, EXPECTED_MIGRATIONS.map((migration_id) => ({
    migration_id,
    status: 'applied'
  })));

  runtimeClient = new Client({ connectionString: runtimeUrl });
  await runtimeClient.connect();

  const identity = await runtimeClient.query('SELECT current_user AS role_name');
  assert.equal(identity.rows[0].role_name, 'brain_runtime');

  const memoryMarker = await runtimeClient.query(
    'SELECT content FROM public.memory WHERE content = $1',
    ['legacy-volume-marker']
  );
  assert.equal(memoryMarker.rowCount, 1);

  const brainMarker = await runtimeClient.query(
    'SELECT content FROM public.brain_entries WHERE content = $1',
    ['legacy-volume-brain-entry']
  );
  assert.equal(brainMarker.rowCount, 1);

  const memoryReceipt = await runtimeClient.query(
    'SELECT response_body FROM public.memory_idempotency WHERE idempotency_key = $1',
    ['legacy-memory-idempotency']
  );
  assert.equal(memoryReceipt.rowCount, 1);
  assert.equal(memoryReceipt.rows[0].response_body.legacy, true);

  const brainReceipt = await runtimeClient.query(
    'SELECT response_body FROM public.brain_entry_idempotency WHERE idempotency_key = $1',
    ['legacy-brain-idempotency']
  );
  assert.equal(brainReceipt.rowCount, 1);
  assert.equal(brainReceipt.rows[0].response_body.legacy, true);

  const seedCount = await runtimeClient.query(
    `SELECT COUNT(*)::int AS count
     FROM public.memory
     WHERE content = 'B2C Outbound nur mit nachweisbarem Consent.'`
  );
  assert.equal(seedCount.rows[0].count, 1, 'baseline migration must not duplicate the legacy seed');

  const tableOwners = await runtimeClient.query(
    `SELECT COUNT(*)::int AS count
     FROM pg_class object
     JOIN pg_roles owner ON owner.oid = object.relowner
     WHERE object.relnamespace = 'public'::regnamespace
       AND object.relname = ANY($1::text[])
       AND owner.rolname = 'brain_owner'`,
    [['memory', 'memory_idempotency', 'brain_entries', 'brain_entry_idempotency']]
  );
  assert.equal(tableOwners.rows[0].count, 4);

  const sequenceOwner = await runtimeClient.query(
    `SELECT pg_get_userbyid(object.relowner) AS owner
     FROM pg_class object
     WHERE object.oid = pg_get_serial_sequence('public.memory', 'id')::regclass`
  );
  assert.equal(sequenceOwner.rows[0].owner, 'brain_owner');

  const privileges = await runtimeClient.query(
    `SELECT
       has_schema_privilege(current_user, 'public', 'CREATE') AS public_create,
       has_schema_privilege(current_user, 'brain_meta', 'USAGE') AS metadata_usage,
       has_table_privilege(current_user, 'public.brain_entries', 'SELECT') AS entries_select,
       has_table_privilege(current_user, 'public.brain_entries', 'UPDATE') AS entries_update,
       has_table_privilege(current_user, 'public.brain_entries', 'TRUNCATE') AS entries_truncate`
  );
  assert.deepEqual(privileges.rows[0], {
    public_create: false,
    metadata_usage: false,
    entries_select: true,
    entries_update: false,
    entries_truncate: false
  });

  await assert.rejects(
    runtimeClient.query('SELECT * FROM brain_meta.schema_migrations'),
    (error) => error && error.code === '42501'
  );
});
