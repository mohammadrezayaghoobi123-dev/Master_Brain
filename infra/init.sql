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
