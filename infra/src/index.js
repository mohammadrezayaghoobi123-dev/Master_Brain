const express = require('express');
const { Pool } = require('pg');
const { createHash, randomUUID } = require('node:crypto');
const { createAuthMiddleware } = require('./auth');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const pino = require('pino');
const pinoHttp = require('pino-http');
const swaggerUi = require('swagger-ui-express');
const swaggerDocument = require('./swagger.json');

// Logger Setup
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers.x-api-key', 'req.headers.idempotency-key', 'req.query', 'req.params'],
    censor: '[REDACTED]'
  },
  transport: process.env.NODE_ENV !== 'production' ? {
    target: 'pino-pretty',
    options: { colorize: true }
  } : undefined
});

const app = express();

// CORS Configuration
const corsOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : false;

const corsOptions = {
  origin: corsOrigins,
  methods: ['GET', 'POST', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  maxAge: 86400
};
app.use(cors(corsOptions));

// Request Logging
app.use(pinoHttp({
  logger,
  serializers: {
    req(req) {
      const serialized = pino.stdSerializers.req(req);
      if (typeof serialized.url === 'string') {
        serialized.url = serialized.url.split('?')[0];
      }
      return serialized;
    }
  }
}));

// Runtime numeric settings are validated before Express middleware and pool creation.
function positiveIntegerEnv(name, fallback, maximum) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  if (!/^[1-9][0-9]*$/.test(raw)) {
    throw new Error(name + ' must be a positive integer');
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value > maximum) {
    throw new Error(name + ' must be a positive integer no greater than ' + maximum);
  }
  return value;
}

const rateLimitWindowMs = positiveIntegerEnv('RATE_LIMIT_WINDOW_MS', 60000, 86400000);
const rateLimitMax = positiveIntegerEnv('RATE_LIMIT_MAX', 100, 1000000);

// Rate Limiting
const limiter = rateLimit({
  windowMs: rateLimitWindowMs,
  max: rateLimitMax,
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false
});
app.use(['/memory', '/api/brain'], limiter);

// Parse request bodies only after the memory rate limiter.
app.use(express.json({ limit: '1mb' }));

// Database Pool
const dbQueryTimeoutMs = positiveIntegerEnv('DB_QUERY_TIMEOUT_MS', 10000, 600000);
const dbPoolMax = positiveIntegerEnv('DB_POOL_MAX', 10, 100);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: dbPoolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
  statement_timeout: dbQueryTimeoutMs
});

pool.on('error', (err) => {
  logger.error({ code: err && err.code }, 'Unexpected database pool error');
});

const auth = createAuthMiddleware(process.env.API_TOKEN);

// Input Validation Helpers
const validateString = (value, fieldName, minLen = 1, maxLen = 10000) => {
  if (typeof value !== 'string') {
    return `${fieldName} must be a string`;
  }
  if (value.length < minLen) {
    return `${fieldName} must be at least ${minLen} characters`;
  }
  if (value.length > maxLen) {
    return `${fieldName} must be at most ${maxLen} characters`;
  }
  return null;
};

const validateArray = (value, fieldName, maxLen = 50) => {
  if (!Array.isArray(value)) {
    return `${fieldName} must be an array`;
  }
  if (value.length > maxLen) {
    return `${fieldName} must have at most ${maxLen} items`;
  }
  for (const item of value) {
    if (typeof item !== 'string' || item.length > 255) {
      return `Each item in ${fieldName} must be a string with max 255 chars`;
    }
  }
  return null;
};

const VALID_TYPES = ['policy', 'decision', 'learning', 'code', 'error', 'fix', 'note', 'task'];

const BRAIN_ENTRY_TYPES = new Set([
  'decision', 'fix', 'learning', 'pattern', 'preference',
  'config', 'error', 'context', 'conversation'
]);
const BRAIN_SOURCE_TOOLS = new Set([
  'claude-code', 'codex', 'cursor', 'api', 'manual', 'auto-memory'
]);
const BRAIN_SOURCE_FIELDS = new Set(['tool', 'session_id', 'project', 'file', 'user_id']);
const BRAIN_ENTRY_FIELDS = new Set(['type', 'content', 'summary', 'tags', 'source', 'metadata']);

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
}

