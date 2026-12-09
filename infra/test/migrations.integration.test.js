'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Client } = require('pg');
const { spawn } = require('node:child_process');
const { runMigrations, loadMigrations } = require('../src/migrate');

const migrationsSource = path.resolve(__dirname, '..', 'migrations');
const expectedMigrationIds = [
  '000_legacy_memory_baseline',
  '001_idempotency',
  '002_brain_entries_contract'
];

async function makeMigrationDirectory(t, additions = {}, overrides = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-migrations-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const sourceFiles = await fs.readdir(migrationsSource);
  for (const filename of sourceFiles.filter((name) => name.endsWith('.sql'))) {
    const content = Object.prototype.hasOwnProperty.call(overrides, filename)
      ? overrides[filename]
      : await fs.readFile(path.join(migrationsSource, filename), 'utf8');
    await fs.writeFile(path.join(directory, filename), content, 'utf8');
  }

  for (const [filename, content] of Object.entries(additions)) {
    await fs.writeFile(path.join(directory, filename), content, 'utf8');
  }

  return directory;
}

async function connectAsOwner(t) {
  const client = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await client.connect();
  await client.query('SET ROLE brain_owner');
  t.after(() => client.end());
  return client;
}

async function removeMigrationArtifacts(client, migrationId, tableNames) {
  await client.query('BEGIN');
  try {
    for (const tableName of tableNames) {
      await client.query('DROP TABLE IF EXISTS public.' + tableName + ' CASCADE');
    }
    await client.query(
      'DELETE FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

test('migration runner fails closed when a ledger column has the wrong type', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations ALTER COLUMN checksum TYPE TEXT'
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations ALTER COLUMN checksum TYPE CHAR(64)'
    );
  }
});

test('migration runner fails closed when the ledger primary key is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_pkey'
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (migration_id)'
    );
  }
});

test('migration runner fails closed when a required ledger checksum constraint is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('migration runner rejects a weakened checksum constraint without an end anchor', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_checksum_check
     CHECK (checksum ~ '^[0-9a-f]{64}')`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('migration runner rejects unexpected additional ledger constraints', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_unexpected_check CHECK (migration_id <> '')`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_unexpected_check'
    );
  }
});

test('migration runner rejects a combined constraint that masks a missing independent invariant', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_migration_id_check'
  );
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_combined_identity_check
     CHECK (
       migration_id ~ '^[0-9]{3}_[a-z0-9_]+$'
       AND checksum ~ '^[0-9a-f]{64}$'
     )`
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_unexpected_check CHECK (migration_id <> '')`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_combined_identity_check'
    );
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_unexpected_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_migration_id_check
       CHECK (migration_id ~ '^[0-9]{3}_[a-z0-9_]+$')`
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('migration runner rejects required ledger constraints marked NOT VALID', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_checksum_check
     CHECK (checksum ~ '^[0-9a-f]{64}$') NOT VALID`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('schema migrations are recorded in the private ledger in canonical order', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  const result = await client.query(
    `SELECT migration_id, checksum, status, execution_mode
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );

  assert.deepEqual(
    result.rows.map((row) => row.migration_id),
    expectedMigrationIds
  );

  for (const row of result.rows) {
    assert.match(row.checksum, /^[0-9a-f]{64}$/);
    assert.equal(row.status, 'applied');
    assert.equal(row.execution_mode, 'transactional');
  }
});

test('migration runner skips already-applied files on a repeated run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  const result = await runMigrations();
  assert.deepEqual(result, {
    applied: [],
    skipped: expectedMigrationIds
  });
});

test('migration runner fails closed when an applied migration checksum changes', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t, {}, {
    '000_legacy_memory_baseline.sql': '-- tampered applied migration\nSELECT 1;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_CHECKSUM_MISMATCH'
  );
});

test('migration runner fails closed when a ledger migration file is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t);
  await fs.rm(path.join(directory, '001_idempotency.sql'));

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_FILE_MISSING'
  );
});

test('migration runner fails closed when applied migrations follow an unapplied ledger gap', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);

  await client.query(
    `UPDATE brain_meta.schema_migrations
     SET status = 'failed', completed_at = NOW(), error_code = 'TEST_LEDGER_GAP'
     WHERE migration_id = '001_idempotency'`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_ORDER_GAP'
    );
  } finally {
    await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'applied', completed_at = NOW(), error_code = NULL
       WHERE migration_id = '001_idempotency'`
    );
  }
});

test('migration runner rejects non-transactional migration statements', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-invalid-migration-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(directory, '003_nontransactional_index.sql'),
    'CREATE INDEX CONCURRENTLY invalid_probe_idx ON public.brain_entries(created_at);\n'
  );

  await assert.rejects(
    loadMigrations(directory),
    (error) => error && error.code === 'MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED'
  );
});

test('failed migration rolls back DDL and records a sanitized failure state', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_failure_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_rollback_probe (id INTEGER PRIMARY KEY);\n' +
      'SELECT 1 / 0;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const state = await client.query(
    'SELECT status, error_code FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'failed');
  assert.equal(state.rows[0].error_code, '22012');

  const relation = await client.query(
    "SELECT to_regclass('public.migration_rollback_probe') AS relation"
  );
  assert.equal(relation.rows[0].relation, null);

  await removeMigrationArtifacts(client, migrationId, ['migration_rollback_probe']);
});

