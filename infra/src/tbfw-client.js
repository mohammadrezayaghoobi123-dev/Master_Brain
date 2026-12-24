'use strict';

const fs = require('node:fs');
const { URL } = require('node:url');

const MAX_REQUEST_BODY_BYTES = 1024 * 1024;

function unavailableResult(error) {
  return {
    outcome: 'TBFW_SERVICE_UNAVAILABLE',
    error: typeof error === 'string' && error.length > 0 ? error : 'SERVICE_UNAVAILABLE',
    currentHead: null,
    receipt: null,
    mutationCount: null,
    authorizationAllowed: false,
    failClosed: true
  };
}

function validateServiceUrl(baseUrl, { allowLoopbackForTests = false } = {}) {
  if (typeof baseUrl !== 'string' || baseUrl.length === 0) {
    throw new TypeError('TBFW_SERVICE_URL must be configured');
  }

  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new TypeError('TBFW_SERVICE_URL must be a valid private TBFW service URL');
  }

  const privateComposeService =
    parsed.protocol === 'http:' &&
    parsed.hostname === 'tbfw-service' &&
    parsed.port === '8787';
  const loopbackTestService =
    allowLoopbackForTests === true &&
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
    parsed.port.length > 0;

  if (
    (!privateComposeService && !loopbackTestService) ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new TypeError('TBFW_SERVICE_URL must target the private TBFW service URL');
  }

  return parsed;
}

function readServiceToken(tokenFile) {
  const token = fs.readFileSync(tokenFile);
  const text = token.toString('utf8');
  if (
    token.length < 32 ||
    Buffer.from(text, 'utf8').compare(token) !== 0 ||
    !/^[\x21-\x7e]{32,}$/.test(text)
  ) {
    throw new Error('invalid service token file');
  }
  return text;
}

function isAdapterResponse(value) {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.outcome === 'string' &&
    Object.hasOwn(value, 'currentHead') &&
    Object.hasOwn(value, 'receipt') &&
    Object.hasOwn(value, 'mutationCount') &&
    (value.mutationCount === null ||
      (Number.isSafeInteger(value.mutationCount) && value.mutationCount >= 0)) &&
    value.authorizationAllowed === false &&
    value.failClosed === true
  );
}

function createTbfwClient({
  baseUrl,
  tokenFile,
  fetchImpl = globalThis.fetch,
  timeoutMs = 2000,
  allowLoopbackForTests = false
} = {}) {
  const serviceUrl = validateServiceUrl(baseUrl, { allowLoopbackForTests });
  if (typeof tokenFile !== 'string' || tokenFile.length === 0) {
    throw new TypeError('TBFW_SERVICE_SECRET_PATH must be configured');
  }
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetchImpl must be a function');
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
    throw new RangeError('TBFW service timeout must be between 1 and 30000 milliseconds');
  }

  async function send(path, body) {
    let token;
    try {
      token = readServiceToken(tokenFile);
    } catch {
      return unavailableResult('SERVICE_TOKEN_UNAVAILABLE');
    }

    let response;
    try {
      response = await fetchImpl(new URL(path, serviceUrl), {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json'
        },
        body,
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (error) {
      return unavailableResult(
        error && (error.name === 'TimeoutError' || error.name === 'AbortError')
          ? 'TIMEOUT'
          : 'NETWORK_ERROR'
      );
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      return unavailableResult('INVALID_SERVICE_RESPONSE');
    }

    if (!response.ok) {
      return unavailableResult(
        payload && typeof payload.error === 'string'
          ? payload.error
          : 'HTTP_' + response.status
      );
    }

    if (!isAdapterResponse(payload)) {
      return unavailableResult('INVALID_SERVICE_RESPONSE');
    }

    return payload;
  }

  return Object.freeze({
    readHead() {
      return send('/v1/read-head', '{}');
    },

    advanceHead(request) {
      if (!request || typeof request !== 'object' || Array.isArray(request)) {
        return Promise.resolve(unavailableResult('INVALID_REQUEST'));
      }
      let body;
      try {
        body = JSON.stringify(request);
      } catch {
        return Promise.resolve(unavailableResult('INVALID_REQUEST'));
      }
      if (typeof body !== 'string' || Buffer.byteLength(body, 'utf8') > MAX_REQUEST_BODY_BYTES) {
        return Promise.resolve(unavailableResult('INVALID_REQUEST'));
      }
      return send('/v1/advance-head', body);
    },

    advanceHeadRaw(rawBody) {
      if (
        !Buffer.isBuffer(rawBody) ||
        rawBody.length === 0 ||
        rawBody.length > MAX_REQUEST_BODY_BYTES
      ) {
        return Promise.resolve(unavailableResult('INVALID_REQUEST'));
      }
      return send('/v1/advance-head', rawBody);
    }
  });
}

module.exports = {
  createTbfwClient,
  unavailableResult
};
