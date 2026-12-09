'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');

test('API database connection uses the least-privilege brain_runtime role', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  t.after(() => client.end());

  const identity = await client.query('SELECT current_user AS role_name');
  assert.equal(
    identity.rows[0].role_name,
    'brain_runtime',
    'API DATABASE_URL must authenticate as brain_runtime, never as the bootstrap administrator'
  );

  const role = await client.query(
    `SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit
     FROM pg_roles
     WHERE rolname = current_user`
  );
  assert.equal(role.rowCount, 1);
  assert.deepEqual(role.rows[0], {
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
    rolinherit: false
  });

  const privileges = await client.query(
    `SELECT
       has_schema_privilege(current_user, 'public', 'USAGE') AS public_usage,
       has_schema_privilege(current_user, 'public', 'CREATE') AS public_create,
       has_schema_privilege(current_user, 'brain_meta', 'USAGE') AS metadata_usage,
       has_table_privilege(current_user, 'public.memory', 'SELECT') AS memory_select,
       has_table_privilege(current_user, 'public.memory', 'INSERT') AS memory_insert,
       has_table_privilege(current_user, 'public.memory', 'TRUNCATE') AS memory_truncate,
       has_table_privilege(current_user, 'public.memory_idempotency', 'UPDATE') AS memory_idempotency_update,
       has_table_privilege(current_user, 'public.brain_entries', 'SELECT') AS entries_select,
       has_table_privilege(current_user, 'public.brain_entries', 'INSERT') AS entries_insert,
       has_table_privilege(current_user, 'public.brain_entries', 'DELETE') AS entries_delete,
       has_table_privilege(current_user, 'public.brain_entries', 'UPDATE') AS entries_update,
       has_table_privilege(current_user, 'public.brain_entries', 'TRUNCATE') AS entries_truncate,
       has_table_privilege(current_user, 'public.brain_entry_idempotency', 'UPDATE') AS brain_idempotency_update,
       pg_has_role(current_user, 'brain_owner', 'MEMBER') AS owner_member,
       pg_has_role(current_user, 'brain_migrator', 'MEMBER') AS migrator_member,
       has_sequence_privilege(current_user, pg_get_serial_sequence('public.memory', 'id'), 'USAGE') AS memory_sequence_usage`
  );

  assert.deepEqual(privileges.rows[0], {
    public_usage: true,
    public_create: false,
    metadata_usage: false,
    memory_select: true,
    memory_insert: true,
    memory_truncate: false,
    memory_idempotency_update: true,
    entries_select: true,
    entries_insert: true,
    entries_delete: true,
    entries_update: false,
    entries_truncate: false,
    brain_idempotency_update: true,
    owner_member: false,
    migrator_member: false,
    memory_sequence_usage: true
  });

  const ownership = await client.query(
    `SELECT COUNT(*)::int AS owned_count
     FROM pg_class object
     JOIN pg_roles owner ON owner.oid = object.relowner
     WHERE object.relnamespace = 'public'::regnamespace
       AND object.relname = ANY($1::text[])
       AND owner.rolname = current_user`,
    [['memory', 'memory_idempotency', 'brain_entries', 'brain_entry_idempotency']]
  );
  assert.equal(ownership.rows[0].owned_count, 0, 'Runtime must not own application objects');
});

test('brain_migrator can SET ROLE brain_owner without inheriting owner privileges', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  await client.connect();
  t.after(() => client.end());

  const identity = await client.query(
    `SELECT current_user AS role_name,
            rolinherit,
            rolsuper,
            rolcreatedb,
            rolcreaterole,
            rolreplication,
            rolbypassrls
     FROM pg_roles
     WHERE rolname = current_user`
  );
  assert.deepEqual(identity.rows[0], {
    role_name: 'brain_migrator',
    rolinherit: false,
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false
  });

  const membership = await client.query(
    `SELECT inherit_option, set_option, admin_option
     FROM pg_auth_members
     WHERE member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
       AND roleid = (SELECT oid FROM pg_roles WHERE rolname = 'brain_owner')`
  );
  assert.deepEqual(membership.rows[0], {
    inherit_option: false,
    set_option: true,
    admin_option: false
  });

  await client.query('SET ROLE brain_owner');
  const ownerIdentity = await client.query('SELECT current_user AS role_name');
  assert.equal(ownerIdentity.rows[0].role_name, 'brain_owner');

  await client.query('RESET ROLE');
  const resetIdentity = await client.query('SELECT current_user AS role_name');
  assert.equal(resetIdentity.rows[0].role_name, 'brain_migrator');
});

