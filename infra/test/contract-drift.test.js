const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..', '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

const runtime = read('infra/src/index.js');
const swagger = JSON.parse(read('infra/src/swagger.json'));
const auth = read('infra/src/auth.js');
const initSql = read('infra/init.sql');
const migrationSql = read('infra/migrations/002_brain_entries_contract.sql');
const operationMigrationSql = read('infra/migrations/003_operation_terminalization.sql');
const receiptTombstoneMigrationSql = read('infra/migrations/004_operation_receipt_tombstones.sql');
const tenantIsolationMigrationSql = read('infra/migrations/005_tenant_isolation.sql');
const tenantRlsIntegrationSql = read('infra/test/tenant-rls.integration.sql');
const legacySchemaSql = read('infra/test/legacy-schema.sql');
const verifyTenantSchemaSql = read('infra/test/verify-tenant-schema.sql');
const runtimeIntegrationTest = read('infra/test/runtime.integration.test.js');
const apiContract = read('CONTRACTS/api_contract.md');
const dataContract = read('CONTRACTS/data_contract.md');

function sorted(values) {
  return [...values].sort();
}

function runtimeSet(name) {
  const match = runtime.match(new RegExp('const ' + name + ' = new Set\\(\\[([\\s\\S]*?)\\]\\);'));
  assert.ok(match, 'Runtime declaration not found: ' + name);
  return [...match[1].matchAll(/'([^']+)'/g)].map((item) => item[1]);
}

