'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Client } = require('pg');
const { spawn } = require('node:child_process');
const { runMigrations, loadMigrations } = require('../src/migrate');

const migrationsSource = path.resolve(__dirname, '..', 'migrations');
const expectedMigrationIds = [
  '000_legacy_memory_baseline',
  '001_idempotency',
  '002_brain_entries_contract'
];

async function makeMigrationDirectory(t, additions = {}, overrides = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-migrations-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));

  const sourceFiles = await fs.readdir(migrationsSource);
  for (const filename of sourceFiles.filter((name) => name.endsWith('.sql'))) {
    const content = Object.prototype.hasOwnProperty.call(overrides, filename)
      ? overrides[filename]
      : await fs.readFile(path.join(migrationsSource, filename), 'utf8');
    await fs.writeFile(path.join(directory, filename), content, 'utf8');
  }

  for (const [filename, content] of Object.entries(additions)) {
    await fs.writeFile(path.join(directory, filename), content, 'utf8');
  }

  return directory;
}

async function connectAsOwner(t) {
  const client = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await client.connect();
  await client.query('SET ROLE brain_owner');
  t.after(() => client.end());
  return client;
}

async function removeMigrationArtifacts(client, migrationId, tableNames) {
  await client.query('BEGIN');
  try {
    for (const tableName of tableNames) {
      await client.query('DROP TABLE IF EXISTS public.' + tableName + ' CASCADE');
    }
    await client.query(
      'DELETE FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

test('migration runner fails closed when a ledger column has the wrong type', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations ALTER COLUMN checksum TYPE TEXT'
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations ALTER COLUMN checksum TYPE CHAR(64)'
    );
  }
});

test('migration runner fails closed when the ledger primary key is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_pkey'
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (migration_id)'
    );
  }
});

test('migration runner fails closed when a required ledger checksum constraint is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('migration runner rejects a weakened checksum constraint without an end anchor', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_checksum_check
     CHECK (checksum ~ '^[0-9a-f]{64}')`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('migration runner rejects unexpected additional ledger constraints', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_unexpected_check CHECK (migration_id <> '')`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_unexpected_check'
    );
  }
});

test('migration runner rejects a combined constraint that masks a missing independent invariant', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_migration_id_check'
  );
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_combined_identity_check
     CHECK (
       migration_id ~ '^[0-9]{3}_[a-z0-9_]+
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_checksum_check
     CHECK (checksum ~ '^[0-9a-f]{64}$') NOT VALID`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('schema migrations are recorded in the private ledger in canonical order', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  const result = await client.query(
    `SELECT migration_id, checksum, status, execution_mode
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );

  assert.deepEqual(
    result.rows.map((row) => row.migration_id),
    expectedMigrationIds
  );

  for (const row of result.rows) {
    assert.match(row.checksum, /^[0-9a-f]{64}$/);
    assert.equal(row.status, 'applied');
    assert.equal(row.execution_mode, 'transactional');
  }
});

test('migration runner skips already-applied files on a repeated run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  const result = await runMigrations();
  assert.deepEqual(result, {
    applied: [],
    skipped: expectedMigrationIds
  });
});

test('migration runner fails closed when an applied migration checksum changes', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t, {}, {
    '000_legacy_memory_baseline.sql': '-- tampered applied migration\nSELECT 1;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_CHECKSUM_MISMATCH'
  );
});

test('migration runner fails closed when a ledger migration file is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t);
  await fs.rm(path.join(directory, '001_idempotency.sql'));

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_FILE_MISSING'
  );
});

