-- BrainEntry contract tables. Legacy memory rows and legacy /memory routes remain unchanged.
CREATE TABLE IF NOT EXISTS public.brain_entries (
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

CREATE INDEX IF NOT EXISTS idx_brain_entries_created_at ON public.brain_entries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_type_created_at ON public.brain_entries(type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_tags ON public.brain_entries USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_brain_entries_source_tool ON public.brain_entries((source->>'tool'));

CREATE TABLE IF NOT EXISTS public.brain_entry_idempotency (
    idempotency_key VARCHAR(255) PRIMARY KEY CHECK (length(idempotency_key) BETWEEN 1 AND 255),
    request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    response_body JSONB NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.brain_entries IS 'Canonical Hub BrainEntry records, isolated from the legacy memory table.';
COMMENT ON TABLE public.brain_entry_idempotency IS 'Durable idempotency receipts for POST /api/brain/entries; retained indefinitely.';

REVOKE ALL PRIVILEGES ON TABLE public.brain_entries, public.brain_entry_idempotency FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON TABLE public.brain_entries TO brain_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public.brain_entry_idempotency TO brain_runtime;
