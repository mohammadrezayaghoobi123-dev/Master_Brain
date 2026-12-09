'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { Client } = require('pg');

const ADVISORY_LOCK_CLASS = 1296127041;
const ADVISORY_LOCK_OBJECT = 1;
const MIGRATION_FILE_PATTERN = /^(\d{3}_[a-z0-9_]+)\.sql$/;
const LEDGER_COLUMN_CONTRACT = [
  { column_name: 'migration_id', data_type: 'text', not_null: true, default_expression: null },
  { column_name: 'checksum', data_type: 'character(64)', not_null: true, default_expression: null },
  { column_name: 'status', data_type: 'text', not_null: true, default_expression: null },
  { column_name: 'started_at', data_type: 'timestamp with time zone', not_null: true, default_expression: 'now()' },
  { column_name: 'completed_at', data_type: 'timestamp with time zone', not_null: false, default_expression: null },
  { column_name: 'error_code', data_type: 'text', not_null: false, default_expression: null },
  { column_name: 'execution_mode', data_type: 'text', not_null: true, default_expression: null }
];
const REQUIRED_LEDGER_CHECKS = [
  ['migration_id', '~', '^[0-9]{3}_[a-z0-9_]+$'],
  ['checksum', '~', '^[0-9a-f]{64}$'],
  ['status', 'started', 'failed', 'applied'],
  ['execution_mode', 'transactional'],
  ['status', 'applied', 'completed_at', 'error_code']
];
const UNSUPPORTED_SQL_PATTERNS = [
  /^\s*(?:BEGIN|COMMIT|ROLLBACK)\s*;/im,
  /\b(?:CREATE|DROP)\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b/i,
  /\bREINDEX(?:\s+\w+)?\s+CONCURRENTLY\b/i,
  /\bVACUUM\b/i,
  /\b(?:CREATE|DROP)\s+DATABASE\b/i,
  /\bALTER\s+SYSTEM\b/i
];

function migrationError(code, cause) {
  const error = new Error(code);
  error.code = code;
  if (cause) error.cause = cause;
  return error;
}

function safeSqlState(error) {
  return typeof (error && error.code) === 'string' && /^[0-9A-Z]{5}$/.test(error.code)
    ? error.code
    : 'MIGRATION_FAILED';
}

function requiredConnectionString(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw migrationError('MIGRATOR_DATABASE_URL_REQUIRED');
  }
  return value;
}

async function loadMigrations(migrationsDir) {
  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort();

  if (sqlFiles.length === 0) {
    throw migrationError('MIGRATION_DIRECTORY_EMPTY');
  }

  const migrations = [];
  const seen = new Set();

  for (const filename of sqlFiles) {
    const match = filename.match(MIGRATION_FILE_PATTERN);
    if (!match) throw migrationError('MIGRATION_FILENAME_INVALID');

    const migrationId = match[1];
    if (seen.has(migrationId)) throw migrationError('MIGRATION_ID_DUPLICATE');
    seen.add(migrationId);

    const sql = await fs.readFile(path.join(migrationsDir, filename), 'utf8');
    if (sql.trim().length === 0) throw migrationError('MIGRATION_FILE_EMPTY');
    if (UNSUPPORTED_SQL_PATTERNS.some((pattern) => pattern.test(sql))) {
      throw migrationError('MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED');
    }

    const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
    migrations.push({
      migrationId,
      checksum,
      sql,
      executionMode: 'transactional'
    });
  }

  return migrations;
}

async function verifyMigratorIdentity(client) {
  const identity = await client.query(
    `SELECT session_user AS login_name,
            rolcanlogin,
            rolsuper,
            rolcreatedb,
            rolcreaterole,
            rolreplication,
            rolbypassrls,
            rolinherit
     FROM pg_roles
     WHERE rolname = session_user`
  );

  if (identity.rowCount !== 1) throw migrationError('MIGRATOR_ROLE_REQUIRED');
  const role = identity.rows[0];
  if (
    role.login_name !== 'brain_migrator' ||
    role.rolcanlogin !== true ||
    role.rolsuper !== false ||
    role.rolcreatedb !== false ||
    role.rolcreaterole !== false ||
    role.rolreplication !== false ||
    role.rolbypassrls !== false ||
    role.rolinherit !== false
  ) {
    throw migrationError('MIGRATOR_ROLE_INVALID');
  }

  const owner = await client.query(
    `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
            rolreplication, rolbypassrls
     FROM pg_roles
     WHERE rolname = 'brain_owner'`
  );
  if (
    owner.rowCount !== 1 ||
    owner.rows[0].rolcanlogin !== false ||
    owner.rows[0].rolsuper !== false ||
    owner.rows[0].rolcreatedb !== false ||
    owner.rows[0].rolcreaterole !== false ||
    owner.rows[0].rolreplication !== false ||
    owner.rows[0].rolbypassrls !== false
  ) {
    throw migrationError('MIGRATION_OWNER_ROLE_INVALID');
  }

  const membership = await client.query(
    `SELECT inherit_option, set_option, admin_option
     FROM pg_auth_members
     WHERE member = (SELECT oid FROM pg_roles WHERE rolname = 'brain_migrator')
       AND roleid = (SELECT oid FROM pg_roles WHERE rolname = 'brain_owner')`
  );
  if (
    membership.rowCount !== 1 ||
    membership.rows[0].inherit_option !== false ||
    membership.rows[0].set_option !== true ||
    membership.rows[0].admin_option !== false
  ) {
    throw migrationError('MIGRATOR_MEMBERSHIP_INVALID');
  }

  const membershipCount = await client.query(
    `SELECT COUNT(*)::int AS count
     FROM pg_auth_members
     WHERE member = (SELECT oid FROM pg_roles WHERE rolname = 'brain_migrator')`
  );
  if (membershipCount.rows[0].count !== 1) {
    throw migrationError('MIGRATOR_EXTRA_ROLE_MEMBERSHIP');
  }
}