test('bootstrap removes stale direct table and sequence grants from brain_migrator', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  await admin.connect();
  t.after(() => admin.end());

  await admin.query('GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO brain_migrator');
  await admin.query('GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO brain_migrator');

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  const directTableGrants = await admin.query(
    `SELECT
       has_table_privilege('brain_migrator', 'public.memory', 'SELECT') AS memory_select,
       has_table_privilege('brain_migrator', 'public.memory', 'INSERT') AS memory_insert,
       has_table_privilege('brain_migrator', 'public.brain_entries', 'UPDATE') AS entries_update,
       has_table_privilege('brain_migrator', 'public.brain_entries', 'TRUNCATE') AS entries_truncate,
       has_sequence_privilege('brain_migrator', pg_get_serial_sequence('public.memory', 'id'), 'USAGE') AS memory_sequence_usage
    `
  );
  assert.deepEqual(directTableGrants.rows[0], {
    memory_select: false,
    memory_insert: false,
    entries_update: false,
    entries_truncate: false,
    memory_sequence_usage: false
  });
});


test('bootstrap removes unsafe global default privileges before future brain_owner objects are created', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  const creator = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  await admin.connect();
  await creator.connect();

  t.after(async () => {
    await creator.query('ROLLBACK').catch(() => {});
    await creator.end();
    await admin.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON TABLES FROM PUBLIC, brain_runtime, brain_migrator'
    ).catch(() => {});
    await admin.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON SEQUENCES FROM PUBLIC, brain_runtime, brain_migrator'
    ).catch(() => {});
    await admin.end();
  });

  await admin.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner GRANT SELECT ON TABLES TO PUBLIC, brain_runtime'
  );
  await admin.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner GRANT INSERT ON TABLES TO brain_migrator'
  );
  await admin.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner GRANT USAGE ON SEQUENCES TO PUBLIC, brain_runtime, brain_migrator'
  );

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  await creator.query('BEGIN');
  await creator.query('SET ROLE brain_owner');
  await creator.query(
    'CREATE TABLE public.runtime_global_default_probe (id BIGSERIAL PRIMARY KEY)'
  );

  const result = await creator.query(
    'SELECT ' +
      "has_table_privilege('brain_runtime', 'public.runtime_global_default_probe', 'SELECT') AS runtime_table_select, " +
      "has_table_privilege('brain_migrator', 'public.runtime_global_default_probe', 'INSERT') AS migrator_table_insert, " +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(table_class.relacl, acldefault('r', table_class.relowner))) privilege " +
        'WHERE privilege.grantee = 0' +
      ') AS no_public_table_grants, ' +
      "has_sequence_privilege('brain_runtime', 'public.runtime_global_default_probe_id_seq', 'USAGE') AS runtime_sequence_usage, " +
      "has_sequence_privilege('brain_migrator', 'public.runtime_global_default_probe_id_seq', 'USAGE') AS migrator_sequence_usage, " +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(sequence_class.relacl, acldefault('S', sequence_class.relowner))) privilege " +
        'WHERE privilege.grantee = 0' +
      ') AS no_public_sequence_grants ' +
    'FROM pg_class table_class ' +
    'JOIN pg_class sequence_class ' +
      "ON sequence_class.oid = to_regclass('public.runtime_global_default_probe_id_seq') " +
    "WHERE table_class.oid = to_regclass('public.runtime_global_default_probe')"
  );

  assert.deepEqual(result.rows[0], {
    runtime_table_select: false,
    migrator_table_insert: false,
    no_public_table_grants: true,
    runtime_sequence_usage: false,
    migrator_sequence_usage: false,
    no_public_sequence_grants: true
  });
});


