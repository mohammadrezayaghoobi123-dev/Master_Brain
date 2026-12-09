-- Baseline for the legacy /memory API.
-- This migration is idempotent so it can adopt databases initialized by the retired init.sql.

CREATE TABLE IF NOT EXISTS public.memory (
    id SERIAL PRIMARY KEY,
    type VARCHAR(50) NOT NULL,
    content TEXT NOT NULL,
    tags TEXT[] DEFAULT '{}',
    refs TEXT[] DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_memory_tags ON public.memory USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_memory_type ON public.memory(type);
CREATE INDEX IF NOT EXISTS idx_memory_created_at ON public.memory(created_at DESC);

INSERT INTO public.memory (type, content, tags, refs)
SELECT
    'policy',
    'B2C Outbound nur mit nachweisbarem Consent.',
    ARRAY['policy', 'consent', 'b2c'],
    ARRAY['ops/POLICY.md']
WHERE NOT EXISTS (
    SELECT 1
    FROM public.memory
    WHERE type = 'policy'
      AND content = 'B2C Outbound nur mit nachweisbarem Consent.'
      AND tags = ARRAY['policy', 'consent', 'b2c']::text[]
      AND refs = ARRAY['ops/POLICY.md']::text[]
);

REVOKE ALL PRIVILEGES ON TABLE public.memory FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.memory TO brain_runtime;
REVOKE ALL PRIVILEGES ON SEQUENCE public.memory_id_seq FROM PUBLIC;
GRANT USAGE ON SEQUENCE public.memory_id_seq TO brain_runtime;