function validateMigrationLedgerSchema(columns, constraints) {
  const invalid = (detail) => {
    const error = migrationError('MIGRATION_LEDGER_SCHEMA_INVALID');
    error.details = detail;
    throw error;
  };

  if (
    !Array.isArray(columns) ||
    columns.length !== LEDGER_COLUMN_CONTRACT.length
  ) {
    invalid('LEDGER_COLUMN_SET_MISMATCH');
  }

  if (
    !Array.isArray(constraints) ||
    constraints.length !== 6 ||
    constraints.some((constraint) => !constraint || constraint.validated !== true)
  ) {
    invalid('LEDGER_CONSTRAINT_SET_INVALID');
  }

  for (let index = 0; index < LEDGER_COLUMN_CONTRACT.length; index += 1) {
    const expected = LEDGER_COLUMN_CONTRACT[index];
    const actual = columns[index];
    const actualDefault = actual && actual.default_expression !== null
      ? String(actual.default_expression).trim().toLowerCase()
      : null;

    if (
      !actual ||
      actual.column_name !== expected.column_name ||
      actual.data_type !== expected.data_type ||
      actual.not_null !== expected.not_null ||
      actualDefault !== expected.default_expression
    ) {
      invalid('LEDGER_COLUMN_CONTRACT_' + expected.column_name.toUpperCase());
    }
  }

  const hasPrimaryKey = constraints.some((constraint) =>
    constraint.contype === 'p' &&
    typeof constraint.definition === 'string' &&
    constraint.definition.trim().toLowerCase().replace(/"/g, '') === 'primary key (migration_id)'
  );
  if (!hasPrimaryKey) invalid('LEDGER_PRIMARY_KEY_MISSING');

  const checkDefinitions = constraints
    .filter((constraint) => constraint.contype === 'c' && typeof constraint.definition === 'string')
    .map((constraint) => constraint.definition.toLowerCase().replace(/\s+/g, ' '));

  for (const requiredParts of REQUIRED_LEDGER_CHECKS) {
    const present = checkDefinitions.some((definition) =>
      requiredParts.every((part) => definition.includes(part))
    );
    if (!present) invalid('LEDGER_CHECK_MISSING_' + requiredParts[0].toUpperCase());
  }

  return true;
}

async function ensureMigrationLedger(client) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS brain_meta.schema_migrations (
       migration_id TEXT PRIMARY KEY
         CHECK (migration_id ~ '^[0-9]{3}_[a-z0-9_]+$'),
       checksum CHAR(64) NOT NULL
         CHECK (checksum ~ '^[0-9a-f]{64}$'),
       status TEXT NOT NULL
         CHECK (status IN ('started', 'failed', 'applied')),
       started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
       completed_at TIMESTAMPTZ,
       error_code TEXT,
       execution_mode TEXT NOT NULL
         CHECK (execution_mode = 'transactional'),
       CHECK (status <> 'applied' OR (completed_at IS NOT NULL AND error_code IS NULL))
     )`
  );

  const owner = await client.query(
    `SELECT pg_get_userbyid(relowner) AS owner
     FROM pg_class
     WHERE oid = 'brain_meta.schema_migrations'::regclass`
  );
  if (owner.rowCount !== 1 || owner.rows[0].owner !== 'brain_owner') {
    throw migrationError('MIGRATION_LEDGER_OWNER_INVALID');
  }

  await client.query(
    'REVOKE ALL PRIVILEGES ON TABLE brain_meta.schema_migrations FROM PUBLIC, brain_runtime, brain_migrator'
  );


  const columns = await client.query(
    `SELECT attribute.attname AS column_name,
            format_type(attribute.atttypid, attribute.atttypmod) AS data_type,
            attribute.attnotnull AS not_null,
            pg_get_expr(defaults.adbin, defaults.adrelid) AS default_expression
     FROM pg_attribute AS attribute
     LEFT JOIN pg_attrdef AS defaults
       ON defaults.adrelid = attribute.attrelid
      AND defaults.adnum = attribute.attnum
     WHERE attribute.attrelid = 'brain_meta.schema_migrations'::regclass
       AND attribute.attnum > 0
       AND NOT attribute.attisdropped
     ORDER BY attribute.attnum`
  );

  const constraints = await client.query(
    `SELECT constraint_row.contype,
            pg_get_constraintdef(constraint_row.oid) AS definition,
            constraint_row.convalidated AS validated
     FROM pg_constraint AS constraint_row
     WHERE constraint_row.conrelid = 'brain_meta.schema_migrations'::regclass`
  );

  validateMigrationLedgerSchema(columns.rows, constraints.rows);

}

async function readLedger(client) {
  const result = await client.query(
    `SELECT migration_id, checksum, status
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );
  return new Map(result.rows.map((row) => [row.migration_id, row]));
}

function validateLedgerAgainstFiles(migrations, ledger) {
  const migrationIds = new Set(migrations.map((migration) => migration.migrationId));

  for (const row of ledger.values()) {
    if (!migrationIds.has(row.migration_id)) {
      throw migrationError('MIGRATION_FILE_MISSING');
    }
  }

  let unappliedSeen = false;
  for (const migration of migrations) {
    const row = ledger.get(migration.migrationId);
    if (!row || row.status !== 'applied') {
      unappliedSeen = true;
      continue;
    }
    if (row.checksum.trim() !== migration.checksum) {
      throw migrationError('MIGRATION_CHECKSUM_MISMATCH');
    }
    if (unappliedSeen) throw migrationError('MIGRATION_ORDER_GAP');
  }
}

async function markMigrationStarted(client, migration) {
  await client.query('BEGIN');
  try {
    const existing = await client.query(
      `SELECT checksum, status
       FROM brain_meta.schema_migrations
       WHERE migration_id = $1
       FOR UPDATE`,
      [migration.migrationId]
    );

    if (existing.rowCount === 1 && existing.rows[0].checksum.trim() !== migration.checksum) {
      throw migrationError('MIGRATION_CHECKSUM_MISMATCH');
    }

    if (existing.rowCount === 1 && existing.rows[0].status === 'applied') {
      await client.query('COMMIT');
      return false;
    }

    if (existing.rowCount === 0) {
      await client.query(
        `INSERT INTO brain_meta.schema_migrations
           (migration_id, checksum, status, started_at, completed_at, error_code, execution_mode)
         VALUES ($1, $2, 'started', NOW(), NULL, NULL, 'transactional')`,
        [migration.migrationId, migration.checksum]
      );
    } else {
      await client.query(
        `UPDATE brain_meta.schema_migrations
         SET status = 'started',
             started_at = NOW(),
             completed_at = NULL,
             error_code = NULL,
             execution_mode = 'transactional'
         WHERE migration_id = $1 AND checksum = $2`,
        [migration.migrationId, migration.checksum]
      );
    }

    await client.query('COMMIT');
    return true;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original migration error.
    }
    throw error;
  }
}