test('migration runner fails closed when applied migrations follow an unapplied ledger gap', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);

  await client.query(
    `UPDATE brain_meta.schema_migrations
     SET status = 'failed', completed_at = NOW(), error_code = 'TEST_LEDGER_GAP'
     WHERE migration_id = '001_idempotency'`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_ORDER_GAP'
    );
  } finally {
    await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'applied', completed_at = NOW(), error_code = NULL
       WHERE migration_id = '001_idempotency'`
    );
  }
});

test('migration runner rejects non-transactional migration statements', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-invalid-migration-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(directory, '003_nontransactional_index.sql'),
    'CREATE INDEX CONCURRENTLY invalid_probe_idx ON public.brain_entries(created_at);\n'
  );

  await assert.rejects(
    loadMigrations(directory),
    (error) => error && error.code === 'MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED'
  );
});

test('failed migration rolls back DDL and records a sanitized failure state', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_failure_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_rollback_probe (id INTEGER PRIMARY KEY);\n' +
      'SELECT 1 / 0;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const state = await client.query(
    'SELECT status, error_code FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'failed');
  assert.equal(state.rows[0].error_code, '22012');

  const relation = await client.query(
    "SELECT to_regclass('public.migration_rollback_probe') AS relation"
  );
  assert.equal(relation.rows[0].relation, null);

  await removeMigrationArtifacts(client, migrationId, ['migration_rollback_probe']);
});

test('a matching started ledger row is safely retried after an interrupted run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_started_probe';
  const sql = 'CREATE TABLE public.migration_started_probe (id INTEGER PRIMARY KEY);\n';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });
  const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
  const client = await connectAsOwner(t);

  await client.query(
    `INSERT INTO brain_meta.schema_migrations
       (migration_id, checksum, status, started_at, completed_at, error_code, execution_mode)
     VALUES ($1, $2, 'started', NOW(), NULL, NULL, 'transactional')`,
    [migrationId, checksum]
  );

  const result = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(result, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const state = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(client, migrationId, ['migration_started_probe']);
});

test('a killed migration process leaves a retryable ledger row and releases its session lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_crash_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(3);\n' +
      'CREATE TABLE public.migration_crash_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observerUrl = new URL(process.env.MIGRATOR_DATABASE_URL);
  observerUrl.searchParams.set('application_name', 'brain_migration_crash_observer');
  const observer = new Client({ connectionString: observerUrl.toString() });
  await observer.connect();
  t.after(() => observer.end());

  const childScript = [
    "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
    "const connection = new URL(process.env.MIGRATOR_DATABASE_URL);",
    "connection.searchParams.set('application_name', 'brain_migration_crash_probe');",
    "runMigrations({ connectionString: connection.toString(), migrationsDir: process.env.TEST_MIGRATIONS_DIR })",
    "  .then(() => process.exit(0))",
    "  .catch((error) => { process.stderr.write((error && error.code) || 'MIGRATION_FAILED'); process.exit(1); });"
  ].join('\n');

  const child = spawn(process.execPath, ['-e', childScript], {
    env: {
      ...process.env,
      TEST_MIGRATIONS_DIR: directory
    },
    stdio: 'ignore'
  });

  const waitForChildExit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return { code: child.exitCode, signal: child.signalCode };
    }
    return new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
  };

  const waitFor = async (predicate, description) => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE application_name = 'brain_migration_crash_probe'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return result.rows;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail('Timed out waiting for PostgreSQL state: ' + description);
  };

  let owner;
  try {
    const active = await waitFor(
      (rows) => rows.some((row) =>
        row.state === 'active' && row.query.includes('pg_sleep(3)')
      ),
      'child process to enter migration SQL after committing the started ledger row'
    );
    assert.equal(active.length, 1);
    const childPid = active[0].pid;

    child.kill('SIGKILL');
    const exit = await waitForChildExit();
    assert.equal(exit.signal, 'SIGKILL');

    await waitFor(
      (rows) => rows.every((row) => row.pid !== childPid),
      'PostgreSQL to observe the killed backend exit and release its session lock'
    );

    owner = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
    await owner.connect();
    await owner.query('SET ROLE brain_owner');

    const interrupted = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(interrupted.rows[0].status, 'started');

    const relationBeforeRetry = await owner.query(
      "SELECT to_regclass('public.migration_crash_probe') AS relation"
    );
    assert.equal(relationBeforeRetry.rows[0].relation, null);

    const retried = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retried, {
      applied: [migrationId],
      skipped: expectedMigrationIds
    });

    const recovered = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(recovered.rows[0].status, 'applied');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await waitForChildExit();
    }

    const cleanup = owner || new Client({
      connectionString: process.env.MIGRATOR_DATABASE_URL
    });
    try {
      if (!owner) {
        await cleanup.connect();
        await cleanup.query('SET ROLE brain_owner');
      }
      await removeMigrationArtifacts(cleanup, migrationId, ['migration_crash_probe']);
    } finally {
      if (owner) await owner.end();
      else await cleanup.end();
    }
  }
});

test('an acknowledged-commit loss is recovered from the atomic applied ledger row', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_ambiguous_commit_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_commit_ambiguous_probe (id INTEGER PRIMARY KEY);\n'
  });
  const owner = await connectAsOwner(t);
  const originalQuery = Client.prototype.query;
  let migrationStatementSeen = false;
  let commitAcknowledgementLost = false;

  try {
    Client.prototype.query = async function (...args) {
      const query = typeof args[0] === 'string' ? args[0] : args[0] && args[0].text;
      const result = await originalQuery.apply(this, args);

      if (query && query.includes('CREATE TABLE public.migration_commit_ambiguous_probe')) {
        migrationStatementSeen = true;
      }

      if (
        migrationStatementSeen &&
        query &&
        query.trim().toUpperCase() === 'COMMIT' &&
        !commitAcknowledgementLost
      ) {
        commitAcknowledgementLost = true;
        throw new Error('SIMULATED_COMMIT_ACKNOWLEDGEMENT_LOSS');
      }

      return result;
    };

    try {
      await assert.rejects(
        runMigrations({ migrationsDir: directory }),
        (error) => error && error.code === 'MIGRATION_COMMIT_OUTCOME_UNKNOWN'
      );
    } finally {
      Client.prototype.query = originalQuery;
    }

    assert.equal(commitAcknowledgementLost, true);

    const ledger = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(ledger.rows[0].status, 'applied');

    const relation = await owner.query(
      "SELECT to_regclass('public.migration_commit_ambiguous_probe') AS relation"
    );
    assert.equal(relation.rows[0].relation, 'migration_commit_ambiguous_probe');

    const retry = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retry, {
      applied: [],
      skipped: [...expectedMigrationIds, migrationId]
    });
  } finally {
    Client.prototype.query = originalQuery;
    await removeMigrationArtifacts(owner, migrationId, ['migration_commit_ambiguous_probe']);
  }
});

test('a failed migration can be retried unchanged after its external prerequisite is repaired', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_retry_probe';
  const sql =
    `DO $$
     BEGIN
       IF to_regclass('public.migration_retry_gate') IS NULL THEN
         RAISE EXCEPTION 'retry prerequisite is absent';
       END IF;
     END
     $$;
     CREATE TABLE public.migration_retry_probe (id INTEGER PRIMARY KEY);
    `;
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const failed = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(failed.rows[0].status, 'failed');

  await client.query('CREATE TABLE public.migration_retry_gate (id INTEGER PRIMARY KEY)');
  const retried = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(retried, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const applied = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(applied.rows[0].status, 'applied');

  await removeMigrationArtifacts(
    client,
    migrationId,
    ['migration_retry_probe', 'migration_retry_gate']
  );
});

test('concurrent migration runners serialize on the session advisory lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_concurrency_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(6);\n' +
      'CREATE TABLE public.migration_concurrency_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observer = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  const waitForActivity = async (predicate, description) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE usename = 'brain_migrator'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail('Timed out waiting for PostgreSQL activity: ' + description);
  };

  const firstRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.state === 'active' && row.query.includes('pg_sleep(6)')
    ),
    'first runner to hold the migration lock while executing its migration'
  );

  const secondRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.wait_event_type === 'Lock' &&
      row.wait_event === 'advisory' &&
      row.query.includes('pg_advisory_lock')
    ),
    'second runner to wait on the session advisory lock'
  );

  const [first, second] = await Promise.all([firstRun, secondRun]);
  assert.deepEqual(first, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });
  assert.deepEqual(second, {
    applied: [],
    skipped: [...expectedMigrationIds, migrationId]
  });

  const owner = await connectAsOwner(t);
  const state = await owner.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(owner, migrationId, ['migration_concurrency_probe']);
});

test('migration runner rejects the Runtime database identity', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  await assert.rejects(
    runMigrations({ connectionString: process.env.DATABASE_URL }),
    (error) => error && error.code === 'MIGRATOR_ROLE_INVALID'
  );
});

       AND checksum ~ '^[0-9a-f]{64}
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_checksum_check
     CHECK (checksum ~ '^[0-9a-f]{64}$') NOT VALID`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('schema migrations are recorded in the private ledger in canonical order', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  const result = await client.query(
    `SELECT migration_id, checksum, status, execution_mode
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );

  assert.deepEqual(
    result.rows.map((row) => row.migration_id),
    expectedMigrationIds
  );

  for (const row of result.rows) {
    assert.match(row.checksum, /^[0-9a-f]{64}$/);
    assert.equal(row.status, 'applied');
    assert.equal(row.execution_mode, 'transactional');
  }
});

test('migration runner skips already-applied files on a repeated run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  const result = await runMigrations();
  assert.deepEqual(result, {
    applied: [],
    skipped: expectedMigrationIds
  });
});

test('migration runner fails closed when an applied migration checksum changes', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t, {}, {
    '000_legacy_memory_baseline.sql': '-- tampered applied migration\nSELECT 1;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_CHECKSUM_MISMATCH'
  );
});

test('migration runner fails closed when a ledger migration file is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t);
  await fs.rm(path.join(directory, '001_idempotency.sql'));

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_FILE_MISSING'
  );
});

test('migration runner fails closed when applied migrations follow an unapplied ledger gap', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);

  await client.query(
    `UPDATE brain_meta.schema_migrations
     SET status = 'failed', completed_at = NOW(), error_code = 'TEST_LEDGER_GAP'
     WHERE migration_id = '001_idempotency'`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_ORDER_GAP'
    );
  } finally {
    await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'applied', completed_at = NOW(), error_code = NULL
       WHERE migration_id = '001_idempotency'`
    );
  }
});