test('bootstrap removes unsafe global and schema default EXECUTE privileges from future functions', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  const creator = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  await admin.connect();
  await creator.connect();

  t.after(async () => {
    await creator.query('ROLLBACK').catch(() => {});
    await creator.end();
    await admin.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON FUNCTIONS FROM PUBLIC, brain_runtime, brain_migrator'
    ).catch(() => {});
    await admin.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, brain_runtime, brain_migrator'
    ).catch(() => {});
    await admin.end();
  });

  await admin.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner GRANT EXECUTE ON FUNCTIONS TO PUBLIC, brain_runtime, brain_migrator'
  );
  await admin.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO PUBLIC, brain_runtime, brain_migrator'
  );

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  await creator.query('BEGIN');
  await creator.query('SET ROLE brain_owner');
  await creator.query(
    "CREATE FUNCTION public.runtime_default_function_probe() RETURNS integer LANGUAGE sql AS 'SELECT 1'"
  );

  const result = await creator.query(
    'SELECT ' +
      "has_function_privilege('brain_runtime', 'public.runtime_default_function_probe()', 'EXECUTE') AS runtime_execute, " +
      "has_function_privilege('brain_migrator', 'public.runtime_default_function_probe()', 'EXECUTE') AS migrator_execute, " +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(function_row.proacl, acldefault('f', function_row.proowner))) privilege " +
        'WHERE privilege.grantee = 0' +
      ') AS no_public_execute ' +
    'FROM pg_proc function_row ' +
    "WHERE function_row.oid = to_regprocedure('public.runtime_default_function_probe()')"
  );

  assert.deepEqual(result.rows[0], {
    runtime_execute: false,
    migrator_execute: false,
    no_public_execute: true
  });
});


test('new brain_owner tables and sequences fail closed until Runtime grants are explicit', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  await client.connect();
  t.after(() => client.end());

  await client.query('BEGIN');
  try {
    await client.query('SET ROLE brain_owner');
    await client.query(
      'CREATE TABLE public.runtime_default_privilege_probe (id BIGSERIAL PRIMARY KEY)'
    );

    const result = await client.query(
      `SELECT
         pg_get_userbyid(table_class.relowner) AS table_owner,
         has_table_privilege('brain_runtime', 'public.runtime_default_privilege_probe', 'SELECT') AS runtime_table_select,
         has_table_privilege('brain_migrator', 'public.runtime_default_privilege_probe', 'SELECT') AS migrator_table_select,
         NOT EXISTS (
           SELECT 1
           FROM aclexplode(COALESCE(table_class.relacl, acldefault('r', table_class.relowner))) privilege
           WHERE privilege.grantee = 0
         ) AS no_public_table_grants,
         pg_get_userbyid(sequence_class.relowner) AS sequence_owner,
         has_sequence_privilege('brain_runtime', 'public.runtime_default_privilege_probe_id_seq', 'USAGE') AS runtime_sequence_usage,
         has_sequence_privilege('brain_migrator', 'public.runtime_default_privilege_probe_id_seq', 'USAGE') AS migrator_sequence_usage,
         NOT EXISTS (
           SELECT 1
           FROM aclexplode(COALESCE(sequence_class.relacl, acldefault('S', sequence_class.relowner))) privilege
           WHERE privilege.grantee = 0
         ) AS no_public_sequence_grants
       FROM pg_class table_class
       JOIN pg_class sequence_class
         ON sequence_class.oid = to_regclass('public.runtime_default_privilege_probe_id_seq')
       WHERE table_class.oid = to_regclass('public.runtime_default_privilege_probe')`
    );

    assert.deepEqual(result.rows[0], {
      table_owner: 'brain_owner',
      runtime_table_select: false,
      migrator_table_select: false,
      no_public_table_grants: true,
      sequence_owner: 'brain_owner',
      runtime_sequence_usage: false,
      migrator_sequence_usage: false,
      no_public_sequence_grants: true
    });
  } finally {
    await client.query('ROLLBACK');
  }
});