async function markMigrationFailed(client, migration, error) {
  await client.query('BEGIN');
  try {
    await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'failed',
           completed_at = NOW(),
           error_code = $3
       WHERE migration_id = $1 AND checksum = $2`,
      [migration.migrationId, migration.checksum, safeSqlState(error)]
    );
    await client.query('COMMIT');
  } catch {
    try {
      await client.query('ROLLBACK');
    } catch {
      // A disconnected session leaves the durable started state for safe retry.
    }
  }
}

async function applyMigration(client, migration) {
  const shouldApply = await markMigrationStarted(client, migration);
  if (!shouldApply) return false;

  let transactionStarted = false;
  try {
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query(migration.sql);

    const applied = await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'applied',
           completed_at = NOW(),
           error_code = NULL,
           execution_mode = 'transactional'
       WHERE migration_id = $1
         AND checksum = $2
         AND status = 'started'`,
      [migration.migrationId, migration.checksum]
    );
    if (applied.rowCount !== 1) {
      throw migrationError('MIGRATION_LEDGER_WRITE_FAILED');
    }
  } catch (error) {
    let rolledBack = false;
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
        rolledBack = true;
      } catch {
        // Keep the durable started state if transaction outcome is uncertain.
      }
    }
    if (rolledBack) await markMigrationFailed(client, migration, error);
    throw migrationError('MIGRATION_EXECUTION_FAILED', error);
  }

  try {
    await client.query('COMMIT');
    return true;
  } catch (error) {
    // COMMIT outcome can be ambiguous after a connection failure. Do not mark failed:
    // a retry will inspect the atomic ledger row and either skip or safely re-run.
    throw migrationError('MIGRATION_COMMIT_OUTCOME_UNKNOWN', error);
  }
}

async function runMigrations(options = {}) {
  const connectionString = requiredConnectionString(
    options.connectionString || process.env.MIGRATOR_DATABASE_URL
  );
  const migrationsDir = options.migrationsDir || path.resolve(__dirname, '..', 'migrations');
  const migrations = await loadMigrations(migrationsDir);
  const client = new Client({ connectionString });
  let connected = false;
  let lockAcquired = false;

  try {
    await client.connect();
    connected = true;

    await verifyMigratorIdentity(client);
    await client.query(
      'SELECT pg_advisory_lock($1::integer, $2::integer)',
      [ADVISORY_LOCK_CLASS, ADVISORY_LOCK_OBJECT]
    );
    lockAcquired = true;

    await client.query('SET ROLE brain_owner');
    await client.query('SET search_path TO pg_catalog, public');
    const currentRole = await client.query('SELECT current_user AS role_name');
    if (currentRole.rows[0].role_name !== 'brain_owner') {
      throw migrationError('MIGRATION_OWNER_ROLE_NOT_ACTIVE');
    }

    await ensureMigrationLedger(client);
    const ledger = await readLedger(client);
    validateLedgerAgainstFiles(migrations, ledger);

    const applied = [];
    const skipped = [];

    for (const migration of migrations) {
      const existing = ledger.get(migration.migrationId);
      if (existing && existing.status === 'applied') {
        skipped.push(migration.migrationId);
        continue;
      }

      const didApply = await applyMigration(client, migration);
      if (didApply) applied.push(migration.migrationId);
      else skipped.push(migration.migrationId);
    }

    return { applied, skipped };
  } finally {
    if (connected && lockAcquired) {
      try {
        await client.query(
          'SELECT pg_advisory_unlock($1::integer, $2::integer)',
          [ADVISORY_LOCK_CLASS, ADVISORY_LOCK_OBJECT]
        );
      } catch {
        // Closing the dedicated session releases a remaining advisory lock.
      }
    }
    if (connected) {
      try {
        await client.end();
      } catch {
        // Preserve the primary migration result.
      }
    }
  }
}

if (require.main === module) {
  runMigrations()
    .then((result) => {
      process.stdout.write(
        'Migrations completed: ' +
        result.applied.length + ' applied, ' +
        result.skipped.length + ' already applied.\n'
      );
    })
    .catch((error) => {
      const code = /^[A-Z0-9_]+$/.test(error && error.code || '')
        ? error.code
        : 'MIGRATION_FAILED';
      const detail = error && typeof error.details === 'string' && /^[A-Z0-9_]+$/.test(error.details)
        ? ' (' + error.details + ')'
        : '';
      process.stderr.write('Migration runner failed: ' + code + detail + '\n');
      process.exitCode = 1;
    });
}

module.exports = {
  runMigrations,
  loadMigrations,
  validateLedgerAgainstFiles
};
],
  ['checksum', '~', '^[0-9a-f]{64}
  ['status', 'started', 'failed', 'applied'],
  ['execution_mode', 'transactional'],
  ['status', 'applied', 'completed_at', 'error_code']
];
const UNSUPPORTED_SQL_PATTERNS = [
  /^\s*(?:BEGIN|COMMIT|ROLLBACK)\s*;/im,
  /\b(?:CREATE|DROP)\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b/i,
  /\bREINDEX(?:\s+\w+)?\s+CONCURRENTLY\b/i,
  /\bVACUUM\b/i,
  /\b(?:CREATE|DROP)\s+DATABASE\b/i,
  /\bALTER\s+SYSTEM\b/i
];

function migrationError(code, cause) {
  const error = new Error(code);
  error.code = code;
  if (cause) error.cause = cause;
  return error;
}

function safeSqlState(error) {
  return typeof (error && error.code) === 'string' && /^[0-9A-Z]{5}$/.test(error.code)
    ? error.code
    : 'MIGRATION_FAILED';
}

function requiredConnectionString(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw migrationError('MIGRATOR_DATABASE_URL_REQUIRED');
  }
  return value;
}