test('migration runner rejects non-transactional migration statements', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-invalid-migration-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(directory, '003_nontransactional_index.sql'),
    'CREATE INDEX CONCURRENTLY invalid_probe_idx ON public.brain_entries(created_at);\n'
  );

  await assert.rejects(
    loadMigrations(directory),
    (error) => error && error.code === 'MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED'
  );
});

test('failed migration rolls back DDL and records a sanitized failure state', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_failure_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_rollback_probe (id INTEGER PRIMARY KEY);\n' +
      'SELECT 1 / 0;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const state = await client.query(
    'SELECT status, error_code FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'failed');
  assert.equal(state.rows[0].error_code, '22012');

  const relation = await client.query(
    "SELECT to_regclass('public.migration_rollback_probe') AS relation"
  );
  assert.equal(relation.rows[0].relation, null);

  await removeMigrationArtifacts(client, migrationId, ['migration_rollback_probe']);
});

test('a matching started ledger row is safely retried after an interrupted run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_started_probe';
  const sql = 'CREATE TABLE public.migration_started_probe (id INTEGER PRIMARY KEY);\n';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });
  const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
  const client = await connectAsOwner(t);

  await client.query(
    `INSERT INTO brain_meta.schema_migrations
       (migration_id, checksum, status, started_at, completed_at, error_code, execution_mode)
     VALUES ($1, $2, 'started', NOW(), NULL, NULL, 'transactional')`,
    [migrationId, checksum]
  );

  const result = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(result, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const state = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(client, migrationId, ['migration_started_probe']);
});

test('a killed migration process leaves a retryable ledger row and releases its session lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_crash_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(3);\n' +
      'CREATE TABLE public.migration_crash_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observerUrl = new URL(process.env.MIGRATOR_DATABASE_URL);
  observerUrl.searchParams.set('application_name', 'brain_migration_crash_observer');
  const observer = new Client({ connectionString: observerUrl.toString() });
  await observer.connect();
  t.after(() => observer.end());

  const childScript = [
    "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
    "const connection = new URL(process.env.MIGRATOR_DATABASE_URL);",
    "connection.searchParams.set('application_name', 'brain_migration_crash_probe');",
    "runMigrations({ connectionString: connection.toString(), migrationsDir: process.env.TEST_MIGRATIONS_DIR })",
    "  .then(() => process.exit(0))",
    "  .catch((error) => { process.stderr.write((error && error.code) || 'MIGRATION_FAILED'); process.exit(1); });"
  ].join('\n');

  const child = spawn(process.execPath, ['-e', childScript], {
    env: {
      ...process.env,
      TEST_MIGRATIONS_DIR: directory
    },
    stdio: 'ignore'
  });

  const waitForChildExit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return { code: child.exitCode, signal: child.signalCode };
    }
    return new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
  };

  const waitFor = async (predicate, description) => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE application_name = 'brain_migration_crash_probe'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return result.rows;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail('Timed out waiting for PostgreSQL state: ' + description);
  };

  let owner;
  try {
    const active = await waitFor(
      (rows) => rows.some((row) =>
        row.state === 'active' && row.query.includes('pg_sleep(3)')
      ),
      'child process to enter migration SQL after committing the started ledger row'
    );
    assert.equal(active.length, 1);
    const childPid = active[0].pid;

    child.kill('SIGKILL');
    const exit = await waitForChildExit();
    assert.equal(exit.signal, 'SIGKILL');

    await waitFor(
      (rows) => rows.every((row) => row.pid !== childPid),
      'PostgreSQL to observe the killed backend exit and release its session lock'
    );

    owner = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
    await owner.connect();
    await owner.query('SET ROLE brain_owner');

    const interrupted = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(interrupted.rows[0].status, 'started');

    const relationBeforeRetry = await owner.query(
      "SELECT to_regclass('public.migration_crash_probe') AS relation"
    );
    assert.equal(relationBeforeRetry.rows[0].relation, null);

    const retried = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retried, {
      applied: [migrationId],
      skipped: expectedMigrationIds
    });

    const recovered = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(recovered.rows[0].status, 'applied');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await waitForChildExit();
    }

    const cleanup = owner || new Client({
      connectionString: process.env.MIGRATOR_DATABASE_URL
    });
    try {
      if (!owner) {
        await cleanup.connect();
        await cleanup.query('SET ROLE brain_owner');
      }
      await removeMigrationArtifacts(cleanup, migrationId, ['migration_crash_probe']);
    } finally {
      if (owner) await owner.end();
      else await cleanup.end();
    }
  }
});

test('an acknowledged-commit loss is recovered from the atomic applied ledger row', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_ambiguous_commit_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_commit_ambiguous_probe (id INTEGER PRIMARY KEY);\n'
  });
  const owner = await connectAsOwner(t);
  const originalQuery = Client.prototype.query;
  let migrationStatementSeen = false;
  let commitAcknowledgementLost = false;

  try {
    Client.prototype.query = async function (...args) {
      const query = typeof args[0] === 'string' ? args[0] : args[0] && args[0].text;
      const result = await originalQuery.apply(this, args);

      if (query && query.includes('CREATE TABLE public.migration_commit_ambiguous_probe')) {
        migrationStatementSeen = true;
      }

      if (
        migrationStatementSeen &&
        query &&
        query.trim().toUpperCase() === 'COMMIT' &&
        !commitAcknowledgementLost
      ) {
        commitAcknowledgementLost = true;
        throw new Error('SIMULATED_COMMIT_ACKNOWLEDGEMENT_LOSS');
      }

      return result;
    };

    try {
      await assert.rejects(
        runMigrations({ migrationsDir: directory }),
        (error) => error && error.code === 'MIGRATION_COMMIT_OUTCOME_UNKNOWN'
      );
    } finally {
      Client.prototype.query = originalQuery;
    }

    assert.equal(commitAcknowledgementLost, true);

    const ledger = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(ledger.rows[0].status, 'applied');

    const relation = await owner.query(
      "SELECT to_regclass('public.migration_commit_ambiguous_probe') AS relation"
    );
    assert.equal(relation.rows[0].relation, 'migration_commit_ambiguous_probe');

    const retry = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retry, {
      applied: [],
      skipped: [...expectedMigrationIds, migrationId]
    });
  } finally {
    Client.prototype.query = originalQuery;
    await removeMigrationArtifacts(owner, migrationId, ['migration_commit_ambiguous_probe']);
  }
});

