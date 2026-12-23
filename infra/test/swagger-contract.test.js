'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const openapi = require('../src/swagger.json');

test('canonical BrainEntry OpenAPI contract declares Idempotency-Key optional', () => {
  const operation = openapi.paths['/api/brain/entries'].post;
  const header = operation.parameters.find((parameter) =>
    parameter.in === 'header' && parameter.name === 'Idempotency-Key'
  );

  assert.ok(header, 'BrainEntry idempotency header must remain documented');
  assert.equal(header.required, false, 'Idempotency-Key must not be required for canonical BrainEntry creation');
  assert.equal(header.schema.minLength, 1);
  assert.equal(header.schema.maxLength, 255);
  assert.match(header.description, /optional/i);
  assert.match(operation.description, /without the header/i);
  assert.match(operation.description, /no idempotency receipt/i);
});


test('TBFW proxy contract is authenticated, exact, and explicitly fail-closed', () => {
  const read = openapi.paths['/api/tbfw/read-head'].post;
  const advance = openapi.paths['/api/tbfw/advance-head'].post;

  assert.deepEqual(read.security, [{ BearerAuth: [] }]);
  assert.deepEqual(advance.security, [{ BearerAuth: [] }]);
  assert.equal(read.requestBody.content['application/json'].schema.maxProperties, 0);
  assert.equal(
    advance.requestBody.content['application/json'].schema.$ref,
    '#/components/schemas/TbfwAdvanceRequest'
  );
  assert.ok(read.responses['503']);
  assert.ok(advance.responses['503']);
  assert.match(advance.description, /No automatic retry/i);
  assert.equal(
    openapi.components.schemas.TbfwAdvanceRequest.additionalProperties,
    false
  );
  assert.equal(
    openapi.components.schemas.TbfwOutcomeResponse.properties.authorizationAllowed.enum[0],
    false
  );
});
