-- Stage 1: bind all persistent Brain records to the single trusted deployment scope.
-- The caller must open a transaction and set app.legacy_org_id / app.legacy_project_id
-- before executing this file. Existing rows are mapped only to that explicit scope.

DO $$
DECLARE
  legacy_org text := NULLIF(current_setting('app.legacy_org_id', true), '');
  legacy_project text := NULLIF(current_setting('app.legacy_project_id', true), '');
  migrator record;
  app_role record;
BEGIN
  IF legacy_org IS NULL OR legacy_project IS NULL THEN
    RAISE EXCEPTION 'Tenant migration requires explicit app.legacy_org_id and app.legacy_project_id settings'
      USING ERRCODE = '22023';
  END IF;
  IF legacy_org !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
     OR legacy_project !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' THEN
    RAISE EXCEPTION 'Tenant migration scope identifiers are invalid'
      USING ERRCODE = '22023';
  END IF;

  SELECT rolsuper, rolbypassrls INTO migrator
  FROM pg_roles WHERE rolname = current_user;
  IF NOT FOUND OR migrator.rolsuper OR migrator.rolbypassrls THEN
    RAISE EXCEPTION 'Tenant migration must run as a non-superuser, non-BYPASSRLS migration owner';
  END IF;
  IF current_user <> 'brain_migrator' THEN
    RAISE EXCEPTION 'Tenant migration must run as brain_migrator, not %', current_user;
  END IF;

  SELECT rolsuper, rolbypassrls INTO app_role
  FROM pg_roles WHERE rolname = 'brain_app';
  IF NOT FOUND OR app_role.rolsuper OR app_role.rolbypassrls THEN
    RAISE EXCEPTION 'brain_app must exist and must be neither SUPERUSER nor BYPASSRLS';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_roles AS candidate
    WHERE (candidate.rolsuper OR candidate.rolbypassrls
       OR candidate.rolcreaterole OR candidate.rolcreatedb OR candidate.rolreplication)
      AND pg_has_role('brain_app', candidate.rolname, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'brain_app is a member of a role with elevated privileges';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = ANY (ARRAY[
        'memory', 'memory_idempotency', 'brain_entries',
        'brain_entry_idempotency', 'brain_operation_registry'
      ])
      AND c.relowner <> (SELECT oid FROM pg_roles WHERE rolname = current_user)
  ) THEN
    RAISE EXCEPTION 'All five tenant tables must be owned by brain_migrator before migration';
  END IF;
END
$$;

ALTER TABLE public.memory
  ADD COLUMN IF NOT EXISTS org_id TEXT,
  ADD COLUMN IF NOT EXISTS project_id TEXT;
ALTER TABLE public.memory_idempotency
  ADD COLUMN IF NOT EXISTS org_id TEXT,
  ADD COLUMN IF NOT EXISTS project_id TEXT;
ALTER TABLE public.brain_entries
  ADD COLUMN IF NOT EXISTS org_id TEXT,
  ADD COLUMN IF NOT EXISTS project_id TEXT;
ALTER TABLE public.brain_entry_idempotency
  ADD COLUMN IF NOT EXISTS org_id TEXT,
  ADD COLUMN IF NOT EXISTS project_id TEXT;
ALTER TABLE public.brain_operation_registry
  ADD COLUMN IF NOT EXISTS org_id TEXT,
  ADD COLUMN IF NOT EXISTS project_id TEXT;

DO $$
DECLARE
  legacy_org text := current_setting('app.legacy_org_id', true);
  legacy_project text := current_setting('app.legacy_project_id', true);
BEGIN
  IF EXISTS (SELECT 1 FROM public.memory WHERE (org_id IS NOT NULL AND org_id <> legacy_org) OR (project_id IS NOT NULL AND project_id <> legacy_project))
     OR EXISTS (SELECT 1 FROM public.memory_idempotency WHERE (org_id IS NOT NULL AND org_id <> legacy_org) OR (project_id IS NOT NULL AND project_id <> legacy_project))
     OR EXISTS (SELECT 1 FROM public.brain_entries WHERE (org_id IS NOT NULL AND org_id <> legacy_org) OR (project_id IS NOT NULL AND project_id <> legacy_project))
     OR EXISTS (SELECT 1 FROM public.brain_entry_idempotency WHERE (org_id IS NOT NULL AND org_id <> legacy_org) OR (project_id IS NOT NULL AND project_id <> legacy_project))
     OR EXISTS (SELECT 1 FROM public.brain_operation_registry WHERE (org_id IS NOT NULL AND org_id <> legacy_org) OR (project_id IS NOT NULL AND project_id <> legacy_project)) THEN
    RAISE EXCEPTION 'Existing tenant scope values conflict with the one-deployment migration identity; no rows were reassigned';
  END IF;
