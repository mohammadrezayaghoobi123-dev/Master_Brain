'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REQUIRED_FILES = [
  'deploy/tbfw-service/Dockerfile',
  'packages/mbreg1_tbfw_runtime/pyproject.toml',
  'services/tbfw_service/server.py',
  '.dockerignore'
];

function readEnvValue(envPath, name) {
  if (!fs.existsSync(envPath)) return undefined;
  const line = fs.readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .find((entry) => entry.trim().startsWith(name + '='));
  if (!line) return undefined;
  let value = line.slice(line.indexOf('=') + 1).trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1);
  }
  return value;
}

function verifyTbfwEngineContext(overrides = {}) {
  const envPath = path.resolve(__dirname, '..', '.env');
  const contextValue =
    overrides.TBFW_ENGINE_CONTEXT ||
    process.env.TBFW_ENGINE_CONTEXT ||
    readEnvValue(envPath, 'TBFW_ENGINE_CONTEXT');
  const expectedSha =
    overrides.TBFW_ENGINE_EXPECTED_SHA ||
    process.env.TBFW_ENGINE_EXPECTED_SHA ||
    readEnvValue(envPath, 'TBFW_ENGINE_EXPECTED_SHA');

  if (typeof contextValue !== 'string' || !path.isAbsolute(contextValue)) {
    throw new Error('TBFW_ENGINE_CONTEXT must be an absolute local checkout path');
  }
  if (typeof expectedSha !== 'string' || !/^[a-f0-9]{40}$/.test(expectedSha)) {
    throw new Error('TBFW_ENGINE_EXPECTED_SHA must be a 40-character lowercase Git commit SHA');
  }

  const context = fs.realpathSync(contextValue);
  const actualSha = execFileSync(
    'git',
    ['-C', context, 'rev-parse', 'HEAD'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  ).trim();
  if (actualSha !== expectedSha) {
    throw new Error('Security Engine checkout SHA does not match TBFW_ENGINE_EXPECTED_SHA');
  }

  const status = execFileSync(
    'git',
    ['-C', context, 'status', '--porcelain', '--untracked-files=all'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  if (status.trim().length > 0) {
    throw new Error('Security Engine checkout must be clean before building the sidecar');
  }

  for (const relativePath of REQUIRED_FILES) {
    const requiredPath = path.join(context, relativePath);
    if (!fs.existsSync(requiredPath) || !fs.statSync(requiredPath).isFile()) {
      throw new Error('Pinned Security Engine checkout is missing required sidecar source files');
    }
  }

  return { context, commitSha: actualSha };
}

if (require.main === module) {
  try {
    const verified = verifyTbfwEngineContext();
    process.stdout.write('Verified clean Security Engine context at ' + verified.commitSha + '\n');
  } catch (error) {
    process.stderr.write((error && error.message) || 'TBFW engine context verification failed');
    process.stderr.write('\n');
    process.exitCode = 1;
  }
}

module.exports = { verifyTbfwEngineContext };
