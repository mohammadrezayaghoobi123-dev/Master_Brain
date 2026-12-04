'use strict';

const { timingSafeEqual } = require('node:crypto');
const { recordSecurityAuditEvent } = require('./security-audit');

function createAuthMiddleware(configuredToken, logger) {
  if (
    typeof configuredToken !== 'string' ||
    configuredToken.length === 0 ||
    configuredToken.trim() !== configuredToken
  ) {
    throw new Error('API_TOKEN must be configured with a non-empty value and no surrounding whitespace');
  }

  const expectedToken = Buffer.from(configuredToken, 'utf8');

  return function auth(req, res, next) {
    const authorization = req.headers && req.headers.authorization;
    const match = typeof authorization === 'string'
      ? /^Bearer ([^\s]+)$/i.exec(authorization)
      : null;

    if (!match) {
      recordSecurityAuditEvent(logger, 'security.auth_failure', req, 'missing_or_malformed_authorization');
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const suppliedToken = Buffer.from(match[1], 'utf8');
    const matches = suppliedToken.length === expectedToken.length &&
      timingSafeEqual(suppliedToken, expectedToken);

    if (!matches) {
      recordSecurityAuditEvent(logger, 'security.auth_failure', req, 'invalid_bearer_token');
      return res.status(401).json({ error: 'Unauthorized' });
    }

    return next();
  };
}

module.exports = { createAuthMiddleware };