test('bootstrap removes global and schema default USAGE from future custom types', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  const creator = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  await admin.connect();
  await creator.connect();

  t.after(async () => {
    await creator.query('ROLLBACK').catch(() => {});
    await creator.end();
    await admin.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON TYPES FROM PUBLIC, brain_runtime, brain_migrator'
    ).catch(() => {});
    await admin.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner IN SCHEMA public REVOKE ALL ON TYPES FROM PUBLIC, brain_runtime, brain_migrator'
    ).catch(() => {});
    await admin.end();
  });

  await admin.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner GRANT USAGE ON TYPES TO PUBLIC, brain_runtime, brain_migrator'
  );
  await admin.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner IN SCHEMA public GRANT USAGE ON TYPES TO PUBLIC, brain_runtime, brain_migrator'
  );

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  await creator.query('BEGIN');
  await creator.query('SET ROLE brain_owner');
  await creator.query(
    "CREATE TYPE public.runtime_default_type_probe AS ENUM ('ready', 'blocked')"
  );

  const result = await creator.query(
    'SELECT ' +
      "has_type_privilege('brain_runtime', 'public.runtime_default_type_probe', 'USAGE') AS runtime_usage, " +
      "has_type_privilege('brain_migrator', 'public.runtime_default_type_probe', 'USAGE') AS migrator_usage, " +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(type_row.typacl, acldefault('T', type_row.typowner))) privilege " +
        'WHERE privilege.grantee = 0' +
      ') AS no_public_usage ' +
    'FROM pg_type type_row ' +
    "WHERE type_row.oid = to_regtype('public.runtime_default_type_probe')"
  );

  assert.deepEqual(result.rows[0], {
    runtime_usage: false,
    migrator_usage: false,
    no_public_usage: true
  });
});


test('bootstrap restricts database CONNECT to Runtime and Migrator', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  await admin.connect();

  t.after(async () => {
    const restore = await admin.query(
      "SELECT format('REVOKE CONNECT ON DATABASE %I FROM brain_owner, brain_runtime, brain_migrator', current_database()) AS revoke_statement, " +
      "format('GRANT CONNECT ON DATABASE %I TO PUBLIC', current_database()) AS grant_statement"
    ).catch(() => null);
    if (restore && restore.rows[0]) {
      await admin.query(restore.rows[0].revoke_statement).catch(() => {});
      await admin.query(restore.rows[0].grant_statement).catch(() => {});
    }
    await admin.end();
  });

  const seed = await admin.query(
    "SELECT format('GRANT CONNECT ON DATABASE %I TO PUBLIC, brain_owner, brain_runtime, brain_migrator', current_database()) AS statement"
  );
  await admin.query(seed.rows[0].statement);

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  const result = await admin.query(
    'SELECT ' +
      "has_database_privilege('brain_runtime', current_database(), 'CONNECT') AS runtime_connect, " +
      "has_database_privilege('brain_migrator', current_database(), 'CONNECT') AS migrator_connect, " +
      "has_database_privilege('brain_owner', current_database(), 'CONNECT') AS owner_connect, " +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(database_row.datacl, acldefault('d', database_row.datdba))) privilege " +
        "WHERE privilege.grantee = 0 AND privilege.privilege_type = 'CONNECT'" +
      ') AS no_public_database_connect, ' +
      'EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(database_row.datacl, acldefault('d', database_row.datdba))) privilege " +
        "WHERE privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'brain_runtime') " +
        "AND privilege.privilege_type = 'CONNECT'" +
      ') AS runtime_direct_connect, ' +
      'EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(database_row.datacl, acldefault('d', database_row.datdba))) privilege " +
        "WHERE privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'brain_migrator') " +
        "AND privilege.privilege_type = 'CONNECT'" +
      ') AS migrator_direct_connect, ' +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(database_row.datacl, acldefault('d', database_row.datdba))) privilege " +
        "WHERE privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'brain_owner') " +
        "AND privilege.privilege_type = 'CONNECT'" +
      ') AS no_owner_direct_connect ' +
    'FROM pg_database database_row ' +
    'WHERE database_row.datname = current_database()'
  );

  assert.deepEqual(result.rows[0], {
    runtime_connect: true,
    migrator_connect: true,
    owner_connect: false,
    no_public_database_connect: true,
    runtime_direct_connect: true,
    migrator_direct_connect: true,
    no_owner_direct_connect: true
  });
});


