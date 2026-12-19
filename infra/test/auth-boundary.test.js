'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAuthMiddleware } = require('../src/auth');

function makeResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    }
  };
}

test('service-token middleware rejects missing, empty, and whitespace-padded configuration', () => {
  for (const token of [undefined, null, '', ' ', ' token', 'token ']) {
    assert.throws(
      () => createAuthMiddleware(token),
      /API_TOKEN/,
      'invalid API_TOKEN configuration must fail during startup'
    );
  }
});

test('service-token middleware rejects missing, malformed, and incorrect credentials', () => {
  const middleware = createAuthMiddleware('backend-service-test-token');
  const cases = [
    {},
    { authorization: 'Basic dXNlcjpwYXNz' },
    { authorization: 'Bearer wrong-token' },
    { authorization: 'Bearer backend-service-test-token extra' },
    { authorization: 'Bearer backend-service-test-token ' },
    { authorization: ['Bearer backend-service-test-token'] }
  ];

  for (const headers of cases) {
    const req = { headers };
    const res = makeResponse();
    let nextCalled = false;

    middleware(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.body, { error: 'Unauthorized' });
  }
});

test('valid service token does not manufacture an end-user identity from caller headers', () => {
  const middleware = createAuthMiddleware('backend-service-test-token');
  const req = {
    headers: {
      authorization: 'Bearer backend-service-test-token',
      'x-user-id': 'attacker-selected-user',
      'x-org-id': 'attacker-selected-tenant',
      'x-project-id': 'attacker-selected-project',
      'x-role': 'admin'
    }
  };
  const res = makeResponse();
  let nextCalled = false;

  middleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(res.statusCode, null);
  assert.equal(req.user, undefined);
  assert.equal(req.auth, undefined);
  assert.equal(req.principal, undefined);
  assert.equal(req.tenant, undefined);
});

test('service token comparison remains exact and does not normalize credential bytes', () => {
  const middleware = createAuthMiddleware('CaseSensitive-Service-Token');
  for (const authorization of [
    'Bearer caseSensitive-Service-Token',
    'Bearer CaseSensitive-Service-Token ',
    'Bearer  CaseSensitive-Service-Token'
  ]) {
    const req = { headers: { authorization } };
    const res = makeResponse();
    let nextCalled = false;
    middleware(req, res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 401);
  }
});