function validateBrainEntryInput(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'Request body must be an object';
  if (Object.keys(value).some((key) => !BRAIN_ENTRY_FIELDS.has(key))) return 'Request body contains unsupported fields';
  if (typeof value.type !== 'string' || !BRAIN_ENTRY_TYPES.has(value.type)) return 'Invalid BrainEntry type';
  if (typeof value.content !== 'string' || value.content.length > 10000) return 'content must be a string with at most 10000 characters';
  if (value.summary !== undefined && (typeof value.summary !== 'string' || value.summary.length > 200)) {
    return 'summary must be a string with at most 200 characters';
  }
  if (!Array.isArray(value.tags) || value.tags.length < 1 || value.tags.length > 10 ||
      !value.tags.every((tag) => typeof tag === 'string' && tag.trim().length > 0)) {
    return 'tags must contain 1 to 10 non-empty strings';
  }
  if (!value.source || typeof value.source !== 'object' || Array.isArray(value.source)) return 'source must be an object';
  if (Object.keys(value.source).some((key) => !BRAIN_SOURCE_FIELDS.has(key))) return 'source contains unsupported fields';
  if (typeof value.source.tool !== 'string' || !BRAIN_SOURCE_TOOLS.has(value.source.tool)) return 'source.tool is invalid';
  for (const field of ['session_id', 'project', 'file', 'user_id']) {
    if (value.source[field] !== undefined && typeof value.source[field] !== 'string') {
      return 'source.' + field + ' must be a string';
    }
  }
  if (value.metadata !== undefined &&
      (!value.metadata || typeof value.metadata !== 'object' || Array.isArray(value.metadata))) return 'metadata must be an object';
  return null;
}

function brainEntryFromRow(row) {
  const entry = {
    id: String(row.id),
    type: row.type,
    content: row.content,
    tags: row.tags,
    source: row.source,
    timestamp: new Date(row.created_at).toISOString(),
    metadata: row.metadata || {}
  };
  if (row.summary !== null && row.summary !== undefined) entry.summary = row.summary;
  return entry;
}

function isValidOperationId(value) {
  return typeof value === 'string' && value.length >= 1 && value.length <= 255 &&
    Array.from(value).every((character) => {
      const code = character.charCodeAt(0);
      return code >= 33 && code <= 126;
    });
}

function isValidIdentityId(value) {
  return typeof value === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
}

function getTenantScope() {
  const orgId = process.env.BRAIN_API_ORG_ID;
  const projectId = process.env.BRAIN_API_PROJECT_ID;
  if (!isValidIdentityId(orgId) || !isValidIdentityId(projectId)) throw new Error('Tenant service identity is unavailable or invalid');
  return { orgId, projectId };
}

async function applyTenantContext(client) {
  const { orgId, projectId } = getTenantScope();
  await client.query("SELECT set_config('app.tenant_org_id', $1, true), set_config('app.tenant_project_id', $2, true)", [orgId, projectId]);
}

async function tenantQuery(sql, params = []) {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN');
    transactionOpen = true;
    await applyTenantContext(client);
    const result = await client.query(sql, params);
    await client.query('COMMIT');
    transactionOpen = false;
    return result;
  } catch (error) {
    if (transactionOpen) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        logger.error({ code: rollbackError && rollbackError.code }, 'Failed to roll back tenant query');
      }
    }
    throw error;
  } finally { client.release(); }
}

function parseBrainLimit(rawValue, fallback) {
  if (rawValue === undefined) return fallback;
  if (typeof rawValue !== 'string' || rawValue.length === 0 ||
      !Array.from(rawValue).every((character) => character >= '0' && character <= '9')) return null;
  const value = Number(rawValue);
  return Number.isSafeInteger(value) && value >= 1 && value <= 50 ? value : null;
}

// Authentication is always fail-closed; createAuthMiddleware rejects missing configuration at startup.

// API Documentation
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Health check (no auth, no rate limit)
app.get('/health', async (req, res) => {
  try {
    const start = Date.now();
    await pool.query('SELECT 1');
    const dbLatency = Date.now() - start;

    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version || '1.0.0',
      db: { status: 'connected', latency_ms: dbLatency }
    });
  } catch (err) {
    logger.error({ code: err && err.code }, 'Health check failed');
    res.status(500).json({
      status: 'error',
      timestamp: new Date().toISOString(),
      db: { status: 'disconnected', error: 'Database unavailable' }
    });
  }
});