test('a failed migration can be retried unchanged after its external prerequisite is repaired', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_retry_probe';
  const sql =
    `DO $$
     BEGIN
       IF to_regclass('public.migration_retry_gate') IS NULL THEN
         RAISE EXCEPTION 'retry prerequisite is absent';
       END IF;
     END
     $$;
     CREATE TABLE public.migration_retry_probe (id INTEGER PRIMARY KEY);
    `;
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const failed = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(failed.rows[0].status, 'failed');

  await client.query('CREATE TABLE public.migration_retry_gate (id INTEGER PRIMARY KEY)');
  const retried = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(retried, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const applied = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(applied.rows[0].status, 'applied');

  await removeMigrationArtifacts(
    client,
    migrationId,
    ['migration_retry_probe', 'migration_retry_gate']
  );
});

test('concurrent migration runners serialize on the session advisory lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_concurrency_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(6);\n' +
      'CREATE TABLE public.migration_concurrency_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observer = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  const waitForActivity = async (predicate, description) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE usename = 'brain_migrator'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail('Timed out waiting for PostgreSQL activity: ' + description);
  };

  const firstRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.state === 'active' && row.query.includes('pg_sleep(6)')
    ),
    'first runner to hold the migration lock while executing its migration'
  );

  const secondRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.wait_event_type === 'Lock' &&
      row.wait_event === 'advisory' &&
      row.query.includes('pg_advisory_lock')
    ),
    'second runner to wait on the session advisory lock'
  );

  const [first, second] = await Promise.all([firstRun, secondRun]);
  assert.deepEqual(first, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });
  assert.deepEqual(second, {
    applied: [],
    skipped: [...expectedMigrationIds, migrationId]
  });

  const owner = await connectAsOwner(t);
  const state = await owner.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(owner, migrationId, ['migration_concurrency_probe']);
});

test('migration runner rejects the Runtime database identity', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  await assert.rejects(
    runMigrations({ connectionString: process.env.DATABASE_URL }),
    (error) => error && error.code === 'MIGRATOR_ROLE_INVALID'
  );
});

     )`
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_unexpected_check CHECK (migration_id <> '')`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_combined_identity_check'
    );
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_unexpected_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_migration_id_check
       CHECK (migration_id ~ '^[0-9]{3}_[a-z0-9_]+
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_checksum_check
     CHECK (checksum ~ '^[0-9a-f]{64}$') NOT VALID`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('schema migrations are recorded in the private ledger in canonical order', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  const result = await client.query(
    `SELECT migration_id, checksum, status, execution_mode
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );

  assert.deepEqual(
    result.rows.map((row) => row.migration_id),
    expectedMigrationIds
  );

  for (const row of result.rows) {
    assert.match(row.checksum, /^[0-9a-f]{64}$/);
    assert.equal(row.status, 'applied');
    assert.equal(row.execution_mode, 'transactional');
  }
});

test('migration runner skips already-applied files on a repeated run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  const result = await runMigrations();
  assert.deepEqual(result, {
    applied: [],
    skipped: expectedMigrationIds
  });
});

test('migration runner fails closed when an applied migration checksum changes', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t, {}, {
    '000_legacy_memory_baseline.sql': '-- tampered applied migration\nSELECT 1;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_CHECKSUM_MISMATCH'
  );
});

test('migration runner fails closed when a ledger migration file is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t);
  await fs.rm(path.join(directory, '001_idempotency.sql'));

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_FILE_MISSING'
  );
});

