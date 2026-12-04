'use strict';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const infraDir = path.resolve(__dirname, '..');
const testToken = 'runtime-hardening-test-token-2026';

process.env.NODE_ENV = 'test';
process.env.API_TOKEN = testToken;
process.env.DATABASE_URL = 'postgres://brain:unused@health-leak-marker.invalid:5432/brain';

const { app, pool } = require('../src/index');
const { createAuthMiddleware } = require('../src/auth');
const { createRateLimitHandler } = require('../src/index');

let server;
let baseUrl;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await pool.end();
});

test('startup fails closed when API_TOKEN is missing or empty', () => {
  const child = spawnSync(
    process.execPath,
    ['-e', "require('./src/index.js')"],
    {
      cwd: infraDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        API_TOKEN: '',
        DATABASE_URL: 'postgres://brain:unused@127.0.0.1:1/brain'
      }
    }
  );

  assert.notEqual(child.status, 0, 'runtime must refuse to start without API_TOKEN');
  assert.match(child.stderr, /API_TOKEN/, 'startup error must identify the missing configuration key');
});

test('startup rejects invalid DB_QUERY_TIMEOUT_MS configuration', () => {
  const child = spawnSync(
    process.execPath,
    ['-e', "require('./src/index.js')"],
    {
      cwd: infraDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        API_TOKEN: testToken,
        DB_QUERY_TIMEOUT_MS: '0',
        DATABASE_URL: 'postgres://brain:unused@127.0.0.1:1/brain'
      }
    }
  );
  assert.notEqual(child.status, 0, 'runtime must reject a zero query timeout');
  assert.match(child.stderr, /DB_QUERY_TIMEOUT_MS/);
});
test('memory endpoints reject missing, non-Bearer, and invalid credentials before database access', async () => {
  const cases = [
    { name: 'missing authorization', headers: {} },
    { name: 'non-Bearer authorization', headers: { Authorization: 'Basic dXNlcjpwYXNz' } },
    { name: 'wrong Bearer token', headers: { Authorization: 'Bearer wrong-token' } },
    { name: 'malformed Bearer value', headers: { Authorization: 'Bearer token extra' } }
  ];

  for (const item of cases) {
    for (const endpoint of ['/memory/recent', '/api/brain/recent']) {
      const response = await fetch(baseUrl + endpoint, { headers: item.headers });
      assert.equal(response.status, 401, item.name + ' ' + endpoint);
      assert.deepEqual(await response.json(), { error: 'Unauthorized' }, item.name + ' ' + endpoint);
    }
  }
});

test('health endpoint does not disclose raw database connection errors', async () => {
  const response = await fetch(baseUrl + '/health');
  assert.equal(response.status, 500);
  const body = await response.text();
  assert.equal(body.includes('health-leak-marker.invalid'), false);
  assert.equal(body.includes('unused'), false);
  assert.equal(body.includes('Database unavailable'), true);
});

test('request logs redact the Authorization header', () => {
  const secret = 'runtime-log-redaction-secret-2026';
  const script = [
    "process.env.NODE_ENV = 'test';",
    'process.env.API_TOKEN = ' + JSON.stringify(secret) + ';',
    "process.env.DATABASE_URL = 'postgres://brain:unused@127.0.0.1:1/brain';",
    "const { logger, pool } = require('./src/index.js');",
    "logger.info({ req: { headers: { authorization: 'Bearer ' + process.env.API_TOKEN } } }, 'redaction assertion');",
    'pool.end().then(() => {});'
  ].join('\n');

  const child = spawnSync(process.execPath, ['-e', script], {
    cwd: infraDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test' }
  });

  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout.includes(secret), false, 'Authorization token must not be written to stdout logs');
  assert.equal(child.stderr.includes(secret), false, 'Authorization token must not be written to stderr logs');
  assert.match(child.stdout, /\[REDACTED\]/);
});


test('append request without a JSON body returns a validation error', async () => {
  const response = await fetch(baseUrl + '/memory/append', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + testToken }
  });

  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error, 'type must be a string');
});

