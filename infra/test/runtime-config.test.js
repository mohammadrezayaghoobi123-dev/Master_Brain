'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const infraDir = path.resolve(__dirname, '..');
const invalidConfigurations = [
  { key: 'RATE_LIMIT_WINDOW_MS', value: '0' },
  { key: 'RATE_LIMIT_WINDOW_MS', value: 'not-a-number' },
  { key: 'RATE_LIMIT_WINDOW_MS', value: '86400001' },
  { key: 'RATE_LIMIT_MAX', value: '0' },
  { key: 'RATE_LIMIT_MAX', value: 'not-a-number' },
  { key: 'RATE_LIMIT_MAX', value: '1000001' },
  { key: 'DB_POOL_MAX', value: '0' },
  { key: 'DB_POOL_MAX', value: 'not-a-number' },
  { key: 'DB_POOL_MAX', value: '101' }
];

for (const { key, value } of invalidConfigurations) {
  test(`${key} rejects invalid value ${JSON.stringify(value)} at startup`, () => {
    const child = spawnSync(process.execPath, ['-e', "require('./src/index.js')"], {
      cwd: infraDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        API_TOKEN: 'runtime-config-test-token',
        DATABASE_URL: 'postgres://brain:unused@127.0.0.1:1/brain',
        BRAIN_API_ORG_ID: 'org-config-test',
        BRAIN_API_PROJECT_ID: 'project-config-test',
        [key]: value
      },
      timeout: 5000
    });

    assert.equal(child.error, undefined, child.error && child.error.message);
    assert.notEqual(child.status, 0, `${key}=${value} must fail closed instead of silently falling back`);
    assert.match(child.stderr, new RegExp(key));
  });
}