END
$$;

UPDATE public.memory
SET org_id = COALESCE(org_id, current_setting('app.legacy_org_id', true)),
    project_id = COALESCE(project_id, current_setting('app.legacy_project_id', true))
WHERE org_id IS NULL OR project_id IS NULL;
UPDATE public.memory_idempotency
SET org_id = COALESCE(org_id, current_setting('app.legacy_org_id', true)),
    project_id = COALESCE(project_id, current_setting('app.legacy_project_id', true))
WHERE org_id IS NULL OR project_id IS NULL;
UPDATE public.brain_entries
SET org_id = COALESCE(org_id, current_setting('app.legacy_org_id', true)),
    project_id = COALESCE(project_id, current_setting('app.legacy_project_id', true))
WHERE org_id IS NULL OR project_id IS NULL;
UPDATE public.brain_entry_idempotency
SET org_id = COALESCE(org_id, current_setting('app.legacy_org_id', true)),
    project_id = COALESCE(project_id, current_setting('app.legacy_project_id', true))
WHERE org_id IS NULL OR project_id IS NULL;
UPDATE public.brain_operation_registry
SET org_id = COALESCE(org_id, current_setting('app.legacy_org_id', true)),
    project_id = COALESCE(project_id, current_setting('app.legacy_project_id', true))
WHERE org_id IS NULL OR project_id IS NULL;

ALTER TABLE public.memory
  ALTER COLUMN org_id SET NOT NULL,
  ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE public.memory_idempotency
  ALTER COLUMN org_id SET NOT NULL,
  ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE public.brain_entries
  ALTER COLUMN org_id SET NOT NULL,
  ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE public.brain_entry_idempotency
  ALTER COLUMN org_id SET NOT NULL,
  ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE public.brain_operation_registry
  ALTER COLUMN org_id SET NOT NULL,
  ALTER COLUMN project_id SET NOT NULL;

-- Caller-controlled keys become unique only inside the organization/project scope.
ALTER TABLE public.memory_idempotency DROP CONSTRAINT IF EXISTS memory_idempotency_pkey;
ALTER TABLE public.memory_idempotency
  ADD CONSTRAINT memory_idempotency_pkey PRIMARY KEY (org_id, project_id, idempotency_key);
ALTER TABLE public.brain_entry_idempotency DROP CONSTRAINT IF EXISTS brain_entry_idempotency_pkey;
ALTER TABLE public.brain_entry_idempotency
  ADD CONSTRAINT brain_entry_idempotency_pkey PRIMARY KEY (org_id, project_id, idempotency_key);
ALTER TABLE public.brain_operation_registry DROP CONSTRAINT IF EXISTS brain_operation_registry_pkey;
ALTER TABLE public.brain_operation_registry
  ADD CONSTRAINT brain_operation_registry_pkey PRIMARY KEY (org_id, project_id, operation_id);

CREATE INDEX IF NOT EXISTS idx_memory_scope_created_at
  ON public.memory (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memory_scope_type_created_at
  ON public.memory (org_id, project_id, type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memory_idempotency_scope_created_at
  ON public.memory_idempotency (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_created_at
  ON public.brain_entries (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_type_created_at
  ON public.brain_entries (org_id, project_id, type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_source_tool
  ON public.brain_entries (org_id, project_id, (source->>'tool'));
CREATE INDEX IF NOT EXISTS idx_brain_entry_idempotency_scope_created_at
  ON public.brain_entry_idempotency (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_operation_registry_scope_state
  ON public.brain_operation_registry (org_id, project_id, state);

-- A missing transaction-local setting denies all access. FORCE also subjects the
-- table owner to policy checks; superusers and BYPASSRLS roles remain privileged.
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

COMMENT ON TABLE public.memory IS
  'Legacy Memory records scoped to the single trusted organization/project identity of this deployment.';
COMMENT ON TABLE public.brain_entries IS
  'Canonical Hub BrainEntry records scoped to the single trusted organization/project identity of this deployment.';
COMMENT ON TABLE public.brain_operation_registry IS
  'Operation fences scoped by organization and project; not a cross-deployment exactly-once guarantee.';
