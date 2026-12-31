const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const infraDir = path.resolve(__dirname, '..');

function runCorsProbe(env, requestCode) {
  const script = [
    "process.env.NODE_ENV = 'test';",
    "process.env.API_TOKEN = 'cors-test-token';",
    "process.env.DATABASE_URL = 'postgres://brain:unused@127.0.0.1:1/brain';",
    "process.env.BRAIN_API_ORG_ID = 'org-cors-test';",
    "process.env.BRAIN_API_PROJECT_ID = 'project-cors-test';",
    ...Object.entries(env).map(([key, value]) => 'process.env[' + JSON.stringify(key) + '] = ' + JSON.stringify(value) + ';'),
    "const { app, pool } = require('./src/index.js');",
    "const server = app.listen(0, '127.0.0.1', async () => {",
    "  try {",
    "    const base = 'http://127.0.0.1:' + server.address().port;",
    "    " + requestCode,
    "  } catch (error) {",
    "    console.error(error);",
    "    process.exitCode = 1;",
    "  } finally {",
    "    server.close(() => pool.end().catch((error) => { console.error(error); process.exitCode = 1; }));",
    "  }",
    "});"
  ].join(String.fromCharCode(10));

  return spawnSync(process.execPath, ['-e', script], {
    cwd: infraDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test' },
    timeout: 10000
  });
}

test('CORS is disabled by default instead of allowing every origin', () => {
  const child = runCorsProbe({}, [
    "const response = await fetch(base + '/health', { headers: { Origin: 'https://untrusted.example' } });",
    "console.log('CORS_ORIGIN_RESULT:' + response.headers.get('access-control-allow-origin'));"
  ].join(String.fromCharCode(10)));

  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /CORS_ORIGIN_RESULT:null/);
});

test('configured CORS allowlist is exact and advertises only implemented methods', () => {
  const child = runCorsProbe({ CORS_ORIGIN: 'https://app.example,https://admin.example' }, [
    "const response = await fetch(base + '/health', {",
    "  method: 'OPTIONS',",
    "  headers: {",
    "    Origin: 'https://app.example',",
    "    'Access-Control-Request-Method': 'DELETE',",
    "    'Access-Control-Request-Headers': 'authorization,content-type'",
    "  }",
    "});",
    "console.log('CORS_PREFLIGHT:' + JSON.stringify({",
    "  origin: response.headers.get('access-control-allow-origin'),",
    "  methods: response.headers.get('access-control-allow-methods')",
    "}));"
  ].join(String.fromCharCode(10)));

  assert.equal(child.status, 0, child.stderr);
  const marker = child.stdout.split('\n').find((line) => line.startsWith('CORS_PREFLIGHT:'));
  assert.ok(marker, child.stdout);
  const result = JSON.parse(marker.slice('CORS_PREFLIGHT:'.length));
  assert.equal(result.origin, 'https://app.example');
  assert.match(result.methods, /GET/);
  assert.match(result.methods, /POST/);
  assert.match(result.methods, /DELETE/);
  assert.doesNotMatch(result.methods, /PUT/);
});

test('configured CORS allowlist rejects unlisted origins', () => {
  const child = runCorsProbe({ CORS_ORIGIN: 'https://app.example' }, [
    "const response = await fetch(base + '/health', { headers: { Origin: 'https://untrusted.example' } });",
    "console.log('CORS_DENIED_RESULT:' + response.headers.get('access-control-allow-origin'));"
  ].join(String.fromCharCode(10)));

  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /CORS_DENIED_RESULT:null/);
});