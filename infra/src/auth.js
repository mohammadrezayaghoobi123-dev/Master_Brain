'use strict';

const { timingSafeEqual } = require('node:crypto');

function createAuthMiddleware(configuredToken) {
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
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const suppliedToken = Buffer.from(match[1], 'utf8');
    const matches = suppliedToken.length === expectedToken.length &&
      timingSafeEqual(suppliedToken, expectedToken);

    if (!matches) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    return next();
  };
}

module.exports = { createAuthMiddleware };
