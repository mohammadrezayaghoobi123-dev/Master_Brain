'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

test('SIGTERM drains an active Runtime request before closing the PostgreSQL pool', {
  skip: process.env.RUN_PROCESS_SHUTDOWN_TESTS !== '1' || process.platform === 'win32'
}, async () => {
  const infraDir = path.resolve(__dirname, '..');
  const script = [
    "process.env.NODE_ENV = 'test';",
    "process.env.API_TOKEN = 'process-shutdown-test-token';",
    "process.env.ENABLE_TEST_SHUTDOWN_ROUTE = '1';",
    "process.env.DATABASE_URL = 'postgres://brain:unused@127.0.0.1:1/brain';",
    "const http = require('node:http');",
    "const { pool, startServer } = require('./src/index.js');",

    "const originalEnd = pool.end.bind(pool);",
    "pool.end = async () => { console.log('POOL_END'); return originalEnd(); };",
    "const server = startServer(0);",
    "server.once('listening', () => {",
    "  const request = http.get('http://127.0.0.1:' + server.address().port + '/__test/shutdown-drain', (response) => {",
    "    response.resume();",
    "    response.on('end', () => console.log('RESPONSE_FINISHED'));",
    "  });",
    "  request.on('error', (error) => { console.error(error); process.exitCode = 1; });",
    "});"
  ].join(String.fromCharCode(10));

  const child = spawn(process.execPath, ['-e', script], {
    cwd: infraDir,
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Runtime child did not finish graceful shutdown within 10 seconds\n' + stderr));
    }, 10000);

    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });

  assert.equal(result.code, 0, 'Runtime child failed: ' + JSON.stringify(result) + '\n' + stderr);
  const responseFinishedAt = stdout.indexOf('RESPONSE_FINISHED');
  const poolEndedAt = stdout.indexOf('POOL_END');
  assert.ok(responseFinishedAt >= 0, stdout + stderr);
  assert.ok(poolEndedAt > responseFinishedAt, 'database pool must close after the active response drains\n' + stdout + stderr);
});