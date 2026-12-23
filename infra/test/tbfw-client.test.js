'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTbfwClient } = require('../src/tbfw-client');

const TOKEN = 'unit-test-tbfw-service-token-' + 'x'.repeat(32);
const VERIFIED = {
  outcome: 'CURRENT_HEAD_VERIFIED',
  currentHead: { sequence: 12 },
  receipt: null,
  mutationCount: 0,
  authorizationAllowed: false,
  failClosed: true
};

function tokenFile(t, token = TOKEN) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mbreg1-tbfw-client-'));
  const filename = path.join(directory, 'service-token');
  fs.writeFileSync(filename, token, { mode: 0o600 });
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return filename;
}

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  };
}

test('readHead sends the file-backed bearer token and preserves the verified adapter result', async (t) => {
  const file = tokenFile(t);
  let captured;
  const client = createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    allowLoopbackForTests: true,
    tokenFile: file,
    timeoutMs: 1500,
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return response(VERIFIED);
    }
  });

  const result = await client.readHead();
  assert.deepEqual(result, VERIFIED);
  assert.equal(captured.url, 'http://127.0.0.1:18087/v1/read-head');
  assert.equal(captured.options.method, 'POST');
  assert.equal(captured.options.headers.Authorization, 'Bearer ' + TOKEN);
  assert.equal(captured.options.headers['Content-Type'], 'application/json');
  assert.equal(captured.options.body, '{}');
  assert.ok(captured.options.signal);
  assert.equal(Object.hasOwn(result, 'serviceToken'), false);
});

test('advanceHeadRaw forwards the exact original bytes so duplicate JSON members reach the sidecar', async (t) => {
  const file = tokenFile(t);
  const raw = Buffer.from('{"requestId":"first","requestId":"second"}', 'utf8');
  let captured;
  const client = createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    allowLoopbackForTests: true,
    tokenFile: file,
    fetchImpl: async (_url, options) => {
      captured = options.body;
      return response({ error: 'INVALID_JSON', failClosed: true }, 400);
    }
  });

  const result = await client.advanceHeadRaw(raw);
  assert.equal(Buffer.from(captured).toString('utf8'), raw.toString('utf8'));
  assert.equal(result.outcome, 'TBFW_SERVICE_UNAVAILABLE');
  assert.equal(result.error, 'INVALID_JSON');
  assert.equal(result.mutationCount, null);
  assert.equal(result.authorizationAllowed, false);
  assert.equal(result.failClosed, true);
});

test('advanceHead serializes one request and returns the sidecar outcome unchanged', async (t) => {
  const file = tokenFile(t);
  const request = { requestId: 'request-001', requestDigest: 'a'.repeat(64) };
  const accepted = {
    outcome: 'ACCEPTED',
    currentHead: { sequence: 13 },
    receipt: { status: 'WITNESSED' },
    mutationCount: 1,
    authorizationAllowed: false,
    failClosed: true
  };
  let captured;
  const client = createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    allowLoopbackForTests: true,
    tokenFile: file,
    fetchImpl: async (_url, options) => {
      captured = options.body;
      return response(accepted);
    }
  });

  assert.deepEqual(await client.advanceHead(request), accepted);
  assert.deepEqual(JSON.parse(captured), request);
});

test('503 not-ready responses map to an explicit fail-closed unavailable result', async (t) => {
  const file = tokenFile(t);
  const client = createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    allowLoopbackForTests: true,
    tokenFile: file,
    fetchImpl: async () => response({ error: 'TBFW_RUNTIME_NOT_READY', failClosed: true }, 503)
  });

  const result = await client.advanceHead({ requestId: 'ambiguous-write' });
  assert.equal(result.outcome, 'TBFW_SERVICE_UNAVAILABLE');
  assert.equal(result.error, 'TBFW_RUNTIME_NOT_READY');
  assert.equal(result.mutationCount, null);
  assert.equal(result.failClosed, true);
});