test('malformed JSON request returns a client error without exposing parser internals', async () => {
  const response = await fetch(baseUrl + '/memory/append', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + testToken,
      'Content-Type': 'application/json'
    },
    body: '{"type":'
  });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Invalid JSON body' });
});
test('oversized JSON body returns 413 with a bounded public error response', async () => {
  const oversizedBody = JSON.stringify({ content: 'x'.repeat(1024 * 1024) });
  const response = await fetch(baseUrl + '/memory/append', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + testToken,
      'Content-Type': 'application/json'
    },
    body: oversizedBody
  });

  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: 'Request body too large' });
});

test('request logs omit query string values while retaining the path', () => {
  const marker = 'runtime-query-leak-marker-2026';
  const script = [
    "process.env.NODE_ENV = 'test';",
    "process.env.API_TOKEN = 'runtime-query-test-token';",
    "process.env.DATABASE_URL = 'postgres://brain:unused@127.0.0.1:1/brain';",
    "const { app, pool } = require('./src/index.js');",
    "const server = app.listen(0, '127.0.0.1', async () => {",
    "  try {",
    "    await fetch('http://127.0.0.1:' + server.address().port + '/memory/recent?q=' + encodeURIComponent(" + JSON.stringify(marker) + "));",
    "  } catch (error) {",
    "    console.error(error);",
    "    process.exitCode = 1;",
    "  } finally {",
    "    server.close(() => pool.end().catch((error) => { console.error(error); process.exitCode = 1; }));",
    "  }",
    "});"
  ].join('\n');

  const child = spawnSync(process.execPath, ['-e', script], {
    cwd: infraDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test' },
    timeout: 10000
  });

  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout.includes(marker), false, 'query string values must not appear in request logs');
  assert.equal(child.stderr.includes(marker), false, 'query string values must not appear in error logs');
  assert.equal(child.stdout.includes('/memory/recent'), true, 'request path should remain available in logs');
  assert.equal(child.stdout.includes('"remoteAddress"'), false, 'socket peer IP must not be serialized in request logs');
  assert.equal(child.stdout.includes('"remotePort"'), false, 'socket peer port must not be serialized in request logs');
});

test('rate limiting applies to both legacy and canonical Brain API routes', () => {
  for (const route of ['/memory/recent', '/api/brain/recent']) {
    const script = [
      "process.env.NODE_ENV = 'test';",
      "process.env.API_TOKEN = 'rate-limit-test-token';",
      "process.env.DATABASE_URL = 'postgres://brain:unused@127.0.0.1:1/brain';",
      "process.env.RATE_LIMIT_MAX = '1';",
      "process.env.RATE_LIMIT_WINDOW_MS = '60000';",
      "const { app, pool } = require('./src/index.js');",
      "const server = app.listen(0, '127.0.0.1', async () => {",
      "  try {",
      "    const url = 'http://127.0.0.1:' + server.address().port + " + JSON.stringify(route) + ";",
      "    const first = await fetch(url);",
      "    const second = await fetch(url);",
      "    console.log('RATE_LIMIT_RESULTS:' + first.status + ',' + second.status);",
      "  } catch (error) {",
      "    console.error(error);",
      "    process.exitCode = 1;",
      "  } finally {",
      "    server.close(() => pool.end().catch((error) => { console.error(error); process.exitCode = 1; }));",
      "  }",
      "});"
    ].join(String.fromCharCode(10));

    const child = spawnSync(process.execPath, ['-e', script], {
      cwd: infraDir,
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'test' },
      timeout: 10000
    });

    assert.equal(child.status, 0, child.stderr);
    assert.match(child.stdout, /RATE_LIMIT_RESULTS:401,429/, route + ' must be rate limited before authentication');
  }
});