test('a matching started ledger row is safely retried after an interrupted run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_started_probe';
  const sql = 'CREATE TABLE public.migration_started_probe (id INTEGER PRIMARY KEY);\n';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });
  const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
  const client = await connectAsOwner(t);

  await client.query(
    `INSERT INTO brain_meta.schema_migrations
       (migration_id, checksum, status, started_at, completed_at, error_code, execution_mode)
     VALUES ($1, $2, 'started', NOW(), NULL, NULL, 'transactional')`,
    [migrationId, checksum]
  );

  const result = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(result, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const state = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(client, migrationId, ['migration_started_probe']);
});

test('a killed migration process leaves a retryable ledger row and releases its session lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_crash_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(3);\n' +
      'CREATE TABLE public.migration_crash_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observerUrl = new URL(process.env.MIGRATOR_DATABASE_URL);
  observerUrl.searchParams.set('application_name', 'brain_migration_crash_observer');
  const observer = new Client({ connectionString: observerUrl.toString() });
  await observer.connect();
  t.after(() => observer.end());

  const childScript = [
    "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
    "const connection = new URL(process.env.MIGRATOR_DATABASE_URL);",
    "connection.searchParams.set('application_name', 'brain_migration_crash_probe');",
    "runMigrations({ connectionString: connection.toString(), migrationsDir: process.env.TEST_MIGRATIONS_DIR })",
    "  .then(() => process.exit(0))",
    "  .catch((error) => { process.stderr.write((error && error.code) || 'MIGRATION_FAILED'); process.exit(1); });"
  ].join('\n');

  const child = spawn(process.execPath, ['-e', childScript], {
    env: {
      ...process.env,
      TEST_MIGRATIONS_DIR: directory
    },
    stdio: 'ignore'
  });

  const waitForChildExit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return { code: child.exitCode, signal: child.signalCode };
    }
    return new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
  };

  const waitFor = async (predicate, description) => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE application_name = 'brain_migration_crash_probe'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return result.rows;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail('Timed out waiting for PostgreSQL state: ' + description);
  };

  let owner;
  try {
    const active = await waitFor(
      (rows) => rows.some((row) =>
        row.state === 'active' && row.query.includes('pg_sleep(3)')
      ),
      'child process to enter migration SQL after committing the started ledger row'
    );
    assert.equal(active.length, 1);
    const childPid = active[0].pid;

    child.kill('SIGKILL');
    const exit = await waitForChildExit();
    assert.equal(exit.signal, 'SIGKILL');

    await waitFor(
      (rows) => rows.every((row) => row.pid !== childPid),
      'PostgreSQL to observe the killed backend exit and release its session lock'
    );

    owner = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
    await owner.connect();
    await owner.query('SET ROLE brain_owner');

    const interrupted = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(interrupted.rows[0].status, 'started');

    const relationBeforeRetry = await owner.query(
      "SELECT to_regclass('public.migration_crash_probe') AS relation"
    );
    assert.equal(relationBeforeRetry.rows[0].relation, null);

    const retried = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retried, {
      applied: [migrationId],
      skipped: expectedMigrationIds
    });

    const recovered = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(recovered.rows[0].status, 'applied');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await waitForChildExit();
    }

    const cleanup = owner || new Client({
      connectionString: process.env.MIGRATOR_DATABASE_URL
    });
    try {
      if (!owner) {
        await cleanup.connect();
        await cleanup.query('SET ROLE brain_owner');
      }
      await removeMigrationArtifacts(cleanup, migrationId, ['migration_crash_probe']);
    } finally {
      if (owner) await owner.end();
      else await cleanup.end();
    }
  }
});

test('an acknowledged-commit loss is recovered from the atomic applied ledger row', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_ambiguous_commit_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_commit_ambiguous_probe (id INTEGER PRIMARY KEY);\n'
  });
  const owner = await connectAsOwner(t);
  const originalQuery = Client.prototype.query;
  let migrationStatementSeen = false;
  let commitAcknowledgementLost = false;

  try {
    Client.prototype.query = async function (...args) {
      const query = typeof args[0] === 'string' ? args[0] : args[0] && args[0].text;
      const result = await originalQuery.apply(this, args);

      if (query && query.includes('CREATE TABLE public.migration_commit_ambiguous_probe')) {
        migrationStatementSeen = true;
      }

      if (
        migrationStatementSeen &&
        query &&
        query.trim().toUpperCase() === 'COMMIT' &&
        !commitAcknowledgementLost
      ) {
        commitAcknowledgementLost = true;
        throw new Error('SIMULATED_COMMIT_ACKNOWLEDGEMENT_LOSS');
      }

      return result;
    };

    try {
      await assert.rejects(
        runMigrations({ migrationsDir: directory }),
        (error) => error && error.code === 'MIGRATION_COMMIT_OUTCOME_UNKNOWN'
      );
    } finally {
      Client.prototype.query = originalQuery;
    }

    assert.equal(commitAcknowledgementLost, true);

    const ledger = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(ledger.rows[0].status, 'applied');

    const relation = await owner.query(
      "SELECT to_regclass('public.migration_commit_ambiguous_probe') AS relation"
    );
    assert.equal(relation.rows[0].relation, 'migration_commit_ambiguous_probe');

    const retry = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retry, {
      applied: [],
      skipped: [...expectedMigrationIds, migrationId]
    });
  } finally {
    Client.prototype.query = originalQuery;
    await removeMigrationArtifacts(owner, migrationId, ['migration_commit_ambiguous_probe']);
  }
});


