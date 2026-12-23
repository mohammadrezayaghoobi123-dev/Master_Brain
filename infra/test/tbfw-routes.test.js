'use strict';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const API_TOKEN = 'master-brain-tbfw-route-test-api-token';
const SERVICE_TOKEN = 'master-brain-tbfw-route-test-service-token-' + 'x'.repeat(32);
const VERIFIED = {
  outcome: 'CURRENT_HEAD_VERIFIED',
  currentHead: { sequence: 12 },
  receipt: null,
  mutationCount: 0,
  authorizationAllowed: false,
  failClosed: true
};
const ACCEPTED = {
  outcome: 'ACCEPTED',
  currentHead: { sequence: 13 },
  receipt: { status: 'WITNESSED' },
  mutationCount: 1,
  authorizationAllowed: false,
  failClosed: true
};

let api;
let pool;
let apiServer;
let sidecarServer;
let baseUrl;
let tokenDirectory;
let requests = [];

function sendJson(response, status, value) {
  const raw = Buffer.from(JSON.stringify(value), 'utf8');
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': String(raw.length),
    'Cache-Control': 'no-store'
  });
  response.end(raw);
}

before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.API_TOKEN = API_TOKEN;
  process.env.DATABASE_URL = 'postgres://brain:unused@127.0.0.1:5432/brain_test';
  process.env.RATE_LIMIT_MAX = '1000';
  process.env.TBFW_SERVICE_TIMEOUT_MS = '1500';

  tokenDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'master-brain-tbfw-routes-'));
  const tokenPath = path.join(tokenDirectory, 'service-token');
  fs.writeFileSync(tokenPath, SERVICE_TOKEN, { mode: 0o600 });

  sidecarServer = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      requests.push({
        path: request.url,
        authorization: request.headers.authorization,
        raw
      });

      if (request.url === '/v1/read-head') {
        sendJson(response, 200, VERIFIED);
        return;
      }

      if (request.url === '/v1/advance-head') {
        const requestIdMembers = raw.match(/"requestId"\s*:/g) || [];
        if (requestIdMembers.length > 1) {
          sendJson(response, 400, { error: 'INVALID_JSON', failClosed: true });
          return;
        }
        if (raw.includes('forceUnavailable')) {
          sendJson(response, 503, { error: 'TBFW_RUNTIME_NOT_READY', failClosed: true });
          return;
        }
        sendJson(response, 200, ACCEPTED);
        return;
      }

      sendJson(response, 404, { error: 'NOT_FOUND' });
    });
  });
  await new Promise((resolve, reject) => {
    sidecarServer.once('listening', resolve);
    sidecarServer.once('error', reject);
    sidecarServer.listen(0, '127.0.0.1');
  });

  process.env.TBFW_SERVICE_URL = 'http://127.0.0.1:' + sidecarServer.address().port;
  process.env.TBFW_SERVICE_SECRET_PATH = tokenPath;
  ({ app: api, pool } = require('../src/index'));

  apiServer = api.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    apiServer.once('listening', resolve);
    apiServer.once('error', reject);
  });
  baseUrl = 'http://127.0.0.1:' + apiServer.address().port;
});

after(async () => {
  if (apiServer) await new Promise((resolve) => apiServer.close(resolve));
  if (sidecarServer) await new Promise((resolve) => sidecarServer.close(resolve));
  if (pool) await pool.end();
  if (tokenDirectory) fs.rmSync(tokenDirectory, { recursive: true, force: true });
});

async function post(pathname, body, token = API_TOKEN) {
  const response = await fetch(baseUrl + pathname, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      'Content-Type': 'application/json'
    },
    body
  });
  return { status: response.status, body: await response.json() };
}

test('TBFW read-head route requires the existing Master Brain API bearer token', async () => {
  requests = [];
  const result = await post('/api/tbfw/read-head', '{}', null);
  assert.equal(result.status, 401);
  assert.equal(requests.length, 0);
});

test('authenticated read-head route forwards to the private sidecar and preserves its result', async () => {
  requests = [];
  const result = await post('/api/tbfw/read-head', '{}');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, VERIFIED);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, '/v1/read-head');
  assert.equal(requests[0].authorization, 'Bearer ' + SERVICE_TOKEN);
  assert.equal(requests[0].raw, '{}');
});

test('advance-head forwards original raw JSON so duplicate members are rejected by the sidecar', async () => {
  requests = [];
  const raw = '{"partition":{},"requestId":"first","requestId":"second","requestDigest":"' + 'a'.repeat(64) + '"}';
  const result = await post('/api/tbfw/advance-head', raw);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, '/v1/advance-head');
  assert.equal(requests[0].raw, raw);
  assert.equal(result.status, 503);
  assert.equal(result.body.outcome, 'TBFW_SERVICE_UNAVAILABLE');
  assert.equal(result.body.error, 'INVALID_JSON');
  assert.equal(result.body.mutationCount, null);
  assert.equal(result.body.failClosed, true);
});

test('authenticated advance-head returns the sidecar adapter outcome unchanged', async () => {
  requests = [];
  const raw = '{"partition":{},"requestId":"request-001","requestDigest":"' + 'b'.repeat(64) + '"}';
  const result = await post('/api/tbfw/advance-head', raw);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, ACCEPTED);
  assert.equal(requests[0].raw, raw);
});

test('sidecar not-ready response is surfaced as fail-closed unavailability', async () => {
  requests = [];
  const result = await post('/api/tbfw/advance-head', '{"forceUnavailable":true}');
  assert.equal(result.status, 503);
  assert.equal(result.body.outcome, 'TBFW_SERVICE_UNAVAILABLE');
  assert.equal(result.body.error, 'TBFW_RUNTIME_NOT_READY');
  assert.equal(result.body.mutationCount, null);
  assert.equal(result.body.authorizationAllowed, false);
  assert.equal(result.body.failClosed, true);
});

test('read-head rejects caller-supplied partition or trust-anchor fields', async () => {
  requests = [];
  const result = await post('/api/tbfw/read-head', '{"partition":{"registryId":"attacker"}}');
  assert.equal(result.status, 400);
  assert.equal(requests.length, 0);
});

