-- Brain Memory Schema
CREATE TABLE IF NOT EXISTS memory (
    id SERIAL PRIMARY KEY,
    type VARCHAR(50) NOT NULL,
    content TEXT NOT NULL,
    tags TEXT[] DEFAULT '{}',
    refs TEXT[] DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Durable receiver-side idempotency receipts; retained indefinitely to prevent duplicate retries.
CREATE TABLE IF NOT EXISTS memory_idempotency (
    idempotency_key VARCHAR(255) PRIMARY KEY
        CHECK (length(idempotency_key) BETWEEN 1 AND 255),
    request_hash CHAR(64) NOT NULL
        CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    response_body JSONB NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE memory_idempotency IS
    'Durable append idempotency receipts; retention is indefinite to prevent an old retry from duplicating a write.';

-- Index für schnelle Tag-Suche
CREATE INDEX IF NOT EXISTS idx_memory_tags ON memory USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_memory_type ON memory(type);
CREATE INDEX IF NOT EXISTS idx_memory_created_at ON memory(created_at DESC);

-- Seed: Initial policy entry
INSERT INTO memory (type, content, tags, refs) VALUES
('policy', 'B2C Outbound nur mit nachweisbarem Consent.', ARRAY['policy', 'consent', 'b2c'], ARRAY['ops/POLICY.md']);

-- BrainEntry contract tables. Legacy memory rows and legacy /memory routes remain unchanged.
CREATE TABLE IF NOT EXISTS brain_entries (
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

CREATE INDEX IF NOT EXISTS idx_brain_entries_created_at ON brain_entries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_type_created_at ON brain_entries(type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_tags ON brain_entries USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_brain_entries_source_tool ON brain_entries((source->>'tool'));

CREATE TABLE IF NOT EXISTS brain_entry_idempotency (
    idempotency_key VARCHAR(255) PRIMARY KEY CHECK (length(idempotency_key) BETWEEN 1 AND 255),
    request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    response_body JSONB NOT NULL,
    tombstoned_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_brain_entry_idempotency_response_id
    ON brain_entry_idempotency ((response_body->>'id')) WHERE tombstoned_at IS NULL;
COMMENT ON TABLE brain_entries IS 'Canonical Hub BrainEntry records, isolated from the legacy memory table.';
COMMENT ON TABLE brain_entry_idempotency IS 'Durable idempotency receipts for POST /api/brain/entries; retained indefinitely, with response bodies redacted on deletion.';

CREATE TABLE IF NOT EXISTS brain_operation_registry (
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
COMMENT ON TABLE brain_operation_registry IS
    'Serializes BrainEntry writes with terminalization fences for caller-supplied idempotency keys.';
),
    response_body JSONB NOT NULL,
    tombstoned_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE brain_entries IS 'Canonical Hub BrainEntry records, isolated from the legacy memory table.';
COMMENT ON TABLE brain_entry_idempotency IS 'Durable idempotency receipts for POST /api/brain/entries; retained indefinitely, with response bodies redacted on deletion.';

CREATE TABLE IF NOT EXISTS brain_operation_registry (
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
COMMENT ON TABLE brain_operation_registry IS
    'Serializes BrainEntry writes with terminalization fences for caller-supplied idempotency keys.';
