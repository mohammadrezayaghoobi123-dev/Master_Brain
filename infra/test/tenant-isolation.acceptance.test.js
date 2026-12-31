// Stage 1 security gate: this suite intentionally exposes the pre-isolation baseline.
'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

const integrationEnabled = process.env.RUN_DB_INTEGRATION_TESTS === '1';
const tenantTables = [
  'memory',
  'memory_idempotency',
  'brain_entries',
  'brain_entry_idempotency',
  'brain_operation_registry'
];
const expectedTenantSchema = process.env.TENANT_TEST_SCHEMA || 'public';
const connectionTimeoutMillis = 2000;
const statementTimeoutMillis = 5000;

let runtimePool = null;
let migratorPool = null;

function configuredUrl(name) {
  const value = process.env[name];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${name} must be configured when RUN_DB_INTEGRATION_TESTS=1`);
  }
  return value;
}

function createPool(connectionString) {
  return new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis,
    statement_timeout: statementTimeoutMillis
  });
}

function requireRuntimePool() {
  if (!runtimePool) runtimePool = createPool(configuredUrl('DATABASE_URL'));
  return runtimePool;
}

function requireMigratorPool() {
  if (!migratorPool) migratorPool = createPool(configuredUrl('TEST_MIGRATOR_DATABASE_URL'));
  return migratorPool;
}

async function query(pool, text, params = []) {
  try {
    return await pool.query(text, params);
  } catch (error) {
    assert.fail(`database query failed: ${error.message}`);
  }
}

after(async () => {
  const pools = [runtimePool, migratorPool].filter((pool) => pool !== null);
  runtimePool = null;
  migratorPool = null;
  for (const pool of pools) {
    try {
      await pool.end();
    } catch (error) {
      // Keep closing the remaining pools even if one teardown fails.
    }
  }
});

test('integration harness requires distinct authenticated runtime and test-migrator roles', {
  skip: !integrationEnabled
}, async () => {
  assert.ok(configuredUrl('DATABASE_URL'));
  assert.ok(configuredUrl('TEST_MIGRATOR_DATABASE_URL'));

  const runtime = requireRuntimePool();
  const migrator = requireMigratorPool();
  const runtimeIdentity = await query(
    runtime,
    'SELECT current_user AS role_name, current_schema() AS current_schema'
  );
  const migratorIdentity = await query(
    migrator,
    'SELECT current_user AS role_name, current_schema() AS current_schema'
  );

  assert.equal(runtimeIdentity.rowCount, 1, 'runtime connection must authenticate one role');
  assert.equal(migratorIdentity.rowCount, 1, 'test-migrator connection must authenticate one role');

  const runtimeRole = runtimeIdentity.rows[0].role_name;
  const migratorRole = migratorIdentity.rows[0].role_name;
  assert.ok(runtimeRole, 'runtime current_user must be non-empty');
  assert.ok(migratorRole, 'test-migrator current_user must be non-empty');
  assert.notEqual(runtimeRole, migratorRole, 'runtime and test-migrator authenticated roles must differ');
  assert.equal(
    runtimeIdentity.rows[0].current_schema,
    expectedTenantSchema,
    'runtime connection must resolve the expected tenant schema'
  );
  assert.equal(
    migratorIdentity.rows[0].current_schema,
    expectedTenantSchema,
    'test-migrator connection must resolve the expected tenant schema'
  );

  const migratorRoleResult = await query(
    migrator,
    'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user'
  );
  assert.equal(migratorRoleResult.rowCount, 1, 'test-migrator database role must exist');
  assert.equal(
    migratorRoleResult.rows[0].rolsuper,
    false,
    'test-migrator role must not be SUPERUSER'
  );
  assert.equal(
    migratorRoleResult.rows[0].rolbypassrls,
    false,
    'test-migrator role must not have BYPASSRLS'
  );

  const migratorPrivilegeResult = await query(
    migrator,
    'SELECT has_schema_privilege(current_user, $1, \'CREATE\') AS can_create_on_schema',
    [expectedTenantSchema]
  );
  assert.equal(migratorPrivilegeResult.rowCount, 1, 'test-migrator privilege query must return one row');
  assert.equal(
    migratorPrivilegeResult.rows[0].can_create_on_schema,
    true,
    'test-migrator role must have CREATE on tenant schema'
  );
});

test('runtime database role is neither privileged nor an owner of tenant tables', {
  skip: !integrationEnabled
}, async () => {
  const runtime = requireRuntimePool();

  const roleResult = await query(
    runtime,
    'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user'
  );
  assert.equal(roleResult.rowCount, 1, 'runtime database role must exist');
  assert.equal(roleResult.rows[0].rolsuper, false, 'runtime role must not be SUPERUSER');
  assert.equal(roleResult.rows[0].rolbypassrls, false, 'runtime role must not have BYPASSRLS');

  const ownershipResult = await query(
    runtime,
    'SELECT COUNT(*)::int AS owned_count ' +
    'FROM pg_class c ' +
    'JOIN pg_namespace n ON n.oid = c.relnamespace ' +
    'WHERE n.nspname = $1 ' +
    'AND c.relkind IN (\'r\', \'p\') ' +
    'AND c.relname = ANY($2::text[]) ' +
    'AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)',
    [expectedTenantSchema, tenantTables]
  );
  assert.equal(ownershipResult.rows[0].owned_count, 0, 'runtime role must not own tenant tables');

  const privilegeResult = await query(
    runtime,
    'SELECT ' +
    'has_schema_privilege(current_user, $1, \'CREATE\') AS can_create_on_schema, ' +
    'EXISTS (' +
    '  SELECT 1 FROM pg_class c ' +
    '  JOIN pg_namespace n ON n.oid = c.relnamespace ' +
    '  WHERE n.nspname = $1 ' +
    '  AND c.relkind IN (\'r\', \'p\') ' +
    '  AND c.relname = ANY($2::text[]) ' +
    '  AND has_table_privilege(current_user, c.oid, \'TRUNCATE\')' +
    ') AS can_truncate_tenant_table',
    [expectedTenantSchema, tenantTables]
  );
  assert.equal(privilegeResult.rowCount, 1, 'runtime privilege query must return one row');
  assert.equal(
    privilegeResult.rows[0].can_create_on_schema,
    false,
    'runtime role must lack CREATE on tenant schema'
  );
  assert.equal(
    privilegeResult.rows[0].can_truncate_tenant_table,
    false,
    'runtime role must lack TRUNCATE on tenant tables'
  );
});

test('all tenant tables have both scope columns, forced row-level security, and at least one policy', {
  skip: !integrationEnabled
}, async () => {
  const result = await query(
    requireRuntimePool(),
    'SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity, ' +
    'EXISTS (' +
    '  SELECT 1 FROM pg_attribute a ' +
    '  WHERE a.attrelid = c.oid AND a.attname = \'org_id\' ' +
    '  AND a.attnum > 0 AND NOT a.attisdropped' +
    ') AS has_org_id, ' +
    'EXISTS (' +
    '  SELECT 1 FROM pg_attribute a ' +
    '  WHERE a.attrelid = c.oid AND a.attname = \'project_id\' ' +
    '  AND a.attnum > 0 AND NOT a.attisdropped' +
    ') AS has_project_id, ' +
    '(SELECT COUNT(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policy_count ' +
    'FROM pg_class c ' +
    'JOIN pg_namespace n ON n.oid = c.relnamespace ' +
    'WHERE n.nspname = $1 ' +
    'AND c.relkind IN (\'r\', \'p\') ' +
    'AND c.relname = ANY($2::text[]) ' +
    'ORDER BY c.relname',
    [expectedTenantSchema, tenantTables]
  );

  const actualTables = result.rows.map((row) => row.relname);
  assert.equal(new Set(actualTables).size, actualTables.length, 'tenant table names must be unique');
  assert.deepEqual(
    [...actualTables].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    [...tenantTables].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    'all five tenant tables must exist in the expected schema'
  );

  for (const row of result.rows) {
    assert.equal(row.has_org_id, true, row.relname + ' must have org_id');
    assert.equal(row.has_project_id, true, row.relname + ' must have project_id');
    assert.equal(row.relrowsecurity, true, row.relname + ' must ENABLE ROW LEVEL SECURITY');
    assert.equal(row.relforcerowsecurity, true, row.relname + ' must FORCE ROW LEVEL SECURITY');
    assert.ok(row.policy_count >= 1, row.relname + ' must have at least one policy');
  }
});

test('forced RLS isolates rows by transaction-local organization and project scope', {
  skip: !integrationEnabled
}, async () => {
  const { randomUUID } = require('node:crypto');
  const runtime = requireRuntimePool();
  const recordId = randomUUID();
  const orgA = 'org-rls-a';
  const projectA = 'project-rls-a';
  const orgB = 'org-rls-b';
  const projectB = 'project-rls-b';

  const client = await runtime.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_org_id', $1, true)", [orgA]);
    await client.query("SELECT set_config('app.tenant_project_id', $1, true)", [projectA]);
    await client.query(
      'INSERT INTO brain_entries (id, org_id, project_id, type, content, tags, source, metadata) ' +
      "VALUES ($1, $2, $3, 'decision', 'RLS scope acceptance fixture', ARRAY['rls'], $4::jsonb, '{}'::jsonb)",
      [recordId, orgA, projectA, JSON.stringify({ tool: 'api' })]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const crossScope = await runtime.connect();
  try {
    await crossScope.query('BEGIN');
    await crossScope.query("SELECT set_config('app.tenant_org_id', $1, true)", [orgB]);
    await crossScope.query("SELECT set_config('app.tenant_project_id', $1, true)", [projectB]);
    const hidden = await crossScope.query('SELECT id FROM brain_entries WHERE id = $1', [recordId]);
    assert.equal(hidden.rowCount, 0, 'another organization/project must not observe the row');
    await crossScope.query('COMMIT');
  } catch (error) {
    await crossScope.query('ROLLBACK');
    throw error;
  } finally {
    crossScope.release();
  }

  const sameScope = await runtime.connect();
  try {
    await sameScope.query('BEGIN');
    await sameScope.query("SELECT set_config('app.tenant_org_id', $1, true)", [orgA]);
    await sameScope.query("SELECT set_config('app.tenant_project_id', $1, true)", [projectA]);
    const visible = await sameScope.query('SELECT id FROM brain_entries WHERE id = $1', [recordId]);
    assert.equal(visible.rowCount, 1, 'the owning scope must observe its row');
    await sameScope.query('COMMIT');
  } catch (error) {
    await sameScope.query('ROLLBACK');
    throw error;
  } finally {
    sameScope.release();
  }
});