async function loadMigrations(migrationsDir) {
  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort();

  if (sqlFiles.length === 0) {
    throw migrationError('MIGRATION_DIRECTORY_EMPTY');
  }

  const migrations = [];
  const seen = new Set();

  for (const filename of sqlFiles) {
    const match = filename.match(MIGRATION_FILE_PATTERN);
    if (!match) throw migrationError('MIGRATION_FILENAME_INVALID');

    const migrationId = match[1];
    if (seen.has(migrationId)) throw migrationError('MIGRATION_ID_DUPLICATE');
    seen.add(migrationId);

    const sql = await fs.readFile(path.join(migrationsDir, filename), 'utf8');
    if (sql.trim().length === 0) throw migrationError('MIGRATION_FILE_EMPTY');
    if (UNSUPPORTED_SQL_PATTERNS.some((pattern) => pattern.test(sql))) {
      throw migrationError('MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED');
    }

    const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
    migrations.push({
      migrationId,
      checksum,
      sql,
      executionMode: 'transactional'
    });
  }

  return migrations;
}

async function verifyMigratorIdentity(client) {
  const identity = await client.query(
    `SELECT session_user AS login_name,
            rolcanlogin,
            rolsuper,
            rolcreatedb,
            rolcreaterole,
            rolreplication,
            rolbypassrls,
            rolinherit
     FROM pg_roles
     WHERE rolname = session_user`
  );

  if (identity.rowCount !== 1) throw migrationError('MIGRATOR_ROLE_REQUIRED');
  const role = identity.rows[0];
  if (
    role.login_name !== 'brain_migrator' ||
    role.rolcanlogin !== true ||
    role.rolsuper !== false ||
    role.rolcreatedb !== false ||
    role.rolcreaterole !== false ||
    role.rolreplication !== false ||
    role.rolbypassrls !== false ||
    role.rolinherit !== false
  ) {
    throw migrationError('MIGRATOR_ROLE_INVALID');
  }

  const owner = await client.query(
    `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
            rolreplication, rolbypassrls
     FROM pg_roles
     WHERE rolname = 'brain_owner'`
  );
  if (
    owner.rowCount !== 1 ||
    owner.rows[0].rolcanlogin !== false ||
    owner.rows[0].rolsuper !== false ||
    owner.rows[0].rolcreatedb !== false ||
    owner.rows[0].rolcreaterole !== false ||
    owner.rows[0].rolreplication !== false ||
    owner.rows[0].rolbypassrls !== false
  ) {
    throw migrationError('MIGRATION_OWNER_ROLE_INVALID');
  }

  const membership = await client.query(
    `SELECT inherit_option, set_option, admin_option
     FROM pg_auth_members
     WHERE member = (SELECT oid FROM pg_roles WHERE rolname = 'brain_migrator')
       AND roleid = (SELECT oid FROM pg_roles WHERE rolname = 'brain_owner')`
  );
  if (
    membership.rowCount !== 1 ||
    membership.rows[0].inherit_option !== false ||
    membership.rows[0].set_option !== true ||
    membership.rows[0].admin_option !== false
  ) {
    throw migrationError('MIGRATOR_MEMBERSHIP_INVALID');
  }

  const membershipCount = await client.query(
    `SELECT COUNT(*)::int AS count
     FROM pg_auth_members
     WHERE member = (SELECT oid FROM pg_roles WHERE rolname = 'brain_migrator')`
  );
  if (membershipCount.rows[0].count !== 1) {
    throw migrationError('MIGRATOR_EXTRA_ROLE_MEMBERSHIP');
  }
}

function validateMigrationLedgerSchema(columns, constraints) {
  const invalid = (detail) => {
    const error = migrationError('MIGRATION_LEDGER_SCHEMA_INVALID');
    error.details = detail;
    throw error;
  };

  if (
    !Array.isArray(columns) ||
    columns.length !== LEDGER_COLUMN_CONTRACT.length ||
    !Array.isArray(constraints)
  ) {
    invalid('LEDGER_COLUMN_SET_MISMATCH');
  }

  for (let index = 0; index < LEDGER_COLUMN_CONTRACT.length; index += 1) {
    const expected = LEDGER_COLUMN_CONTRACT[index];
    const actual = columns[index];
    const actualDefault = actual && actual.default_expression !== null
      ? String(actual.default_expression).trim().toLowerCase()
      : null;

    if (
      !actual ||
      actual.column_name !== expected.column_name ||
      actual.data_type !== expected.data_type ||
      actual.not_null !== expected.not_null ||
      actualDefault !== expected.default_expression
    ) {
      invalid('LEDGER_COLUMN_CONTRACT_' + expected.column_name.toUpperCase());
    }
  }

  const hasPrimaryKey = constraints.some((constraint) =>
    constraint.contype === 'p' &&
    typeof constraint.definition === 'string' &&
    constraint.definition.trim().toLowerCase().replace(/"/g, '') === 'primary key (migration_id)'
  );
  if (!hasPrimaryKey) invalid('LEDGER_PRIMARY_KEY_MISSING');

  const checkDefinitions = constraints
    .filter((constraint) => constraint.contype === 'c' && typeof constraint.definition === 'string')
    .map((constraint) => constraint.definition.toLowerCase().replace(/\\s+/g, ' '));

  for (const requiredParts of REQUIRED_LEDGER_CHECKS) {
    const present = checkDefinitions.some((definition) =>
      requiredParts.every((part) => definition.includes(part))
    );
    if (!present) invalid('LEDGER_CHECK_MISSING_' + requiredParts[0].toUpperCase());
  }

  return true;
}

async function ensureMigrationLedger(client) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS brain_meta.schema_migrations (
       migration_id TEXT PRIMARY KEY
         CHECK (migration_id ~ '^[0-9]{3}_[a-z0-9_]+$'),
       checksum CHAR(64) NOT NULL
         CHECK (checksum ~ '^[0-9a-f]{64}$'),
       status TEXT NOT NULL
         CHECK (status IN ('started', 'failed', 'applied')),
       started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
       completed_at TIMESTAMPTZ,
       error_code TEXT,
       execution_mode TEXT NOT NULL
         CHECK (execution_mode = 'transactional'),
       CHECK (status <> 'applied' OR (completed_at IS NOT NULL AND error_code IS NULL))
     )`
  );

  const owner = await client.query(
    `SELECT pg_get_userbyid(relowner) AS owner
     FROM pg_class
     WHERE oid = 'brain_meta.schema_migrations'::regclass`
  );
  if (owner.rowCount !== 1 || owner.rows[0].owner !== 'brain_owner') {
    throw migrationError('MIGRATION_LEDGER_OWNER_INVALID');
  }

  const columns = await client.query(
    `SELECT attribute.attname AS column_name,
            format_type(attribute.atttypid, attribute.atttypmod) AS data_type,
            attribute.attnotnull AS not_null,
            pg_get_expr(defaults.adbin, defaults.adrelid) AS default_expression
     FROM pg_attribute AS attribute
     LEFT JOIN pg_attrdef AS defaults
       ON defaults.adrelid = attribute.attrelid
      AND defaults.adnum = attribute.attnum
     WHERE attribute.attrelid = 'brain_meta.schema_migrations'::regclass
       AND attribute.attnum > 0
       AND NOT attribute.attisdropped
     ORDER BY attribute.attnum`
  );

  const constraints = await client.query(
    `SELECT constraint_row.contype,
            pg_get_constraintdef(constraint_row.oid) AS definition
     FROM pg_constraint AS constraint_row
     WHERE constraint_row.conrelid = 'brain_meta.schema_migrations'::regclass`
  );

  validateMigrationLedgerSchema(columns.rows, constraints.rows);

  await client.query(
    'REVOKE ALL PRIVILEGES ON TABLE brain_meta.schema_migrations FROM PUBLIC, brain_runtime, brain_migrator'
  );
}

async function readLedger(client) {
  const result = await client.query(
    `SELECT migration_id, checksum, status
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );
  return new Map(result.rows.map((row) => [row.migration_id, row]));
}

