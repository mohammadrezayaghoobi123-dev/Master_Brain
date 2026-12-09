'use strict';

const { Client } = require('pg');

const APPLICATION_TABLES = [
  { name: 'memory', privileges: 'SELECT, INSERT' },
  { name: 'memory_idempotency', privileges: 'SELECT, INSERT, UPDATE' },
  { name: 'brain_entries', privileges: 'SELECT, INSERT, DELETE' },
  { name: 'brain_entry_idempotency', privileges: 'SELECT, INSERT, UPDATE' }
];

function requiredEnvironment(name) {
  const value = process.env[name];
  if (typeof value !== 'string' || value.length === 0) {
    const error = new Error('Missing required environment variable: ' + name);
    error.code = 'BOOTSTRAP_CONFIGURATION_ERROR';
    throw error;
  }
  return value;
}

async function createOrAlterRole(client, roleName, attributes, password) {
  const existing = await client.query(
    'SELECT 1 FROM pg_roles WHERE rolname = $1',
    [roleName]
  );
  const operation = existing.rowCount === 1 ? 'ALTER ROLE' : 'CREATE ROLE';
  let statement = operation + ' ' + roleName + ' ' + attributes;

  if (password !== undefined) {
    const formatted = await client.query(
      'SELECT format($1::text, $2::text) AS statement',
      [statement + ' PASSWORD %L', password]
    );
    statement = formatted.rows[0].statement;
  }

  await client.query(statement);
}

async function revokeMembershipAsGrantor(client, grantedRole, memberName, grantorName) {
  const setRole = await client.query(
    "SELECT format('SET ROLE %I', $1::text) AS statement",
    [grantorName]
  );
  await client.query(setRole.rows[0].statement);

  const revoke = await client.query(
    "SELECT format('REVOKE %I FROM %I CASCADE', $1::text, $2::text) AS statement",
    [grantedRole, memberName]
  );
  await client.query(revoke.rows[0].statement);
  await client.query('RESET ROLE');
}

async function revokeRoleMemberships(client, memberName) {
  const memberships = await client.query(
    `SELECT granted.rolname AS granted_role,
            grantor.rolname AS grantor_name
     FROM pg_auth_members membership
     JOIN pg_roles member ON member.oid = membership.member
     JOIN pg_roles granted ON granted.oid = membership.roleid
     JOIN pg_roles grantor ON grantor.oid = membership.grantor
     WHERE member.rolname = $1
     ORDER BY grantor.rolname, granted.rolname`,
    [memberName]
  );

  for (const membership of memberships.rows) {
    await revokeMembershipAsGrantor(
      client,
      membership.granted_role,
      memberName,
      membership.grantor_name
    );
  }
}

async function revokeRoleMembers(client, roleName) {
  const members = await client.query(
    `SELECT member.rolname AS member_name,
            grantor.rolname AS grantor_name
     FROM pg_auth_members membership
     JOIN pg_roles member ON member.oid = membership.member
     JOIN pg_roles granted ON granted.oid = membership.roleid
     JOIN pg_roles grantor ON grantor.oid = membership.grantor
     WHERE granted.rolname = $1
     ORDER BY grantor.rolname, member.rolname`,
    [roleName]
  );

  for (const membership of members.rows) {
    await revokeMembershipAsGrantor(
      client,
      roleName,
      membership.member_name,
      membership.grantor_name
    );
  }
}

