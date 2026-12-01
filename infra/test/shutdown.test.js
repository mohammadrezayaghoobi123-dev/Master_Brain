const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createShutdown } = require('../src/shutdown');

test('shutdown drains active HTTP requests before ending the database pool', async () => {
  let responseFinished = false;
  const server = http.createServer((req, res) => {
    res.on('finish', () => { responseFinished = true; });
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('drained');
    }, 150);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  let poolEndCalls = 0;
  const shutdown = createShutdown({
    getServer: () => server,
    pool: {
      async end() {
        assert.equal(responseFinished, true, 'in-flight HTTP response must finish before the database pool closes');
        poolEndCalls += 1;
      }
    },
    logger: { info() {}, error() {} },
    timeoutMs: 2000,
    onTimeout() {
      throw new Error('shutdown timed out');
    }
  });

  const responsePromise = new Promise((resolve, reject) => {
    const request = http.get('http://127.0.0.1:' + server.address().port + '/slow', { agent: false }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body }));
    });
    request.on('error', reject);
  });

  await new Promise((resolve) => setTimeout(resolve, 25));
  const shutdownPromise = shutdown();
  const response = await responsePromise;
  await shutdownPromise;

  assert.equal(response.status, 200);
  assert.equal(response.body, 'drained');
  assert.equal(poolEndCalls, 1);
  assert.equal(server.listening, false);
});

test('shutdown is idempotent and ends the pool only once', async () => {
  let poolEndCalls = 0;
  const shutdown = createShutdown({
    getServer: () => null,
    pool: { async end() { poolEndCalls += 1; } },
    logger: { info() {}, error() {} },
    timeoutMs: 2000,
    onTimeout() {}
  });

  await Promise.all([shutdown(), shutdown(), shutdown()]);
  assert.equal(poolEndCalls, 1);
});