test('migration runner fails closed when applied migrations follow an unapplied ledger gap', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);

  await client.query(
    `UPDATE brain_meta.schema_migrations
     SET status = 'failed', completed_at = NOW(), error_code = 'TEST_LEDGER_GAP'
     WHERE migration_id = '001_idempotency'`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_ORDER_GAP'
    );
  } finally {
    await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'applied', completed_at = NOW(), error_code = NULL
       WHERE migration_id = '001_idempotency'`
    );
  }
});

test('migration runner rejects non-transactional migration statements', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-invalid-migration-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(directory, '003_nontransactional_index.sql'),
    'CREATE INDEX CONCURRENTLY invalid_probe_idx ON public.brain_entries(created_at);\n'
  );

  await assert.rejects(
    loadMigrations(directory),
    (error) => error && error.code === 'MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED'
  );
});

test('failed migration rolls back DDL and records a sanitized failure state', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_failure_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_rollback_probe (id INTEGER PRIMARY KEY);\n' +
      'SELECT 1 / 0;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const state = await client.query(
    'SELECT status, error_code FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'failed');
  assert.equal(state.rows[0].error_code, '22012');

  const relation = await client.query(
    "SELECT to_regclass('public.migration_rollback_probe') AS relation"
  );
  assert.equal(relation.rows[0].relation, null);

  await removeMigrationArtifacts(client, migrationId, ['migration_rollback_probe']);
});

test('a matching started ledger row is safely retried after an interrupted run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_started_probe';
  const sql = 'CREATE TABLE public.migration_started_probe (id INTEGER PRIMARY KEY);\n';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });
  const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
  const client = await connectAsOwner(t);

  await client.query(
    `INSERT INTO brain_meta.schema_migrations
       (migration_id, checksum, status, started_at, completed_at, error_code, execution_mode)
     VALUES ($1, $2, 'started', NOW(), NULL, NULL, 'transactional')`,
    [migrationId, checksum]
  );

  const result = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(result, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const state = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(client, migrationId, ['migration_started_probe']);
});

test('a killed migration process leaves a retryable ledger row and releases its session lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_crash_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(3);\n' +
      'CREATE TABLE public.migration_crash_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observerUrl = new URL(process.env.MIGRATOR_DATABASE_URL);
  observerUrl.searchParams.set('application_name', 'brain_migration_crash_observer');
  const observer = new Client({ connectionString: observerUrl.toString() });
  await observer.connect();
  t.after(() => observer.end());

  const childScript = [
    "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
    "const connection = new URL(process.env.MIGRATOR_DATABASE_URL);",
    "connection.searchParams.set('application_name', 'brain_migration_crash_probe');",
    "runMigrations({ connectionString: connection.toString(), migrationsDir: process.env.TEST_MIGRATIONS_DIR })",
    "  .then(() => process.exit(0))",
    "  .catch((error) => { process.stderr.write((error && error.code) || 'MIGRATION_FAILED'); process.exit(1); });"
  ].join('\n');

  const child = spawn(process.execPath, ['-e', childScript], {
    env: {
      ...process.env,
      TEST_MIGRATIONS_DIR: directory
    },
    stdio: 'ignore'
  });

  const waitForChildExit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return { code: child.exitCode, signal: child.signalCode };
    }
    return new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
  };

  const waitFor = async (predicate, description) => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE application_name = 'brain_migration_crash_probe'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return result.rows;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail('Timed out waiting for PostgreSQL state: ' + description);
  };

  let owner;
  try {
    const active = await waitFor(
      (rows) => rows.some((row) =>
        row.state === 'active' && row.query.includes('pg_sleep(3)')
      ),
      'child process to enter migration SQL after committing the started ledger row'
    );
    assert.equal(active.length, 1);
    const childPid = active[0].pid;

    child.kill('SIGKILL');
    const exit = await waitForChildExit();
    assert.equal(exit.signal, 'SIGKILL');

    await waitFor(
      (rows) => rows.every((row) => row.pid !== childPid),
      'PostgreSQL to observe the killed backend exit and release its session lock'
    );

    owner = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
    await owner.connect();
    await owner.query('SET ROLE brain_owner');

    const interrupted = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(interrupted.rows[0].status, 'started');

    const relationBeforeRetry = await owner.query(
      "SELECT to_regclass('public.migration_crash_probe') AS relation"
    );
    assert.equal(relationBeforeRetry.rows[0].relation, null);

    const retried = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retried, {
      applied: [migrationId],
      skipped: expectedMigrationIds
    });

    const recovered = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(recovered.rows[0].status, 'applied');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await waitForChildExit();
    }

    const cleanup = owner || new Client({
      connectionString: process.env.MIGRATOR_DATABASE_URL
    });
    try {
      if (!owner) {
        await cleanup.connect();
        await cleanup.query('SET ROLE brain_owner');
      }
      await removeMigrationArtifacts(cleanup, migrationId, ['migration_crash_probe']);
    } finally {
      if (owner) await owner.end();
      else await cleanup.end();
    }
  }
});

test('an acknowledged-commit loss is recovered from the atomic applied ledger row', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_ambiguous_commit_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_commit_ambiguous_probe (id INTEGER PRIMARY KEY);\n'
  });
  const owner = await connectAsOwner(t);
  const originalQuery = Client.prototype.query;
  let migrationStatementSeen = false;
  let commitAcknowledgementLost = false;

  try {
    Client.prototype.query = async function (...args) {
      const query = typeof args[0] === 'string' ? args[0] : args[0] && args[0].text;
      const result = await originalQuery.apply(this, args);

      if (query && query.includes('CREATE TABLE public.migration_commit_ambiguous_probe')) {
        migrationStatementSeen = true;
      }

      if (
        migrationStatementSeen &&
        query &&
        query.trim().toUpperCase() === 'COMMIT' &&
        !commitAcknowledgementLost
      ) {
        commitAcknowledgementLost = true;
        throw new Error('SIMULATED_COMMIT_ACKNOWLEDGEMENT_LOSS');
      }

      return result;
    };

    try {
      await assert.rejects(
        runMigrations({ migrationsDir: directory }),
        (error) => error && error.code === 'MIGRATION_COMMIT_OUTCOME_UNKNOWN'
      );
    } finally {
      Client.prototype.query = originalQuery;
    }

    assert.equal(commitAcknowledgementLost, true);

    const ledger = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(ledger.rows[0].status, 'applied');

    const relation = await owner.query(
      "SELECT to_regclass('public.migration_commit_ambiguous_probe') AS relation"
    );
    assert.equal(relation.rows[0].relation, 'migration_commit_ambiguous_probe');

    const retry = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retry, {
      applied: [],
      skipped: [...expectedMigrationIds, migrationId]
    });
  } finally {
    Client.prototype.query = originalQuery;
    await removeMigrationArtifacts(owner, migrationId, ['migration_commit_ambiguous_probe']);
  }
});

test('a failed migration can be retried unchanged after its external prerequisite is repaired', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_retry_probe';
  const sql =
    `DO $$
     BEGIN
       IF to_regclass('public.migration_retry_gate') IS NULL THEN
         RAISE EXCEPTION 'retry prerequisite is absent';
       END IF;
     END
     $$;
     CREATE TABLE public.migration_retry_probe (id INTEGER PRIMARY KEY);
    `;
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const failed = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(failed.rows[0].status, 'failed');

  await client.query('CREATE TABLE public.migration_retry_gate (id INTEGER PRIMARY KEY)');
  const retried = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(retried, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const applied = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(applied.rows[0].status, 'applied');

  await removeMigrationArtifacts(
    client,
    migrationId,
    ['migration_retry_probe', 'migration_retry_gate']
  );
});

test('concurrent migration runners serialize on the session advisory lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_concurrency_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(6);\n' +
      'CREATE TABLE public.migration_concurrency_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observer = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  const waitForActivity = async (predicate, description) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE usename = 'brain_migrator'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail('Timed out waiting for PostgreSQL activity: ' + description);
  };

  const firstRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.state === 'active' && row.query.includes('pg_sleep(6)')
    ),
    'first runner to hold the migration lock while executing its migration'
  );

  const secondRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.wait_event_type === 'Lock' &&
      row.wait_event === 'advisory' &&
      row.query.includes('pg_advisory_lock')
    ),
    'second runner to wait on the session advisory lock'
  );

  const [first, second] = await Promise.all([firstRun, secondRun]);
  assert.deepEqual(first, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });
  assert.deepEqual(second, {
    applied: [],
    skipped: [...expectedMigrationIds, migrationId]
  });

  const owner = await connectAsOwner(t);
  const state = await owner.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(owner, migrationId, ['migration_concurrency_probe']);
});

test('migration runner rejects the Runtime database identity', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  await assert.rejects(
    runMigrations({ connectionString: process.env.DATABASE_URL }),
    (error) => error && error.code === 'MIGRATOR_ROLE_INVALID'
  );
});
)`
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_checksum_check
     CHECK (checksum ~ '^[0-9a-f]{64}$') NOT VALID`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('schema migrations are recorded in the private ledger in canonical order', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  const result = await client.query(
    `SELECT migration_id, checksum, status, execution_mode
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );

  assert.deepEqual(
    result.rows.map((row) => row.migration_id),
    expectedMigrationIds
  );

  for (const row of result.rows) {
    assert.match(row.checksum, /^[0-9a-f]{64}$/);
    assert.equal(row.status, 'applied');
    assert.equal(row.execution_mode, 'transactional');
  }
});

test('migration runner skips already-applied files on a repeated run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  const result = await runMigrations();
  assert.deepEqual(result, {
    applied: [],
    skipped: expectedMigrationIds
  });
});

test('migration runner fails closed when an applied migration checksum changes', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t, {}, {
    '000_legacy_memory_baseline.sql': '-- tampered applied migration\nSELECT 1;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_CHECKSUM_MISMATCH'
  );
});

test('migration runner fails closed when a ledger migration file is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t);
  await fs.rm(path.join(directory, '001_idempotency.sql'));

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_FILE_MISSING'
  );
});