async function transferExistingApplicationOwnership(client) {
  for (const table of APPLICATION_TABLES) {
    const exists = await client.query(
      'SELECT to_regclass($1) IS NOT NULL AS present',
      ['public.' + table.name]
    );
    if (!exists.rows[0].present) continue;

    const formatted = await client.query(
      "SELECT format('ALTER TABLE %I.%I OWNER TO brain_owner', 'public', $1::text) AS statement",
      [table.name]
    );
    await client.query(formatted.rows[0].statement);
  }

  const sequences = await client.query(
    `SELECT sequence_schema.nspname AS schema_name,
            sequence_class.relname AS sequence_name
     FROM pg_class sequence_class
     JOIN pg_namespace sequence_schema ON sequence_schema.oid = sequence_class.relnamespace
     JOIN pg_depend dependency
       ON dependency.classid = 'pg_class'::regclass
      AND dependency.objid = sequence_class.oid
      AND dependency.refclassid = 'pg_class'::regclass
      AND dependency.deptype IN ('a', 'i')
     JOIN pg_class table_class ON table_class.oid = dependency.refobjid
     JOIN pg_namespace table_schema ON table_schema.oid = table_class.relnamespace
     WHERE sequence_class.relkind = 'S'
       AND table_schema.nspname = 'public'
       AND table_class.relname = ANY($1::text[])`,
    [APPLICATION_TABLES.map((table) => table.name)]
  );

  for (const sequence of sequences.rows) {
    const formatted = await client.query(
      "SELECT format('ALTER SEQUENCE %I.%I OWNER TO brain_owner', $1::text, $2::text) AS statement",
      [sequence.schema_name, sequence.sequence_name]
    );
    await client.query(formatted.rows[0].statement);
  }
}

async function applyRuntimeGrants(client) {
  await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC, brain_runtime, brain_migrator');
  await client.query('GRANT USAGE ON SCHEMA public TO brain_runtime');
  await client.query('GRANT USAGE, CREATE ON SCHEMA public TO brain_owner');
  // Global default ACLs are additive to per-schema ACLs; revoke at both levels.
  await client.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON TABLES FROM PUBLIC, brain_runtime, brain_migrator'
  );
  await client.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON SEQUENCES FROM PUBLIC, brain_runtime, brain_migrator'
  );
  await client.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON FUNCTIONS FROM PUBLIC, brain_runtime, brain_migrator'
  );
  await client.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON TYPES FROM PUBLIC, brain_runtime, brain_migrator'
  );
  // Schema default privileges are global-only; no IN SCHEMA variant exists.
  await client.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON SCHEMAS FROM PUBLIC, brain_runtime, brain_migrator'
  );
  await client.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, brain_runtime, brain_migrator'
  );
  await client.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, brain_runtime, brain_migrator'
  );
  await client.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, brain_runtime, brain_migrator'
  );
  await client.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner IN SCHEMA public REVOKE ALL ON TYPES FROM PUBLIC, brain_runtime, brain_migrator'
  );

  for (const table of APPLICATION_TABLES) {
    const exists = await client.query(
      'SELECT to_regclass($1) IS NOT NULL AS present',
      ['public.' + table.name]
    );
    if (!exists.rows[0].present) continue;

    const formatted = await client.query(
      "SELECT format('REVOKE ALL PRIVILEGES ON TABLE %I.%I FROM PUBLIC, brain_runtime, brain_migrator', 'public', $1::text) AS statement",
      [table.name]
    );
    await client.query(formatted.rows[0].statement);

    const grant = await client.query(
      "SELECT format('GRANT ' || $1::text || ' ON TABLE %I.%I TO brain_runtime', 'public', $2::text) AS statement",
      [table.privileges, table.name]
    );
    await client.query(grant.rows[0].statement);
  }

  const sequences = await client.query(
    `SELECT sequence_schema.nspname AS schema_name,
            sequence_class.relname AS sequence_name
     FROM pg_class sequence_class
     JOIN pg_namespace sequence_schema ON sequence_schema.oid = sequence_class.relnamespace
     JOIN pg_depend dependency
       ON dependency.classid = 'pg_class'::regclass
      AND dependency.objid = sequence_class.oid
      AND dependency.refclassid = 'pg_class'::regclass
      AND dependency.deptype IN ('a', 'i')
     JOIN pg_class table_class ON table_class.oid = dependency.refobjid
     JOIN pg_namespace table_schema ON table_schema.oid = table_class.relnamespace
     WHERE sequence_class.relkind = 'S'
       AND table_schema.nspname = 'public'
       AND table_class.relname = ANY($1::text[])`,
    [APPLICATION_TABLES.map((table) => table.name)]
  );

  for (const sequence of sequences.rows) {
    const revoke = await client.query(
      "SELECT format('REVOKE ALL PRIVILEGES ON SEQUENCE %I.%I FROM PUBLIC, brain_runtime, brain_migrator', $1::text, $2::text) AS statement",
      [sequence.schema_name, sequence.sequence_name]
    );
    await client.query(revoke.rows[0].statement);

    const grant = await client.query(
      "SELECT format('GRANT USAGE ON SEQUENCE %I.%I TO brain_runtime', $1::text, $2::text) AS statement",
      [sequence.schema_name, sequence.sequence_name]
    );
    await client.query(grant.rows[0].statement);
  }
}