function sqlTableColumns(sql, tableName) {
  const createMatch = sql.match(new RegExp('CREATE TABLE IF NOT EXISTS (?:public\\.)?' + tableName + '\\s*\\(([\\s\\S]*?)\\n\\);'));
  assert.ok(createMatch, 'SQL table declaration not found: ' + tableName);
  const declared = [...createMatch[1].matchAll(/^    ([a-z_]+)\s+(?:UUID|SERIAL|VARCHAR|TEXT|JSONB|TIMESTAMP|CHAR)\b/gm)]
    .map((item) => item[1]);
  const alterStatements = [...sql.matchAll(new RegExp('ALTER TABLE (?:public\\.)?' + tableName + '\\s+([^;]+);', 'g'))];
  const added = alterStatements.flatMap((statement) =>
    [...statement[1].matchAll(/ADD COLUMN IF NOT EXISTS ([a-z_]+)\s+(?:UUID|SERIAL|VARCHAR|TEXT|JSONB|TIMESTAMP|CHAR)\b/g)]
      .map((item) => item[1])
  );
  return [...declared, ...added];
}
function documentedTableColumns(markdown, heading) {
  const start = markdown.indexOf('### ' + heading);
  assert.notEqual(start, -1, 'Data contract section not found: ' + heading);
  const next = markdown.indexOf('\n### ', start + 1);
  const section = markdown.slice(start, next === -1 ? undefined : next);
  const tableStart = section.indexOf('|');
  assert.notEqual(tableStart, -1, 'Data contract table not found: ' + heading);
  const tableEnd = section.indexOf('\n\n', tableStart);
  const table = section.slice(tableStart, tableEnd === -1 ? undefined : tableEnd);
  return [...table.matchAll(/^\|\s*([^|]+)\s*\|/gm)]
    .map((item) => item[1].trim().replaceAll(String.fromCharCode(96), ''))
    .filter((field) => /^[a-z_]+$/.test(field));
}
test('API contract endpoint inventory matches implemented Brain routes', () => {
  const runtimeRoutes = [...runtime.matchAll(/app\.(get|post|delete)\(['"]([^'"]+)['"]/g)]
    .map((item) => item[1].toUpperCase() + ' ' + item[2])
    .filter((route) => route.includes('/api/brain/'));
  const documentedRoutes = [...apiContract.matchAll(/^### (GET|POST|DELETE) (\/api\/brain\/[^\s]+)$/gm)]
    .map((item) => item[1] + ' ' + item[2]);

  assert.deepEqual(sorted(documentedRoutes), sorted(runtimeRoutes));
});

test('API contract enum values match runtime validation sets', () => {
  const typeLine = apiContract.split('\n').find((line) => line.startsWith('| `type` |'));
  const toolLine = apiContract.split('\n').find((line) => line.startsWith('- Required `tool`:'));
  assert.ok(typeLine, 'API contract BrainEntry type enum is missing');
  assert.ok(toolLine, 'API contract source tool enum is missing');

  const documentedTypes = typeLine.split('|')[4].split(',').map((value) => value.trim().replaceAll(String.fromCharCode(96), ''));
  const documentedTools = [...toolLine.slice(toolLine.indexOf(':') + 1).matchAll(/`([^`]+)`/g)].map((item) => item[1]);
  assert.deepEqual(sorted(documentedTypes), sorted(runtimeSet('BRAIN_ENTRY_TYPES')));
  assert.deepEqual(sorted(documentedTools), sorted(runtimeSet('BRAIN_SOURCE_TOOLS')));
});

test('health version is the service version, not the API contract version', () => {
  assert.match(runtime, /version: process\.env\.npm_package_version \|\| '1\.0\.0'/);
  assert.match(apiContract, /response `version` is the service\/package version[\s\S]*not this document's API contract version `1\.3\.1`/);
  assert.match(apiContract, /storageSize.*currently always null/);
  assert.equal(swagger.components.schemas.BrainStats.properties.storageSize.nullable, true);
});

test('tenant identity is mandatory at startup and the API contract matches the migration baseline', () => {
  assert.match(apiContract, /Startup fails closed when BRAIN_API_ORG_ID or BRAIN_API_PROJECT_ID is missing or invalid/);
  assert.doesNotMatch(apiContract, /503.*SERVICE_IDENTITY_UNAVAILABLE/);
  assert.match(apiContract, /005_tenant_isolation\.sql/);
});

test('semantic search remains explicitly unavailable and never silently succeeds', () => {
  assert.match(runtime, /if \(mode === 'semantic'\) return res\.status\(501\)\.json\(\{ error: 'SEMANTIC_SEARCH_UNAVAILABLE' \}\);/);
  assert.match(apiContract, /501[\s\S]*SEMANTIC_SEARCH_UNAVAILABLE|SEMANTIC_SEARCH_UNAVAILABLE[\s\S]*501/);
  assert.match(apiContract, /MUST NOT retry or substitute/);
});

test('BrainEntry and idempotency SQL columns match the documented data model', () => {
  const tables = ['memory', 'memory_idempotency', 'brain_entries', 'brain_entry_idempotency', 'brain_operation_registry'];
  for (const table of tables) {
    const sqlColumns = sqlTableColumns(initSql, table);
    const documentedColumns = documentedTableColumns(dataContract, table);
    assert.deepEqual(sorted(documentedColumns), sorted(sqlColumns), table + ' documentation/schema drift');

    if (table === 'brain_entries') {
      assert.deepEqual(sorted(sqlTableColumns(migrationSql + '\n' + tenantIsolationMigrationSql, table)), sorted(sqlColumns), table + ' init/migration drift');
    } else if (table === 'brain_entry_idempotency') {
      assert.deepEqual(sorted(sqlTableColumns(migrationSql + '\n' + receiptTombstoneMigrationSql + '\n' + tenantIsolationMigrationSql, table)), sorted(sqlColumns), table + ' init/migration drift');
    } else if (table === 'brain_operation_registry') {
      assert.deepEqual(sorted(sqlTableColumns(operationMigrationSql + '\n' + tenantIsolationMigrationSql, table)), sorted(sqlColumns), table + ' init/migration drift');
    } else {
      assert.match(tenantIsolationMigrationSql, new RegExp('ALTER TABLE public\\.' + table + '[\\s\\S]*?ADD COLUMN IF NOT EXISTS org_id TEXT[\\s\\S]*?ADD COLUMN IF NOT EXISTS project_id TEXT'), table + ' tenant migration scope columns missing');
    }
  }
});


test('tenant isolation migration protects every persistent table with forced RLS', () => {
  for (const table of ['memory', 'memory_idempotency', 'brain_entries', 'brain_entry_idempotency', 'brain_operation_registry']) {
    assert.match(tenantIsolationMigrationSql, new RegExp('ALTER TABLE public\\.' + table + '[\\s\\S]*?ENABLE ROW LEVEL SECURITY'));
    assert.match(tenantIsolationMigrationSql, new RegExp('ALTER TABLE public\\.' + table + '[\\s\\S]*?FORCE ROW LEVEL SECURITY'));
    assert.match(tenantIsolationMigrationSql, new RegExp('CREATE POLICY tenant_scope_' + table + '[\\s\\S]*?USING[\\s\\S]*?WITH CHECK'));
  }
});
test('PostgreSQL RLS integration proves tenant visibility and write isolation for all five tables', () => {
  const tables = ['memory', 'memory_idempotency', 'brain_entries', 'brain_entry_idempotency', 'brain_operation_registry'];
  for (const table of tables) {
    assert.ok(legacySchemaSql.includes('CREATE TABLE public.' + table), table + ' legacy schema fixture missing');
    assert.ok(legacySchemaSql.includes('INSERT INTO public.' + table), table + ' legacy seed row missing');
    assert.ok(tenantRlsIntegrationSql.includes('INSERT INTO public.' + table), table + ' RLS fixture insert missing');
    assert.ok(tenantRlsIntegrationSql.includes('FROM public.' + table), table + ' RLS visibility assertion missing');
  }
  assert.ok(tenantRlsIntegrationSql.includes('SET LOCAL ROLE brain_app'));
  assert.ok(tenantRlsIntegrationSql.includes('cross-organization INSERT'));
  assert.ok(tenantRlsIntegrationSql.includes('cross-project INSERT'));
  assert.ok(tenantRlsIntegrationSql.includes('scope was missing'));
  assert.ok(tenantRlsIntegrationSql.includes('22222222-2222-4222-8222-222222222222'));
  assert.ok(verifyTenantSchemaSql.includes('qual, with_check'));
  assert.ok(verifyTenantSchemaSql.includes('brain_migrator must own every tenant table'));
  assert.ok(runtimeIntegrationTest.includes('withTenantTransaction'));
  assert.ok(!runtimeIntegrationTest.includes('TRUNCATE TABLE'));
});
test('idempotency and legacy storage boundaries remain explicit in the contract', () => {
  assert.match(runtime, /brain-entry-request-v1\\n/);
  assert.match(apiContract, /Idempotency-Key/);
  assert.match(apiContract, /409/);
  assert.match(dataContract, /indefinite retention/i);
  assert.ok(apiContract.includes("storageSize") && apiContract.includes("currently always null"));
  assert.equal(swagger.components.schemas.BrainStats.properties.storageSize.nullable, true);
  assert.match(dataContract, /separate from legacy .memory./i);
  assert.ok(initSql.includes("COMMENT ON TABLE public.brain_entry_idempotency IS") && initSql.includes("retained indefinitely"));
});


test('transport errors and rate limits are documented against runtime middleware', () => {
  assert.match(auth, /res\.status\(401\)\.json\(\{ error: 'Unauthorized' \}\)/);
  assert.match(runtime, /app\.use\(\['\/memory', '\/api\/brain'\], limiter\)/);
  assert.match(runtime, /RATE_LIMIT_WINDOW_MS', 60000/);
  assert.match(runtime, /RATE_LIMIT_MAX', 100/);
  assert.match(runtime, /message: \{ error: 'Too many requests, please try again later' \}/);
  assert.match(runtime, /express\.json\(\{ limit: '1mb' \}\)/);
  const contractLines = new Set(apiContract.split(/\r?\n/));
  assert.ok(
    contractLines.has('- Every protected Brain route returns `401 { "error": "Unauthorized" }` when the bearer token is missing or invalid.'),
    'API contract must document the exact protected-route 401 response on its own line',
  );
  assert.ok(
    contractLines.has('- All `/api/brain/*` routes are rate limited. Defaults are `RATE_LIMIT_WINDOW_MS=60000` and `RATE_LIMIT_MAX=100`; configured values are validated at startup. Exceeding the limit returns `429` with `{ "error": "Too many requests, please try again later" }`.'),
    'API contract must document the exact Brain route rate-limit response on its own line',
  );
  assert.ok(
    contractLines.has('- JSON request bodies larger than 1 MB are rejected by the Express JSON parser with HTTP `413`. The parser\'s default error body is not part of the Brain API response contract.'),
    'API contract must document the exact JSON body-size response on its own line',
  );
});

test('search documentation preserves LIKE wildcard and exact tag-filter semantics', () => {
  assert.match(runtime, /ILIKE '%' \|\| " \+ queryPlaceholder \+ " \|\| '%'/);
  assert.match(runtime, /tags && ' \+ sqlParam \+ params\.length \+ '::text\[\]'/);
  assert.match(runtime, /rawTags\.split\(','\)\.map\(\(tag\) => tag\.trim\(\)\)/);
  assert.match(apiContract, /inside .{0,2}q.{0,2} retain PostgreSQL LIKE wildcard semantics/);
  assert.match(apiContract, /case-sensitively using PostgreSQL array overlap/);
  assert.match(apiContract, /Multiple filter tags are OR-combined/);
});
test('stats contract preserves nullable lastUpdated for an empty BrainEntry store', () => {
  assert.match(runtime, /MAX\(created_at\) AS last_updated/);
  assert.match(runtime, /const lastUpdated = result\.summary\.rows\[0\]\.last_updated\s*\?\s*new Date\(result\.summary\.rows\[0\]\.last_updated\)\.toISOString\(\)\s*:\s*null;/);
  assert.match(apiContract, /`lastUpdated`: ISO-8601 string or `null` when empty/);
});


test('operation identity and terminalization endpoints are documented against runtime', () => {
  for (const route of [
    "app.get('/api/brain/identity'",
    "app.post('/api/brain/operations/resolve'",
    "app.post('/api/brain/operations/terminalize'"
  ]) assert.ok(runtime.includes(route), 'Missing runtime route: ' + route);
  assert.match(apiContract, /### GET \/api\/brain\/identity/);
  assert.match(apiContract, /### POST \/api\/brain\/operations\/resolve/);
  assert.match(apiContract, /### POST \/api\/brain\/operations\/terminalize/);
  assert.match(runtime, /SELECT state FROM brain_operation_registry WHERE org_id = \$1 AND project_id = \$2 AND operation_id = \$3 FOR UPDATE/);
  assert.match(runtime, /Operation already terminalized/);
  assert.match(dataContract, /### brain_operation_registry/);
  assert.match(runtime, /IDEMPOTENCY_RESULT_TOMBSTONED/);
  assert.match(apiContract, /IDEMPOTENCY_RESULT_TOMBSTONED/);
  assert.match(initSql, /tombstoned_at TIMESTAMP WITH TIME ZONE/);
  assert.match(receiptTombstoneMigrationSql, /ADD COLUMN IF NOT EXISTS tombstoned_at/);
  assert.ok(initSql.includes("CREATE TABLE IF NOT EXISTS public.brain_operation_registry"));
  assert.match(operationMigrationSql, /CREATE TABLE IF NOT EXISTS brain_operation_registry/);
});


test('OpenAPI documents service identity and operation terminalization routes', () => {
  for (const route of [
    '/api/brain/identity',
    '/api/brain/operations/resolve',
    '/api/brain/operations/terminalize'
  ]) assert.ok(swagger.paths[route], 'OpenAPI route missing: ' + route);
  assert.ok(swagger.components.schemas.OperationRequest);
  assert.ok(swagger.components.schemas.ServiceIdentity);
  assert.ok(swagger.components.schemas.OperationResolution);
  assert.ok(swagger.components.schemas.OperationTerminalization);
});