test('a failed migration can be retried unchanged after its external prerequisite is repaired', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_retry_probe';
  const sql =
    `DO $$
     BEGIN
       IF to_regclass('public.migration_retry_gate') IS NULL THEN
         RAISE EXCEPTION 'retry prerequisite is absent';
       END IF;
     END
     $$;
     CREATE TABLE public.migration_retry_probe (id INTEGER PRIMARY KEY);
    `;
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const failed = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(failed.rows[0].status, 'failed');

  await client.query('CREATE TABLE public.migration_retry_gate (id INTEGER PRIMARY KEY)');
  const retried = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(retried, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const applied = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(applied.rows[0].status, 'applied');

  await removeMigrationArtifacts(
    client,
    migrationId,
    ['migration_retry_probe', 'migration_retry_gate']
  );
});

test('concurrent migration runners serialize on the session advisory lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_concurrency_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(6);\n' +
      'CREATE TABLE public.migration_concurrency_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observer = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  const waitForActivity = async (predicate, description) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE usename = 'brain_migrator'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail('Timed out waiting for PostgreSQL activity: ' + description);
  };

  const firstRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.state === 'active' && row.query.includes('pg_sleep(6)')
    ),
    'first runner to hold the migration lock while executing its migration'
  );

  const secondRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.query.includes('pg_try_advisory_lock')
    ),
    'second runner to retry the non-blocking session advisory lock'
  );

  const [first, second] = await Promise.all([firstRun, secondRun]);
  assert.deepEqual(first, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });
  assert.deepEqual(second, {
    applied: [],
    skipped: [...expectedMigrationIds, migrationId]
  });

  const owner = await connectAsOwner(t);
  const state = await owner.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(owner, migrationId, ['migration_concurrency_probe']);
});

test('migration runner rejects the Runtime database identity', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  await assert.rejects(
    runMigrations({ connectionString: process.env.DATABASE_URL }),
    (error) => error && error.code === 'MIGRATOR_ROLE_INVALID'
  );
});




test('migration runner rejects an explicitly invalid connection string instead of falling back to the environment', async () => {
  assert.ok(
    process.env.MIGRATOR_DATABASE_URL,
    'MIGRATOR_DATABASE_URL must be present to verify explicit-option precedence'
  );

  for (const connectionString of ['', null]) {
    await assert.rejects(
      runMigrations({ connectionString }),
      (error) => error && error.code === 'MIGRATOR_DATABASE_URL_REQUIRED'
    );
  }
});


test('migration runner rejects whitespace-only connection strings before opening a connection', async () => {
  assert.ok(
    process.env.MIGRATOR_DATABASE_URL,
    'MIGRATOR_DATABASE_URL must be present for the connection validation contract'
  );

  await assert.rejects(
    runMigrations({ connectionString: '   ' }),
    (error) => error && error.code === 'MIGRATOR_DATABASE_URL_REQUIRED'
  );
});

test('migration runner handles initial PostgreSQL connection failure without an unhandled Client error', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  assert.ok(process.env.MIGRATOR_DATABASE_URL);
  assert.ok(process.env.TEST_TERMINATOR_DATABASE_URL);

  const observer = new Client({
    connectionString: process.env.TEST_TERMINATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  const before = await observer.query(
    'SELECT COUNT(*)::integer AS count FROM brain_meta.schema_migrations'
  );

  const unavailable = new URL(process.env.MIGRATOR_DATABASE_URL);
  unavailable.hostname = '127.0.0.1';
  unavailable.port = '1';
  unavailable.searchParams.set('connect_timeout', '2');

  const childScript = [
    "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
    "runMigrations({ connectionString: process.env.TEST_UNAVAILABLE_DATABASE_URL })",
    "  .then(() => process.exit(2))",
    "  .catch((error) => process.exit(error && error.code === 'ECONNREFUSED' ? 0 : 1));"
  ].join('\n');
  const child = spawn(process.execPath, ['-e', childScript], {
    env: { ...process.env, TEST_UNAVAILABLE_DATABASE_URL: unavailable.toString() },
    stdio: 'ignore'
  });

  const exit = await new Promise((resolve) => {
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ code: null, signal: 'SIGKILL', timedOut: true });
    }, 5000);
    child.once('exit', (code, signal) => {
      clearTimeout(timeout);
      resolve({ code, signal, timedOut: false });
    });
  });
  assert.equal(exit.timedOut, false);
  assert.equal(exit.code, 0);

  const after = await observer.query(
    'SELECT COUNT(*)::integer AS count FROM brain_meta.schema_migrations'
  );
  assert.equal(after.rows[0].count, before.rows[0].count);

  const lockProbe = await observer.query(
    'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
  );
  assert.equal(lockProbe.rows[0].acquired, true);
  await observer.query('SELECT pg_advisory_unlock(1296127041, 1)');
});

