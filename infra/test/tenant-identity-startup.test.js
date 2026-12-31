'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const infraDir = path.resolve(__dirname, '..');

function startWithoutScope(missingVariable) {
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    API_TOKEN: 'tenant-startup-test-token',
    DATABASE_URL: 'postgres://brain_app:unused@127.0.0.1:1/brain',
    PORT: '0',
    BRAIN_API_ORG_ID: 'org-startup-test',
    BRAIN_API_PROJECT_ID: 'project-startup-test'
  };
  delete env[missingVariable];

  return spawnSync(process.execPath, ['-e', "require('./src/index.js')"], {
    cwd: infraDir,
    encoding: 'utf8',
    env,
    timeout: 1500
  });
}

for (const missingVariable of ['BRAIN_API_ORG_ID', 'BRAIN_API_PROJECT_ID']) {
  test('runtime refuses to start when ' + missingVariable + ' is missing', () => {
    const child = startWithoutScope(missingVariable);

    assert.equal(
      child.status,
      1,
      'Runtime must exit before listening; status=' + child.status +
      ', error=' + (child.error && child.error.code) +
      ', stdout=' + child.stdout +
      ', stderr=' + child.stderr
    );
    assert.match(child.stderr, new RegExp(missingVariable + ' must be configured'));
  });
}
