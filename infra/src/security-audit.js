'use strict';

const RATE_LIMIT_RESPONSE = Object.freeze({
  error: 'Too many requests, please try again later'
});

function recordSecurityAuditEvent(logger, event, req) {
  if (!logger || typeof logger.warn !== 'function') return;

  const remoteAddress = req && req.socket && typeof req.socket.remoteAddress === 'string'
    ? req.socket.remoteAddress
    : null;
  const method = req && typeof req.method === 'string' ? req.method : null;
  const path = req && typeof req.path === 'string' ? req.path : null;

  logger.warn({
    event,
    occurredAt: new Date().toISOString(),
    remoteAddress,
    method,
    path
  }, event);
}

function createRateLimitHandler(logger) {
  return function rateLimitHandler(req, res) {
    recordSecurityAuditEvent(logger, 'security.rate_limit_exceeded', req);
    return res.status(429).json(RATE_LIMIT_RESPONSE);
  };
}

module.exports = { createRateLimitHandler, recordSecurityAuditEvent };