test('migration runner rejects invalid migrator credentials without changing the ledger or retaining its lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  assert.ok(
    process.env.TEST_TERMINATOR_DATABASE_URL,
    'TEST_TERMINATOR_DATABASE_URL must be provisioned by the isolated CI harness'
  );
  const observer = new Client({
    connectionString: process.env.TEST_TERMINATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  const before = await observer.query(
    'SELECT COUNT(*)::integer AS count FROM brain_meta.schema_migrations'
  );

  const invalidCredentials = new URL(process.env.MIGRATOR_DATABASE_URL);
  invalidCredentials.password = 'invalid_migrator_test_password';

  await assert.rejects(
    runMigrations({ connectionString: invalidCredentials.toString() }),
    (error) => error && error.code === '28P01'
  );

  const lockProbe = await observer.query(
    'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
  );
  assert.equal(lockProbe.rows[0].acquired, true);
  await observer.query('SELECT pg_advisory_unlock(1296127041, 1)');

  const after = await observer.query(
    'SELECT COUNT(*)::integer AS count FROM brain_meta.schema_migrations'
  );
  assert.equal(after.rows[0].count, before.rows[0].count);
});

test('migration SQL validation ignores comments and quoted SQL payloads', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-safe-sql-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  await fs.writeFile(
    path.join(directory, '003_quoted_sql.sql'),
    [
      '-- CREATE INDEX CONCURRENTLY comment_probe_idx ON public.brain_entries(created_at);',
      "SELECT 'VACUUM; COMMIT; ALTER SYSTEM SET work_mem = 1';",
      'SELECT $$CREATE INDEX CONCURRENTLY quoted_probe_idx ON public.brain_entries(created_at);$$;',
      "DO $body$ BEGIN RAISE NOTICE 'DROP DATABASE quoted_database'; END $body$;"
    ].join('\\n'),
    'utf8'
  );

  await assert.doesNotReject(loadMigrations(directory));
});

test('migration SQL validation rejects transaction-prohibited PostgreSQL statements across supported syntax forms', async (t) => {
  const cases = [
    ['commit_after_statement', 'SELECT 1; COMMIT; SELECT 2;'],
    ['rollback_after_comment', 'SELECT 1; /* separator */ ROLLBACK;'],
    ['start_transaction', 'SELECT 1; START TRANSACTION;'],
    ['refresh_materialized_view_concurrently', 'REFRESH MATERIALIZED VIEW CONCURRENTLY public.runtime_probe;'],
    ['create_index_concurrently', 'CREATE INDEX CONCURRENTLY runtime_probe_idx ON public.brain_entries(created_at);'],
    ['drop_index_concurrently', 'DROP INDEX CONCURRENTLY runtime_probe_idx;'],
    ['reindex_with_trailing_concurrently', 'REINDEX (VERBOSE) TABLE CONCURRENTLY public.runtime_probe;'],
    ['reindex_concurrently_option', 'REINDEX (CONCURRENTLY) TABLE public.runtime_probe;'],
    ['reindex_concurrently_true_option', 'REINDEX (CONCURRENTLY TRUE, VERBOSE) TABLE public.runtime_probe;'],
    ['reindex_schema', 'REINDEX SCHEMA public;'],
    ['reindex_database', 'REINDEX DATABASE brain;'],
    ['reindex_system', 'REINDEX SYSTEM brain;'],
    ['create_database', 'CREATE DATABASE runtime_probe;'],
    ['drop_database', 'DROP DATABASE runtime_probe;'],
    ['create_subscription_default_replication_slot', "CREATE SUBSCRIPTION runtime_probe CONNECTION 'host=publisher' PUBLICATION runtime_publication;"],
    ['create_tablespace', "CREATE TABLESPACE runtime_probe LOCATION '/tmp/brain-runtime-probe';"],
    ['drop_tablespace', 'DROP TABLESPACE runtime_probe;'],
    ['alter_database_set_tablespace', 'ALTER DATABASE brain SET TABLESPACE runtime_probe;'],
    ['discard_all', 'DISCARD ALL;'],
    ['alter_subscription_default_refresh', 'ALTER SUBSCRIPTION runtime_probe SET PUBLICATION runtime_publication;'],
    ['alter_subscription_implicit_refresh_true', 'ALTER SUBSCRIPTION runtime_probe ADD PUBLICATION runtime_publication WITH (refresh = true);'],
    ['advisory_unlock', 'SELECT pg_advisory_unlock(1296127041, 1);'],
    ['advisory_unlock_shared', 'SELECT pg_advisory_unlock_shared(1296127041, 1);'],
    ['advisory_unlock_all', 'SELECT pg_advisory_unlock_all();'],
    ['advisory_unlock_in_cte', 'WITH released AS (SELECT pg_advisory_unlock_all()) SELECT * FROM released;'],
    ['advisory_unlock_after_sql_comment', 'SELECT 1; /* lock control */ SELECT pg_advisory_unlock(1296127041, 1);'],
    ['advisory_unlock_schema_qualified', 'SELECT pg_catalog.pg_advisory_unlock_all();'],
    ['advisory_unlock_quoted_identifier', 'SELECT "pg_advisory_unlock_all"();'],
    ['advisory_unlock_unicode_escaped_identifier', 'SELECT U&"pg_advisory_unloc\\006b_all"();'],
    ['advisory_unlock_dynamic_sql', "DO $body$ BEGIN EXECUTE 'SELECT pg_catalog.pg_advisory_unlock_all()'; END $body$;"],
    ['dynamic_sql_in_dollar_block', "DO $body$ BEGIN EXECUTE 'SELECT 1'; END $body$;"]
  ];

  for (const [migrationId, sql] of cases) {
    await t.test(migrationId, async (subtest) => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-unsafe-migration-'));
      subtest.after(() => fs.rm(directory, { recursive: true, force: true }));
      await fs.writeFile(path.join(directory, '003_' + migrationId + '.sql'), sql, 'utf8');

      await assert.rejects(
        loadMigrations(directory),
        (error) => error && error.code === 'MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED',
        migrationId + ' must be rejected before the migration runner opens a transaction'
      );
    });
  }
});


