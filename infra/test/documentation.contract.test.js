import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');

test('canonical BrainEntry idempotency documentation matches the runtime contract', () => {
  assert.match(readme, /POST \/api\/brain\/entries[\s\S]*?Idempotency-Key.*?optional/i);
  assert.match(readme, /Without the header, the API accepts the create request \(201\) but creates no idempotency receipt/i);
  assert.doesNotMatch(readme, /POST \/api\/brain\/entries[^\n]*requires a key recorded/i);
  assert.doesNotMatch(readme, /BrainEntry append without a valid idempotency key is rejected/i);
});

test('legacy Memory and canonical Brain idempotency scopes remain distinct', () => {
  assert.match(readme, /POST \/memory\/append/);
  assert.match(readme, /POST \/api\/brain\/entries/);
  assert.match(readme, /A legacy `\/memory\/append` request without an idempotency key remains non-idempotent/i);
  assert.match(readme, /canonical `\/api\/brain\/entries` request without the optional header is accepted \(201\)/i);
});