function validateLedgerAgainstFiles(migrations, ledger) {
  const migrationIds = new Set(migrations.map((migration) => migration.migrationId));

  for (const row of ledger.values()) {
    if (!migrationIds.has(row.migration_id)) {
      throw migrationError('MIGRATION_FILE_MISSING');
    }
  }

  let unappliedSeen = false;
  for (const migration of migrations) {
    const row = ledger.get(migration.migrationId);
    if (!row || row.status !== 'applied') {
      unappliedSeen = true;
      continue;
    }
    if (row.checksum.trim() !== migration.checksum) {
      throw migrationError('MIGRATION_CHECKSUM_MISMATCH');
    }
    if (unappliedSeen) throw migrationError('MIGRATION_ORDER_GAP');
  }
}

async function markMigrationStarted(client, migration) {
  await client.query('BEGIN');
  try {
    const existing = await client.query(
      `SELECT checksum, status
       FROM brain_meta.schema_migrations
       WHERE migration_id = $1
       FOR UPDATE`,
      [migration.migrationId]
    );

    if (existing.rowCount === 1 && existing.rows[0].checksum.trim() !== migration.checksum) {
      throw migrationError('MIGRATION_CHECKSUM_MISMATCH');
    }

    if (existing.rowCount === 1 && existing.rows[0].status === 'applied') {
      await client.query('COMMIT');
      return false;
    }

    if (existing.rowCount === 0) {
      await client.query(
        `INSERT INTO brain_meta.schema_migrations
           (migration_id, checksum, status, started_at, completed_at, error_code, execution_mode)
         VALUES ($1, $2, 'started', NOW(), NULL, NULL, 'transactional')`,
        [migration.migrationId, migration.checksum]
      );
    } else {
      await client.query(
        `UPDATE brain_meta.schema_migrations
         SET status = 'started',
             started_at = NOW(),
             completed_at = NULL,
             error_code = NULL,
             execution_mode = 'transactional'
         WHERE migration_id = $1 AND checksum = $2`,
        [migration.migrationId, migration.checksum]
      );
    }

    await client.query('COMMIT');
    return true;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original migration error.
    }
    throw error;
  }
}

async function markMigrationFailed(client, migration, error) {
  await client.query('BEGIN');
  try {
    await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'failed',
           completed_at = NOW(),
           error_code = $3
       WHERE migration_id = $1 AND checksum = $2`,
      [migration.migrationId, migration.checksum, safeSqlState(error)]
    );
    await client.query('COMMIT');
  } catch {
    try {
      await client.query('ROLLBACK');
    } catch {
      // A disconnected session leaves the durable started state for safe retry.
    }
  }
}

async function applyMigration(client, migration) {
  const shouldApply = await markMigrationStarted(client, migration);
  if (!shouldApply) return false;

  let transactionStarted = false;
  try {
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query(migration.sql);

    const applied = await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'applied',
           completed_at = NOW(),
           error_code = NULL,
           execution_mode = 'transactional'
       WHERE migration_id = $1
         AND checksum = $2
         AND status = 'started'`,
      [migration.migrationId, migration.checksum]
    );
    if (applied.rowCount !== 1) {
      throw migrationError('MIGRATION_LEDGER_WRITE_FAILED');
    }
  } catch (error) {
    let rolledBack = false;
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
        rolledBack = true;
      } catch {
        // Keep the durable started state if transaction outcome is uncertain.
      }
    }
    if (rolledBack) await markMigrationFailed(client, migration, error);
    throw migrationError('MIGRATION_EXECUTION_FAILED', error);
  }

  try {
    await client.query('COMMIT');
    return true;
  } catch (error) {
    // COMMIT outcome can be ambiguous after a connection failure. Do not mark failed:
    // a retry will inspect the atomic ledger row and either skip or safely re-run.
    throw migrationError('MIGRATION_COMMIT_OUTCOME_UNKNOWN', error);
  }
}