test('migration SQL validation allows explicit transaction-safe opt-outs and nested statements', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-safe-migration-modes-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  await fs.writeFile(
    path.join(directory, '003_safe_modes.sql'),
    [
      'ALTER SUBSCRIPTION runtime_probe SET PUBLICATION runtime_publication WITH (refresh = false);',
      'ALTER SUBSCRIPTION runtime_probe ADD PUBLICATION runtime_publication WITH (refresh = false);',
      'REINDEX (CONCURRENTLY FALSE, VERBOSE TRUE) TABLE public.runtime_probe;',
      'WITH nested AS (SELECT (1 + (2)) AS value) SELECT * FROM nested;'
    ].join('\n'),
    'utf8'
  );

  await assert.doesNotReject(loadMigrations(directory));
});


test('migration SQL validation permits CREATE SUBSCRIPTION when it does not create a remote slot', async (t) => {
  const cases = [
    [
      'create_slot_false',
      "CREATE SUBSCRIPTION runtime_probe CONNECTION 'host=publisher' PUBLICATION runtime_publication WITH (create_slot = false);"
    ],
    [
      'connect_false',
      "CREATE SUBSCRIPTION runtime_probe CONNECTION 'host=publisher' PUBLICATION runtime_publication WITH (connect = false);"
    ],
    [
      'slot_name_none',
      "CREATE SUBSCRIPTION runtime_probe CONNECTION 'host=publisher' PUBLICATION runtime_publication WITH (slot_name = NONE, create_slot = false, enabled = false);"
    ]
  ];

  for (const [mode, sql] of cases) {
    await t.test(mode, async (subtest) => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-safe-subscription-'));
      subtest.after(() => fs.rm(directory, { recursive: true, force: true }));
      await fs.writeFile(path.join(directory, '003_subscription_' + mode + '.sql'), sql, 'utf8');
      await assert.doesNotReject(loadMigrations(directory));
    });
  }
});



test('a lost advisory-lock acquisition acknowledgement releases the session lock on close', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_lock_ack_loss_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: 'CREATE TABLE public.migration_lock_ack_loss_probe (id INTEGER PRIMARY KEY);\n'
  });
  const observer = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  await observer.connect();
  t.after(() => observer.end());

  const runnerUrl = new URL(process.env.MIGRATOR_DATABASE_URL);
  runnerUrl.searchParams.set('application_name', 'brain_lock_ack_loss_probe');
  const originalQuery = Client.prototype.query;
  let acknowledgementLost = false;
  try {
    Client.prototype.query = async function (...args) {
      const query = typeof args[0] === 'string' ? args[0] : args[0] && args[0].text;
      const result = await originalQuery.apply(this, args);
      if (
        this.connectionParameters.application_name === 'brain_lock_ack_loss_probe' &&
        query && query.includes('pg_try_advisory_lock') &&
        !acknowledgementLost
      ) {
        acknowledgementLost = true;
        throw new Error('SIMULATED_ADVISORY_LOCK_ACKNOWLEDGEMENT_LOSS');
      }
      return result;
    };

    await assert.rejects(
      runMigrations({ connectionString: runnerUrl.toString(), migrationsDir: directory }),
      (error) => error && error.message === 'SIMULATED_ADVISORY_LOCK_ACKNOWLEDGEMENT_LOSS'
    );
  } finally {
    Client.prototype.query = originalQuery;
  }

  assert.equal(acknowledgementLost, true);
  const lockProbe = await observer.query(
    'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
  );
  assert.equal(lockProbe.rows[0].acquired, true);
  const unlocked = await observer.query(
    'SELECT pg_advisory_unlock(1296127041, 1) AS released'
  );
  assert.equal(unlocked.rows[0].released, true);

  const retry = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(retry, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });
  const owner = await connectAsOwner(t);
  await removeMigrationArtifacts(owner, migrationId, ['migration_lock_ack_loss_probe']);
});

test('migration runner releases its advisory lock after post-acquisition ledger validation failure', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const owner = await connectAsOwner(t);
  const observer = new Client({
    connectionString: process.env.TEST_ADMIN_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  await owner.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );

    const lockProbe = await observer.query(
      'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
    );
    assert.equal(lockProbe.rows[0].acquired, true);

    const released = await observer.query(
      'SELECT pg_advisory_unlock(1296127041, 1) AS released'
    );
    assert.equal(released.rows[0].released, true);
  } finally {
    await owner.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});