app.get('/api/brain/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    return res.json({ status: 'ok', version: process.env.npm_package_version || '1.0.0' });
  } catch (err) {
    logger.error({ code: err && err.code }, 'Brain API health check failed');
    return res.status(500).json({ status: 'error' });
  }
});

app.get('/api/brain/identity', auth, async (req, res) => {
  let identity;
  try { identity = getTenantScope(); } catch { return res.status(503).json({ error: 'SERVICE_IDENTITY_UNAVAILABLE' }); }
  const { orgId, projectId } = identity;
  return res.status(200).json({ identityVersion: 1, orgId, projectId, role: 'service' });
});

app.post('/api/brain/operations/resolve', auth, async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((key) => key !== 'operationId') ||
      !isValidOperationId(body.operationId)) {
    return res.status(400).json({ error: 'Invalid operationId' });
  }
  try {
    const receipt = await tenantQuery(
      'SELECT response_body, tombstoned_at FROM brain_entry_idempotency WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND idempotency_key = $1',
      [body.operationId]
    );
    if (receipt.rowCount === 0) return res.status(200).json({ found: false });
    if (receipt.rows[0].tombstoned_at) {
      return res.status(409).json({ error: 'Operation receipt refers to a deleted BrainEntry', code: 'IDEMPOTENCY_RESULT_TOMBSTONED' });
    }
    const entry = receipt.rows[0].response_body;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        typeof entry.id !== 'string' || typeof entry.content !== 'string') {
      logger.error({ operationId: body.operationId }, 'Stored operation receipt is malformed');
      return res.status(500).json({ error: 'Invalid operation receipt' });
    }
    return res.status(200).json({ found: true, status: 201, entry });
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to resolve Brain operation');
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/brain/operations/terminalize', auth, async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some((key) => key !== 'operationId') ||
      !isValidOperationId(body.operationId)) {
    return res.status(400).json({ error: 'Invalid operationId' });
  }
  let client;
  let transactionOpen = false;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;
    await applyTenantContext(client);
    await client.query(
      "INSERT INTO brain_operation_registry (org_id, project_id, operation_id, state) VALUES ($2, $3, $1, 'open') ON CONFLICT (org_id, project_id, operation_id) DO NOTHING",
      [body.operationId, getTenantScope().orgId, getTenantScope().projectId]
    );
    const locked = await client.query(
      'SELECT state, fence_id, terminalized_at FROM brain_operation_registry WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND operation_id = $1 FOR UPDATE',
      [body.operationId]
    );
    if (locked.rowCount !== 1) throw new Error('Operation registry row unavailable after lock');
    const receipt = await client.query(
      'SELECT response_body, tombstoned_at FROM brain_entry_idempotency WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND idempotency_key = $1',
      [body.operationId]
    );
    if (receipt.rowCount === 1) {
      if (receipt.rows[0].tombstoned_at) {
        await client.query('COMMIT');
        transactionOpen = false;
        return res.status(409).json({ error: 'Operation receipt refers to a deleted BrainEntry', code: 'IDEMPOTENCY_RESULT_TOMBSTONED' });
      }
      const entry = receipt.rows[0].response_body;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
          typeof entry.id !== 'string' || typeof entry.content !== 'string') {
        throw new Error('Stored operation receipt is malformed');
      }
      await client.query('COMMIT');
      transactionOpen = false;
      return res.status(200).json({ operationId: body.operationId, found: true, status: 201, entry });
    }
    const current = locked.rows[0];
    if (current.state === 'terminalized') {
      await client.query('COMMIT');
      transactionOpen = false;
      return res.status(200).json({
        operationId: body.operationId, found: false, terminalized: true,
        fenceId: String(current.fence_id), terminalizedAt: new Date(current.terminalized_at).toISOString()
      });
    }
    const fenceId = randomUUID();
    const fenced = await client.query(
      "UPDATE brain_operation_registry SET state = 'terminalized', fence_id = $2, terminalized_at = NOW() WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND operation_id = $1 RETURNING fence_id, terminalized_at",
      [body.operationId, fenceId]
    );
    if (fenced.rowCount !== 1) throw new Error('Operation terminalization fence was not persisted');
    await client.query('COMMIT');
    transactionOpen = false;
    return res.status(200).json({
      operationId: body.operationId, found: false, terminalized: true,
      fenceId: String(fenced.rows[0].fence_id), terminalizedAt: new Date(fenced.rows[0].terminalized_at).toISOString()
    });
  } catch (err) {
    if (client && transactionOpen) {
      try { await client.query('ROLLBACK'); }
      catch (rollbackError) { logger.error({ code: rollbackError && rollbackError.code }, 'Failed to roll back operation terminalization'); }
    }
    logger.error({ code: err && err.code }, 'Failed to terminalize Brain operation');
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    if (client) client.release();
  }
});