async function runMigrations(options = {}) {
  const connectionString = requiredConnectionString(
    options.connectionString || process.env.MIGRATOR_DATABASE_URL
  );
  const migrationsDir = options.migrationsDir || path.resolve(__dirname, '..', 'migrations');
  const migrations = await loadMigrations(migrationsDir);
  const client = new Client({ connectionString });
  let connected = false;
  let lockAcquired = false;

  try {
    await client.connect();
    connected = true;

    await verifyMigratorIdentity(client);
    await client.query(
      'SELECT pg_advisory_lock($1::integer, $2::integer)',
      [ADVISORY_LOCK_CLASS, ADVISORY_LOCK_OBJECT]
    );
    lockAcquired = true;

    await client.query('SET ROLE brain_owner');
    await client.query('SET search_path TO pg_catalog, public');
    const currentRole = await client.query('SELECT current_user AS role_name');
    if (currentRole.rows[0].role_name !== 'brain_owner') {
      throw migrationError('MIGRATION_OWNER_ROLE_NOT_ACTIVE');
    }

    await ensureMigrationLedger(client);
    const ledger = await readLedger(client);
    validateLedgerAgainstFiles(migrations, ledger);

    const applied = [];
    const skipped = [];

    for (const migration of migrations) {
      const existing = ledger.get(migration.migrationId);
      if (existing && existing.status === 'applied') {
        skipped.push(migration.migrationId);
        continue;
      }

      const didApply = await applyMigration(client, migration);
      if (didApply) applied.push(migration.migrationId);
      else skipped.push(migration.migrationId);
    }

    return { applied, skipped };
  } finally {
    if (connected && lockAcquired) {
      try {
        await client.query(
          'SELECT pg_advisory_unlock($1::integer, $2::integer)',
          [ADVISORY_LOCK_CLASS, ADVISORY_LOCK_OBJECT]
        );
      } catch {
        // Closing the dedicated session releases a remaining advisory lock.
      }
    }
    if (connected) {
      try {
        await client.end();
      } catch {
        // Preserve the primary migration result.
      }
    }
  }
}

if (require.main === module) {
  runMigrations()
    .then((result) => {
      process.stdout.write(
        'Migrations completed: ' +
        result.applied.length + ' applied, ' +
        result.skipped.length + ' already applied.\n'
      );
    })
    .catch((error) => {
      const code = /^[A-Z0-9_]+$/.test(error && error.code || '')
        ? error.code
        : 'MIGRATION_FAILED';
      const detail = error && typeof error.details === 'string' && /^[A-Z0-9_]+$/.test(error.details)
        ? ' (' + error.details + ')'
        : '';
      process.stderr.write('Migration runner failed: ' + code + detail + '\n');
      process.exitCode = 1;
    });
}

module.exports = {
  runMigrations,
  loadMigrations,
  validateLedgerAgainstFiles
};
],
  ['status', 'started', 'failed', 'applied'],
  ['execution_mode', 'transactional'],
  ['status', 'applied', 'completed_at', 'error_code']
];
const UNSUPPORTED_SQL_PATTERNS = [
  /^\s*(?:BEGIN|COMMIT|ROLLBACK)\s*;/im,
  /\b(?:CREATE|DROP)\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b/i,
  /\bREINDEX(?:\s+\w+)?\s+CONCURRENTLY\b/i,
  /\bVACUUM\b/i,
  /\b(?:CREATE|DROP)\s+DATABASE\b/i,
  /\bALTER\s+SYSTEM\b/i
];

function migrationError(code, cause) {
  const error = new Error(code);
  error.code = code;
  if (cause) error.cause = cause;
  return error;
}

function safeSqlState(error) {
  return typeof (error && error.code) === 'string' && /^[0-9A-Z]{5}$/.test(error.code)
    ? error.code
    : 'MIGRATION_FAILED';
}

function requiredConnectionString(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw migrationError('MIGRATOR_DATABASE_URL_REQUIRED');
  }
  return value;
}

async function loadMigrations(migrationsDir) {
  const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort();

  if (sqlFiles.length === 0) {
    throw migrationError('MIGRATION_DIRECTORY_EMPTY');
  }

  const migrations = [];
  const seen = new Set();

  for (const filename of sqlFiles) {
    const match = filename.match(MIGRATION_FILE_PATTERN);
    if (!match) throw migrationError('MIGRATION_FILENAME_INVALID');

    const migrationId = match[1];
    if (seen.has(migrationId)) throw migrationError('MIGRATION_ID_DUPLICATE');
    seen.add(migrationId);

    const sql = await fs.readFile(path.join(migrationsDir, filename), 'utf8');
    if (sql.trim().length === 0) throw migrationError('MIGRATION_FILE_EMPTY');
    if (UNSUPPORTED_SQL_PATTERNS.some((pattern) => pattern.test(sql))) {
      throw migrationError('MIGRATION_NON_TRANSACTIONAL_SQL_UNSUPPORTED');
    }

    const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
    migrations.push({
      migrationId,
      checksum,
      sql,
      executionMode: 'transactional'
    });
  }

  return migrations;
}

async function verifyMigratorIdentity(client) {
  const identity = await client.query(
    `SELECT session_user AS login_name,
            rolcanlogin,
            rolsuper,
            rolcreatedb,
            rolcreaterole,
            rolreplication,
            rolbypassrls,
            rolinherit
     FROM pg_roles
     WHERE rolname = session_user`
  );

  if (identity.rowCount !== 1) throw migrationError('MIGRATOR_ROLE_REQUIRED');
  const role = identity.rows[0];
  if (
    role.login_name !== 'brain_migrator' ||
    role.rolcanlogin !== true ||
    role.rolsuper !== false ||
    role.rolcreatedb !== false ||
    role.rolcreaterole !== false ||
    role.rolreplication !== false ||
    role.rolbypassrls !== false ||
    role.rolinherit !== false
  ) {
    throw migrationError('MIGRATOR_ROLE_INVALID');
  }

  const owner = await client.query(
    `SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
            rolreplication, rolbypassrls
     FROM pg_roles
     WHERE rolname = 'brain_owner'`
  );
  if (
    owner.rowCount !== 1 ||
    owner.rows[0].rolcanlogin !== false ||
    owner.rows[0].rolsuper !== false ||
    owner.rows[0].rolcreatedb !== false ||
    owner.rows[0].rolcreaterole !== false ||
    owner.rows[0].rolreplication !== false ||
    owner.rows[0].rolbypassrls !== false
  ) {
    throw migrationError('MIGRATION_OWNER_ROLE_INVALID');
  }

  const membership = await client.query(
    `SELECT inherit_option, set_option, admin_option
     FROM pg_auth_members
     WHERE member = (SELECT oid FROM pg_roles WHERE rolname = 'brain_migrator')
       AND roleid = (SELECT oid FROM pg_roles WHERE rolname = 'brain_owner')`
  );
  if (
    membership.rowCount !== 1 ||
    membership.rows[0].inherit_option !== false ||
    membership.rows[0].set_option !== true ||
    membership.rows[0].admin_option !== false
  ) {
    throw migrationError('MIGRATOR_MEMBERSHIP_INVALID');
  }

  const membershipCount = await client.query(
    `SELECT COUNT(*)::int AS count
     FROM pg_auth_members
     WHERE member = (SELECT oid FROM pg_roles WHERE rolname = 'brain_migrator')`
  );
  if (membershipCount.rows[0].count !== 1) {
    throw migrationError('MIGRATOR_EXTRA_ROLE_MEMBERSHIP');
  }
}