test('migration runner fails closed when applied migrations follow an unapplied ledger gap', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);

  await client.query(
    `UPDATE brain_meta.schema_migrations
     SET status = 'failed', completed_at = NOW(), error_code = 'TEST_LEDGER_GAP'
     WHERE migration_id = '001_idempotency'`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_ORDER_GAP'
    );
  } finally {
    await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'applied', completed_at = NOW(), error_code = NULL
       WHERE migration_id = '001_idempotency'`
    );
  }
});

test('migration runner rejects non-transactional migration statements', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-invalid-migration-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(directory, '003_nontransactional_index.sql'),
    'CREATE INDEX CONCURRENTLY invalid_probe_idx ON public.brain_entries(created_at);\n'
  );

  await assert.rejects(
    loadMigrations(directory),
    (error) => error && error.code === 'MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED'
  );
});

test('failed migration rolls back DDL and records a sanitized failure state', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_failure_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_rollback_probe (id INTEGER PRIMARY KEY);\n' +
      'SELECT 1 / 0;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const state = await client.query(
    'SELECT status, error_code FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'failed');
  assert.equal(state.rows[0].error_code, '22012');

  const relation = await client.query(
    "SELECT to_regclass('public.migration_rollback_probe') AS relation"
  );
  assert.equal(relation.rows[0].relation, null);

  await removeMigrationArtifacts(client, migrationId, ['migration_rollback_probe']);
});

test('a matching started ledger row is safely retried after an interrupted run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_started_probe';
  const sql = 'CREATE TABLE public.migration_started_probe (id INTEGER PRIMARY KEY);\n';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });
  const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
  const client = await connectAsOwner(t);

  await client.query(
    `INSERT INTO brain_meta.schema_migrations
       (migration_id, checksum, status, started_at, completed_at, error_code, execution_mode)
     VALUES ($1, $2, 'started', NOW(), NULL, NULL, 'transactional')`,
    [migrationId, checksum]
  );

  const result = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(result, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const state = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(client, migrationId, ['migration_started_probe']);
});

test('a killed migration process leaves a retryable ledger row and releases its session lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_crash_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(3);\n' +
      'CREATE TABLE public.migration_crash_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observerUrl = new URL(process.env.MIGRATOR_DATABASE_URL);
  observerUrl.searchParams.set('application_name', 'brain_migration_crash_observer');
  const observer = new Client({ connectionString: observerUrl.toString() });
  await observer.connect();
  t.after(() => observer.end());

  const childScript = [
    "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
    "const connection = new URL(process.env.MIGRATOR_DATABASE_URL);",
    "connection.searchParams.set('application_name', 'brain_migration_crash_probe');",
    "runMigrations({ connectionString: connection.toString(), migrationsDir: process.env.TEST_MIGRATIONS_DIR })",
    "  .then(() => process.exit(0))",
    "  .catch((error) => { process.stderr.write((error && error.code) || 'MIGRATION_FAILED'); process.exit(1); });"
  ].join('\n');

  const child = spawn(process.execPath, ['-e', childScript], {
    env: {
      ...process.env,
      TEST_MIGRATIONS_DIR: directory
    },
    stdio: 'ignore'
  });

  const waitForChildExit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return { code: child.exitCode, signal: child.signalCode };
    }
    return new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
  };

  const waitFor = async (predicate, description) => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE application_name = 'brain_migration_crash_probe'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return result.rows;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail('Timed out waiting for PostgreSQL state: ' + description);
  };

  let owner;
  try {
    const active = await waitFor(
      (rows) => rows.some((row) =>
        row.state === 'active' && row.query.includes('pg_sleep(3)')
      ),
      'child process to enter migration SQL after committing the started ledger row'
    );
    assert.equal(active.length, 1);
    const childPid = active[0].pid;

    child.kill('SIGKILL');
    const exit = await waitForChildExit();
    assert.equal(exit.signal, 'SIGKILL');

    await waitFor(
      (rows) => rows.every((row) => row.pid !== childPid),
      'PostgreSQL to observe the killed backend exit and release its session lock'
    );

    owner = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
    await owner.connect();
    await owner.query('SET ROLE brain_owner');

    const interrupted = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(interrupted.rows[0].status, 'started');

    const relationBeforeRetry = await owner.query(
      "SELECT to_regclass('public.migration_crash_probe') AS relation"
    );
    assert.equal(relationBeforeRetry.rows[0].relation, null);

    const retried = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retried, {
      applied: [migrationId],
      skipped: expectedMigrationIds
    });

    const recovered = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(recovered.rows[0].status, 'applied');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await waitForChildExit();
    }

    const cleanup = owner || new Client({
      connectionString: process.env.MIGRATOR_DATABASE_URL
    });
    try {
      if (!owner) {
        await cleanup.connect();
        await cleanup.query('SET ROLE brain_owner');
      }
      await removeMigrationArtifacts(cleanup, migrationId, ['migration_crash_probe']);
    } finally {
      if (owner) await owner.end();
      else await cleanup.end();
    }
  }
});

test('an acknowledged-commit loss is recovered from the atomic applied ledger row', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_ambiguous_commit_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_commit_ambiguous_probe (id INTEGER PRIMARY KEY);\n'
  });
  const owner = await connectAsOwner(t);
  const originalQuery = Client.prototype.query;
  let migrationStatementSeen = false;
  let commitAcknowledgementLost = false;

  try {
    Client.prototype.query = async function (...args) {
      const query = typeof args[0] === 'string' ? args[0] : args[0] && args[0].text;
      const result = await originalQuery.apply(this, args);

      if (query && query.includes('CREATE TABLE public.migration_commit_ambiguous_probe')) {
        migrationStatementSeen = true;
      }

      if (
        migrationStatementSeen &&
        query &&
        query.trim().toUpperCase() === 'COMMIT' &&
        !commitAcknowledgementLost
      ) {
        commitAcknowledgementLost = true;
        throw new Error('SIMULATED_COMMIT_ACKNOWLEDGEMENT_LOSS');
      }

      return result;
    };

    try {
      await assert.rejects(
        runMigrations({ migrationsDir: directory }),
        (error) => error && error.code === 'MIGRATION_COMMIT_OUTCOME_UNKNOWN'
      );
    } finally {
      Client.prototype.query = originalQuery;
    }

    assert.equal(commitAcknowledgementLost, true);

    const ledger = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(ledger.rows[0].status, 'applied');

    const relation = await owner.query(
      "SELECT to_regclass('public.migration_commit_ambiguous_probe') AS relation"
    );
    assert.equal(relation.rows[0].relation, 'migration_commit_ambiguous_probe');

    const retry = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retry, {
      applied: [],
      skipped: [...expectedMigrationIds, migrationId]
    });
  } finally {
    Client.prototype.query = originalQuery;
    await removeMigrationArtifacts(owner, migrationId, ['migration_commit_ambiguous_probe']);
  }
});

test('a failed migration can be retried unchanged after its external prerequisite is repaired', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_retry_probe';
  const sql =
    `DO $$
     BEGIN
       IF to_regclass('public.migration_retry_gate') IS NULL THEN
         RAISE EXCEPTION 'retry prerequisite is absent';
       END IF;
     END
     $$;
     CREATE TABLE public.migration_retry_probe (id INTEGER PRIMARY KEY);
    `;
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const failed = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(failed.rows[0].status, 'failed');

  await client.query('CREATE TABLE public.migration_retry_gate (id INTEGER PRIMARY KEY)');
  const retried = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(retried, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const applied = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(applied.rows[0].status, 'applied');

  await removeMigrationArtifacts(
    client,
    migrationId,
    ['migration_retry_probe', 'migration_retry_gate']
  );
});

test('concurrent migration runners serialize on the session advisory lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_concurrency_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(6);\n' +
      'CREATE TABLE public.migration_concurrency_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observer = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  const waitForActivity = async (predicate, description) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE usename = 'brain_migrator'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail('Timed out waiting for PostgreSQL activity: ' + description);
  };

  const firstRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.state === 'active' && row.query.includes('pg_sleep(6)')
    ),
    'first runner to hold the migration lock while executing its migration'
  );

  const secondRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.wait_event_type === 'Lock' &&
      row.wait_event === 'advisory' &&
      row.query.includes('pg_advisory_lock')
    ),
    'second runner to wait on the session advisory lock'
  );

  const [first, second] = await Promise.all([firstRun, secondRun]);
  assert.deepEqual(first, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });
  assert.deepEqual(second, {
    applied: [],
    skipped: [...expectedMigrationIds, migrationId]
  });

  const owner = await connectAsOwner(t);
  const state = await owner.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(owner, migrationId, ['migration_concurrency_probe']);
});

test('migration runner rejects the Runtime database identity', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  await assert.rejects(
    runMigrations({ connectionString: process.env.DATABASE_URL }),
    (error) => error && error.code === 'MIGRATOR_ROLE_INVALID'
  );
});
)`
    );
  }
});