app.post('/api/brain/entries', auth, async (req, res) => {
  const input = req.body || {};
  const validationError = validateBrainEntryInput(input);
  if (validationError) return res.status(400).json({ error: validationError });
  const idempotencyKey = req.get('Idempotency-Key');
  const validKeyChars = typeof idempotencyKey === 'string' && idempotencyKey.length >= 1 &&
    idempotencyKey.length <= 255 && Array.from(idempotencyKey).every((character) => {
      const code = character.charCodeAt(0);
      return code >= 33 && code <= 126;
    });
  // Idempotency-Key is an optional extension, not a required part of the frozen
  // BrainEntry request contract. When supplied, retain receiver-side replay
  // protection; when absent, process the documented POST normally.
  if (idempotencyKey !== undefined && !validKeyChars) {
    return res.status(400).json({ error: 'Invalid Idempotency-Key header' });
  }

  const requestHash = idempotencyKey
    ? createHash('sha256')
        .update('brain-entry-request-v1\n')
        .update(canonicalJson(input))
        .digest('hex')
    : undefined;
  const sqlParam = String.fromCharCode(36);

  let client;
  let transactionOpen = false;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;
    await applyTenantContext(client);

    if (idempotencyKey && requestHash) {
      await client.query(
        "INSERT INTO brain_operation_registry (org_id, project_id, operation_id, state) VALUES ($2, $3, $1, 'open') ON CONFLICT (org_id, project_id, operation_id) DO NOTHING",
        [idempotencyKey, getTenantScope().orgId, getTenantScope().projectId]
      );
      const operation = await client.query(
        'SELECT state FROM brain_operation_registry WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND operation_id = $1 FOR UPDATE',
        [idempotencyKey]
      );
      if (operation.rowCount !== 1) throw new Error('Operation registry row unavailable after lock');
      if (operation.rows[0].state === 'terminalized') {
        await client.query('COMMIT');
        transactionOpen = false;
        return res.status(409).json({ error: 'Operation already terminalized' });
      }

      const claimSql =
        'INSERT INTO brain_entry_idempotency (org_id, project_id, idempotency_key, request_hash, response_body) ' +
        'VALUES (' + sqlParam + '3, ' + sqlParam + '4, ' + sqlParam + '1, ' + sqlParam + '2, ' + "'{}'::jsonb" + ') ' +
        'ON CONFLICT (org_id, project_id, idempotency_key) DO NOTHING RETURNING idempotency_key';
      const claim = await client.query(claimSql, [idempotencyKey, requestHash, getTenantScope().orgId, getTenantScope().projectId]);

      if (claim.rowCount === 0) {
        const existingSql =
          'SELECT request_hash, response_body, tombstoned_at FROM brain_entry_idempotency WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND idempotency_key = ' + sqlParam + '1';
        const existing = await client.query(existingSql, [idempotencyKey]);
        if (existing.rowCount !== 1) throw new Error('Idempotency receipt unavailable after key conflict');

        await client.query('COMMIT');
        transactionOpen = false;
        if (existing.rows[0].tombstoned_at) {
          return res.status(409).json({ error: 'Operation receipt refers to a deleted BrainEntry', code: 'IDEMPOTENCY_RESULT_TOMBSTONED' });
        }
        if (existing.rows[0].request_hash !== requestHash) {
          return res.status(409).json({ error: 'Idempotency-Key already used with a different request' });
        }
        return res.status(200).json(existing.rows[0].response_body);
      }
    }

    const insertSql =
      'INSERT INTO brain_entries (org_id, project_id, type, content, summary, tags, source, metadata) ' +
      'VALUES (' + sqlParam + '7, ' + sqlParam + '8, ' + sqlParam + '1, ' + sqlParam + '2, ' + sqlParam + '3, ' + sqlParam + '4, ' +
      sqlParam + '5::jsonb, ' + sqlParam + '6::jsonb) ' +
      'RETURNING id, type, content, summary, tags, source, metadata, created_at';
    const inserted = await client.query(insertSql, [
      input.type,
      input.content,
      input.summary === undefined ? null : input.summary,
      input.tags,
      JSON.stringify(input.source),
      JSON.stringify(input.metadata === undefined ? {} : input.metadata),
      getTenantScope().orgId,
      getTenantScope().projectId
    ]);
    const entry = brainEntryFromRow(inserted.rows[0]);

    if (idempotencyKey) {
      const updateSql =
        'UPDATE brain_entry_idempotency SET response_body = ' + sqlParam + '2::jsonb WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND idempotency_key = ' + sqlParam + '1';
      await client.query(updateSql, [idempotencyKey, JSON.stringify(entry)]);
    }
    await client.query('COMMIT');
    transactionOpen = false;
    logger.info({ id: entry.id, type: entry.type }, 'Brain entry created');
    return res.status(201).json(entry);
  } catch (err) {
    if (client && transactionOpen) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        logger.error({ code: rollbackError && rollbackError.code }, 'Failed to roll back Brain entry transaction');
      }
    }
    logger.error({ code: err && err.code }, 'Failed to create Brain entry');
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    if (client) client.release();
  }
});