function validateMigrationLedgerSchema(columns, constraints) {
  const invalid = (detail) => {
    const error = migrationError('MIGRATION_LEDGER_SCHEMA_INVALID');
    error.details = detail;
    throw error;
  };

  if (
    !Array.isArray(columns) ||
    columns.length !== LEDGER_COLUMN_CONTRACT.length ||
    !Array.isArray(constraints)
  ) {
    invalid('LEDGER_COLUMN_SET_MISMATCH');
  }

  for (let index = 0; index < LEDGER_COLUMN_CONTRACT.length; index += 1) {
    const expected = LEDGER_COLUMN_CONTRACT[index];
    const actual = columns[index];
    const actualDefault = actual && actual.default_expression !== null
      ? String(actual.default_expression).trim().toLowerCase()
      : null;

    if (
      !actual ||
      actual.column_name !== expected.column_name ||
      actual.data_type !== expected.data_type ||
      actual.not_null !== expected.not_null ||
      actualDefault !== expected.default_expression
    ) {
      invalid('LEDGER_COLUMN_CONTRACT_' + expected.column_name.toUpperCase());
    }
  }

  const hasPrimaryKey = constraints.some((constraint) =>
    constraint.contype === 'p' &&
    typeof constraint.definition === 'string' &&
    constraint.definition.trim().toLowerCase().replace(/"/g, '') === 'primary key (migration_id)'
  );
  if (!hasPrimaryKey) invalid('LEDGER_PRIMARY_KEY_MISSING');

  const checkDefinitions = constraints
    .filter((constraint) => constraint.contype === 'c' && typeof constraint.definition === 'string')
    .map((constraint) => constraint.definition.toLowerCase().replace(/\\s+/g, ' '));

  for (const requiredParts of REQUIRED_LEDGER_CHECKS) {
    const present = checkDefinitions.some((definition) =>
      requiredParts.every((part) => definition.includes(part))
    );
    if (!present) invalid('LEDGER_CHECK_MISSING_' + requiredParts[0].toUpperCase());
  }

  return true;
}

async function ensureMigrationLedger(client) {
  await client.query(
    `CREATE TABLE IF NOT EXISTS brain_meta.schema_migrations (
       migration_id TEXT PRIMARY KEY
         CHECK (migration_id ~ '^[0-9]{3}_[a-z0-9_]+$'),
       checksum CHAR(64) NOT NULL
         CHECK (checksum ~ '^[0-9a-f]{64}$'),
       status TEXT NOT NULL
         CHECK (status IN ('started', 'failed', 'applied')),
       started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
       completed_at TIMESTAMPTZ,
       error_code TEXT,
       execution_mode TEXT NOT NULL
         CHECK (execution_mode = 'transactional'),
       CHECK (status <> 'applied' OR (completed_at IS NOT NULL AND error_code IS NULL))
     )`
  );

  const owner = await client.query(
    `SELECT pg_get_userbyid(relowner) AS owner
     FROM pg_class
     WHERE oid = 'brain_meta.schema_migrations'::regclass`
  );
  if (owner.rowCount !== 1 || owner.rows[0].owner !== 'brain_owner') {
    throw migrationError('MIGRATION_LEDGER_OWNER_INVALID');
  }

  const columns = await client.query(
    `SELECT attribute.attname AS column_name,
            format_type(attribute.atttypid, attribute.atttypmod) AS data_type,
            attribute.attnotnull AS not_null,
            pg_get_expr(defaults.adbin, defaults.adrelid) AS default_expression
     FROM pg_attribute AS attribute
     LEFT JOIN pg_attrdef AS defaults
       ON defaults.adrelid = attribute.attrelid
      AND defaults.adnum = attribute.attnum
     WHERE attribute.attrelid = 'brain_meta.schema_migrations'::regclass
       AND attribute.attnum > 0
       AND NOT attribute.attisdropped
     ORDER BY attribute.attnum`
  );

  const constraints = await client.query(
    `SELECT constraint_row.contype,
            pg_get_constraintdef(constraint_row.oid) AS definition
     FROM pg_constraint AS constraint_row
     WHERE constraint_row.conrelid = 'brain_meta.schema_migrations'::regclass`
  );

  validateMigrationLedgerSchema(columns.rows, constraints.rows);

  await client.query(
    'REVOKE ALL PRIVILEGES ON TABLE brain_meta.schema_migrations FROM PUBLIC, brain_runtime, brain_migrator'
  );
}

async function readLedger(client) {
  const result = await client.query(
    `SELECT migration_id, checksum, status
     FROM brain_meta.schema_migrations
     ORDER BY migration_id`
  );
  return new Map(result.rows.map((row) => [row.migration_id, row]));
}

function validateLedgerAgainstFiles(migrations, ledger) {
  const migrationIds = new Set(migrations.map((migration) => migration.migrationId));

  for (const row of ledger.values()) {
    if (!migrationIds.has(row.migration_id)) {
      throw migrationError('MIGRATION_FILE_MISSING');
    }
  }

  let unappliedSeen = false;
  for (const migration of migrations) {
    const row = ledger.get(migration.migrationId);
    if (!row || row.status !== 'applied') {
      unappliedSeen = true;
      continue;
    }
    if (row.checksum.trim() !== migration.checksum) {
      throw migrationError('MIGRATION_CHECKSUM_MISMATCH');
    }
    if (unappliedSeen) throw migrationError('MIGRATION_ORDER_GAP');
  }
}

async function markMigrationStarted(client, migration) {
  await client.query('BEGIN');
  try {
    const existing = await client.query(
      `SELECT checksum, status
       FROM brain_meta.schema_migrations
       WHERE migration_id = $1
       FOR UPDATE`,
      [migration.migrationId]
    );

    if (existing.rowCount === 1 && existing.rows[0].checksum.trim() !== migration.checksum) {
      throw migrationError('MIGRATION_CHECKSUM_MISMATCH');
    }

    if (existing.rowCount === 1 && existing.rows[0].status === 'applied') {
      await client.query('COMMIT');
      return false;
    }

    if (existing.rowCount === 0) {
      await client.query(
        `INSERT INTO brain_meta.schema_migrations
           (migration_id, checksum, status, started_at, completed_at, error_code, execution_mode)
         VALUES ($1, $2, 'started', NOW(), NULL, NULL, 'transactional')`,
        [migration.migrationId, migration.checksum]
      );
    } else {
      await client.query(
        `UPDATE brain_meta.schema_migrations
         SET status = 'started',
             started_at = NOW(),
             completed_at = NULL,
             error_code = NULL,
             execution_mode = 'transactional'
         WHERE migration_id = $1 AND checksum = $2`,
        [migration.migrationId, migration.checksum]
      );
    }

    await client.query('COMMIT');
    return true;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original migration error.
    }
    throw error;
  }
}