test('network failure is fail-closed and never triggers an automatic retry', async (t) => {
  const file = tokenFile(t);
  let calls = 0;
  const client = createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    allowLoopbackForTests: true,
    tokenFile: file,
    fetchImpl: async () => {
      calls += 1;
      throw new Error('simulated connection loss');
    }
  });

  const result = await client.advanceHead({ requestId: 'ambiguous-write' });
  assert.equal(calls, 1);
  assert.equal(result.outcome, 'TBFW_SERVICE_UNAVAILABLE');
  assert.equal(result.error, 'NETWORK_ERROR');
  assert.equal(result.mutationCount, null);
  assert.equal(result.failClosed, true);
});

test('timeout is classified separately and never retries an ambiguous write', async (t) => {
  const file = tokenFile(t);
  let calls = 0;
  const client = createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    allowLoopbackForTests: true,
    tokenFile: file,
    fetchImpl: async () => {
      calls += 1;
      throw new DOMException('simulated timeout', 'TimeoutError');
    }
  });

  const result = await client.advanceHead({ requestId: 'timeout-write' });
  assert.equal(calls, 1);
  assert.equal(result.outcome, 'TBFW_SERVICE_UNAVAILABLE');
  assert.equal(result.error, 'TIMEOUT');
  assert.equal(result.mutationCount, null);
});

test('malformed success response fails closed rather than inventing acceptance', async (t) => {
  const file = tokenFile(t);
  const client = createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    allowLoopbackForTests: true,
    tokenFile: file,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ outcome: 'ACCEPTED' }) })
  });

  const result = await client.readHead();
  assert.equal(result.outcome, 'TBFW_SERVICE_UNAVAILABLE');
  assert.equal(result.error, 'INVALID_SERVICE_RESPONSE');
  assert.equal(result.authorizationAllowed, false);
  assert.equal(result.failClosed, true);
});

test('missing or malformed secret files fail closed without contacting the sidecar', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mbreg1-tbfw-client-invalid-'));
  const shortFile = path.join(directory, 'short-token');
  fs.writeFileSync(shortFile, 'short');
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  let calls = 0;
  const client = createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    allowLoopbackForTests: true,
    tokenFile: shortFile,
    fetchImpl: async () => {
      calls += 1;
      return response(VERIFIED);
    }
  });

  const result = await client.readHead();
  assert.equal(calls, 0);
  assert.equal(result.outcome, 'TBFW_SERVICE_UNAVAILABLE');
  assert.equal(result.error, 'SERVICE_TOKEN_UNAVAILABLE');
  assert.equal(result.failClosed, true);
});

test('loopback URLs are rejected unless explicitly enabled by a test harness', () => {
  assert.throws(() => createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    tokenFile: '/tmp/test-token'
  }), /private TBFW service URL/);
  assert.throws(() => createTbfwClient({
    baseUrl: 'http://localhost:18087',
    tokenFile: '/tmp/test-token'
  }), /private TBFW service URL/);
  assert.doesNotThrow(() => createTbfwClient({
    baseUrl: 'http://127.0.0.1:18087',
    allowLoopbackForTests: true,
    tokenFile: '/tmp/test-token'
  }));
});

test('production URL is pinned to the private Compose service and rejects external destinations', () => {
  assert.throws(() => createTbfwClient({
    baseUrl: 'https://attacker.example',
    tokenFile: '/run/secrets/tbfw_service_token'
  }), /private TBFW service URL/);
  assert.throws(() => createTbfwClient({
    baseUrl: 'http://user:password@tbfw-service:8787',
    tokenFile: '/run/secrets/tbfw_service_token'
  }), /private TBFW service URL/);
  assert.throws(() => createTbfwClient({
    baseUrl: 'http://tbfw-service:9999',
    tokenFile: '/run/secrets/tbfw_service_token'
  }), /private TBFW service URL/);
});