test('migration runner rejects required ledger constraints marked NOT VALID', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  await client.query(
    'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
  );
  await client.query(
    `ALTER TABLE brain_meta.schema_migrations
     ADD CONSTRAINT schema_migrations_checksum_check
     CHECK (checksum ~ '^[0-9a-f]{64}$') NOT VALID`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_LEDGER_SCHEMA_INVALID'
    );
  } finally {
    await client.query(
      'ALTER TABLE brain_meta.schema_migrations DROP CONSTRAINT schema_migrations_checksum_check'
    );
    await client.query(
      `ALTER TABLE brain_meta.schema_migrations
       ADD CONSTRAINT schema_migrations_checksum_check
       CHECK (checksum ~ '^[0-9a-f]{64}$')`
    );
  }
});

test('schema migrations are recorded in the private ledger in canonical order', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);
  const result = await client.query(
    `SELECT migration_id, checksum, status, execution_mode
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );

  assert.deepEqual(
    result.rows.map((row) => row.migration_id),
    expectedMigrationIds
  );

  for (const row of result.rows) {
    assert.match(row.checksum, /^[0-9a-f]{64}$/);
    assert.equal(row.status, 'applied');
    assert.equal(row.execution_mode, 'transactional');
  }
});

test('migration runner skips already-applied files on a repeated run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  const result = await runMigrations();
  assert.deepEqual(result, {
    applied: [],
    skipped: expectedMigrationIds
  });
});

test('migration runner fails closed when an applied migration checksum changes', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t, {}, {
    '000_legacy_memory_baseline.sql': '-- tampered applied migration\nSELECT 1;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_CHECKSUM_MISMATCH'
  );
});

test('migration runner fails closed when a ledger migration file is missing', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const directory = await makeMigrationDirectory(t);
  await fs.rm(path.join(directory, '001_idempotency.sql'));

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_FILE_MISSING'
  );
});

test('migration runner fails closed when applied migrations follow an unapplied ledger gap', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = await connectAsOwner(t);

  await client.query(
    `UPDATE brain_meta.schema_migrations
     SET status = 'failed', completed_at = NOW(), error_code = 'TEST_LEDGER_GAP'
     WHERE migration_id = '001_idempotency'`
  );

  try {
    await assert.rejects(
      runMigrations(),
      (error) => error && error.code === 'MIGRATION_ORDER_GAP'
    );
  } finally {
    await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'applied', completed_at = NOW(), error_code = NULL
       WHERE migration_id = '001_idempotency'`
    );
  }
});

test('migration runner rejects non-transactional migration statements', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brain-invalid-migration-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.writeFile(
    path.join(directory, '003_nontransactional_index.sql'),
    'CREATE INDEX CONCURRENTLY invalid_probe_idx ON public.brain_entries(created_at);\n'
  );

  await assert.rejects(
    loadMigrations(directory),
    (error) => error && error.code === 'MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED'
  );
});

test('failed migration rolls back DDL and records a sanitized failure state', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_failure_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_rollback_probe (id INTEGER PRIMARY KEY);\n' +
      'SELECT 1 / 0;\n'
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const state = await client.query(
    'SELECT status, error_code FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'failed');
  assert.equal(state.rows[0].error_code, '22012');

  const relation = await client.query(
    "SELECT to_regclass('public.migration_rollback_probe') AS relation"
  );
  assert.equal(relation.rows[0].relation, null);

  await removeMigrationArtifacts(client, migrationId, ['migration_rollback_probe']);
});

test('a matching started ledger row is safely retried after an interrupted run', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_started_probe';
  const sql = 'CREATE TABLE public.migration_started_probe (id INTEGER PRIMARY KEY);\n';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });
  const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
  const client = await connectAsOwner(t);

  await client.query(
    `INSERT INTO brain_meta.schema_migrations
       (migration_id, checksum, status, started_at, completed_at, error_code, execution_mode)
     VALUES ($1, $2, 'started', NOW(), NULL, NULL, 'transactional')`,
    [migrationId, checksum]
  );

  const result = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(result, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const state = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(client, migrationId, ['migration_started_probe']);
});

test('a killed migration process leaves a retryable ledger row and releases its session lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_crash_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(3);\n' +
      'CREATE TABLE public.migration_crash_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observerUrl = new URL(process.env.MIGRATOR_DATABASE_URL);
  observerUrl.searchParams.set('application_name', 'brain_migration_crash_observer');
  const observer = new Client({ connectionString: observerUrl.toString() });
  await observer.connect();
  t.after(() => observer.end());

  const childScript = [
    "const { runMigrations } = require(" + JSON.stringify(path.resolve(__dirname, '../src/migrate')) + ");",
    "const connection = new URL(process.env.MIGRATOR_DATABASE_URL);",
    "connection.searchParams.set('application_name', 'brain_migration_crash_probe');",
    "runMigrations({ connectionString: connection.toString(), migrationsDir: process.env.TEST_MIGRATIONS_DIR })",
    "  .then(() => process.exit(0))",
    "  .catch((error) => { process.stderr.write((error && error.code) || 'MIGRATION_FAILED'); process.exit(1); });"
  ].join('\n');

  const child = spawn(process.execPath, ['-e', childScript], {
    env: {
      ...process.env,
      TEST_MIGRATIONS_DIR: directory
    },
    stdio: 'ignore'
  });

  const waitForChildExit = async () => {
    if (child.exitCode !== null || child.signalCode !== null) {
      return { code: child.exitCode, signal: child.signalCode };
    }
    return new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
  };

  const waitFor = async (predicate, description) => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE application_name = 'brain_migration_crash_probe'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return result.rows;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail('Timed out waiting for PostgreSQL state: ' + description);
  };

  let owner;
  try {
    const active = await waitFor(
      (rows) => rows.some((row) =>
        row.state === 'active' && row.query.includes('pg_sleep(3)')
      ),
      'child process to enter migration SQL after committing the started ledger row'
    );
    assert.equal(active.length, 1);
    const childPid = active[0].pid;

    child.kill('SIGKILL');
    const exit = await waitForChildExit();
    assert.equal(exit.signal, 'SIGKILL');

    await waitFor(
      (rows) => rows.every((row) => row.pid !== childPid),
      'PostgreSQL to observe the killed backend exit and release its session lock'
    );

    owner = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
    await owner.connect();
    await owner.query('SET ROLE brain_owner');

    const interrupted = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(interrupted.rows[0].status, 'started');

    const relationBeforeRetry = await owner.query(
      "SELECT to_regclass('public.migration_crash_probe') AS relation"
    );
    assert.equal(relationBeforeRetry.rows[0].relation, null);

    const retried = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retried, {
      applied: [migrationId],
      skipped: expectedMigrationIds
    });

    const recovered = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(recovered.rows[0].status, 'applied');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await waitForChildExit();
    }

    const cleanup = owner || new Client({
      connectionString: process.env.MIGRATOR_DATABASE_URL
    });
    try {
      if (!owner) {
        await cleanup.connect();
        await cleanup.query('SET ROLE brain_owner');
      }
      await removeMigrationArtifacts(cleanup, migrationId, ['migration_crash_probe']);
    } finally {
      if (owner) await owner.end();
      else await cleanup.end();
    }
  }
});