test('bootstrap removes TEMPORARY database grants from PUBLIC and all application roles', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  await admin.connect();

  t.after(async () => {
    const revoke = await admin.query(
      "SELECT format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC, brain_owner, brain_runtime, brain_migrator', current_database()) AS statement"
    ).catch(() => null);
    if (revoke && revoke.rows[0]) {
      await admin.query(revoke.rows[0].statement).catch(() => {});
    }
    await admin.end();
  });

  const grant = await admin.query(
    "SELECT format('GRANT TEMPORARY ON DATABASE %I TO PUBLIC, brain_owner, brain_runtime, brain_migrator', current_database()) AS statement"
  );
  await admin.query(grant.rows[0].statement);

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  const result = await admin.query(
    'SELECT ' +
      "has_database_privilege('brain_runtime', current_database(), 'TEMPORARY') AS runtime_temporary, " +
      "has_database_privilege('brain_migrator', current_database(), 'TEMPORARY') AS migrator_temporary, " +
      "has_database_privilege('brain_owner', current_database(), 'TEMPORARY') AS owner_temporary, " +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(database_row.datacl, acldefault('d', database_row.datdba))) privilege " +
        "WHERE privilege.grantee = 0 AND privilege.privilege_type = 'TEMPORARY'" +
      ') AS no_public_database_temporary, ' +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(database_row.datacl, acldefault('d', database_row.datdba))) privilege " +
        "WHERE privilege.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('brain_owner', 'brain_runtime', 'brain_migrator')) " +
        "AND privilege.privilege_type = 'TEMPORARY'" +
      ') AS no_application_role_database_temporary ' +
    'FROM pg_database database_row ' +
    'WHERE database_row.datname = current_database()'
  );

  assert.deepEqual(result.rows[0], {
    runtime_temporary: false,
    migrator_temporary: false,
    owner_temporary: false,
    no_public_database_temporary: true,
    no_application_role_database_temporary: true
  });
});


test('bootstrap removes implicit PUBLIC and Migrator USAGE on the public schema', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  await admin.connect();
  t.after(() => admin.end());

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  const result = await admin.query(
    'SELECT ' +
      "has_schema_privilege('brain_runtime', 'public', 'USAGE') AS runtime_usage, " +
      "has_schema_privilege('brain_runtime', 'public', 'CREATE') AS runtime_create, " +
      "has_schema_privilege('brain_migrator', 'public', 'USAGE') AS migrator_usage, " +
      "has_schema_privilege('brain_migrator', 'public', 'CREATE') AS migrator_create, " +
      "has_schema_privilege('brain_owner', 'public', 'USAGE') AS owner_usage, " +
      "has_schema_privilege('brain_owner', 'public', 'CREATE') AS owner_create, " +
      'NOT EXISTS (' +
        "SELECT 1 FROM pg_namespace namespace_row, " +
        "LATERAL aclexplode(COALESCE(namespace_row.nspacl, acldefault('n', namespace_row.nspowner))) privilege " +
        "WHERE namespace_row.nspname = 'public' AND privilege.grantee = 0" +
      ') AS no_public_schema_acl, ' +
      'NOT EXISTS (' +
        "SELECT 1 FROM pg_namespace namespace_row, " +
        "LATERAL aclexplode(COALESCE(namespace_row.nspacl, acldefault('n', namespace_row.nspowner))) privilege " +
        "WHERE namespace_row.nspname = 'public' " +
        "AND privilege.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'brain_migrator')" +
      ') AS no_migrator_schema_acl ' +
    'FROM pg_namespace target_schema ' +
    "WHERE target_schema.nspname = 'public'"
  );

  assert.deepEqual(result.rows[0], {
    runtime_usage: true,
    runtime_create: false,
    migrator_usage: false,
    migrator_create: false,
    owner_usage: true,
    owner_create: true,
    no_public_schema_acl: true,
    no_migrator_schema_acl: true
  });
});


