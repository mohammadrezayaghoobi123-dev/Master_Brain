-- Pre-Stage-1 schema fixture: mirrors the five unscoped persistent tables.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE public.memory (
  id SERIAL PRIMARY KEY,
  type VARCHAR(50) NOT NULL,
  content TEXT NOT NULL,
  tags TEXT[] DEFAULT '{}',
  refs TEXT[] DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE public.memory_idempotency (
  idempotency_key VARCHAR(255) PRIMARY KEY CHECK (length(idempotency_key) BETWEEN 1 AND 255),
  request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  response_body JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE TABLE public.brain_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type VARCHAR(32) NOT NULL CHECK (type IN (
    'decision', 'fix', 'learning', 'pattern', 'preference',
    'config', 'error', 'context', 'conversation'
  )),
  content TEXT NOT NULL CHECK (char_length(content) <= 10000),
  summary VARCHAR(200),
  tags TEXT[] NOT NULL CHECK (cardinality(tags) BETWEEN 1 AND 10),
  source JSONB NOT NULL CHECK (
    jsonb_typeof(source) = 'object'
    AND source ? 'tool'
    AND source->>'tool' IN ('claude-code', 'codex', 'cursor', 'api', 'manual', 'auto-memory')
  ),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE TABLE public.brain_entry_idempotency (
  idempotency_key VARCHAR(255) PRIMARY KEY CHECK (length(idempotency_key) BETWEEN 1 AND 255),
  request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  response_body JSONB NOT NULL,
  tombstoned_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE TABLE public.brain_operation_registry (
  operation_id VARCHAR(255) PRIMARY KEY CHECK (length(operation_id) BETWEEN 1 AND 255),
  state VARCHAR(16) NOT NULL CHECK (state IN ('open', 'terminalized')),
  fence_id UUID UNIQUE,
  terminalized_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  CHECK (
    (state = 'open' AND fence_id IS NULL AND terminalized_at IS NULL)
    OR (state = 'terminalized' AND fence_id IS NOT NULL AND terminalized_at IS NOT NULL)
  )
);

-- Existing rows must be backfilled to the explicit one-deployment scope.
INSERT INTO public.memory (type, content, tags, refs)
VALUES ('note', 'legacy-memory-row', ARRAY['legacy'], ARRAY['stage1-migration-fixture']);

INSERT INTO public.memory_idempotency (idempotency_key, request_hash, response_body)
VALUES ('legacy-memory-key', repeat('a', 64), '{"ok":true}'::jsonb);

INSERT INTO public.brain_entries (type, content, tags, source, metadata)
VALUES ('decision', 'legacy-brain-entry', ARRAY['legacy'], '{"tool":"api"}'::jsonb, '{"fixture":true}'::jsonb);

INSERT INTO public.brain_entry_idempotency (idempotency_key, request_hash, response_body)
VALUES ('legacy-brain-key', repeat('b', 64), '{"id":"legacy"}'::jsonb);

INSERT INTO public.brain_operation_registry (operation_id, state)
VALUES ('legacy-operation', 'open');