test('an acknowledged-commit loss is recovered from the atomic applied ledger row', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_ambiguous_commit_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'CREATE TABLE public.migration_commit_ambiguous_probe (id INTEGER PRIMARY KEY);\n'
  });
  const owner = await connectAsOwner(t);
  const originalQuery = Client.prototype.query;
  let migrationStatementSeen = false;
  let commitAcknowledgementLost = false;

  try {
    Client.prototype.query = async function (...args) {
      const query = typeof args[0] === 'string' ? args[0] : args[0] && args[0].text;
      const result = await originalQuery.apply(this, args);

      if (query && query.includes('CREATE TABLE public.migration_commit_ambiguous_probe')) {
        migrationStatementSeen = true;
      }

      if (
        migrationStatementSeen &&
        query &&
        query.trim().toUpperCase() === 'COMMIT' &&
        !commitAcknowledgementLost
      ) {
        commitAcknowledgementLost = true;
        throw new Error('SIMULATED_COMMIT_ACKNOWLEDGEMENT_LOSS');
      }

      return result;
    };

    try {
      await assert.rejects(
        runMigrations({ migrationsDir: directory }),
        (error) => error && error.code === 'MIGRATION_COMMIT_OUTCOME_UNKNOWN'
      );
    } finally {
      Client.prototype.query = originalQuery;
    }

    assert.equal(commitAcknowledgementLost, true);

    const ledger = await owner.query(
      'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
      [migrationId]
    );
    assert.equal(ledger.rows[0].status, 'applied');

    const relation = await owner.query(
      "SELECT to_regclass('public.migration_commit_ambiguous_probe') AS relation"
    );
    assert.equal(relation.rows[0].relation, 'migration_commit_ambiguous_probe');

    const retry = await runMigrations({ migrationsDir: directory });
    assert.deepEqual(retry, {
      applied: [],
      skipped: [...expectedMigrationIds, migrationId]
    });
  } finally {
    Client.prototype.query = originalQuery;
    await removeMigrationArtifacts(owner, migrationId, ['migration_commit_ambiguous_probe']);
  }
});

test('a failed migration can be retried unchanged after its external prerequisite is repaired', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_retry_probe';
  const sql =
    `DO $$
     BEGIN
       IF to_regclass('public.migration_retry_gate') IS NULL THEN
         RAISE EXCEPTION 'retry prerequisite is absent';
       END IF;
     END
     $$;
     CREATE TABLE public.migration_retry_probe (id INTEGER PRIMARY KEY);
    `;
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']: sql
  });

  await assert.rejects(
    runMigrations({ migrationsDir: directory }),
    (error) => error && error.code === 'MIGRATION_EXECUTION_FAILED'
  );

  const client = await connectAsOwner(t);
  const failed = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(failed.rows[0].status, 'failed');

  await client.query('CREATE TABLE public.migration_retry_gate (id INTEGER PRIMARY KEY)');
  const retried = await runMigrations({ migrationsDir: directory });
  assert.deepEqual(retried, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });

  const applied = await client.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(applied.rows[0].status, 'applied');

  await removeMigrationArtifacts(
    client,
    migrationId,
    ['migration_retry_probe', 'migration_retry_gate']
  );
});

test('concurrent migration runners serialize on the session advisory lock', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const migrationId = '900_concurrency_probe';
  const directory = await makeMigrationDirectory(t, {
    [migrationId + '.sql']:
      'SELECT pg_sleep(6);\n' +
      'CREATE TABLE public.migration_concurrency_probe (id INTEGER PRIMARY KEY);\n'
  });

  const observer = new Client({
    connectionString: process.env.MIGRATOR_DATABASE_URL
  });
  await observer.connect();
  t.after(() => observer.end());

  const waitForActivity = async (predicate, description) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const result = await observer.query(
        `SELECT pid, state, wait_event_type, wait_event, query
         FROM pg_stat_activity
         WHERE usename = 'brain_migrator'
           AND pid <> pg_backend_pid()`
      );
      if (predicate(result.rows)) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail('Timed out waiting for PostgreSQL activity: ' + description);
  };

  const firstRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.state === 'active' && row.query.includes('pg_sleep(6)')
    ),
    'first runner to hold the migration lock while executing its migration'
  );

  const secondRun = runMigrations({ migrationsDir: directory });
  await waitForActivity(
    (rows) => rows.some((row) =>
      row.wait_event_type === 'Lock' &&
      row.wait_event === 'advisory' &&
      row.query.includes('pg_advisory_lock')
    ),
    'second runner to wait on the session advisory lock'
  );

  const [first, second] = await Promise.all([firstRun, secondRun]);
  assert.deepEqual(first, {
    applied: [migrationId],
    skipped: expectedMigrationIds
  });
  assert.deepEqual(second, {
    applied: [],
    skipped: [...expectedMigrationIds, migrationId]
  });

  const owner = await connectAsOwner(t);
  const state = await owner.query(
    'SELECT status FROM brain_meta.schema_migrations WHERE migration_id = $1',
    [migrationId]
  );
  assert.equal(state.rows[0].status, 'applied');

  await removeMigrationArtifacts(owner, migrationId, ['migration_concurrency_probe']);
});

test('migration runner rejects the Runtime database identity', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async () => {
  await assert.rejects(
    runMigrations({ connectionString: process.env.DATABASE_URL }),
    (error) => error && error.code === 'MIGRATOR_ROLE_INVALID'
  );
});
