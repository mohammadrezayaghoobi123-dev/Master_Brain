'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('pg');

test('API database connection uses the least-privilege brain_runtime role', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  const client = new Client({
    connectionString: process.env.DATABASE_URL
  });

  await client.connect();
  t.after(() => client.end());

  const identity = await client.query(
    'SELECT current_user AS role_name'
  );

  assert.equal(
    identity.rows[0].role_name,
    'brain_runtime',
    'API DATABASE_URL must authenticate as brain_runtime, never as the bootstrap administrator'
  );

  const role = await client.query(
    `SELECT
       rolsuper,
       rolcreatedb,
       rolcreaterole,
       rolreplication,
       rolbypassrls,
       rolinherit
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
       pg_has_role(current_user, 'brain_migrator', 'MEMBER') AS migrator_member,\n       has_sequence_privilege(current_user, pg_get_serial_sequence('public.memory', 'id'), 'USAGE') AS memory_sequence_usage`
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
    migrator_member: false
  });
});

// This regression test must fail until Runtime is separated from the bootstrap role.
