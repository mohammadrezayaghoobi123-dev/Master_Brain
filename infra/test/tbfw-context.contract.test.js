'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { verifyTbfwEngineContext } = require('../scripts/verify-tbfw-engine-context');

function makeEngineRepo(t) {
  const context = fs.mkdtempSync(path.join(os.tmpdir(), 'security-engine-context-'));
  t.after(() => fs.rmSync(context, { recursive: true, force: true }));
  execFileSync('git', ['init', context], { stdio: 'ignore' });
  execFileSync('git', ['-C', context, 'config', 'user.email', 'ci@example.invalid'], { stdio: 'ignore' });
  execFileSync('git', ['-C', context, 'config', 'user.name', 'CI Test'], { stdio: 'ignore' });
  for (const relative of [
    'deploy/tbfw-service/Dockerfile',
    'packages/mbreg1_tbfw_runtime/pyproject.toml',
    'services/tbfw_service/server.py',
    '.dockerignore'
  ]) {
    const filename = path.join(context, relative);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, 'test-only\n');
  }
  execFileSync('git', ['-C', context, 'add', '.'], { stdio: 'ignore' });
  execFileSync('git', ['-C', context, 'commit', '-m', 'test fixture'], { stdio: 'ignore' });
  const sha = execFileSync('git', ['-C', context, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  return { context, sha };
}

test('pinned clean Security Engine context is accepted', (t) => {
  const { context, sha } = makeEngineRepo(t);
  const result = verifyTbfwEngineContext({
    TBFW_ENGINE_CONTEXT: context,
    TBFW_ENGINE_EXPECTED_SHA: sha
  });
  assert.equal(result.commitSha, sha);
  assert.equal(result.context, fs.realpathSync(context));
});

test('mutable or mismatched Security Engine checkout is rejected', (t) => {
  const { context, sha } = makeEngineRepo(t);
  assert.throws(() => verifyTbfwEngineContext({
    TBFW_ENGINE_CONTEXT: context,
    TBFW_ENGINE_EXPECTED_SHA: '0'.repeat(40)
  }), /does not match/);
  fs.writeFileSync(path.join(context, 'untracked.txt'), 'untracked');
  assert.throws(() => verifyTbfwEngineContext({
    TBFW_ENGINE_CONTEXT: context,
    TBFW_ENGINE_EXPECTED_SHA: sha
  }), /must be clean/);
});

test('relative context and malformed SHA are rejected', () => {
  assert.throws(() => verifyTbfwEngineContext({
    TBFW_ENGINE_CONTEXT: '.',
    TBFW_ENGINE_EXPECTED_SHA: 'a'.repeat(40)
  }), /absolute/);
  assert.throws(() => verifyTbfwEngineContext({
    TBFW_ENGINE_CONTEXT: path.resolve('.'),
    TBFW_ENGINE_EXPECTED_SHA: 'not-a-sha'
  }), /40-character/);
});