test('bootstrap removes database CREATE grants from PUBLIC and all application roles', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  await admin.connect();

  t.after(async () => {
    const revoke = await admin.query(
      "SELECT format('REVOKE CREATE ON DATABASE %I FROM PUBLIC, brain_owner, brain_runtime, brain_migrator', current_database()) AS statement"
    ).catch(() => null);
    if (revoke && revoke.rows[0]) {
      await admin.query(revoke.rows[0].statement).catch(() => {});
    }
    await admin.end();
  });

  const grant = await admin.query(
    "SELECT format('GRANT CREATE ON DATABASE %I TO PUBLIC, brain_owner, brain_runtime, brain_migrator', current_database()) AS statement"
  );
  await admin.query(grant.rows[0].statement);

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  const result = await admin.query(
    'SELECT ' +
      "has_database_privilege('brain_runtime', current_database(), 'CREATE') AS runtime_create, " +
      "has_database_privilege('brain_migrator', current_database(), 'CREATE') AS migrator_create, " +
      "has_database_privilege('brain_owner', current_database(), 'CREATE') AS owner_create, " +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(database_row.datacl, acldefault('d', database_row.datdba))) privilege " +
        "WHERE privilege.grantee = 0 AND privilege.privilege_type = 'CREATE'" +
      ') AS no_public_database_create, ' +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(database_row.datacl, acldefault('d', database_row.datdba))) privilege " +
        "WHERE privilege.grantee IN (SELECT oid FROM pg_roles WHERE rolname IN ('brain_owner', 'brain_runtime', 'brain_migrator')) " +
        "AND privilege.privilege_type = 'CREATE'" +
      ') AS no_application_role_database_create ' +
    'FROM pg_database database_row ' +
    'WHERE database_row.datname = current_database()'
  );

  assert.deepEqual(result.rows[0], {
    runtime_create: false,
    migrator_create: false,
    owner_create: false,
    no_public_database_create: true,
    no_application_role_database_create: true
  });
});


test('bootstrap removes unsafe global default privileges from future schemas', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  const creator = new Client({ connectionString: process.env.MIGRATOR_DATABASE_URL });
  await admin.connect();
  await creator.connect();

  t.after(async () => {
    await creator.query('ROLLBACK').catch(() => {});
    await creator.end();
    await admin.query(
      'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner REVOKE ALL ON SCHEMAS FROM PUBLIC, brain_runtime, brain_migrator'
    ).catch(() => {});
    const databaseRevoke = await admin.query(
      "SELECT format('REVOKE CREATE ON DATABASE %I FROM brain_owner', current_database()) AS statement"
    ).catch(() => null);
    if (databaseRevoke && databaseRevoke.rows[0]) {
      await admin.query(databaseRevoke.rows[0].statement).catch(() => {});
    }
    await admin.end();
  });

  const databaseGrant = await admin.query(
    "SELECT format('GRANT CREATE ON DATABASE %I TO brain_owner', current_database()) AS statement"
  );
  await admin.query(databaseGrant.rows[0].statement);
  await admin.query(
    'ALTER DEFAULT PRIVILEGES FOR ROLE brain_owner GRANT USAGE, CREATE ON SCHEMAS TO PUBLIC, brain_runtime, brain_migrator'
  );

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  // Re-grant CREATE only for this isolated probe, because Bootstrap now revokes it.
  const schemaProbeGrant = await admin.query(
    "SELECT format('GRANT CREATE ON DATABASE %I TO brain_owner', current_database()) AS statement"
  );
  await admin.query(schemaProbeGrant.rows[0].statement);

  await creator.query('BEGIN');
  await creator.query('SET ROLE brain_owner');
  await creator.query('CREATE SCHEMA runtime_default_schema_probe');

  const result = await creator.query(
    'SELECT ' +
      "has_schema_privilege('brain_runtime', 'runtime_default_schema_probe', 'USAGE') AS runtime_usage, " +
      "has_schema_privilege('brain_runtime', 'runtime_default_schema_probe', 'CREATE') AS runtime_create, " +
      "has_schema_privilege('brain_migrator', 'runtime_default_schema_probe', 'USAGE') AS migrator_usage, " +
      "has_schema_privilege('brain_migrator', 'runtime_default_schema_probe', 'CREATE') AS migrator_create, " +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(namespace_row.nspacl, acldefault('n', namespace_row.nspowner))) privilege " +
        'WHERE privilege.grantee = 0' +
      ') AS no_public_schema_grants, ' +
      'NOT EXISTS (' +
        "SELECT 1 FROM aclexplode(COALESCE(namespace_row.nspacl, acldefault('n', namespace_row.nspowner))) privilege " +
        'WHERE privilege.grantee IN (' +
          "(SELECT oid FROM pg_roles WHERE rolname IN ('brain_runtime', 'brain_migrator'))" +
        ')' +
      ') AS no_application_role_schema_grants ' +
    'FROM pg_namespace namespace_row ' +
    "WHERE namespace_row.nspname = 'runtime_default_schema_probe'"
  );

  assert.deepEqual(result.rows[0], {
    runtime_usage: false,
    runtime_create: false,
    migrator_usage: false,
    migrator_create: false,
    no_public_schema_grants: true,
    no_application_role_schema_grants: true
  });
});


