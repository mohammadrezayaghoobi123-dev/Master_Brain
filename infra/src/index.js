const express = require('express');
const { Pool } = require('pg');
const { createHash } = require('node:crypto');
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
const corsOptions = {
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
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

// Rate Limiting
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000,
  max: parseInt(process.env.RATE_LIMIT_MAX) || 100,
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/memory', limiter);
app.use('/api/brain', limiter);

// Parse request bodies only after the memory rate limiter.
app.use(express.json({ limit: '1mb' }));

// Database Pool
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: parseInt(process.env.DB_POOL_MAX) || 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000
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
    if (value.source[field] !== undefined &&
        (typeof value.source[field] !== 'string' || value.source[field].length > 255)) {
      return 'source.' + field + ' must be a string with at most 255 characters';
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

function parseBrainLimit(rawValue, fallback) {
  if (rawValue === undefined) return fallback;
  if (typeof rawValue !== 'string' || !/^[0-9]+$/.test(rawValue)) return null;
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

app.post('/api/brain/entries', auth, async (req, res) => {
  const input = req.body || {};
  const validationError = validateBrainEntryInput(input);
  if (validationError) return res.status(400).json({ error: validationError });
  const idempotencyKey = req.get('Idempotency-Key');
  if (typeof idempotencyKey !== 'string' || !/^[\x21-\x7E]{1,255}$/.test(idempotencyKey)) {
    return res.status(400).json({ error: 'A valid Idempotency-Key header is required' });
  }
  const requestHash = createHash('sha256')
    .update('brain-entry-request-v1\n')
    .update(canonicalJson(input))
    .digest('hex');

  let client;
  let transactionOpen = false;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    transactionOpen = true;
    const claim = await client.query(
      "INSERT INTO brain_entry_idempotency (idempotency_key, request_hash, response_body) " +
      "VALUES ($1, $2, '{}'::jsonb) ON CONFLICT (idempotency_key) DO NOTHING RETURNING idempotency_key",
      [idempotencyKey, requestHash]
    );
    if (claim.rowCount === 0) {
      const existing = await client.query(
        'SELECT request_hash, response_body FROM brain_entry_idempotency WHERE idempotency_key = $1',
        [idempotencyKey]
      );
      if (existing.rowCount !== 1) throw new Error('Idempotency receipt unavailable after key conflict');
      await client.query('COMMIT');
      transactionOpen = false;
      if (existing.rows[0].request_hash !== requestHash) {
        return res.status(409).json({ error: 'Idempotency-Key already used with a different request' });
      }
      return res.status(200).json(existing.rows[0].response_body);
    }

    const inserted = await client.query(
      "INSERT INTO brain_entries (type, content, summary, tags, source, metadata) " +
      "VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb) " +
      "RETURNING id, type, content, summary, tags, source, metadata, created_at",
      [
        input.type, input.content, input.summary === undefined ? null : input.summary,
        input.tags, JSON.stringify(input.source),
        JSON.stringify(input.metadata === undefined ? {} : input.metadata)
      ]
    );
    const entry = brainEntryFromRow(inserted.rows[0]);
    await client.query(
      'UPDATE brain_entry_idempotency SET response_body = $2::jsonb WHERE idempotency_key = $1',
      [idempotencyKey, JSON.stringify(entry)]
    );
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
    let query = 'SELECT id, type, content, summary, tags, source, metadata, created_at FROM brain_entries';
    if (type) {
      params.push(type);
      query += ' WHERE type = $1';
    }
    params.push(limit);
    query += ' ORDER BY created_at DESC LIMIT 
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
      const result = await pool.query(
        `INSERT INTO memory (type, content, tags, refs)
         VALUES ($1, $2, $3, $4)
         RETURNING id, type, content, tags, refs, created_at`,
        [type, content, tags, refs]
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

    const claim = await client.query(
      `INSERT INTO memory_idempotency (idempotency_key, request_hash, response_body)
       VALUES ($1, $2, '{}'::jsonb)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING idempotency_key`,
      [idempotencyKey, requestHash]
    );

    if (claim.rowCount === 0) {
      const existing = await client.query(
        `SELECT request_hash, response_body
         FROM memory_idempotency
         WHERE idempotency_key = $1`,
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
      `INSERT INTO memory (type, content, tags, refs)
       VALUES ($1, $2, $3, $4)
       RETURNING id, type, content, tags, refs, created_at`,
      [type, content, tags, refs]
    );
    const entry = result.rows[0];

    await client.query(
      `UPDATE memory_idempotency
       SET response_body = $2::jsonb
       WHERE idempotency_key = $1`,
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

    let query = 'SELECT * FROM memory';
    const params = [];

    if (type) {
      query += ' WHERE type = $1';
      params.push(type);
    }

    query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1);
    params.push(limit);

    const result = await pool.query(query, params);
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

    let query = 'SELECT * FROM memory WHERE 1=1';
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

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to search memories');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Stats
app.get('/memory/stats', auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        type,
        COUNT(*) as count,
        MAX(created_at) as last_entry
      FROM memory
      GROUP BY type
      ORDER BY count DESC
    `);

    const total = await pool.query('SELECT COUNT(*) as total FROM memory');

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
const shutdown = async () => {
  logger.info('Shutting down...');
  await pool.end();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Export for testing
module.exports = { app, pool, logger };

// Start server only if not in test mode
if (process.env.NODE_ENV !== 'test') {
  const PORT = process.env.PORT || 8080;
  app.listen(PORT, '0.0.0.0', () => {
    logger.info({ port: PORT }, 'Brain API running');
  });
}
 + params.length;
    const result = await pool.query(query, params);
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
    const params = [queryText];
    const conditions = [];
    if (mode === 'keyword') {
      conditions.push("(content ILIKE '%' || $1 || '%' OR COALESCE(summary, '') ILIKE '%' || $1 || '%')");
    } else {
      conditions.push(
        "(content ILIKE '%' || $1 || '%' OR COALESCE(summary, '') ILIKE '%' || $1 || '%' " +
        "OR to_tsvector('simple', content) @@ plainto_tsquery('simple', $1) " +
        "OR EXISTS (SELECT 1 FROM unnest(tags) AS entry_tag WHERE entry_tag ILIKE '%' || $1 || '%'))"
      );
    }
    if (type) {
      params.push(type);
      conditions.push('type = 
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
      const result = await pool.query(
        `INSERT INTO memory (type, content, tags, refs)
         VALUES ($1, $2, $3, $4)
         RETURNING id, type, content, tags, refs, created_at`,
        [type, content, tags, refs]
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

    const claim = await client.query(
      `INSERT INTO memory_idempotency (idempotency_key, request_hash, response_body)
       VALUES ($1, $2, '{}'::jsonb)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING idempotency_key`,
      [idempotencyKey, requestHash]
    );

    if (claim.rowCount === 0) {
      const existing = await client.query(
        `SELECT request_hash, response_body
         FROM memory_idempotency
         WHERE idempotency_key = $1`,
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
      `INSERT INTO memory (type, content, tags, refs)
       VALUES ($1, $2, $3, $4)
       RETURNING id, type, content, tags, refs, created_at`,
      [type, content, tags, refs]
    );
    const entry = result.rows[0];

    await client.query(
      `UPDATE memory_idempotency
       SET response_body = $2::jsonb
       WHERE idempotency_key = $1`,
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

    let query = 'SELECT * FROM memory';
    const params = [];

    if (type) {
      query += ' WHERE type = $1';
      params.push(type);
    }

    query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1);
    params.push(limit);

    const result = await pool.query(query, params);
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

    let query = 'SELECT * FROM memory WHERE 1=1';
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

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to search memories');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Stats
app.get('/memory/stats', auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        type,
        COUNT(*) as count,
        MAX(created_at) as last_entry
      FROM memory
      GROUP BY type
      ORDER BY count DESC
    `);

    const total = await pool.query('SELECT COUNT(*) as total FROM memory');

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
const shutdown = async () => {
  logger.info('Shutting down...');
  await pool.end();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Export for testing
module.exports = { app, pool, logger };

// Start server only if not in test mode
if (process.env.NODE_ENV !== 'test') {
  const PORT = process.env.PORT || 8080;
  app.listen(PORT, '0.0.0.0', () => {
    logger.info({ port: PORT }, 'Brain API running');
  });
}
 + params.length);
    }
    if (tags.length > 0) {
      params.push(tags);
      conditions.push('tags && 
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
      const result = await pool.query(
        `INSERT INTO memory (type, content, tags, refs)
         VALUES ($1, $2, $3, $4)
         RETURNING id, type, content, tags, refs, created_at`,
        [type, content, tags, refs]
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

    const claim = await client.query(
      `INSERT INTO memory_idempotency (idempotency_key, request_hash, response_body)
       VALUES ($1, $2, '{}'::jsonb)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING idempotency_key`,
      [idempotencyKey, requestHash]
    );

    if (claim.rowCount === 0) {
      const existing = await client.query(
        `SELECT request_hash, response_body
         FROM memory_idempotency
         WHERE idempotency_key = $1`,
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
      `INSERT INTO memory (type, content, tags, refs)
       VALUES ($1, $2, $3, $4)
       RETURNING id, type, content, tags, refs, created_at`,
      [type, content, tags, refs]
    );
    const entry = result.rows[0];

    await client.query(
      `UPDATE memory_idempotency
       SET response_body = $2::jsonb
       WHERE idempotency_key = $1`,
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

    let query = 'SELECT * FROM memory';
    const params = [];

    if (type) {
      query += ' WHERE type = $1';
      params.push(type);
    }

    query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1);
    params.push(limit);

    const result = await pool.query(query, params);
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

    let query = 'SELECT * FROM memory WHERE 1=1';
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

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to search memories');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Stats
app.get('/memory/stats', auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        type,
        COUNT(*) as count,
        MAX(created_at) as last_entry
      FROM memory
      GROUP BY type
      ORDER BY count DESC
    `);

    const total = await pool.query('SELECT COUNT(*) as total FROM memory');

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
const shutdown = async () => {
  logger.info('Shutting down...');
  await pool.end();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Export for testing
module.exports = { app, pool, logger };

// Start server only if not in test mode
if (process.env.NODE_ENV !== 'test') {
  const PORT = process.env.PORT || 8080;
  app.listen(PORT, '0.0.0.0', () => {
    logger.info({ port: PORT }, 'Brain API running');
  });
}
 + params.length + '::text[]');
    }
    const where = ' WHERE ' + conditions.join(' AND ');
    const countResult = await pool.query('SELECT COUNT(*)::int AS total FROM brain_entries' + where, params);
    const result = await pool.query(
      'SELECT id, type, content, summary, tags, source, metadata, created_at FROM brain_entries' +
      where + ' ORDER BY created_at DESC LIMIT 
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
      const result = await pool.query(
        `INSERT INTO memory (type, content, tags, refs)
         VALUES ($1, $2, $3, $4)
         RETURNING id, type, content, tags, refs, created_at`,
        [type, content, tags, refs]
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

    const claim = await client.query(
      `INSERT INTO memory_idempotency (idempotency_key, request_hash, response_body)
       VALUES ($1, $2, '{}'::jsonb)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING idempotency_key`,
      [idempotencyKey, requestHash]
    );

    if (claim.rowCount === 0) {
      const existing = await client.query(
        `SELECT request_hash, response_body
         FROM memory_idempotency
         WHERE idempotency_key = $1`,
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
      `INSERT INTO memory (type, content, tags, refs)
       VALUES ($1, $2, $3, $4)
       RETURNING id, type, content, tags, refs, created_at`,
      [type, content, tags, refs]
    );
    const entry = result.rows[0];

    await client.query(
      `UPDATE memory_idempotency
       SET response_body = $2::jsonb
       WHERE idempotency_key = $1`,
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

    let query = 'SELECT * FROM memory';
    const params = [];

    if (type) {
      query += ' WHERE type = $1';
      params.push(type);
    }

    query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1);
    params.push(limit);

    const result = await pool.query(query, params);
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

    let query = 'SELECT * FROM memory WHERE 1=1';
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

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to search memories');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Stats
app.get('/memory/stats', auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        type,
        COUNT(*) as count,
        MAX(created_at) as last_entry
      FROM memory
      GROUP BY type
      ORDER BY count DESC
    `);

    const total = await pool.query('SELECT COUNT(*) as total FROM memory');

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
const shutdown = async () => {
  logger.info('Shutting down...');
  await pool.end();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Export for testing
module.exports = { app, pool, logger };

// Start server only if not in test mode
if (process.env.NODE_ENV !== 'test') {
  const PORT = process.env.PORT || 8080;
  app.listen(PORT, '0.0.0.0', () => {
    logger.info({ port: PORT }, 'Brain API running');
  });
}
 + (params.length + 1),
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
      pool.query('SELECT COUNT(*)::int AS total_entries, MAX(created_at) AS last_updated FROM brain_entries'),
      pool.query('SELECT type, COUNT(*)::int AS count FROM brain_entries GROUP BY type ORDER BY type'),
      pool.query("SELECT COALESCE(source->>'tool', 'unknown') AS source_tool, COUNT(*)::int AS count FROM brain_entries GROUP BY source_tool ORDER BY source_tool"),
      pool.query("SELECT pg_size_pretty(pg_total_relation_size('brain_entries')) AS storage_size")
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
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return res.status(400).json({ error: 'id must be a UUID' });
  }
  try {
    const result = await pool.query('DELETE FROM brain_entries WHERE id = $1::uuid RETURNING id', [id]);
    if (result.rowCount !== 1) return res.status(404).json({ error: 'Not found' });
    return res.status(200).json({ ok: true });
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to delete Brain entry');
    return res.status(500).json({ error: 'Internal server error' });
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
      const result = await pool.query(
        `INSERT INTO memory (type, content, tags, refs)
         VALUES ($1, $2, $3, $4)
         RETURNING id, type, content, tags, refs, created_at`,
        [type, content, tags, refs]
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

    const claim = await client.query(
      `INSERT INTO memory_idempotency (idempotency_key, request_hash, response_body)
       VALUES ($1, $2, '{}'::jsonb)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING idempotency_key`,
      [idempotencyKey, requestHash]
    );

    if (claim.rowCount === 0) {
      const existing = await client.query(
        `SELECT request_hash, response_body
         FROM memory_idempotency
         WHERE idempotency_key = $1`,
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
      `INSERT INTO memory (type, content, tags, refs)
       VALUES ($1, $2, $3, $4)
       RETURNING id, type, content, tags, refs, created_at`,
      [type, content, tags, refs]
    );
    const entry = result.rows[0];

    await client.query(
      `UPDATE memory_idempotency
       SET response_body = $2::jsonb
       WHERE idempotency_key = $1`,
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

    let query = 'SELECT * FROM memory';
    const params = [];

    if (type) {
      query += ' WHERE type = $1';
      params.push(type);
    }

    query += ' ORDER BY created_at DESC LIMIT $' + (params.length + 1);
    params.push(limit);

    const result = await pool.query(query, params);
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

    let query = 'SELECT * FROM memory WHERE 1=1';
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

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    logger.error({ code: err && err.code }, 'Failed to search memories');
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Stats
app.get('/memory/stats', auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        type,
        COUNT(*) as count,
        MAX(created_at) as last_entry
      FROM memory
      GROUP BY type
      ORDER BY count DESC
    `);

    const total = await pool.query('SELECT COUNT(*) as total FROM memory');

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
const shutdown = async () => {
  logger.info('Shutting down...');
  await pool.end();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Export for testing
module.exports = { app, pool, logger };

// Start server only if not in test mode
if (process.env.NODE_ENV !== 'test') {
  const PORT = process.env.PORT || 8080;
  app.listen(PORT, '0.0.0.0', () => {
    logger.info({ port: PORT }, 'Brain API running');
  });
}
