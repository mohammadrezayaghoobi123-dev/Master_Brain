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