app.get('/api/brain/recent', auth, async (req, res) => {
  const limit = parseBrainLimit(req.query.limit, 10);
  if (limit === null) return res.status(400).json({ error: 'limit must be an integer between 1 and 50' });
  const type = req.query.type;
  if (type !== undefined && (typeof type !== 'string' || !BRAIN_ENTRY_TYPES.has(type))) {
    return res.status(400).json({ error: 'Invalid BrainEntry type filter' });
  }
  try {
    const params = [];
    const sqlParam = String.fromCharCode(36);
    let query = 'SELECT id, type, content, summary, tags, source, metadata, created_at FROM brain_entries WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true)';
    if (type) {
      params.push(type);
      query += ' AND type = ' + sqlParam + params.length;
    }
    params.push(limit);
    query += ' ORDER BY created_at DESC LIMIT ' + sqlParam + params.length;
    const result = await tenantQuery(query, params);
    return res.json(result.rows.map(brainEntryFromRow));
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to get recent Brain entries');
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/brain/search', auth, async (req, res) => {
  const queryText = req.query.q;
  if (typeof queryText !== 'string' || queryText.length === 0 || queryText.length > 500) {
    return res.status(400).json({ error: 'q must be a non-empty string with at most 500 characters' });
  }
  const mode = req.query.mode === undefined ? 'hybrid' : req.query.mode;
  if (mode === 'semantic') return res.status(501).json({ error: 'SEMANTIC_SEARCH_UNAVAILABLE' });
  if (mode !== 'keyword' && mode !== 'hybrid') {
    return res.status(400).json({ error: 'mode must be keyword or hybrid; semantic search is not available' });
  }
  const limit = parseBrainLimit(req.query.limit, 10);
  if (limit === null) return res.status(400).json({ error: 'limit must be an integer between 1 and 50' });
  const type = req.query.type;
  if (type !== undefined && (typeof type !== 'string' || !BRAIN_ENTRY_TYPES.has(type))) {
    return res.status(400).json({ error: 'Invalid BrainEntry type filter' });
  }
  const rawTags = req.query.tags;
  if (rawTags !== undefined && typeof rawTags !== 'string') {
    return res.status(400).json({ error: 'tags must be a comma-separated string' });
  }
  const tags = rawTags === undefined ? [] : rawTags.split(',').map((tag) => tag.trim()).filter(Boolean);
  if (tags.some((tag) => tag.length > 255)) return res.status(400).json({ error: 'Each tag filter must be at most 255 characters' });

  try {
    const sqlParam = String.fromCharCode(36);
    const params = [queryText];
    const queryPlaceholder = sqlParam + '1';
    const conditions = [];
    if (mode === 'keyword') {
      conditions.push("(content ILIKE '%' || " + queryPlaceholder + " || '%' OR COALESCE(summary, '') ILIKE '%' || " + queryPlaceholder + " || '%')");
    } else {
      conditions.push(
        "(content ILIKE '%' || " + queryPlaceholder + " || '%' OR COALESCE(summary, '') ILIKE '%' || " + queryPlaceholder + " || '%' " +
        "OR to_tsvector('simple', content) @@ plainto_tsquery('simple', " + queryPlaceholder + ") " +
        "OR EXISTS (SELECT 1 FROM unnest(tags) AS entry_tag WHERE entry_tag ILIKE '%' || " + queryPlaceholder + " || '%'))"
      );
    }
    if (type) {
      params.push(type);
      conditions.push('type = ' + sqlParam + params.length);
    }
    if (tags.length > 0) {
      params.push(tags);
      conditions.push('tags && ' + sqlParam + params.length + '::text[]');
    }
    const where = ' WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND ' + conditions.join(' AND ');
    const countResult = await tenantQuery('SELECT COUNT(*)::int AS total FROM brain_entries' + where, params);
    const result = await tenantQuery(
      'SELECT id, type, content, summary, tags, source, metadata, created_at FROM brain_entries' +
      where + ' ORDER BY created_at DESC LIMIT ' + sqlParam + (params.length + 1),
      [...params, limit]
    );
    return res.json({
      entries: result.rows.map(brainEntryFromRow),
      total: countResult.rows[0].total,
      query: queryText,
      mode
    });
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to search Brain entries');
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/brain/stats', auth, async (req, res) => {
  try {
    const [summary, byType, bySource, storage] = await Promise.all([
      tenantQuery('SELECT COUNT(*)::int AS total_entries, MAX(created_at) AS last_updated FROM brain_entries WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true)'),
      tenantQuery('SELECT type, COUNT(*)::int AS count FROM brain_entries WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) GROUP BY type ORDER BY type'),
      tenantQuery("SELECT COALESCE(source->>'tool', 'unknown') AS source_tool, COUNT(*)::int AS count FROM brain_entries WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) GROUP BY source_tool ORDER BY source_tool"),
      tenantQuery("SELECT 'not-attributable'::text AS storage_size")
    ]);
    const entriesByType = {};
    for (const row of byType.rows) entriesByType[row.type] = row.count;
    const entriesBySource = {};
    for (const row of bySource.rows) entriesBySource[row.source_tool] = row.count;
    const lastUpdated = summary.rows[0].last_updated
      ? new Date(summary.rows[0].last_updated).toISOString()
      : null;
    return res.json({
      totalEntries: summary.rows[0].total_entries,
      entriesByType,
      entriesBySource,
      lastUpdated,
      storageSize: storage.rows[0].storage_size
    });
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to get Brain statistics');
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.delete('/api/brain/entries/:id', auth, async (req, res) => {
  const id = req.params.id;
  const uuidPattern = new RegExp('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' + String.fromCharCode(36), 'i');
  if (typeof id !== 'string' || !uuidPattern.test(id)) {
    return res.status(400).json({ error: 'id must be a UUID' });
  }
  let client;
  let transactionOpen = false;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;
    await applyTenantContext(client);
    const sqlParam = String.fromCharCode(36);
    // Acquire the same operation-registry locks as keyed writes and terminalization
    // before deleting/redacting a receipt. This preserves one lock order and prevents
    // a concurrent replay from returning a receipt after deletion commits.
    const linkedReceipts = await client.query(
      "SELECT idempotency_key FROM brain_entry_idempotency WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND response_body->>'id' = $1 ORDER BY idempotency_key",
      [id]
    );
    for (const receipt of linkedReceipts.rows) {
      await client.query(
        "INSERT INTO brain_operation_registry (org_id, project_id, operation_id, state) VALUES ($2, $3, $1, 'open') ON CONFLICT (org_id, project_id, operation_id) DO NOTHING",
        [receipt.idempotency_key, getTenantScope().orgId, getTenantScope().projectId]
      );
      await client.query(
        'SELECT state FROM brain_operation_registry WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND operation_id = $1 FOR UPDATE',
        [receipt.idempotency_key]
      );
    }
    const result = await client.query(
      'DELETE FROM brain_entries WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND id = ' + sqlParam + '1::uuid RETURNING id',
      [id]
    );
    if (result.rowCount !== 1) {
      await client.query('COMMIT');
      transactionOpen = false;
      return res.status(404).json({ error: 'Not found' });
    }
    // Redact the retained response body while preserving the idempotency key and
    // request hash as a tombstone. This prevents replay and receipt lookup from
    // disclosing or resurrecting a deleted BrainEntry.
    await client.query(
      "UPDATE brain_entry_idempotency SET response_body = jsonb_build_object('id', $1::text, 'tombstoned', true), tombstoned_at = NOW() WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND response_body->>'id' = $1 AND tombstoned_at IS NULL",
      [id]
    );
    await client.query('COMMIT');
    transactionOpen = false;
    return res.status(200).json({ ok: true });
  } catch (err) {
    if (client && transactionOpen) {
      try { await client.query('ROLLBACK'); }
      catch (rollbackError) { logger.error({ code: rollbackError && rollbackError.code }, 'Failed to roll back Brain entry deletion'); }
    }
    logger.error({ code: err && err.code }, 'Failed to delete Brain entry');
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    if (client) client.release();
  }
});

// Append memory entry
app.post('/memory/append', auth, async (req, res) => {
  const { type, content, tags = [], refs = [] } = req.body || {};

  const typeError = validateString(type, 'type', 1, 50);
  if (typeError) return res.status(400).json({ error: typeError });
  if (!VALID_TYPES.includes(type)) {
    return res.status(400).json({
      error: `Invalid type. Must be one of: ${VALID_TYPES.join(', ')}`
    });
  }

  const contentError = validateString(content, 'content', 1, 50000);
  if (contentError) return res.status(400).json({ error: contentError });

  const tagsError = validateArray(tags, 'tags', 20);
  if (tagsError) return res.status(400).json({ error: tagsError });

  const refsError = validateArray(refs, 'refs', 20);
  if (refsError) return res.status(400).json({ error: refsError });

  const idempotencyKey = req.get('Idempotency-Key');
  if (idempotencyKey !== undefined && !/^[\x21-\x7E]{1,255}$/.test(idempotencyKey)) {
    return res.status(400).json({ error: 'Invalid Idempotency-Key header' });
  }

  let client;
  let transactionOpen = false;

  try {
    if (!idempotencyKey) {
      const result = await tenantQuery(
        `INSERT INTO memory (org_id, project_id, type, content, tags, refs)
         VALUES ($5, $6, $1, $2, $3, $4)
         RETURNING id, type, content, tags, refs, created_at`,
        [type, content, tags, refs, getTenantScope().orgId, getTenantScope().projectId]
      );
      const entry = result.rows[0];
      logger.info({ id: entry.id, type }, 'Memory entry created without idempotency key');
      return res.status(201).json(entry);
    }

    const requestHash = createHash('sha256')
      .update(JSON.stringify({ type, content, tags, refs }))
      .digest('hex');

    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;
    await applyTenantContext(client);

    const claim = await client.query(
      `INSERT INTO memory_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
       VALUES ($3, $4, $1, $2, '{}'::jsonb)
       ON CONFLICT (org_id, project_id, idempotency_key) DO NOTHING
       RETURNING idempotency_key`,
      [idempotencyKey, requestHash, getTenantScope().orgId, getTenantScope().projectId]
    );

    if (claim.rowCount === 0) {
      const existing = await client.query(
        `SELECT request_hash, response_body
         FROM memory_idempotency
         WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND idempotency_key = $1`,
        [idempotencyKey]
      );
      if (existing.rowCount !== 1) {
        throw new Error('Idempotency record unavailable after key conflict');
      }

      await client.query('COMMIT');
      transactionOpen = false;

      if (existing.rows[0].request_hash !== requestHash) {
        return res.status(409).json({ error: 'Idempotency-Key already used with a different request' });
      }
      return res.status(200).json(existing.rows[0].response_body);
    }

    const result = await client.query(
      `INSERT INTO memory (org_id, project_id, type, content, tags, refs)
       VALUES ($5, $6, $1, $2, $3, $4)
       RETURNING id, type, content, tags, refs, created_at`,
      [type, content, tags, refs, getTenantScope().orgId, getTenantScope().projectId]
    );
    const entry = result.rows[0];

    await client.query(
      `UPDATE memory_idempotency
       SET response_body = $2::jsonb
       WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true) AND idempotency_key = $1`,
      [idempotencyKey, JSON.stringify(entry)]
    );

    await client.query('COMMIT');
    transactionOpen = false;
    logger.info({ id: entry.id, type }, 'Memory entry created with idempotency key');
    return res.status(201).json(entry);
  } catch (err) {
    if (client && transactionOpen) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        logger.error({ code: rollbackError && rollbackError.code }, 'Failed to roll back memory append transaction');
      }
    }
    logger.error({ code: err && err.code }, 'Failed to append memory');
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    if (client) client.release();
  }
});

// Get recent memory entries
app.get('/memory/recent', auth, async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 100);
    const type = req.query.type;

    // Validate type if provided
    if (type && !VALID_TYPES.includes(type)) {
      return res.status(400).json({
        error: `Invalid type. Must be one of: ${VALID_TYPES.join(', ')}`
      });
    }

    let query = 'SELECT * FROM memory WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true)';
    const params = [];

    if (type) {
      query += ' AND type = $1';
      params.push(type);
    }

    query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1);
    params.push(limit);

    const result = await tenantQuery(query, params);
    res.json(result.rows);
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to get recent memories');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Search memory by tags or text
app.get('/memory/search', auth, async (req, res) => {
  try {
    const { tag, q } = req.query;
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);

    // Validate tag if provided
    if (tag && (typeof tag !== 'string' || tag.length > 255)) {
      return res.status(400).json({ error: 'Invalid tag parameter' });
    }

    // Validate q if provided
    if (q && (typeof q !== 'string' || q.length > 500)) {
      return res.status(400).json({ error: 'Search query too long (max 500 chars)' });
    }

    let query = 'SELECT * FROM memory WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true)';
    const params = [];

    if (tag) {
      params.push(tag);
      query += ` AND $${params.length} = ANY(tags)`;
    }

    if (q) {
      params.push(`%${q}%`);
      query += ` AND content ILIKE $${params.length}`;
    }

    params.push(limit);
    query += ` ORDER BY created_at DESC LIMIT $${params.length}`;

    const result = await tenantQuery(query, params);
    res.json(result.rows);
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to search memories');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Stats
app.get('/memory/stats', auth, async (req, res) => {
  try {
    const result = await tenantQuery(`
      SELECT
        type,
        COUNT(*) as count,
        MAX(created_at) as last_entry
      FROM memory
      WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true)
      GROUP BY type
      ORDER BY count DESC
    `);

    const total = await tenantQuery('SELECT COUNT(*) as total FROM memory WHERE org_id = current_setting(\'app.tenant_org_id\', true) AND project_id = current_setting(\'app.tenant_project_id\', true)');

    res.json({
      total: parseInt(total.rows[0].total),
      by_type: result.rows.map(row => ({
        ...row,
        count: parseInt(row.count)
      }))
    });
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to get stats');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// 404 Handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error Handler
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  const status = Number.isInteger(err && err.status) &&
    err.status >= 400 && err.status < 500
    ? err.status
    : 500;

  const message = err && err.type === 'entity.parse.failed'
    ? 'Invalid JSON body'
    : status === 413
      ? 'Request body too large'
      : status < 500
        ? 'Invalid request'
        : 'Internal server error';

  // Log only safe metadata; never serialize parser errors or request bodies.
  logger.error({ code: err && err.code, status }, 'Request processing failed');
  res.status(status).json({ error: message });
});

// Graceful Shutdown
const { createShutdown } = require('./shutdown');
let server;

const shutdown = createShutdown({
  getServer: () => server,
  pool,
  logger,
  timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10000,
  onTimeout: () => process.exit(1)
});

const startServer = (port = process.env.PORT || 8080) => {
  if (server) return server;

  const listenPort = Number(port);
  server = app.listen(listenPort, '0.0.0.0', () => {
    logger.info({ port: server.address().port }, 'Brain API running');
  });

  process.once('SIGTERM', () => {
    shutdown().catch(() => { process.exitCode = 1; });
  });
  process.once('SIGINT', () => {
    shutdown().catch(() => { process.exitCode = 1; });
  });

  return server;
};

// Export for testing and controlled startup
module.exports = { app, pool, logger, startServer, shutdown };

// Start server only if not in test mode
if (process.env.NODE_ENV !== 'test') {
  startServer();
}