test('bootstrap removes unintended members from Runtime and Migrator principals', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  await admin.connect();

  t.after(async () => {
    await admin.query('REVOKE brain_runtime FROM brain_runtime_member_probe').catch(() => {});
    await admin.query('REVOKE brain_migrator FROM brain_migrator_member_probe').catch(() => {});
    await admin.query('DROP ROLE IF EXISTS brain_runtime_member_probe').catch(() => {});
    await admin.query('DROP ROLE IF EXISTS brain_migrator_member_probe').catch(() => {});
    await admin.end();
  });

  await admin.query('DROP ROLE IF EXISTS brain_runtime_member_probe');
  await admin.query('DROP ROLE IF EXISTS brain_migrator_member_probe');
  await admin.query('CREATE ROLE brain_runtime_member_probe NOLOGIN');
  await admin.query('CREATE ROLE brain_migrator_member_probe NOLOGIN');
  await admin.query('GRANT brain_runtime TO brain_runtime_member_probe');
  await admin.query('GRANT brain_migrator TO brain_migrator_member_probe');

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  const unexpectedMembers = await admin.query(
    'SELECT granted.rolname AS granted_role, member.rolname AS member_name ' +
    'FROM pg_auth_members membership ' +
    'JOIN pg_roles granted ON granted.oid = membership.roleid ' +
    'JOIN pg_roles member ON member.oid = membership.member ' +
    "WHERE granted.rolname IN ('brain_runtime', 'brain_migrator') " +
    'ORDER BY granted.rolname, member.rolname'
  );

  assert.deepEqual(unexpectedMembers.rows, []);
});



test('bootstrap removes dependent role memberships delegated with ADMIN OPTION', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  await admin.connect();

  t.after(async () => {
    await admin.query('REVOKE brain_runtime FROM brain_runtime_admin_probe CASCADE').catch(() => {});
    await admin.query('DROP ROLE IF EXISTS brain_runtime_leaf_probe').catch(() => {});
    await admin.query('DROP ROLE IF EXISTS brain_runtime_downstream_probe').catch(() => {});
    await admin.query('DROP ROLE IF EXISTS brain_runtime_admin_probe').catch(() => {});
    await admin.end();
  });

  await admin.query('DROP ROLE IF EXISTS brain_runtime_leaf_probe');
  await admin.query('DROP ROLE IF EXISTS brain_runtime_downstream_probe');
  await admin.query('DROP ROLE IF EXISTS brain_runtime_admin_probe');
  await admin.query('CREATE ROLE brain_runtime_admin_probe NOLOGIN');
  await admin.query('CREATE ROLE brain_runtime_downstream_probe NOLOGIN');
  await admin.query('CREATE ROLE brain_runtime_leaf_probe NOLOGIN');
  await admin.query('GRANT brain_runtime TO brain_runtime_admin_probe WITH ADMIN OPTION');
  await admin.query('SET ROLE brain_runtime_admin_probe');
  await admin.query('GRANT brain_runtime TO brain_runtime_downstream_probe WITH ADMIN OPTION');
  await admin.query('RESET ROLE');
  await admin.query('SET ROLE brain_runtime_downstream_probe');
  await admin.query('GRANT brain_runtime TO brain_runtime_leaf_probe');
  await admin.query('RESET ROLE');
  await admin.query('GRANT brain_runtime TO brain_runtime_downstream_probe');

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  const remaining = await admin.query(
    'SELECT granted.rolname AS granted_role, member.rolname AS member_name ' +
    'FROM pg_auth_members membership ' +
    'JOIN pg_roles granted ON granted.oid = membership.roleid ' +
    'JOIN pg_roles member ON member.oid = membership.member ' +
    "WHERE granted.rolname = 'brain_runtime' " +
    "AND member.rolname IN ('brain_runtime_admin_probe', 'brain_runtime_downstream_probe', 'brain_runtime_leaf_probe') " +
    'ORDER BY member.rolname'
  );

  assert.deepEqual(remaining.rows, []);
});

