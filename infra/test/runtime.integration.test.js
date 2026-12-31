'use strict';

const { test } = require('node:test');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.API_TOKEN = process.env.API_TOKEN || 'runtime-integration-test-token-2026';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://brain:brain_test_password@127.0.0.1:5432/brain_test';
process.env.BRAIN_API_ORG_ID = process.env.BRAIN_API_ORG_ID || 'org-runtime-test';
process.env.BRAIN_API_PROJECT_ID = process.env.BRAIN_API_PROJECT_ID || 'project-runtime-test';

const { app, pool } = require('../src/index');
const { withTenantTransaction } = require('../src/tenant-context');
const tenantContext = Object.freeze({ orgId: process.env.BRAIN_API_ORG_ID, projectId: process.env.BRAIN_API_PROJECT_ID });

function tenantQuery(sql, params = []) {
  return withTenantTransaction(pool, tenantContext, (client) =>
    client.query(sql, [tenantContext.orgId, tenantContext.projectId, ...params])
  );
}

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
  for (const table of ['brain_operation_registry', 'brain_entry_idempotency', 'brain_entries', 'memory_idempotency', 'memory']) {
    await tenantQuery('DELETE FROM ' + table + ' WHERE org_id = $1 AND project_id = $2');
  }

  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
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

    const memoryCount = await tenantQuery(
      'SELECT COUNT(*)::int AS count FROM memory WHERE org_id = $1 AND project_id = $2 AND content = $3',
      [payload.content]
    );
    const receiptCount = await tenantQuery(
      'SELECT COUNT(*)::int AS count FROM memory_idempotency WHERE org_id = $1 AND project_id = $2 AND idempotency_key = $3',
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

    const rows = await tenantQuery(
      'SELECT content FROM memory WHERE org_id = $1 AND project_id = $2 AND content IN ($3, $4) ORDER BY content',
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
    const rows = await tenantQuery(
      'SELECT COUNT(*)::int AS count FROM memory WHERE org_id = $1 AND project_id = $2 AND content = $3',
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

    const counts = await tenantQuery(
      'SELECT (SELECT COUNT(*)::int FROM brain_entries WHERE org_id = $1 AND project_id = $2) AS entries, ' +
      '(SELECT COUNT(*)::int FROM brain_entry_idempotency WHERE org_id = $1 AND project_id = $2) AS receipts'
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
    const before = await tenantQuery(
      'SELECT COUNT(*)::int AS count FROM brain_entry_idempotency WHERE org_id = $1 AND project_id = $2'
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

    const after = await tenantQuery(
      'SELECT COUNT(*)::int AS count FROM brain_entry_idempotency WHERE org_id = $1 AND project_id = $2'
    );
    assert.equal(after.rows[0].count, before.rows[0].count);
    const persisted = await tenantQuery(
      'SELECT COUNT(*)::int AS count FROM brain_entries WHERE org_id = $1 AND project_id = $2 AND content = $3',
      [payload.content]
    );
    assert.equal(persisted.rows[0].count, 1);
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

    const persisted = await tenantQuery(
      'SELECT ' +
      '(SELECT COUNT(*)::int FROM memory WHERE org_id = $1 AND project_id = $2 AND content = $3) AS legacy_rows, ' +
      '(SELECT COUNT(*)::int FROM brain_entries WHERE org_id = $1 AND project_id = $2 AND content = $4) AS brain_rows, ' +
      '(SELECT COUNT(*)::int FROM memory_idempotency WHERE org_id = $1 AND project_id = $2 AND idempotency_key = $5) AS legacy_receipts, ' +
      '(SELECT COUNT(*)::int FROM brain_entry_idempotency WHERE org_id = $1 AND project_id = $2 AND idempotency_key = $5) AS brain_receipts',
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


  await t.test('Backend operation identity, receipt resolution, and terminalization are atomic', async () => {
    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json'
    };
    const operationId = 'auto-memory-' + 'a'.repeat(64);

    const unauthorizedIdentity = await fetch(baseUrl + '/api/brain/identity');
    assert.equal(unauthorizedIdentity.status, 401);

    const invalidResolve = await fetch(baseUrl + '/api/brain/operations/resolve', {
      method: 'POST',
      headers,
      body: JSON.stringify({ operationId: 'invalid operation id' })
    });
    assert.equal(invalidResolve.status, 400);

    const identityResponse = await fetch(baseUrl + '/api/brain/identity', {
      headers: { Authorization: headers.Authorization }
    });
    assert.equal(identityResponse.status, 200);
    assert.deepEqual(await identityResponse.json(), {
      identityVersion: 1,
      orgId: 'org-runtime-test',
      projectId: 'project-runtime-test',
      role: 'service'
    });

    async function resolve(id) {
      const response = await fetch(baseUrl + '/api/brain/operations/resolve', {
        method: 'POST',
        headers,
        body: JSON.stringify({ operationId: id })
      });
      return { status: response.status, body: await response.json() };
    }

    async function terminalize(id) {
      const response = await fetch(baseUrl + '/api/brain/operations/terminalize', {
        method: 'POST',
        headers,
        body: JSON.stringify({ operationId: id })
      });
      return { status: response.status, body: await response.json() };
    }

    async function save(id, content) {
      const response = await fetch(baseUrl + '/api/brain/entries', {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': id },
        body: JSON.stringify({
          type: 'decision',
          content,
          tags: ['terminalization'],
          source: { tool: 'auto-memory' },
          metadata: { contentHash: 'b'.repeat(64) }
        })
      });
      return { status: response.status, body: await response.json() };
    }

    const absent = await resolve(operationId);
    assert.equal(absent.status, 200);
    assert.deepEqual(absent.body, { found: false });

    const fenced = await terminalize(operationId);
    assert.equal(fenced.status, 200);
    assert.equal(fenced.body.operationId, operationId);
    assert.equal(fenced.body.found, false);
    assert.equal(fenced.body.terminalized, true);
    assert.match(fenced.body.fenceId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    assert.equal(typeof fenced.body.terminalizedAt, 'string');

    const repeatedFence = await terminalize(operationId);
    assert.deepEqual(repeatedFence.body, fenced.body);
    const stillAbsent = await resolve(operationId);
    assert.deepEqual(stillAbsent.body, { found: false });

    const rejectedLateWrite = await save(operationId, 'must not arrive after terminalization');
    assert.equal(rejectedLateWrite.status, 409);

    const receiptKey = 'auto-memory-' + 'c'.repeat(64);
    const saved = await save(receiptKey, 'receipt exists before terminalization');
    assert.equal(saved.status, 201);
    const positive = await terminalize(receiptKey);
    assert.equal(positive.status, 200);
    assert.equal(positive.body.found, true);
    assert.equal(positive.body.entry.id, saved.body.id);
    const resolved = await resolve(receiptKey);
    assert.equal(resolved.status, 200);
    assert.equal(resolved.body.found, true);
    assert.equal(resolved.body.entry.id, saved.body.id);

    const raceKey = 'auto-memory-' + 'd'.repeat(64);
    const [raceSave, raceTerminalize] = await Promise.all([
      save(raceKey, 'race between commit and terminalization'),
      terminalize(raceKey)
    ]);
    if (raceTerminalize.body.found === true) {
      assert.equal(raceSave.status, 201);
      assert.equal(raceTerminalize.body.entry.id, raceSave.body.id);
    } else {
      assert.equal(raceTerminalize.body.terminalized, true);
      assert.equal(raceSave.status, 409);
    }
    const raceRetry = await save(raceKey, 'race between commit and terminalization');
    if (raceTerminalize.body.found === true) {
      assert.equal(raceRetry.status, 200);
      assert.equal(raceRetry.body.id, raceSave.body.id);
    } else {
      assert.equal(raceRetry.status, 409);
    }
  });


  await t.test('deleting a BrainEntry tombstones its operation receipt across resolve, terminalize, and replay', async () => {
    const operationId = 'auto-memory-' + 'e'.repeat(64);
    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json'
    };
    const payload = {
      type: 'decision',
      content: 'receipt tombstone regression',
      tags: ['terminalization', 'tombstone'],
      source: { tool: 'auto-memory' },
      metadata: { contentHash: 'e'.repeat(64) }
    };

    const savedResponse = await fetch(baseUrl + '/api/brain/entries', {
      method: 'POST',
      headers: { ...headers, 'Idempotency-Key': operationId },
      body: JSON.stringify(payload)
    });
    const saved = await savedResponse.json();
    assert.equal(savedResponse.status, 201);

    const deletedResponse = await fetch(baseUrl + '/api/brain/entries/' + encodeURIComponent(saved.id), {
      method: 'DELETE',
      headers: { Authorization: headers.Authorization }
    });
    assert.equal(deletedResponse.status, 200);

    const requests = [
      ['resolve', baseUrl + '/api/brain/operations/resolve', {
        method: 'POST', headers, body: JSON.stringify({ operationId })
      }],
      ['terminalize', baseUrl + '/api/brain/operations/terminalize', {
        method: 'POST', headers, body: JSON.stringify({ operationId })
      }],
      ['replay', baseUrl + '/api/brain/entries', {
        method: 'POST', headers: { ...headers, 'Idempotency-Key': operationId }, body: JSON.stringify(payload)
      }]
    ];
    for (const [name, url, init] of requests) {
      const response = await fetch(url, init);
      const body = await response.json();
      assert.equal(response.status, 409, name + ' must not expose or replay a deleted receipt');
      assert.equal(body.code, 'IDEMPOTENCY_RESULT_TOMBSTONED');
    }

    const persisted = await tenantQuery(
      'SELECT ' +
      '(SELECT COUNT(*)::int FROM brain_entries WHERE org_id = $1 AND project_id = $2 AND id = $3::uuid) AS active_entries, ' +
      '(SELECT COUNT(*)::int FROM brain_entry_idempotency WHERE org_id = $1 AND project_id = $2 AND idempotency_key = $4) AS receipts, ' +
      '(SELECT COUNT(*)::int FROM brain_entry_idempotency WHERE org_id = $1 AND project_id = $2 AND idempotency_key = $4 AND tombstoned_at IS NOT NULL) AS tombstones',
      [saved.id, operationId]
    );
    assert.deepEqual(persisted.rows[0], { active_entries: 0, receipts: 1, tombstones: 1 });
  });

});
