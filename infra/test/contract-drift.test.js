const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..', '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

const runtime = read('infra/src/index.js');
const initSql = read('infra/init.sql');
const migrationSql = read('infra/migrations/002_brain_entries_contract.sql');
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
  const escapedName = tableName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = sql.match(new RegExp('CREATE TABLE IF NOT EXISTS ' + escapedName + ' \\(([\\s\\S]*?)\\n\\);'));
  assert.ok(match, 'SQL table declaration not found: ' + tableName);
  return [...match[1].matchAll(/^    ([a-z_]+)\\s+(?:UUID|VARCHAR|TEXT|JSONB|TIMESTAMP|CHAR)\\b/gm)]
    .map((item) => item[1]);
}

function documentedTableColumns(markdown, heading) {
  const start = markdown.indexOf('### ' + heading);
  assert.notEqual(start, -1, 'Data contract section not found: ' + heading);
  const next = markdown.indexOf('\\n### ', start + 1);
  const section = markdown.slice(start, next === -1 ? undefined : next);
  return [...section.matchAll(/^\\|\\s*`([a-z_]+)`\\s*\\|/gm)].map((item) => item[1]);
}

test('API contract endpoint inventory matches implemented Brain routes', () => {
  const runtimeRoutes = [...runtime.matchAll(/app\\.(get|post|delete)\\(['"]([^'"]+)['"]/g)]
    .map((item) => item[1].toUpperCase() + ' ' + item[2])
    .filter((route) => route.includes('/api/brain/'));
  const documentedRoutes = [...apiContract.matchAll(/^### (GET|POST|DELETE) (\\/api\\/brain\\/[^\\s]+)$/gm)]
    .map((item) => item[1] + ' ' + item[2]);

  assert.deepEqual(sorted(documentedRoutes), sorted(runtimeRoutes));
});

test('API contract enum values match runtime validation sets', () => {
  const typeField = apiContract.match(/"type": "([^"]+)"/);
  const toolField = apiContract.match(/"tool": "([^"]+)"/);
  assert.ok(typeField, 'API contract BrainEntry type enum is missing');
  assert.ok(toolField, 'API contract source tool enum is missing');

  assert.deepEqual(sorted(typeField[1].split('|')), sorted(runtimeSet('BRAIN_ENTRY_TYPES')));
  assert.deepEqual(sorted(toolField[1].split('|')), sorted(runtimeSet('BRAIN_SOURCE_TOOLS')));
});

test('semantic search remains explicitly unavailable and never silently succeeds', () => {
  assert.match(runtime, /if \\(mode === 'semantic'\\) return res\\.status\\(501\\)\\.json\\(\\{ error: 'SEMANTIC_SEARCH_UNAVAILABLE' \\}\\);/);
  assert.match(apiContract, /501[\\s\\S]*SEMANTIC_SEARCH_UNAVAILABLE|SEMANTIC_SEARCH_UNAVAILABLE[\\s\\S]*501/);
  assert.match(apiContract, /MUST NOT retry or substitute/);
});

test('BrainEntry and idempotency SQL columns match the documented data model', () => {
  for (const table of ['brain_entries', 'brain_entry_idempotency']) {
    const sqlColumns = sqlTableColumns(initSql, table);
    const migrationColumns = sqlTableColumns(migrationSql, table);
    const documentedColumns = documentedTableColumns(dataContract, table === 'brain_entries' ? 'BrainEntry' : table);

    assert.deepEqual(sorted(migrationColumns), sorted(sqlColumns), table + ' init/migration drift');
    assert.deepEqual(sorted(documentedColumns), sorted(sqlColumns), table + ' documentation/schema drift');
  }
});

test('idempotency and legacy storage boundaries remain explicit in the contract', () => {
  assert.match(runtime, /brain-entry-request-v1\\\\n/);
  assert.match(apiContract, /Idempotency-Key/);
  assert.match(apiContract, /409/);
  assert.match(dataContract, /retention is indefinite/i);
  assert.match(dataContract, /separate from legacy `memory`/i);
  assert.match(initSql, /COMMENT ON TABLE brain_entry_idempotency IS[\\s\\S]*retained indefinitely/);
});