test('authentication failures emit timestamped audit metadata without credentials or forwarded-IP spoofing', () => {
  const events = [];
  const logger = { warn: (fields, message) => events.push({ fields, message }) };
  const middleware = createAuthMiddleware('expected-secret-token', logger);
  const req = {
    headers: {
      authorization: 'Bearer attacker-controlled-secret',
      'x-forwarded-for': '203.0.113.99'
    },
    socket: { remoteAddress: '192.0.2.10' },
    method: 'GET',
    path: '/memory/recent'
  };
  const response = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  let nextCalled = false;

  middleware(req, response, () => { nextCalled = true; });

  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.body, { error: 'Unauthorized' });
  assert.equal(nextCalled, false);
  assert.equal(events.length, 1);
  assert.equal(events[0].fields.event, 'security.auth_failure');
  assert.equal(events[0].fields.reason, 'invalid_bearer_token');
  assert.equal(Object.hasOwn(events[0].fields, 'remoteAddress'), false);
  assert.equal(events[0].fields.method, 'GET');
  assert.equal(events[0].fields.path, '/memory/recent');
  assert.match(events[0].fields.occurredAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(JSON.stringify(events[0]).includes('attacker-controlled-secret'), false);
  assert.equal(JSON.stringify(events[0]).includes('203.0.113.99'), false);
  assert.equal(JSON.stringify(events[0]).includes('192.0.2.10'), false);
});

test('missing and malformed Bearer credentials emit bounded auth-failure reasons without logging input', () => {
  for (const authorization of [undefined, 'Basic attacker-controlled-secret', 'Bearer token with spaces']) {
    const events = [];
    const logger = { warn: (fields, message) => events.push({ fields, message }) };
    const middleware = createAuthMiddleware('expected-secret-token', logger);
    const req = {
      headers: {
        ...(authorization === undefined ? {} : { authorization }),
        'x-forwarded-for': '203.0.113.99'
      },
      socket: { remoteAddress: '192.0.2.10' },
      method: 'POST',
      path: '/api/brain/entries'
    };
    const response = {
      statusCode: null,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    let nextCalled = false;

    middleware(req, response, () => { nextCalled = true; });

    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.body, { error: 'Unauthorized' });
    assert.equal(nextCalled, false);
    assert.equal(events.length, 1);
    assert.equal(events[0].fields.event, 'security.auth_failure');
    assert.equal(events[0].fields.reason, 'missing_or_malformed_authorization');
    assert.equal(events[0].fields.method, 'POST');
    assert.equal(events[0].fields.path, '/api/brain/entries');
    assert.match(events[0].fields.occurredAt, /^\\d{4}-\\d{2}-\\d{2}T/);
    const serialized = JSON.stringify(events[0]);
    assert.equal(serialized.includes('attacker-controlled-secret'), false);
    assert.equal(serialized.includes('203.0.113.99'), false);
    assert.equal(serialized.includes('192.0.2.10'), false);
  }
});

test('rate-limit handler emits timestamped audit metadata and preserves the 429 contract', () => {
  const events = [];
  const logger = { warn: (fields, message) => events.push({ fields, message }) };
  assert.equal(typeof createRateLimitHandler, 'function', 'runtime must expose the configured rate-limit audit handler');
  const handler = createRateLimitHandler(logger);
  const req = {
    headers: { 'x-forwarded-for': '203.0.113.99' },
    socket: { remoteAddress: '192.0.2.11' },
    method: 'POST',
    path: '/api/brain/entries'
  };
  const response = {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };

  handler(req, response);

  assert.equal(response.statusCode, 429);
  assert.deepEqual(response.body, { error: 'Too many requests, please try again later' });
  assert.equal(events.length, 1);
  assert.equal(events[0].fields.event, 'security.rate_limit_exceeded');
  assert.equal(Object.hasOwn(events[0].fields, 'remoteAddress'), false);
  assert.equal(events[0].fields.method, 'POST');
  assert.equal(events[0].fields.path, '/api/brain/entries');
  assert.match(events[0].fields.occurredAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(JSON.stringify(events[0]).includes('203.0.113.99'), false);
  assert.equal(JSON.stringify(events[0]).includes('192.0.2.11'), false);
});
