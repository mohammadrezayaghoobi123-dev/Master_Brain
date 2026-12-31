const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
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

const infraDir = path.resolve(__dirname, '..');

function spawnShutdownRuntime({ delayMs = 0, hang = false, timeoutMs = 2000 } = {}) {
  const script = [
    "const { pool, startServer } = require('./src/index');",
    "pool.query = async () => {",
    "  process.stdout.write('REQUEST_STARTED\\n');",
    "  if (process.env.SHUTDOWN_TEST_HANG === '1') return new Promise(() => {});",
    "  await new Promise((resolve) => setTimeout(resolve, Number(process.env.SHUTDOWN_TEST_DELAY_MS) || 0));",
    "  return { rows: [{ '?column?': 1 }] };",
    "};",
    "const server = startServer(0);",
    "server.once('listening', () => process.stdout.write('READY:' + server.address().port + '\\n'));"
  ].join('\n');

  const child = spawn(process.execPath, ['-e', script], {
    cwd: infraDir,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      API_TOKEN: 'shutdown-process-test-token',
      DATABASE_URL: 'postgres://brain:unused@127.0.0.1:1/brain',
      BRAIN_API_ORG_ID: 'org-shutdown-test',
      BRAIN_API_PROJECT_ID: 'project-shutdown-test',
      SHUTDOWN_TIMEOUT_MS: String(timeoutMs),
      SHUTDOWN_TEST_DELAY_MS: String(delayMs),
      SHUTDOWN_TEST_HANG: hang ? '1' : '0'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  const waiters = new Map();
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
    for (const [marker, waiter] of waiters) {
      if (stdout.includes(marker)) {
        clearTimeout(waiter.timer);
        waiters.delete(marker);
        waiter.resolve(stdout);
      }
    }
  });
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  const waitFor = (marker, timeout = 5000) => {
    if (stdout.includes(marker)) return Promise.resolve(stdout);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(marker);
        reject(new Error(`Timed out waiting for ${marker}; stderr: ${stderr}`));
      }, timeout);
      waiters.set(marker, { resolve, reject, timer });
      child.once('exit', (code, signal) => {
        const waiter = waiters.get(marker);
        if (!waiter) return;
        clearTimeout(waiter.timer);
        waiters.delete(marker);
        reject(new Error(`Child exited before ${marker} (code=${code}, signal=${signal}); stderr: ${stderr}`));
      });
    });
  };

  return { child, waitFor, get stdout() { return stdout; }, get stderr() { return stderr; } };
}

function requestHealth(port) {
  return new Promise((resolve) => {
    const request = http.get(`http://127.0.0.1:${port}/health`, { agent: false }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body }));
      response.on('aborted', () => resolve({ aborted: true, status: response.statusCode, body }));
      response.on('error', (error) => resolve({ error }));
    });
    request.on('error', (error) => resolve({ error }));
  });
}

function waitForChildExit(child, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child.exitCode, signal: child.signalCode });
      return;
    }
    const timer = setTimeout(() => {
      reject(new Error('Child did not exit within ' + timeoutMs + 'ms'));
    }, timeoutMs);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

test('SIGTERM drains an active Runtime HTTP request and exits zero', { skip: process.platform === 'win32' }, async () => {
  const runtime = spawnShutdownRuntime({ delayMs: 250, timeoutMs: 2000 });
  try {
    await runtime.waitFor('READY:');
    const port = Number(runtime.stdout.match(/READY:(\d+)/)?.[1]);
    assert.ok(Number.isInteger(port) && port > 0, runtime.stdout);

    const responsePromise = requestHealth(port);
    await runtime.waitFor('REQUEST_STARTED');
    runtime.child.kill('SIGTERM');

    const response = await responsePromise;
    const exit = await waitForChildExit(runtime.child);
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(response.body).status, 'ok');
    assert.deepEqual(exit, { code: 0, signal: null });
  } finally {
    if (runtime.child.exitCode === null && runtime.child.signalCode === null) {
      runtime.child.kill('SIGKILL');
    }
  }
});

test('SIGTERM shutdown timeout force-closes the HTTP request and exits non-zero', { skip: process.platform === 'win32' }, async () => {
  const runtime = spawnShutdownRuntime({ hang: true, timeoutMs: 100 });
  try {
    await runtime.waitFor('READY:');
    const port = Number(runtime.stdout.match(/READY:(\d+)/)?.[1]);
    assert.ok(Number.isInteger(port) && port > 0, runtime.stdout);

    const responsePromise = requestHealth(port);
    await runtime.waitFor('REQUEST_STARTED');
    runtime.child.kill('SIGTERM');

    const exit = await waitForChildExit(runtime.child, 3000);
    const response = await responsePromise;
    assert.equal(exit.code, 1);
    assert.equal(exit.signal, null);
    assert.ok(response.error || response.aborted, JSON.stringify(response));
  } finally {
    if (runtime.child.exitCode === null && runtime.child.signalCode === null) {
      runtime.child.kill('SIGKILL');
    }
  }
});
