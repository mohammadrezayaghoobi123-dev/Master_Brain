-- Fresh-install schema for the single trusted organization/project identity of this deployment.
-- The Docker entrypoint bootstrap creates brain_migrator and brain_app, sets the
-- transaction/session scope, and executes this file as brain_migrator.

DO $$
DECLARE
  org_scope text := NULLIF(current_setting('app.tenant_org_id', true), '');
  project_scope text := NULLIF(current_setting('app.tenant_project_id', true), '');
  app_role record;
BEGIN
  IF current_user <> 'brain_migrator' THEN
    RAISE EXCEPTION 'Fresh schema must be created as brain_migrator, not %', current_user;
  END IF;
  IF org_scope IS NULL OR project_scope IS NULL
     OR org_scope !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
     OR project_scope !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN
    RAISE EXCEPTION 'Fresh schema requires valid app.tenant_org_id and app.tenant_project_id settings';
  END IF;
  SELECT rolsuper, rolbypassrls INTO app_role
  FROM pg_roles WHERE rolname = 'brain_app';
  IF NOT FOUND OR app_role.rolsuper OR app_role.rolbypassrls THEN
    RAISE EXCEPTION 'brain_app must exist and must be neither SUPERUSER nor BYPASSRLS';
  END IF;
END
$$;

-- Legacy Memory API storage.
CREATE TABLE IF NOT EXISTS public.memory (
    id SERIAL PRIMARY KEY,
    org_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    type VARCHAR(50) NOT NULL,
    content TEXT NOT NULL,
    tags TEXT[] DEFAULT '{}',
    refs TEXT[] DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.memory_idempotency (
    org_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL
        CHECK (length(idempotency_key) BETWEEN 1 AND 255),
    request_hash CHAR(64) NOT NULL
        CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    response_body JSONB NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, project_id, idempotency_key)
);

COMMENT ON TABLE public.memory_idempotency IS
    'Durable append idempotency receipts scoped by organization/project; retained indefinitely to prevent duplicate retries.';

CREATE INDEX IF NOT EXISTS idx_memory_tags ON public.memory USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_memory_type ON public.memory(type);
CREATE INDEX IF NOT EXISTS idx_memory_created_at ON public.memory(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memory_scope_created_at
    ON public.memory (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memory_scope_type_created_at
    ON public.memory (org_id, project_id, type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memory_idempotency_scope_created_at
    ON public.memory_idempotency (org_id, project_id, created_at DESC);

-- Canonical BrainEntry storage. Legacy Memory and BrainEntry remain separate APIs.
CREATE TABLE IF NOT EXISTS public.brain_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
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
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_created_at
    ON public.brain_entries (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_type_created_at
    ON public.brain_entries (org_id, project_id, type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_source_tool
    ON public.brain_entries (org_id, project_id, (source->>'tool'));

CREATE TABLE IF NOT EXISTS public.brain_entry_idempotency (
    org_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 255),
    request_hash CHAR(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    response_body JSONB NOT NULL,
    tombstoned_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, project_id, idempotency_key)
);

COMMENT ON TABLE public.brain_entries IS
    'Canonical Hub BrainEntry records scoped by organization/project and separate from legacy Memory.';
COMMENT ON TABLE public.brain_entry_idempotency IS
    'Durable BrainEntry idempotency receipts scoped by organization/project; retained indefinitely; response bodies are redacted on deletion.';

CREATE INDEX IF NOT EXISTS idx_brain_entry_idempotency_scope_created_at
    ON public.brain_entry_idempotency (org_id, project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.brain_operation_registry (
    org_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    operation_id VARCHAR(255) NOT NULL CHECK (length(operation_id) BETWEEN 1 AND 255),
    state VARCHAR(16) NOT NULL CHECK (state IN ('open', 'terminalized')),
    fence_id UUID UNIQUE,
    terminalized_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, project_id, operation_id),
    CHECK (
        (state = 'open' AND fence_id IS NULL AND terminalized_at IS NULL)
        OR (state = 'terminalized' AND fence_id IS NOT NULL AND terminalized_at IS NOT NULL)
    )
);
CREATE INDEX IF NOT EXISTS idx_brain_operation_registry_scope_state
    ON public.brain_operation_registry (org_id, project_id, state);
COMMENT ON TABLE public.brain_operation_registry IS
    'Operation fences scoped by organization/project; not a cross-deployment exactly-once guarantee.';

-- Fail closed if a transaction does not carry both scope values.
ALTER TABLE public.memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memory FORCE ROW LEVEL SECURITY;
ALTER TABLE public.memory_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memory_idempotency FORCE ROW LEVEL SECURITY;
ALTER TABLE public.brain_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE public.brain_entry_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_entry_idempotency FORCE ROW LEVEL SECURITY;
ALTER TABLE public.brain_operation_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brain_operation_registry FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_scope_memory ON public.memory;
CREATE POLICY tenant_scope_memory ON public.memory
  USING (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  )
  WITH CHECK (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  );
DROP POLICY IF EXISTS tenant_scope_memory_idempotency ON public.memory_idempotency;
CREATE POLICY tenant_scope_memory_idempotency ON public.memory_idempotency
  USING (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  )
  WITH CHECK (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  );
DROP POLICY IF EXISTS tenant_scope_brain_entries ON public.brain_entries;
CREATE POLICY tenant_scope_brain_entries ON public.brain_entries
  USING (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  )
  WITH CHECK (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  );
DROP POLICY IF EXISTS tenant_scope_brain_entry_idempotency ON public.brain_entry_idempotency;
CREATE POLICY tenant_scope_brain_entry_idempotency ON public.brain_entry_idempotency
  USING (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  )
  WITH CHECK (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  );
DROP POLICY IF EXISTS tenant_scope_brain_operation_registry ON public.brain_operation_registry;
CREATE POLICY tenant_scope_brain_operation_registry ON public.brain_operation_registry
  USING (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  )
  WITH CHECK (
    org_id = NULLIF(current_setting('app.tenant_org_id', true), '')
    AND project_id = NULLIF(current_setting('app.tenant_project_id', true), '')
  );

REVOKE ALL ON public.memory, public.memory_idempotency, public.brain_entries,
    public.brain_entry_idempotency, public.brain_operation_registry FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.memory, public.memory_idempotency,
    public.brain_entries, public.brain_entry_idempotency, public.brain_operation_registry TO brain_app;
GRANT USAGE, SELECT ON SEQUENCE public.memory_id_seq TO brain_app;

-- Preserve the legacy initial policy record, but bind it to this deployment's scope.
INSERT INTO public.memory (org_id, project_id, type, content, tags, refs)
VALUES (
  current_setting('app.tenant_org_id', true),
  current_setting('app.tenant_project_id', true),
  'policy',
  'B2C Outbound nur mit nachweisbarem Consent.',
  ARRAY['policy', 'consent', 'b2c'],
  ARRAY['ops/POLICY.md']
);
