const test = require('node:test');
const assert = require('node:assert/strict');
const { withTenantTransaction } = require('../src/tenant-context');

test('discards a pooled client when rollback fails', async () => {
  const operationError = new Error('tenant operation failed');
  const rollbackError = new Error('connection lost during rollback');
  const releaseCalls = [];
  const client = {
    async query(sql) {
      if (sql === 'ROLLBACK') throw rollbackError;
      return { rows: [] };
    },
    release(error) {
      releaseCalls.push(error);
    }
  };
  const pool = { async connect() { return client; } };

  await assert.rejects(
    withTenantTransaction(pool, { orgId: 'org-a', projectId: 'project-a' }, async () => {
      throw operationError;
    }),
    (error) => error === operationError && error.rollbackError === rollbackError
  );

  assert.deepEqual(releaseCalls, [rollbackError]);
});

test('releases a healthy client normally after a committed transaction', async () => {
  const releaseCalls = [];
  const client = {
    async query() { return { rows: [] }; },
    release(error) { releaseCalls.push(error); }
  };
  const pool = { async connect() { return client; } };

  await assert.doesNotReject(
    withTenantTransaction(pool, { orgId: 'org-a', projectId: 'project-a' }, async () => 'ok')
  );

  assert.deepEqual(releaseCalls, [undefined]);
});

test('preserves a frozen operation error when rollback also fails', async () => {
  const operationError = Object.freeze(new Error('frozen operation error'));
  const rollbackError = new Error('connection lost during rollback');
  const releaseCalls = [];
  const client = {
    async query(sql) {
      if (sql === 'ROLLBACK') throw rollbackError;
      return { rows: [] };
    },
    release(error) { releaseCalls.push(error); }
  };
  const pool = { async connect() { return client; } };

  await assert.rejects(
    withTenantTransaction(pool, { orgId: 'org-a', projectId: 'project-a' }, async () => {
      throw operationError;
    }),
    (error) => error === operationError
  );

  assert.deepEqual(releaseCalls, [rollbackError]);
});

test('discards a pooled client when BEGIN fails', async () => {
  const beginError = new Error('connection lost during BEGIN');
  const releaseCalls = [];
  const client = {
    async query(sql) {
      if (sql === 'BEGIN') throw beginError;
      return { rows: [] };
    },
    release(error) { releaseCalls.push(error); }
  };
  const pool = { async connect() { return client; } };

  await assert.rejects(
    withTenantTransaction(pool, { orgId: 'org-a', projectId: 'project-a' }, async () => 'unused'),
    (error) => error === beginError
  );

  assert.deepEqual(releaseCalls, [beginError]);
});


test('discards a pooled client when BEGIN rejects with a falsy reason', async () => {
  const releaseCalls = [];
  const client = {
    async query(sql) {
      if (sql === 'BEGIN') throw undefined;
      return { rows: [] };
    },
    release(error) { releaseCalls.push(error); }
  };
  const pool = { async connect() { return client; } };

  await assert.rejects(
    withTenantTransaction(pool, { orgId: 'org-a', projectId: 'project-a' }, async () => 'unused'),
    (error) => error === undefined
  );

  assert.equal(releaseCalls.length, 1);
  assert.ok(releaseCalls[0], 'uncertain BEGIN state must force client discard');
});

test('discards a pooled client when ROLLBACK rejects with a falsy reason', async () => {
  const operationError = new Error('tenant operation failed');
  const releaseCalls = [];
  const client = {
    async query(sql) {
      if (sql === 'ROLLBACK') throw undefined;
      return { rows: [] };
    },
    release(error) { releaseCalls.push(error); }
  };
  const pool = { async connect() { return client; } };

  await assert.rejects(
    withTenantTransaction(pool, { orgId: 'org-a', projectId: 'project-a' }, async () => {
      throw operationError;
    }),
    (error) => error === operationError
  );

  assert.equal(releaseCalls.length, 1);
  assert.ok(releaseCalls[0], 'uncertain ROLLBACK state must force client discard');
});
