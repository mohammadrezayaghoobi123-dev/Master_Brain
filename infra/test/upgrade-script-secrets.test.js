const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, chmodSync, readFileSync, existsSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

function shellPath(value) {
  if (process.platform !== 'win32') return value;
  return `/${value[0].toLowerCase()}${value.slice(2).replace(/\\/g, '/')}`;
}

function runUpgrade(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tenant-upgrade-secrets-'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const argLog = join(root, 'psql-argv.log');
  const passFile = join(root, 'pgpass');
  const pgpassMode = overrides.__pgpassMode ?? 0o600;
  const envOverrides = { ...overrides };
  delete envOverrides.__pgpassMode;
  writeFileSync(passFile, '127.0.0.1:5432:brain_migration_test:brain:admin-test-password\n');
  chmodSync(passFile, pgpassMode);

  const fakePsql = join(bin, 'psql');
  writeFileSync(fakePsql, `#!/bin/sh
printf '%s\\n' "$@" >> "$PSQL_ARG_LOG"
case "$*" in
  *"current_database() || ':' || current_user"*) printf '%s\\n' "$DATABASE_NAME:brain_migrator" ;;
  *"SELECT current_database()"*) printf '%s\\n' "$DATABASE_NAME" ;;
esac
exit 0
`);
  chmodSync(fakePsql, 0o700);

  const env = {
    ...process.env,
    PATH: process.platform === 'win32'
      ? `${shellPath(bin)}:/c/Program Files/Git/usr/bin:/c/Program Files/Git/bin`
      : `${bin}:${process.env.PATH}`,
    PSQL_ARG_LOG: shellPath(argLog),
    PGPASSFILE: shellPath(passFile),
    DATABASE_ADMIN_URL: 'postgresql://brain@127.0.0.1:5432/brain_migration_test',
    MIGRATION_DATABASE_URL: 'postgresql://brain_migrator@127.0.0.1:5432/brain_migration_test',
    DATABASE_NAME: 'brain_migration_test',
    BRAIN_DB_APP_PASSWORD: 'app-secret-test-value-0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    BRAIN_DB_MIGRATOR_PASSWORD: 'migrator-secret-test-value-0123456789-ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    BRAIN_API_ORG_ID: 'org-test',
    BRAIN_API_PROJECT_ID: 'project-test',
    ...envOverrides,
  };

  try {
    const shell = process.platform === 'win32'
      ? 'C:\\Program Files\\Git\\bin\\bash.exe'
      : 'sh';
    const args = process.platform === 'win32'
      ? ['--noprofile', '--norc', '-c', 'sh infra/scripts/upgrade-existing-database.sh']
      : ['infra/scripts/upgrade-existing-database.sh'];
    const result = spawnSync(shell, args, {
      cwd: join(__dirname, '..', '..'),
      env,
      encoding: 'utf8',
    });
    return { result, args: existsSync(argLog) ? readFileSync(argLog, 'utf8') : '' };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('rejects password-bearing PostgreSQL connection strings before invoking psql', () => {
  const result = runUpgrade({
    DATABASE_ADMIN_URL: 'postgresql://brain:admin-url-secret@127.0.0.1:5432/brain_migration_test',
  });

  assert.equal(result.result.error, undefined, result.result.error?.message);
  assert.notEqual(result.result.status, 0);
  assert.equal(result.args, '');
  assert.doesNotMatch(result.result.stderr, /admin-url-secret/);
});

test('rejects group/world-readable PGPASSFILE before invoking psql', {
  skip: process.platform === 'win32'
}, () => {
  const result = runUpgrade({ __pgpassMode: 0o644 });

  assert.equal(result.result.error, undefined, result.result.error?.message);
  assert.notEqual(result.result.status, 0);
  assert.equal(result.args, '');
  assert.match(result.result.stderr, /PGPASSFILE permissions must be owner-only/);
});

test('does not place runtime or migrator passwords in psql process arguments', () => {
  const result = runUpgrade();

  assert.equal(result.result.error, undefined, result.result.error?.message);
  assert.equal(result.result.status, 0, result.result.stderr || result.result.stdout);
  assert.doesNotMatch(result.args, /app-secret-test-value/);
  assert.doesNotMatch(result.args, /migrator-secret-test-value/);
  assert.equal((result.args.match(/^-w$/gm) || []).length, 6, 'every psql invocation must disable interactive password prompts');
});