test('migration runner fails closed when the session advisory lock wait exceeds its configured timeout', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const observer = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  await observer.query(
    'SELECT pg_advisory_lock(1296127041, 1)'
  );

  const pendingRun = runMigrations({ lockTimeoutMs: 100 });
  const observedRun = pendingRun.then(
    (value) => ({ kind: 'resolved', value }),
    (error) => ({ kind: 'rejected', error })
  );
  const outcome = await Promise.race([
    observedRun,
    new Promise((resolve) => setTimeout(() => resolve({ kind: 'timeout' }), 500))
  ]);

  await observer.query(
    'SELECT pg_advisory_unlock(1296127041, 1)'
  );
  const completed = await observedRun;

  assert.equal(outcome.kind, 'rejected');
  assert.equal(completed.kind, 'rejected');
  assert.equal(completed.error.code, 'MIGRATION_LOCK_TIMEOUT');

  const lockAvailable = await observer.query(
    'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
  );
  assert.equal(lockAvailable.rows[0].acquired, true);
  await observer.query(
    'SELECT pg_advisory_unlock(1296127041, 1)'
  );
});


test('migration advisory-lock timeout remains bounded across a backward wall-clock adjustment', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const observer = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  await observer.query('SELECT pg_advisory_lock(1296127041, 1)');

  const originalNow = Date.now;
  let clockReads = 0;
  let observedRun;
  let outcome;
  try {
    Date.now = () => {
      clockReads += 1;
      const now = originalNow();
      return clockReads === 1 ? now : now - 60000;
    };
    observedRun = runMigrations({ lockTimeoutMs: 100 }).then(
      (value) => ({ kind: 'resolved', value }),
      (error) => ({ kind: 'rejected', error })
    );
    outcome = await Promise.race([
      observedRun,
      new Promise((resolve) => setTimeout(() => resolve({ kind: 'timeout' }), 500))
    ]);
  } finally {
    Date.now = originalNow;
    await observer.query('SELECT pg_advisory_unlock(1296127041, 1)');
  }

  const completed = await observedRun;
  assert.equal(outcome.kind, 'rejected');
  assert.equal(completed.kind, 'rejected');
  assert.equal(completed.error.code, 'MIGRATION_LOCK_TIMEOUT');

  const lockAvailable = await observer.query(
    'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
  );
  assert.equal(lockAvailable.rows[0].acquired, true);
  await observer.query('SELECT pg_advisory_unlock(1296127041, 1)');
});