async function markMigrationFailed(client, migration, error) {
  await client.query('BEGIN');
  try {
    await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'failed',
           completed_at = NOW(),
           error_code = $3
       WHERE migration_id = $1 AND checksum = $2`,
      [migration.migrationId, migration.checksum, safeSqlState(error)]
    );
    await client.query('COMMIT');
  } catch {
    try {
      await client.query('ROLLBACK');
    } catch {
      // A disconnected session leaves the durable started state for safe retry.
    }
  }
}

async function applyMigration(client, migration) {
  const shouldApply = await markMigrationStarted(client, migration);
  if (!shouldApply) return false;

  let transactionStarted = false;
  try {
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query(migration.sql);

    const applied = await client.query(
      `UPDATE brain_meta.schema_migrations
       SET status = 'applied',
           completed_at = NOW(),
           error_code = NULL,
           execution_mode = 'transactional'
       WHERE migration_id = $1
         AND checksum = $2
         AND status = 'started'`,
      [migration.migrationId, migration.checksum]
    );
    if (applied.rowCount !== 1) {
      throw migrationError('MIGRATION_LEDGER_WRITE_FAILED');
    }
  } catch (error) {
    let rolledBack = false;
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
        rolledBack = true;
      } catch {
        // Keep the durable started state if transaction outcome is uncertain.
      }
    }
    if (rolledBack) await markMigrationFailed(client, migration, error);
    throw migrationError('MIGRATION_EXECUTION_FAILED', error);
  }

  try {
    await client.query('COMMIT');
    return true;
  } catch (error) {
    // COMMIT outcome can be ambiguous after a connection failure. Do not mark failed:
    // a retry will inspect the atomic ledger row and either skip or safely re-run.
    throw migrationError('MIGRATION_COMMIT_OUTCOME_UNKNOWN', error);
  }
}

async function runMigrations(options = {}) {
  const connectionString = requiredConnectionString(
    options.connectionString || process.env.MIGRATOR_DATABASE_URL
  );
  const migrationsDir = options.migrationsDir || path.resolve(__dirname, '..', 'migrations');
  const migrations = await loadMigrations(migrationsDir);
  const client = new Client({ connectionString });
  let connected = false;
  let lockAcquired = false;

  try {
    await client.connect();
    connected = true;

    await verifyMigratorIdentity(client);
    await client.query(
      'SELECT pg_advisory_lock($1::integer, $2::integer)',
      [ADVISORY_LOCK_CLASS, ADVISORY_LOCK_OBJECT]
    );
    lockAcquired = true;

    await client.query('SET ROLE brain_owner');
    await client.query('SET search_path TO pg_catalog, public');
    const currentRole = await client.query('SELECT current_user AS role_name');
    if (currentRole.rows[0].role_name !== 'brain_owner') {
      throw migrationError('MIGRATION_OWNER_ROLE_NOT_ACTIVE');
    }

    await ensureMigrationLedger(client);
    const ledger = await readLedger(client);
    validateLedgerAgainstFiles(migrations, ledger);

    const applied = [];
    const skipped = [];

    for (const migration of migrations) {
      const existing = ledger.get(migration.migrationId);
      if (existing && existing.status === 'applied') {
        skipped.push(migration.migrationId);
        continue;
      }

      const didApply = await applyMigration(client, migration);
      if (didApply) applied.push(migration.migrationId);
      else skipped.push(migration.migrationId);
    }

    return { applied, skipped };
  } finally {
    if (connected && lockAcquired) {
      try {
        await client.query(
          'SELECT pg_advisory_unlock($1::integer, $2::integer)',
          [ADVISORY_LOCK_CLASS, ADVISORY_LOCK_OBJECT]
        );
      } catch {
        // Closing the dedicated session releases a remaining advisory lock.
      }
    }
    if (connected) {
      try {
        await client.end();
      } catch {
        // Preserve the primary migration result.
      }
    }
  }
}

if (require.main === module) {
  runMigrations()
    .then((result) => {
      process.stdout.write(
        'Migrations completed: ' +
        result.applied.length + ' applied, ' +
        result.skipped.length + ' already applied.\n'
      );
    })
    .catch((error) => {
      const code = /^[A-Z0-9_]+$/.test(error && error.code || '')
        ? error.code
        : 'MIGRATION_FAILED';
      const detail = error && typeof error.details === 'string' && /^[A-Z0-9_]+$/.test(error.details)
        ? ' (' + error.details + ')'
        : '';
      process.stderr.write('Migration runner failed: ' + code + detail + '\n');
      process.exitCode = 1;
    });
}

module.exports = {
  runMigrations,
  loadMigrations,
  validateLedgerAgainstFiles
};
