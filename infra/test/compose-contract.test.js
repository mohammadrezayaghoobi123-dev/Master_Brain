'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const envExamplePath = path.resolve(__dirname, '..', '.env.example');
const composeConfigPath = process.env.RUNNER_TEMP
  ? path.join(process.env.RUNNER_TEMP, 'runtime-compose.json')
  : null;

test('environment example declares independent database credentials', () => {
  const content = fs.readFileSync(envExamplePath, 'utf8');
  for (const variable of [
    'BRAIN_DB_PASSWORD',
    'BRAIN_RUNTIME_DB_PASSWORD',
    'BRAIN_MIGRATOR_DB_PASSWORD'
  ]) {
    assert.match(content, new RegExp('^' + variable + '=', 'm'));
  }
});

test('Compose isolates administrator and migrator credentials from the API', {
  skip: !composeConfigPath || !fs.existsSync(composeConfigPath)
}, () => {
  const compose = JSON.parse(fs.readFileSync(composeConfigPath, 'utf8'));
  const api = compose.services['brain-api'];
  const migrator = compose.services['brain-migrator'];
  const postgres = compose.services.postgres;

  assert.ok(migrator, 'a one-shot brain-migrator service must exist');
  assert.match(
    api.environment.DATABASE_URL,
    /^postgres:\/\/brain_runtime:/,
    'API DATABASE_URL must authenticate as brain_runtime'
  );
  assert.equal(api.environment.DATABASE_ADMIN_URL, undefined);
  assert.equal(api.environment.MIGRATOR_DATABASE_URL, undefined);
  assert.equal(api.environment.BRAIN_DB_PASSWORD, undefined);
  assert.equal(api.environment.BRAIN_RUNTIME_DB_PASSWORD, undefined);
  assert.equal(api.environment.BRAIN_MIGRATOR_DB_PASSWORD, undefined);

  assert.equal(
    api.depends_on['brain-migrator'].condition,
    'service_completed_successfully'
  );
  assert.equal(migrator.restart, 'no');
  assert.ok(migrator.environment.DATABASE_ADMIN_URL);
  assert.ok(migrator.environment.MIGRATOR_DATABASE_URL);
  assert.ok(migrator.environment.BRAIN_RUNTIME_DB_PASSWORD);
  assert.ok(migrator.environment.BRAIN_MIGRATOR_DB_PASSWORD);
  assert.equal(migrator.environment.API_TOKEN, undefined);

  assert.equal(
    JSON.stringify(postgres.volumes).includes('init.sql'),
    false,
    'schema DDL must not be mounted as a duplicate init source'
  );
});
