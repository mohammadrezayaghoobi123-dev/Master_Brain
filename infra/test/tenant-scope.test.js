'use strict';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.API_TOKEN = 'tenant-scope-test-token';
process.env.BRAIN_API_ORG_ID = 'org-tenant-scope-test';
process.env.BRAIN_API_PROJECT_ID = 'project-tenant-scope-test';
process.env.DATABASE_URL = 'postgres://brain_app:unused@127.0.0.1:1/brain';

const { app, pool } = require('../src/index');

const originalConnect = pool.connect;
const originalQuery = pool.query;
let server;
let baseUrl;
let calls;
let released;
let failTenantQuery;

before(async () => {
  pool.connect = async () => ({
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [], rowCount: 0 };
      }
      if (String(sql).includes('set_config')) {
        return { rows: [{ org_scope: process.env.BRAIN_API_ORG_ID, project_scope: process.env.BRAIN_API_PROJECT_ID }], rowCount: 1 };
      }
      if (String(sql).includes('FROM brain_entries')) {
        if (failTenantQuery) throw new Error('simulated tenant query failure');
        return { rows: [], rowCount: 0 };
      }
      throw new Error('Unexpected SQL in tenant-scope test: ' + sql);
    },
    release() { released += 1; }
  });
  pool.query = async () => {
    throw new Error('Tenant-table query bypassed the transaction boundary');
  };

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  pool.connect = originalConnect;
  pool.query = originalQuery;
  await pool.end();
});

async function getRecent() {
  return fetch(baseUrl + '/api/brain/recent?limit=10', {
    headers: { Authorization: 'Bearer ' + process.env.API_TOKEN }
  });
}

test('BrainEntry recent reads use parameterized transaction-local tenant scope', async () => {
  calls = [];
  released = 0;
  failTenantQuery = false;

  const response = await getRecent();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);

  assert.equal(calls[0].sql, 'BEGIN');
  assert.match(calls[1].sql, /set_config\('app\.tenant_org_id', \$1, true\)/);
  assert.match(calls[1].sql, /set_config\('app\.tenant_project_id', \$2, true\)/);
  assert.deepEqual(calls[1].params, ['org-tenant-scope-test', 'project-tenant-scope-test']);

  const tenantQuery = calls.find((call) => call.sql.includes('FROM brain_entries'));
  assert.ok(tenantQuery, 'tenant SELECT must run through the acquired client');
  assert.match(tenantQuery.sql, /org_id\s*=\s*\$1/);
  assert.match(tenantQuery.sql, /project_id\s*=\s*\$2/);
  assert.deepEqual(tenantQuery.params, ['org-tenant-scope-test', 'project-tenant-scope-test', 10]);
  assert.equal(calls.at(-1).sql, 'COMMIT');
  assert.equal(released, 1);
});

test('tenant query failures roll back and release the connection', async () => {
  calls = [];
  released = 0;
  failTenantQuery = true;

  const response = await getRecent();
  assert.equal(response.status, 500);
  assert.equal(calls[0]?.sql, 'BEGIN');
  assert.equal(calls.at(-1)?.sql, 'ROLLBACK');
  assert.equal(released, 1);
});