async function runBootstrap(options = {}) {
  const databaseAdminUrl = options.databaseAdminUrl || requiredEnvironment('DATABASE_ADMIN_URL');
  const runtimePassword = options.runtimePassword || requiredEnvironment('BRAIN_RUNTIME_DB_PASSWORD');
  const migratorPassword = options.migratorPassword || requiredEnvironment('BRAIN_MIGRATOR_DB_PASSWORD');
  const client = new Client({ connectionString: databaseAdminUrl });
  let connected = false;
  let transactionOpen = false;

  try {
    await client.connect();
    connected = true;

    const admin = await client.query(
      'SELECT rolsuper FROM pg_roles WHERE rolname = current_user'
    );
    if (admin.rowCount !== 1 || admin.rows[0].rolsuper !== true) {
      const error = new Error('Bootstrap requires a PostgreSQL superuser connection');
      error.code = 'BOOTSTRAP_ADMIN_REQUIRED';
      throw error;
    }

    await client.query('BEGIN');
    transactionOpen = true;

    await createOrAlterRole(
      client,
      'brain_owner',
      'NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
    );
    await createOrAlterRole(
      client,
      'brain_migrator',
      'LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
      migratorPassword
    );
    await createOrAlterRole(
      client,
      'brain_runtime',
      'LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
      runtimePassword
    );

    await revokeRoleMemberships(client, 'brain_owner');
    await revokeRoleMembers(client, 'brain_owner');
    await revokeRoleMemberships(client, 'brain_runtime');
    await revokeRoleMembers(client, 'brain_runtime');
    await revokeRoleMemberships(client, 'brain_migrator');
    await revokeRoleMembers(client, 'brain_migrator');
    await client.query('GRANT brain_owner TO brain_migrator');
    const currentDatabase = await client.query('SELECT current_database() AS database_name');
    const revokeDatabasePrivileges = await client.query(
      "SELECT format('REVOKE ALL PRIVILEGES ON DATABASE %I FROM PUBLIC, brain_owner, brain_runtime, brain_migrator', $1::text) AS statement",
      [currentDatabase.rows[0].database_name]
    );
    await client.query(revokeDatabasePrivileges.rows[0].statement);
    const grantServiceConnect = await client.query(
      "SELECT format('GRANT CONNECT ON DATABASE %I TO brain_runtime, brain_migrator', $1::text) AS statement",
      [currentDatabase.rows[0].database_name]
    );
    await client.query(grantServiceConnect.rows[0].statement);

    await client.query('CREATE SCHEMA IF NOT EXISTS brain_meta AUTHORIZATION brain_owner');
    await client.query('ALTER SCHEMA brain_meta OWNER TO brain_owner');
    await client.query('REVOKE ALL ON SCHEMA brain_meta FROM PUBLIC, brain_runtime, brain_migrator');

    await client.query(
      'REVOKE ALL PRIVILEGES ON SCHEMA public FROM PUBLIC, brain_owner, brain_runtime, brain_migrator'
    );
    await client.query('GRANT USAGE, CREATE ON SCHEMA public TO brain_owner');
    await client.query('GRANT USAGE ON SCHEMA public TO brain_runtime');

    await transferExistingApplicationOwnership(client);
    await applyRuntimeGrants(client);

    await client.query('COMMIT');
    transactionOpen = false;
  } catch (error) {
    if (connected && transactionOpen) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserve the original failure code; never log connection details.
      }
    }
    throw error;
  } finally {
    if (connected) await client.end();
  }
}

if (require.main === module) {
  runBootstrap()
    .then(() => {
      process.stdout.write('Database role bootstrap completed.\n');
    })
    .catch((error) => {
      const code = /^[A-Z0-9_]+$/.test(error && error.code || '')
        ? error.code
        : 'BOOTSTRAP_FAILED';
      process.stderr.write('Database role bootstrap failed: ' + code + '\n');
      process.exitCode = 1;
    });
}

module.exports = { runBootstrap };
