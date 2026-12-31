// Stage 1 security gate: this suite intentionally exposes the pre-isolation baseline.
'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

const integrationEnabled = process.env.RUN_DB_INTEGRATION_TESTS === '1';
const runtimeDatabaseUrl = process.env.DATABASE_URL;
const testMigratorDatabaseUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
const tenantTables = [
  'memory',
  'memory_idempotency',
  'brain_entries',
  'brain_entry_idempotency',
  'brain_operation_registry'
];

const runtimePool = integrationEnabled && runtimeDatabaseUrl
  ? new Pool({ connectionString: runtimeDatabaseUrl, max: 1, connectionTimeoutMillis: 2000 })
  : null;

after(async () => {
  if (runtimePool) await runtimePool.end();
});

test('integration harness requires distinct runtime and test-migrator credentials', {
  skip: !integrationEnabled
}, () => {
  assert.ok(runtimeDatabaseUrl, 'DATABASE_URL must be configured for the restricted runtime role');
  assert.ok(testMigratorDatabaseUrl, 'TEST_MIGRATOR_DATABASE_URL must be configured for fixture setup and readback');
  assert.notEqual(
    runtimeDatabaseUrl,
    testMigratorDatabaseUrl,
    'runtime and test-migrator credentials must be separate'
  );
});

test('runtime database role is neither privileged nor an owner of tenant tables', {
  skip: !integrationEnabled || !runtimePool
}, async () => {
  const roleResult = await runtimePool.query(
    'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user'
  );
  assert.equal(roleResult.rowCount, 1, 'runtime database role must exist');
  assert.equal(roleResult.rows[0].rolsuper, false, 'runtime role must not be SUPERUSER');
  assert.equal(roleResult.rows[0].rolbypassrls, false, 'runtime role must not have BYPASSRLS');

  const ownershipResult = await runtimePool.query(
    'SELECT COUNT(*)::int AS owned_count ' +
    'FROM pg_class c ' +
    'JOIN pg_namespace n ON n.oid = c.relnamespace ' +
    'WHERE n.nspname = current_schema() ' +
    'AND c.relname = ANY($1::text[]) ' +
    'AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)',
    [tenantTables]
  );
  assert.equal(ownershipResult.rows[0].owned_count, 0, 'runtime role must not own tenant tables');
});

test('all tenant tables have both scope columns and forced row-level security', {
  skip: !integrationEnabled || !runtimePool
}, async () => {
  const result = await runtimePool.query(
    'SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity, ' +
    "EXISTS (SELECT 1 FROM information_schema.columns col WHERE col.table_schema = current_schema() AND col.table_name = c.relname AND col.column_name = 'org_id') AS has_org_id, " +
    "EXISTS (SELECT 1 FROM information_schema.columns col WHERE col.table_schema = current_schema() AND col.table_name = c.relname AND col.column_name = 'project_id') AS has_project_id " +
    'FROM pg_class c ' +
    'JOIN pg_namespace n ON n.oid = c.relnamespace ' +
    'WHERE n.nspname = current_schema() AND c.relkind = \'r\' AND c.relname = ANY($1::text[]) ' +
    'ORDER BY c.relname',
    [tenantTables]
  );

  assert.deepEqual(
    result.rows.map((row) => row.relname),
    [...tenantTables].sort(),
    'all five tenant tables must exist in the runtime schema'
  );
  for (const row of result.rows) {
    assert.equal(row.has_org_id, true, row.relname + ' must have org_id');
    assert.equal(row.has_project_id, true, row.relname + ' must have project_id');
    assert.equal(row.relrowsecurity, true, row.relname + ' must ENABLE ROW LEVEL SECURITY');
    assert.equal(row.relforcerowsecurity, true, row.relname + ' must FORCE ROW LEVEL SECURITY');
  }
});