test('server-side termination after durable started state releases the session lock and permits retry', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_server_terminate_started_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(30);\n' +
      'CREATE TABLE public.migration_server_terminate_started_probe (id INTEGER PRIMARY KEY);\n'
  });

  assert.ok(
    process.env.TEST_TERMINATOR_DATABASE_URL,
    'TEST_TERMINATOR_DATABASE_URL must be provisioned by the isolated CI harness'
  );
  const controller = new Client({
    connectionString: process.env.TEST_TERMINATOR_DATABASE_URL
  });
  await controller.connect();
  t.after(() => controller.end());

  const childScript = [
    "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
    "const connection = new URL(process.env.MIGRATOR_DATABASE_URL);",
    "connection.searchParams.set('application_name', 'brain_server_terminate_started_probe');",
    "runMigrations({ connectionString: connection.toString(), migrationsDir: process.env.TEST_MIGRATIONS_DIR })",
    "  .then(() => process.exit(0))",
    "  .catch((error) => { process.stderr.write((error && error.code) || 'MIGRATION_FAILED'); process.exit(1); });"
  ].join('\n');

  const child = spawn(process.execPath, ['-e', childScript], {
    env: { ...process.env, TEST_MIGRATIONS_DIR: directory },
    stdio: 'ignore'
  });
  const waitForChildExit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return { code: child.exitCode, signal: child.signalCode };
    }
    return new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  };
  const waitFor = async (predicate, description) => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const result = await controller.query(
        `SELECT pid, state, query
         FROM pg_stat_activity
         WHERE application_name = 'brain_server_terminate_started_probe'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return result.rows;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail('Timed out waiting for PostgreSQL state: ' + description);
  };

  let terminatedPid;
  let owner;
  try {
    const active = await waitFor(
      (rows) => rows.some((row) =>
        row.state === 'active' && row.query.includes('pg_sleep(30)')
      ),
      'runner to execute migration SQL after committing started'
    );
    assert.equal(active.length, 1);
    terminatedPid = active[0].pid;

    const termination = await controller.query(
      'SELECT pg_terminate_backend($1) AS terminated',
      [terminatedPid]
    );
    assert.equal(termination.rows[0].terminated, true);

    const childExit = await waitForChildExit();
    assert.equal(childExit.code, 1);
    await waitFor(
      (rows) => rows.every((row) => row.pid !== terminatedPid),
      'terminated PostgreSQL backend to disappear'
    );

    const ledger = await controller.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(ledger.rows[0].status, 'started');
    const relation = await controller.query(
      "SELECT to_regclass('public.migration_server_terminate_started_probe') AS relation"
    );
    assert.equal(relation.rows[0].relation, null);

    const observer = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
    await observer.connect();
    try {
      const lock = await observer.query(
        'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
      );
      assert.equal(lock.rows[0].acquired, true);
      const unlock = await observer.query(
        'SELECT pg_advisory_unlock(1296127041, 1) AS released'
      );
      assert.equal(unlock.rows[0].released, true);
    } finally {
      await observer.end();
    }

    const retry = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retry, {
      applied: [migrationId],
      skipped: expectedMigrationIds
    });
    const recovered = await controller.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(recovered.rows[0].status, 'applied');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      if (terminatedPid) {
        await controller.query('SELECT pg_terminate_backend($1)', [terminatedPid]).catch(() => {});
      }
      child.kill('SIGKILL');
      await waitForChildExit();
    }
    owner = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
    try {
      await owner.connect();
      await owner.query('SET ROLE brain_owner');
      await removeMigrationArtifacts(
        owner,
        migrationId,
        ['migration_server_terminate_started_probe']
      );
    } finally {
      await owner.end();
    }
  }
});

test('server-side termination while waiting for the advisory lock leaves the holder intact and applies no migration', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_server_terminate_lock_wait_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: 'CREATE TABLE public.migration_server_terminate_lock_wait_probe (id INTEGER PRIMARY KEY);\n'
  });
  assert.ok(
    process.env.TEST_TERMINATOR_DATABASE_URL,
    'TEST_TERMINATOR_DATABASE_URL must be provisioned by the isolated CI harness'
  );

  const controller = new Client({ connectionString: process.env.TEST_TERMINATOR_DATABASE_URL });
  const holder = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  await controller.connect();
  await holder.connect();
  t.after(async () => {
    await holder.end().catch(() => {});
    await controller.end().catch(() => {});
  });

  await holder.query('SELECT pg_advisory_lock(1296127041, 1)');
  const childScript = [
    "const { Client } = require('pg');",
    "const originalQuery = Client.prototype.query;",
    "Client.prototype.query = async function (...args) {",
    "  const result = await originalQuery.apply(this, args);",
    "  if (typeof args[0] === 'string' && args[0].includes('pg_try_advisory_lock') && result.rows?.[0]?.acquired === false) {",
    "    await originalQuery.call(this, 'SELECT pg_sleep(30)');",
    "  }",
    "  return result;",
    "};",
    "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
    "const connection = new URL(process.env.MIGRATOR_DATABASE_URL);",
    "connection.searchParams.set('application_name', 'brain_server_terminate_lock_wait_probe');",
    "runMigrations({ connectionString: connection.toString(), migrationsDir: process.env.TEST_MIGRATIONS_DIR })",
    "  .then(() => process.exit(0))",
    "  .catch((error) => { process.stderr.write((error && error.code) || 'MIGRATION_FAILED'); process.exit(1); });"
  ].join('\n');
  const child = spawn(process.execPath, ['-e', childScript], {
    env: { ...process.env, TEST_MIGRATIONS_DIR: directory },
    stdio: 'ignore'
  });
  const waitForChildExit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return { code: child.exitCode, signal: child.signalCode };
    }
    return new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  };
  const waitForBackend = async () => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const result = await controller.query(
        "SELECT pid FROM pg_stat_activity WHERE application_name = 'brain_server_terminate_lock_wait_probe' AND state = 'active' AND query LIKE '%pg_sleep(30)%' AND pid <> pg_backend_pid()"
      );
      if (result.rows.length === 1) return result.rows[0].pid;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail('Timed out waiting for runner to pause after a failed advisory-lock attempt');
  };

  let terminatedPid;
  try {
    terminatedPid = await waitForBackend();
    const termination = await controller.query(
      'SELECT pg_terminate_backend($1) AS terminated',
      [terminatedPid]
    );
    assert.equal(termination.rows[0].terminated, true);
    const childExit = await waitForChildExit();
    assert.equal(childExit.code, 1);

    const backend = await controller.query(
      'SELECT 1 FROM pg_stat_activity WHERE pid = $1',
      [terminatedPid]
    );
    assert.equal(backend.rowCount, 0);

    const lockStillHeld = await controller.query(
      'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
    );
    assert.equal(lockStillHeld.rows[0].acquired, false);

    const ledger = await controller.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(ledger.rowCount, 0);

    await holder.query('SELECT pg_advisory_unlock(1296127041, 1)');
    const lockAvailable = await controller.query(
      'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
    );
    assert.equal(lockAvailable.rows[0].acquired, true);
    await controller.query('SELECT pg_advisory_unlock(1296127041, 1)');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      if (terminatedPid) {
        await controller.query('SELECT pg_terminate_backend($1)', [terminatedPid]).catch(() => {});
      }
      child.kill('SIGKILL');
      await waitForChildExit();
    }
    await holder.query('SELECT pg_advisory_unlock(1296127041, 1)').catch(() => {});
  }
});


test('server-side termination during COMMIT rolls back the migration transaction and preserves retryable started state', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_server_terminate_commit_probe';
  const migrationTable = 'migration_server_terminate_commit_probe';
  const gateTable = 'migration_commit_pause_gate';
  const triggerName = 'migration_commit_pause_gate_trigger';
  const functionName = 'migration_commit_pause_gate';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: [
      'CREATE TABLE public.' + migrationTable + ' (id INTEGER PRIMARY KEY);',
      'INSERT INTO public.' + gateTable + ' (id) VALUES (1);'
    ].join('\n')
  });

  assert.ok(
    process.env.TEST_TERMINATOR_DATABASE_URL,
    'TEST_TERMINATOR_DATABASE_URL must be provisioned by the isolated CI harness'
  );
  const owner = await connectAsOwner(t);
  const controller = new Client({ connectionString: process.env.TEST_TERMINATOR_DATABASE_URL });
  await controller.connect();
  t.after(() => controller.end());

  let child;
  let terminatedPid;
  let pauseLockHeld = false;
  const waitForChildExit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return { code: child.exitCode, signal: child.signalCode };
    }
    return new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  };
  const waitForCommitWait = async () => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const result = await controller.query(
        "SELECT pid, query, wait_event_type, wait_event FROM pg_stat_activity WHERE application_name = 'brain_server_terminate_commit_probe' AND state = 'active' AND query = 'COMMIT' AND wait_event_type = 'Lock' AND wait_event = 'advisory' AND pid <> pg_backend_pid()"
      );
      if (result.rows.length === 1) return result.rows[0];
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail('Timed out waiting for COMMIT to block in the deferred advisory-lock trigger');
  };

  try {
    await owner.query('CREATE TABLE public.' + gateTable + ' (id INTEGER PRIMARY KEY)');
    await owner.query([
      'CREATE FUNCTION public.' + functionName + '() RETURNS trigger',
      'LANGUAGE plpgsql',
      'AS $pause$',
      'BEGIN',
      '  PERFORM pg_advisory_lock(1296127041, 2);',
      '  RETURN NEW;',
      'END',
      '$pause$'
    ].join('\n'));
    await owner.query([
      'CREATE CONSTRAINT TRIGGER ' + triggerName,
      'AFTER INSERT ON public.' + gateTable,
      'DEFERRABLE INITIALLY DEFERRED',
      'FOR EACH ROW',
      'EXECUTE FUNCTION public.' + functionName + '()'
    ].join('\n'));

    await controller.query('SELECT pg_advisory_lock(1296127041, 2)');
    pauseLockHeld = true;

    const childScript = [
      "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
      "const connection = new URL(process.env.MIGRATOR_DATABASE_URL);",
      "connection.searchParams.set('application_name', 'brain_server_terminate_commit_probe');",
      "runMigrations({ connectionString: connection.toString(), migrationsDir: process.env.TEST_MIGRATIONS_DIR })",
      "  .then(() => process.exit(0))",
      "  .catch((error) => process.exit(error && error.code === 'MIGRATION_COMMIT_OUTCOME_UNKNOWN' ? 42 : 1));"
    ].join('\n');
    child = spawn(process.execPath, ['-e', childScript], {
      env: { ...process.env, TEST_MIGRATIONS_DIR: directory },
      stdio: 'ignore'
    });

    const waiting = await waitForCommitWait();
    terminatedPid = waiting.pid;
    assert.equal(waiting.query, 'COMMIT');
    assert.equal(waiting.wait_event_type, 'Lock');
    assert.equal(waiting.wait_event, 'advisory');

    const termination = await controller.query(
      'SELECT pg_terminate_backend($1) AS terminated',
      [terminatedPid]
    );
    assert.equal(termination.rows[0].terminated, true);
    const childExit = await waitForChildExit();
    assert.equal(childExit.code, 42);

    const backend = await controller.query(
      'SELECT 1 FROM pg_stat_activity WHERE pid = $1',
      [terminatedPid]
    );
    assert.equal(backend.rowCount, 0);

    const ledger = await controller.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(ledger.rows[0].status, 'started');

    const relation = await controller.query(
      "SELECT to_regclass('public." + migrationTable + "') AS relation"
    );
    assert.equal(relation.rows[0].relation, null);

    const runnerLockAvailable = await controller.query(
      'SELECT pg_try_advisory_lock(1296127041, 1) AS acquired'
    );
    assert.equal(runnerLockAvailable.rows[0].acquired, true);
    await controller.query('SELECT pg_advisory_unlock(1296127041, 1)');

    const gateRows = await owner.query('SELECT count(*)::integer AS count FROM public.' + gateTable);
    assert.equal(gateRows.rows[0].count, 0);

    const pauseUnlock = await controller.query(
      'SELECT pg_advisory_unlock(1296127041, 2) AS released'
    );
    assert.equal(pauseUnlock.rows[0].released, true);
    pauseLockHeld = false;

    await owner.query('DROP TRIGGER ' + triggerName + ' ON public.' + gateTable);
    await owner.query('DROP FUNCTION public.' + functionName + '()');

    const retry = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retry, {
      applied: [migrationId],
      skipped: expectedMigrationIds
    });

    const recovered = await controller.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(recovered.rows[0].status, 'applied');

    const recoveredRelation = await controller.query(
      "SELECT to_regclass('public." + migrationTable + "') AS relation"
    );
    assert.equal(recoveredRelation.rows[0].relation, migrationTable);
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      if (terminatedPid) {
        await controller.query('SELECT pg_terminate_backend($1)', [terminatedPid]).catch(() => {});
      }
      child.kill('SIGKILL');
      await waitForChildExit();
    }
    if (pauseLockHeld) {
      await controller.query('SELECT pg_advisory_unlock(1296127041, 2)').catch(() => {});
    }
    await owner.query('DROP TRIGGER IF EXISTS ' + triggerName + ' ON public.' + gateTable).catch(() => {});
    await owner.query('DROP FUNCTION IF EXISTS public.' + functionName + '()').catch(() => {});
    await removeMigrationArtifacts(
      owner,
      migrationId,
      [migrationTable, gateTable]
    ).catch(() => {});
  }
});