test('bootstrap normalizes the complete brain_owner role membership graph', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  await admin.connect();

  t.after(async () => {
    await admin.query('REVOKE brain_owner FROM brain_owner_membership_probe').catch(() => {});
    await admin.query('REVOKE pg_read_all_data FROM brain_owner').catch(() => {});
    await admin.query('DROP ROLE IF EXISTS brain_owner_membership_probe').catch(() => {});
    await admin.end();
  });

  await admin.query('DROP ROLE IF EXISTS brain_owner_membership_probe');
  await admin.query('CREATE ROLE brain_owner_membership_probe NOLOGIN');
  await admin.query('GRANT pg_read_all_data TO brain_owner');
  await admin.query('GRANT brain_owner TO brain_owner_membership_probe');

  const { runBootstrap } = require('../src/bootstrap');
  await runBootstrap({ databaseAdminUrl: process.env.TEST_ADMIN_DATABASE_URL });

  const ownerGrantedMembers = await admin.query(
    `SELECT member.rolname AS member_name,
            membership.inherit_option,
            membership.set_option,
            membership.admin_option
     FROM pg_auth_members membership
     JOIN pg_roles granted ON granted.oid = membership.roleid
     JOIN pg_roles member ON member.oid = membership.member
     WHERE granted.rolname = 'brain_owner'
     ORDER BY member.rolname`
  );

  assert.deepEqual(ownerGrantedMembers.rows, [{
    member_name: 'brain_migrator',
    inherit_option: false,
    set_option: true,
    admin_option: false
  }]);

  const ownerGrantedRoles = await admin.query(
    `SELECT granted.rolname AS granted_role
     FROM pg_auth_members membership
     JOIN pg_roles member ON member.oid = membership.member
     JOIN pg_roles granted ON granted.oid = membership.roleid
     WHERE member.rolname = 'brain_owner'`
  );
  assert.deepEqual(ownerGrantedRoles.rows, []);
});


test('migration runner rejects excessive brain_owner role memberships', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const admin = new Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });
  await admin.connect();

  t.after(async () => {
    await admin.query('REVOKE brain_owner FROM brain_owner_membership_probe').catch(() => {});
    await admin.query('REVOKE pg_read_all_data FROM brain_owner').catch(() => {});
    await admin.query('DROP ROLE IF EXISTS brain_owner_membership_probe').catch(() => {});
    await admin.end();
  });

  const { runMigrations } = require('../src/migrate');

  await admin.query('GRANT pg_read_all_data TO brain_owner');
  await assert.rejects(
    runMigrations(),
    (error) => error && error.code === 'MIGRATION_OWNER_ROLE_MEMBERSHIP_INVALID'
  );

  await admin.query('REVOKE pg_read_all_data FROM brain_owner');
  await admin.query('DROP ROLE IF EXISTS brain_owner_membership_probe');
  await admin.query('CREATE ROLE brain_owner_membership_probe NOLOGIN');
  await admin.query('GRANT brain_owner TO brain_owner_membership_probe');

  await assert.rejects(
    runMigrations(),
    (error) => error && error.code === 'MIGRATION_OWNER_EXTRA_MEMBER'
  );
});
