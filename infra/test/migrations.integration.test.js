'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');

test('schema migrations are recorded in the private ledger in canonical order', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });

  await client.connect();
  t.after(() => client.end());
  await client.query('SET ROLE brain_owner');

  const result = await client.query(
    `SELECT migration_id, checksum, status, execution_mode
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );

  assert.deepEqual(
    result.rows.map((row) => row.migration_id),
    [
      '000_legacy_memory_baseline',
      '001_idempotency',
      '002_brain_entries_contract'
    ]
  );

  for (const row of result.rows) {
    assert.match(row.checksum, /^[0-9a-f]{64}$/);
    assert.equal(row.status, 'applied');
    assert.equal(row.execution_mode, 'transactional');
  }
});
