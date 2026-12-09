'use strict';

const { test } = require('node:test');
const { Pool } = require('pg');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.API_TOKEN = process.env.API_TOKEN || 'runtime-integration-test-token-2026';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://brain:brain_test_password@127.0.0.1:5432/brain_test';
// The integration suite shares one API server across more than 100 protected requests.
// Rate-limit enforcement itself is tested separately in auth.test.js with a limit of 1.
process.env.RATE_LIMIT_MAX = '1000';

const { app, pool } = require('../src/index');
const testAdminPool = new Pool({
  connectionString: process.env.TEST_ADMIN_DATABASE_URL || process.env.DATABASE_URL
});

test('Runtime DB_QUERY_TIMEOUT_MS cancels a PostgreSQL statement that exceeds its deadline', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, () => {
  const infraDir = path.resolve(__dirname, '..');
  const script = [
    "process.env.NODE_ENV = 'test';",
    "process.env.API_TOKEN = 'statement-timeout-integration-token';",
    "process.env.DB_QUERY_TIMEOUT_MS = '50';",
    "const { pool } = require('./src/index.js');",
    "pool.query('SELECT pg_sleep(0.2)').then(async () => {",
    "  console.error('Statement unexpectedly exceeded configured deadline');",
    "  await pool.end();",
    "  process.exitCode = 1;",
    "}).catch(async (error) => {",
    "  console.log('STATEMENT_TIMEOUT:' + error.code);",
    "  await pool.end();",
    "  if (error.code !== '57014') process.exitCode = 1;",
    "});"
  ].join(String.fromCharCode(10));
  const child = spawnSync(process.execPath, ['-e', script], {
    cwd: infraDir,
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'test' },
    timeout: 5000
  });
  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /STATEMENT_TIMEOUT:57014/);
});
test('PostgreSQL append idempotency is atomic under concurrent requests', {
  skip: process.env.RUN_DB_INTEGRATION_TESTS !== '1'
}, async (t) => {
  await testAdminPool.query('TRUNCATE TABLE brain_entry_idempotency, brain_entries, memory_idempotency, memory RESTART IDENTITY CASCADE');

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
    await testAdminPool.end();
  });

  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  const token = process.env.API_TOKEN;

  async function append(key, payload) {
    const response = await fetch(baseUrl + '/memory/append', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Idempotency-Key': key
      },
      body: JSON.stringify(payload)
    });
    return { status: response.status, body: await response.json() };
  }

  await t.test('two simultaneous writes with one key persist exactly one row', async () => {
    const key = 'concurrent-key-001';
    const payload = {
      type: 'note',
      content: 'parallel idempotency proof',
      tags: ['integration'],
      refs: ['test/runtime.integration.test.js']
    };

    const results = await Promise.all([append(key, payload), append(key, payload)]);
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 201]);
    assert.equal(results[0].body.id, results[1].body.id);

    const memoryCount = await pool.query(
      'SELECT COUNT(*)::int AS count FROM memory WHERE content = $1',
      [payload.content]
    );
    const receiptCount = await pool.query(
      'SELECT COUNT(*)::int AS count FROM memory_idempotency WHERE idempotency_key = $1',
      [key]
    );
    assert.equal(memoryCount.rows[0].count, 1);
    assert.equal(receiptCount.rows[0].count, 1);

    const replay = await append(key, payload);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.id, results[0].body.id);
  });

  await t.test('same key with a different payload returns 409 and does not append', async () => {
    const key = 'payload-conflict-001';
    const original = { type: 'note', content: 'original body', tags: [], refs: [] };
    const changed = { type: 'note', content: 'changed body', tags: [], refs: [] };

    const first = await append(key, original);
    const second = await append(key, changed);

    assert.equal(first.status, 201);
    assert.equal(second.status, 409);

    const rows = await pool.query(
      'SELECT content FROM memory WHERE content IN ($1, $2) ORDER BY content',
      [original.content, changed.content]
    );
    assert.deepEqual(rows.rows.map((row) => row.content), [original.content]);
  });

  await t.test('invalid idempotency key is rejected before persistence', async () => {
    const response = await fetch(baseUrl + '/memory/append', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'invalid key with spaces'
      },
      body: JSON.stringify({ type: 'note', content: 'must not persist', tags: [], refs: [] })
    });

    assert.equal(response.status, 400);
    const rows = await pool.query(
      'SELECT COUNT(*)::int AS count FROM memory WHERE content = $1',
      ['must not persist']
    );
    assert.equal(rows.rows[0].count, 0);
  });

  await t.test('canonical BrainEntry API persists and replays the complete Hub contract atomically', async () => {
    const key = 'brain-contract-integration-001';
    const payload = {
      type: 'decision',
      content: 'atomic brain contract proof',
      summary: 'integration',
      tags: ['integration', 'atomic'],
      source: { tool: 'manual', project: 'runtime-ci' },
      metadata: { confidence: 1, source: 'test' }
    };

    async function save(entry = payload) {
      const response = await fetch(baseUrl + '/api/brain/entries', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          'Idempotency-Key': key
        },
        body: JSON.stringify(entry)
      });
      return { status: response.status, body: await response.json() };
    }

    const results = await Promise.all([save(), save()]);
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 201]);
    assert.equal(results[0].body.id, results[1].body.id);
    assert.match(results[0].body.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    assert.equal(results[0].body.source.tool, 'manual');
    assert.equal(results[0].body.metadata.confidence, 1);
    assert.equal(typeof results[0].body.timestamp, 'string');

    const conflicting = await save({ ...payload, content: 'different body for the same key' });
    assert.equal(conflicting.status, 409);

    const counts = await pool.query(
      'SELECT (SELECT COUNT(*)::int FROM brain_entries) AS entries, ' +
      '(SELECT COUNT(*)::int FROM brain_entry_idempotency) AS receipts'
    );
    assert.equal(counts.rows[0].entries, 1);
    assert.equal(counts.rows[0].receipts, 1);

    const health = await fetch(baseUrl + '/api/brain/health');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, 'ok');

    const recent = await fetch(baseUrl + '/api/brain/recent?limit=10', {
      headers: { Authorization: 'Bearer ' + token }
    });
    assert.equal(recent.status, 200);
    assert.equal((await recent.json())[0].id, results[0].body.id);

    const search = await fetch(baseUrl + '/api/brain/search?q=atomic%20brain%20contract&mode=hybrid', {
      headers: { Authorization: 'Bearer ' + token }
    });
    assert.equal(search.status, 200);
    assert.equal((await search.json()).total, 1);

    const stats = await fetch(baseUrl + '/api/brain/stats', {
      headers: { Authorization: 'Bearer ' + token }
    });
    assert.equal(stats.status, 200);
    const statsBody = await stats.json();
    assert.equal(statsBody.totalEntries, 1);
    assert.equal(statsBody.entriesBySource.manual, 1);
    assert.equal(typeof statsBody.lastUpdated, 'string');

    const unsupportedSemantic = await fetch(baseUrl + '/api/brain/search?q=atomic&mode=semantic', {
      headers: { Authorization: 'Bearer ' + token }
    });
    assert.equal(unsupportedSemantic.status, 501);

    const deleted = await fetch(baseUrl + '/api/brain/entries/' + encodeURIComponent(results[0].body.id), {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + token }
    });
    assert.equal(deleted.status, 200);
    assert.deepEqual(await deleted.json(), { ok: true });
  });



  await t.test('canonical BrainEntry POST accepts the frozen contract without an Idempotency-Key header', async () => {
    const payload = {
      type: 'decision',
      content: 'contract-compatible POST without optional idempotency header',
      summary: 'no header required by published Hub contract',
      tags: ['integration', 'contract'],
      source: { tool: 'manual', project: 'runtime-ci' },
      metadata: { contract: 'frozen-v1' }
    };
    const before = await pool.query(
      'SELECT COUNT(*)::int AS count FROM brain_entry_idempotency'
    );
    const response = await fetch(baseUrl + '/api/brain/entries', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.content, payload.content);
    assert.equal(body.type, payload.type);
    assert.equal(body.source.tool, 'manual');
    assert.match(body.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    assert.equal(typeof body.timestamp, 'string');

    const after = await pool.query(
      'SELECT COUNT(*)::int AS count FROM brain_entry_idempotency'
    );
    assert.equal(after.rows[0].count, before.rows[0].count);
    const persisted = await pool.query(
      'SELECT COUNT(*)::int AS count FROM brain_entries WHERE content = $1',
      [payload.content]
    );
    assert.equal(persisted.rows[0].count, 1);
  });

  await t.test('canonical BrainEntry validation rejects invalid field types without persistence', async () => {
    const valid = {
      type: 'decision',
      content: 'invalid-type-matrix-baseline',
      summary: 'type validation',
      tags: ['integration'],
      source: { tool: 'manual', project: 'runtime-ci' },
      metadata: {}
    };
    const cases = [
      { name: 'array request body', body: [] },
      { name: 'unsupported entry type', patch: { type: 'unsupported-type' } },
      { name: 'non-string type', patch: { type: 42 } },
      { name: 'non-string content', patch: { content: 42 } },
      { name: 'non-string summary', patch: { summary: 42 } },
      { name: 'non-array tags', patch: { tags: 'integration' } },
      { name: 'non-string tag member', patch: { tags: ['integration', 42] } },
      { name: 'empty tag member', patch: { tags: [''] } },
      { name: 'array source', patch: { source: [] } },
      { name: 'non-string source tool', patch: { source: { tool: 42 } } },
      { name: 'non-string source project', patch: { source: { tool: 'manual', project: 42 } } },
      { name: 'null metadata', patch: { metadata: null } },
      { name: 'array metadata', patch: { metadata: [] } }
    ];

    const before = await pool.query(
      'SELECT ' +
        '(SELECT COUNT(*)::int FROM brain_entries) AS entries, ' +
        '(SELECT COUNT(*)::int FROM brain_entry_idempotency) AS receipts'
    );

    for (let index = 0; index < cases.length; index += 1) {
      const current = cases[index];
      const body = current.body === undefined
        ? { ...valid, content: 'invalid-type-matrix-' + index, ...current.patch }
        : current.body;
      const response = await fetch(baseUrl + '/api/brain/entries', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      const result = await response.json();

      assert.equal(response.status, 400, current.name);
      assert.equal(typeof result.error, 'string', current.name + ' must return a structured validation error');
    }

    const after = await pool.query(
      'SELECT ' +
        '(SELECT COUNT(*)::int FROM brain_entries) AS entries, ' +
        '(SELECT COUNT(*)::int FROM brain_entry_idempotency) AS receipts'
    );
    assert.deepEqual(after.rows[0], before.rows[0]);
    const invalidRows = await pool.query(
      "SELECT COUNT(*)::int AS count FROM brain_entries WHERE content LIKE 'invalid-type-matrix-%'"
    );
    assert.equal(invalidRows.rows[0].count, 0);
  });

  await t.test('query filters reject empty enum values and malformed canonical UUIDs', async () => {
    const before = await pool.query(
      'SELECT ' +
        '(SELECT COUNT(*)::int FROM memory) AS legacy_entries, ' +
        '(SELECT COUNT(*)::int FROM brain_entries) AS brain_entries'
    );
    const invalidRequests = [
      { method: 'GET', path: '/memory/recent?type=', name: 'empty legacy Memory type' },
      { method: 'GET', path: '/api/brain/recent?type=', name: 'empty canonical Brain type' },
      { method: 'GET', path: '/api/brain/search?q=filter-validation&type=', name: 'empty canonical search type' },
      { method: 'GET', path: '/api/brain/search?q=filter-validation&tags=one&tags=two', name: 'repeated canonical tags filter' },
      { method: 'GET', path: '/memory/recent?type=note&type=task', name: 'repeated legacy Memory type filter' },
      { method: 'DELETE', path: '/api/brain/entries/not-a-uuid', name: 'malformed canonical entry UUID' }
    ];

    for (const current of invalidRequests) {
      const response = await fetch(baseUrl + current.path, {
        method: current.method,
        headers: { Authorization: 'Bearer ' + token }
      });
      assert.equal(response.status, 400, current.name);
      const body = await response.json();
      assert.equal(typeof body.error, 'string', current.name + ' must return a structured error');
    }

    const validFilters = [
      { path: '/memory/recent?type=note', name: 'valid legacy Memory enum' },
      { path: '/api/brain/recent?type=decision', name: 'valid canonical Brain enum' }
    ];
    for (const current of validFilters) {
      const response = await fetch(baseUrl + current.path, {
        headers: { Authorization: 'Bearer ' + token }
      });
      assert.equal(response.status, 200, current.name);
    }

    const after = await pool.query(
      'SELECT ' +
        '(SELECT COUNT(*)::int FROM memory) AS legacy_entries, ' +
        '(SELECT COUNT(*)::int FROM brain_entries) AS brain_entries'
    );
    assert.deepEqual(after.rows[0], before.rows[0], 'invalid filters and malformed UUID must not mutate either store');
  });

  await t.test('legacy Memory list and search reject non-integer and out-of-range limit values', async () => {
    const invalidLimits = [
      { name: 'zero', query: 'limit=0' },
      { name: 'above maximum', query: 'limit=101' },
      { name: 'negative', query: 'limit=-1' },
      { name: 'fractional', query: 'limit=1.5' },
      { name: 'numeric prefix with suffix', query: 'limit=10abc' },
      { name: 'scientific notation', query: 'limit=1e1' },
      { name: 'trailing line feed', query: 'limit=1%0A' },
      { name: 'trailing carriage return', query: 'limit=1%0D' },
      { name: 'empty value', query: 'limit=' },
      { name: 'repeated values', query: 'limit=1&limit=2' }
    ];
    const routes = ['/memory/recent', '/memory/search'];

    for (const route of routes) {
      for (const current of invalidLimits) {
        const response = await fetch(baseUrl + route + '?' + current.query, {
          headers: { Authorization: 'Bearer ' + token }
        });
        assert.equal(response.status, 400, route + ' must reject ' + current.name);
        assert.deepEqual(
          await response.json(),
          { error: 'limit must be an integer between 1 and 100' },
          route + ' must return a stable limit validation error for ' + current.name
        );
      }

      for (const validLimit of ['1', '100']) {
        const response = await fetch(baseUrl + route + '?limit=' + validLimit, {
          headers: { Authorization: 'Bearer ' + token }
        });
        assert.equal(response.status, 200, route + ' must accept boundary limit ' + validLimit);
      }
    }
  });

  await t.test('legacy Memory search enforces q and tag scalar length boundaries', async () => {
    const invalidQueries = [
      { name: 'repeated q values', query: 'q=one&q=two' },
      { name: 'repeated tag values', query: 'tag=one&tag=two' },
      { name: 'array q value', query: 'q%5B%5D=one' },
      { name: 'array tag value', query: 'tag%5B%5D=one' },
      { name: 'object q value', query: 'q%5Bterm%5D=one' },
      { name: 'object tag value', query: 'tag%5Bterm%5D=one' },
      { name: 'q exceeds maximum', query: 'q=' + 'x'.repeat(501) },
      { name: 'tag exceeds maximum', query: 'tag=' + 't'.repeat(256) }
    ];

    const before = await pool.query(
      'SELECT COUNT(*)::int AS entries FROM memory'
    );

    for (const current of invalidQueries) {
      const response = await fetch(baseUrl + '/memory/search?' + current.query, {
        headers: { Authorization: 'Bearer ' + token }
      });
      assert.equal(response.status, 400, current.name);
      const body = await response.json();
      assert.equal(typeof body.error, 'string', current.name + ' must return a structured validation error');
    }

    const validQueries = [
      { name: 'empty q is accepted by the optional schema', query: 'q=' },
      { name: 'empty tag is accepted by the optional schema', query: 'tag=' },
      { name: 'q exactly at maxLength', query: 'q=' + 'x'.repeat(500) },
      { name: 'tag exactly at maxLength', query: 'tag=' + 't'.repeat(255) }
    ];

    for (const current of validQueries) {
      const response = await fetch(baseUrl + '/memory/search?' + current.query, {
        headers: { Authorization: 'Bearer ' + token }
      });
      assert.equal(response.status, 200, current.name);
      assert.ok(Array.isArray(await response.json()), current.name + ' must preserve the legacy array response');
    }

    const after = await pool.query(
      'SELECT COUNT(*)::int AS entries FROM memory'
    );
    assert.deepEqual(after.rows[0], before.rows[0], 'search filter validation must not mutate the Memory store');
  });

  await t.test('legacy Memory search returns substring q, exact tag, and conjunctive filter results', async () => {
    const fixtures = [
      {
        content: 'search-semantics-match alpha recovery plan',
        tags: ['search-semantics-exact', 'search-semantics-combined']
      },
      {
        content: 'search-semantics-match beta response plan',
        tags: ['search-semantics-other']
      },
      {
        content: 'search-semantics-unrelated gamma recovery plan',
        tags: ['search-semantics-exact']
      }
    ];

    const createdIds = [];
    for (let index = 0; index < fixtures.length; index += 1) {
      const current = fixtures[index];
      const result = await append('legacy-search-semantics-' + index, {
        type: 'note',
        content: current.content,
        tags: current.tags,
        refs: ['runtime.integration.test.js']
      });
      assert.equal(result.status, 201, 'search fixture ' + index + ' must be created');
      assert.equal(result.body.content, current.content);
      createdIds.push(result.body.id);
    }
    assert.equal(new Set(createdIds).size, 3, 'each fixture must have a distinct persisted id');

    async function search(query) {
      const response = await fetch(baseUrl + '/memory/search?' + query, {
        headers: { Authorization: 'Bearer ' + token }
      });
      assert.equal(response.status, 200, 'valid search query must return HTTP 200: ' + query);
      const result = await response.json();
      assert.ok(Array.isArray(result), 'legacy search response must remain an array');
      return result.map((entry) => entry.content).sort();
    }

    assert.deepEqual(
      await search('q=search-semantics-match'),
      [
        'search-semantics-match alpha recovery plan',
        'search-semantics-match beta response plan'
      ].sort(),
      'q-only search must return all substring matches and exclude unrelated content'
    );

    assert.deepEqual(
      await search('tag=search-semantics-exact'),
      [
        'search-semantics-match alpha recovery plan',
        'search-semantics-unrelated gamma recovery plan'
      ].sort(),
      'tag-only search must match the complete tag value'
    );

    assert.deepEqual(
      await search('q=search-semantics-match&tag=search-semantics-combined'),
      ['search-semantics-match alpha recovery plan'],
      'combined q and tag filters must apply conjunctively'
    );

    assert.deepEqual(
      await search('tag=search-semantics-exac'),
      [],
      'a tag prefix must not match a longer stored tag'
    );
    assert.deepEqual(
      await search('q=search-semantics-missing'),
      [],
      'an unmatched text query must return an empty array'
    );
    assert.deepEqual(
      await search('tag=search-semantics-missing'),
      [],
      'an unmatched tag query must return an empty array'
    );

    const persisted = await pool.query(
      "SELECT COUNT(*)::int AS count FROM memory WHERE content LIKE 'search-semantics-%'"
    );
    assert.equal(persisted.rows[0].count, 3, 'search requests must not mutate the fixture rows');
  });

  await t.test('legacy Memory append rejects invalid field shapes without persisting rows or receipts', async () => {
    const valid = {
      type: 'note',
      content: 'legacy-invalid-validation-baseline',
      tags: [],
      refs: []
    };
    const cases = [
      { name: 'non-string type', patch: { type: 42 } },
      { name: 'unsupported type', patch: { type: 'unsupported-type' } },
      { name: 'empty type', patch: { type: '' } },
      { name: 'non-string content', patch: { content: 42 } },
      { name: 'empty content', patch: { content: '' } },
      { name: 'oversized content', patch: { content: 'x'.repeat(50001) } },
      { name: 'non-array tags', patch: { tags: 'integration' } },
      { name: 'null tags', patch: { tags: null } },
      { name: 'non-string tag member', patch: { tags: ['integration', 42] } },
      { name: 'oversized tag member', patch: { tags: ['t'.repeat(256)] } },
      { name: 'too many tags', patch: { tags: Array.from({ length: 21 }, (_, index) => 'tag-' + index) } },
      { name: 'non-array refs', patch: { refs: 'reference' } },
      { name: 'null refs', patch: { refs: null } },
      { name: 'non-string ref member', patch: { refs: ['reference', 42] } },
      { name: 'oversized ref member', patch: { refs: ['r'.repeat(256)] } },
      { name: 'too many refs', patch: { refs: Array.from({ length: 21 }, (_, index) => 'ref-' + index) } },
      { name: 'array request body', body: [] }
    ];

    const before = await pool.query(
      'SELECT ' +
        '(SELECT COUNT(*)::int FROM memory) AS entries, ' +
        '(SELECT COUNT(*)::int FROM memory_idempotency) AS receipts'
    );

    for (let index = 0; index < cases.length; index += 1) {
      const current = cases[index];
      const body = current.body === undefined
        ? { ...valid, content: 'legacy-invalid-validation-' + index, ...current.patch }
        : current.body;
      const response = await fetch(baseUrl + '/memory/append', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'legacy-invalid-validation-' + index
        },
        body: JSON.stringify(body)
      });
      const result = await response.json();

      assert.equal(response.status, 400, current.name);
      assert.equal(typeof result.error, 'string', current.name + ' must return a structured validation error');
    }

    const after = await pool.query(
      'SELECT ' +
        '(SELECT COUNT(*)::int FROM memory) AS entries, ' +
        '(SELECT COUNT(*)::int FROM memory_idempotency) AS receipts'
    );
    assert.deepEqual(after.rows[0], before.rows[0], 'invalid Legacy Memory inputs must not create rows or idempotency receipts');
  });

  await t.test('legacy Memory and canonical Brain use independent idempotency namespaces and isolated stores', async () => {
    const sharedKey = 'cross-surface-idempotency-001';
    const legacyPayload = {
      type: 'note',
      content: 'legacy-scope-contract-row',
      tags: [],
      refs: ['cross-surface-contract-test']
    };
    const brainPayload = {
      type: 'decision',
      content: 'canonical-brain-scope-contract-row',
      tags: ['integration', 'scope'],
      source: { tool: 'manual', project: 'cross-surface-contract-test' },
      metadata: { purpose: 'independent-idempotency-namespace-regression' }
    };

    const legacyFirst = await append(sharedKey, legacyPayload);
    const brainFirstResponse = await fetch(baseUrl + '/api/brain/entries', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Idempotency-Key': sharedKey
      },
      body: JSON.stringify(brainPayload)
    });
    const brainFirst = { status: brainFirstResponse.status, body: await brainFirstResponse.json() };

    assert.equal(legacyFirst.status, 201);
    assert.equal(brainFirst.status, 201);

    const legacyReplay = await append(sharedKey, legacyPayload);
    const brainReplayResponse = await fetch(baseUrl + '/api/brain/entries', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Idempotency-Key': sharedKey
      },
      body: JSON.stringify(brainPayload)
    });
    const brainReplay = { status: brainReplayResponse.status, body: await brainReplayResponse.json() };

    assert.equal(legacyReplay.status, 200);
    assert.equal(legacyReplay.body.id, legacyFirst.body.id);
    assert.equal(brainReplay.status, 200);
    assert.equal(brainReplay.body.id, brainFirst.body.id);

    const legacyConflict = await append(sharedKey, {
      ...legacyPayload,
      content: 'legacy-scope-conflicting-payload'
    });
    const brainConflictResponse = await fetch(baseUrl + '/api/brain/entries', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Idempotency-Key': sharedKey
      },
      body: JSON.stringify({ ...brainPayload, content: 'brain-scope-conflicting-payload' })
    });
    await brainConflictResponse.body?.cancel();

    assert.equal(legacyConflict.status, 409);
    assert.equal(brainConflictResponse.status, 409);

    const persisted = await pool.query(
      'SELECT ' +
      '(SELECT COUNT(*)::int FROM memory WHERE content = $1) AS legacy_rows, ' +
      '(SELECT COUNT(*)::int FROM brain_entries WHERE content = $2) AS brain_rows, ' +
      '(SELECT COUNT(*)::int FROM memory_idempotency WHERE idempotency_key = $3) AS legacy_receipts, ' +
      '(SELECT COUNT(*)::int FROM brain_entry_idempotency WHERE idempotency_key = $3) AS brain_receipts',
      [legacyPayload.content, brainPayload.content, sharedKey]
    );
    assert.deepEqual(persisted.rows[0], {
      legacy_rows: 1,
      brain_rows: 1,
      legacy_receipts: 1,
      brain_receipts: 1
    });

    const legacyRecentResponse = await fetch(baseUrl + '/memory/recent?limit=100', {
      headers: { Authorization: 'Bearer ' + token }
    });
    const legacyRecent = await legacyRecentResponse.json();
    const brainRecentResponse = await fetch(baseUrl + '/api/brain/recent?limit=50', {
      headers: { Authorization: 'Bearer ' + token }
    });
    const brainRecent = await brainRecentResponse.json();

    assert.equal(legacyRecentResponse.status, 200);
    assert.equal(brainRecentResponse.status, 200);
    assert.ok(legacyRecent.some((entry) => entry.content === legacyPayload.content));
    assert.ok(!legacyRecent.some((entry) => entry.content === brainPayload.content));
    assert.ok(brainRecent.some((entry) => entry.content === brainPayload.content));
    assert.ok(!brainRecent.some((entry) => entry.content === legacyPayload.content));
  });

});
