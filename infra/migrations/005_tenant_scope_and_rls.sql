-- Stage 1 tenant-scoped persistence.
-- Apply only through the disposable/approved migrator with explicit legacy scope:
-- psql -v tenant_org_id="$BRAIN_API_ORG_ID" -v tenant_project_id="$BRAIN_API_PROJECT_ID" ...
BEGIN;

SELECT set_config('app.tenant_org_id', :'tenant_org_id', true);
SELECT set_config('app.tenant_project_id', :'tenant_project_id', true);

DO $$
DECLARE
    org_value text := current_setting('app.tenant_org_id', true);
    project_value text := current_setting('app.tenant_project_id', true);
BEGIN
    IF org_value IS NULL OR org_value !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}
END
$$;

ALTER TABLE memory ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE memory ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE memory_idempotency ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE memory_idempotency ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE brain_entries ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE brain_entries ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE brain_entry_idempotency ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE brain_entry_idempotency ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE brain_operation_registry ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE brain_operation_registry ADD COLUMN IF NOT EXISTS project_id text;

-- Backfill only to the one explicit legacy deployment scope. Existing non-null
-- scope values are preserved only when they agree with that scope.
DO $$
DECLARE
    org_value text := current_setting('app.tenant_org_id', true);
    project_value text := current_setting('app.tenant_project_id', true);
    table_name text;
    mismatch_exists boolean;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'memory', 'memory_idempotency', 'brain_entries',
        'brain_entry_idempotency', 'brain_operation_registry'
    ] LOOP
        EXECUTE format(
            'UPDATE %I SET org_id = COALESCE(org_id, $1), project_id = COALESCE(project_id, $2)',
            table_name
        ) USING org_value, project_value;

        EXECUTE format(
            'SELECT EXISTS (SELECT 1 FROM %I WHERE org_id IS DISTINCT FROM $1 OR project_id IS DISTINCT FROM $2)',
            table_name
        ) INTO mismatch_exists USING org_value, project_value;

        IF mismatch_exists THEN
            RAISE EXCEPTION 'existing tenant scope in table % does not match the explicit legacy scope', table_name;
        END IF;
    END LOOP;
END
$$;

ALTER TABLE memory ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE memory ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE memory_idempotency ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE memory_idempotency ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE brain_entries ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE brain_entries ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE brain_entry_idempotency ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE brain_entry_idempotency ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE brain_operation_registry ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE brain_operation_registry ALTER COLUMN project_id SET NOT NULL;

ALTER TABLE memory_idempotency DROP CONSTRAINT IF EXISTS memory_idempotency_pkey;
ALTER TABLE memory_idempotency ADD CONSTRAINT memory_idempotency_pkey
    PRIMARY KEY (org_id, project_id, idempotency_key);
ALTER TABLE brain_entry_idempotency DROP CONSTRAINT IF EXISTS brain_entry_idempotency_pkey;
ALTER TABLE brain_entry_idempotency ADD CONSTRAINT brain_entry_idempotency_pkey
    PRIMARY KEY (org_id, project_id, idempotency_key);
ALTER TABLE brain_operation_registry DROP CONSTRAINT IF EXISTS brain_operation_registry_pkey;
ALTER TABLE brain_operation_registry ADD CONSTRAINT brain_operation_registry_pkey
    PRIMARY KEY (org_id, project_id, operation_id);

CREATE INDEX IF NOT EXISTS idx_memory_scope_created_at
    ON memory (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_created_at
    ON brain_entries (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_type_created_at
    ON brain_entries (org_id, project_id, type, created_at DESC);

DO $$
DECLARE
    table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'memory', 'memory_idempotency', 'brain_entries',
        'brain_entry_idempotency', 'brain_operation_registry'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format('DROP POLICY IF EXISTS tenant_scope_isolation ON %I', table_name);
        EXECUTE format(
            'CREATE POLICY tenant_scope_isolation ON %I USING (' ||
            'org_id = NULLIF(current_setting(''app.tenant_org_id'', true), '''') AND ' ||
            'project_id = NULLIF(current_setting(''app.tenant_project_id'', true), '''')) ' ||
            'WITH CHECK (' ||
            'org_id = NULLIF(current_setting(''app.tenant_org_id'', true), '''') AND ' ||
            'project_id = NULLIF(current_setting(''app.tenant_project_id'', true), ''''))',
            table_name
        );
    END LOOP;
END
$$;

COMMIT;
 THEN
        RAISE EXCEPTION 'tenant_org_id must match the service identity format';
    END IF;
    IF project_value IS NULL OR project_value !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}
END
$$;

ALTER TABLE memory ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE memory ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE memory_idempotency ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE memory_idempotency ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE brain_entries ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE brain_entries ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE brain_entry_idempotency ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE brain_entry_idempotency ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE brain_operation_registry ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE brain_operation_registry ADD COLUMN IF NOT EXISTS project_id text;

-- Backfill only to the one explicit legacy deployment scope. Existing non-null
-- scope values are preserved only when they agree with that scope.
DO $$
DECLARE
    org_value text := current_setting('app.tenant_org_id', true);
    project_value text := current_setting('app.tenant_project_id', true);
    table_name text;
    mismatch_exists boolean;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'memory', 'memory_idempotency', 'brain_entries',
        'brain_entry_idempotency', 'brain_operation_registry'
    ] LOOP
        EXECUTE format(
            'UPDATE %I SET org_id = COALESCE(org_id, $1), project_id = COALESCE(project_id, $2)',
            table_name
        ) USING org_value, project_value;

        EXECUTE format(
            'SELECT EXISTS (SELECT 1 FROM %I WHERE org_id IS DISTINCT FROM $1 OR project_id IS DISTINCT FROM $2)',
            table_name
        ) INTO mismatch_exists USING org_value, project_value;

        IF mismatch_exists THEN
            RAISE EXCEPTION 'existing tenant scope in table % does not match the explicit legacy scope', table_name;
        END IF;
    END LOOP;
END
$$;

ALTER TABLE memory ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE memory ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE memory_idempotency ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE memory_idempotency ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE brain_entries ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE brain_entries ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE brain_entry_idempotency ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE brain_entry_idempotency ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE brain_operation_registry ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE brain_operation_registry ALTER COLUMN project_id SET NOT NULL;

ALTER TABLE memory_idempotency DROP CONSTRAINT IF EXISTS memory_idempotency_pkey;
ALTER TABLE memory_idempotency ADD CONSTRAINT memory_idempotency_pkey
    PRIMARY KEY (org_id, project_id, idempotency_key);
ALTER TABLE brain_entry_idempotency DROP CONSTRAINT IF EXISTS brain_entry_idempotency_pkey;
ALTER TABLE brain_entry_idempotency ADD CONSTRAINT brain_entry_idempotency_pkey
    PRIMARY KEY (org_id, project_id, idempotency_key);
ALTER TABLE brain_operation_registry DROP CONSTRAINT IF EXISTS brain_operation_registry_pkey;
ALTER TABLE brain_operation_registry ADD CONSTRAINT brain_operation_registry_pkey
    PRIMARY KEY (org_id, project_id, operation_id);

CREATE INDEX IF NOT EXISTS idx_memory_scope_created_at
    ON memory (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_created_at
    ON brain_entries (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_type_created_at
    ON brain_entries (org_id, project_id, type, created_at DESC);

DO $$
DECLARE
    table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'memory', 'memory_idempotency', 'brain_entries',
        'brain_entry_idempotency', 'brain_operation_registry'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format('DROP POLICY IF EXISTS tenant_scope_isolation ON %I', table_name);
        EXECUTE format(
            'CREATE POLICY tenant_scope_isolation ON %I USING (' ||
            'org_id = NULLIF(current_setting(''app.tenant_org_id'', true), '''') AND ' ||
            'project_id = NULLIF(current_setting(''app.tenant_project_id'', true), '''')) ' ||
            'WITH CHECK (' ||
            'org_id = NULLIF(current_setting(''app.tenant_org_id'', true), '''') AND ' ||
            'project_id = NULLIF(current_setting(''app.tenant_project_id'', true), ''''))',
            table_name
        );
    END LOOP;
END
$$;

COMMIT;
 THEN
        RAISE EXCEPTION 'tenant_project_id must match the service identity format';
    END IF;
END
$$;

ALTER TABLE memory ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE memory ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE memory_idempotency ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE memory_idempotency ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE brain_entries ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE brain_entries ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE brain_entry_idempotency ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE brain_entry_idempotency ADD COLUMN IF NOT EXISTS project_id text;
ALTER TABLE brain_operation_registry ADD COLUMN IF NOT EXISTS org_id text;
ALTER TABLE brain_operation_registry ADD COLUMN IF NOT EXISTS project_id text;

-- Backfill only to the one explicit legacy deployment scope. Existing non-null
-- scope values are preserved only when they agree with that scope.
DO $$
DECLARE
    org_value text := current_setting('app.tenant_org_id', true);
    project_value text := current_setting('app.tenant_project_id', true);
    table_name text;
    mismatch_exists boolean;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'memory', 'memory_idempotency', 'brain_entries',
        'brain_entry_idempotency', 'brain_operation_registry'
    ] LOOP
        EXECUTE format(
            'UPDATE %I SET org_id = COALESCE(org_id, $1), project_id = COALESCE(project_id, $2)',
            table_name
        ) USING org_value, project_value;

        EXECUTE format(
            'SELECT EXISTS (SELECT 1 FROM %I WHERE org_id IS DISTINCT FROM $1 OR project_id IS DISTINCT FROM $2)',
            table_name
        ) INTO mismatch_exists USING org_value, project_value;

        IF mismatch_exists THEN
            RAISE EXCEPTION 'existing tenant scope in table % does not match the explicit legacy scope', table_name;
        END IF;
    END LOOP;
END
$$;

ALTER TABLE memory ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE memory ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE memory_idempotency ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE memory_idempotency ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE brain_entries ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE brain_entries ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE brain_entry_idempotency ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE brain_entry_idempotency ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE brain_operation_registry ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE brain_operation_registry ALTER COLUMN project_id SET NOT NULL;

ALTER TABLE memory_idempotency DROP CONSTRAINT IF EXISTS memory_idempotency_pkey;
ALTER TABLE memory_idempotency ADD CONSTRAINT memory_idempotency_pkey
    PRIMARY KEY (org_id, project_id, idempotency_key);
ALTER TABLE brain_entry_idempotency DROP CONSTRAINT IF EXISTS brain_entry_idempotency_pkey;
ALTER TABLE brain_entry_idempotency ADD CONSTRAINT brain_entry_idempotency_pkey
    PRIMARY KEY (org_id, project_id, idempotency_key);
ALTER TABLE brain_operation_registry DROP CONSTRAINT IF EXISTS brain_operation_registry_pkey;
ALTER TABLE brain_operation_registry ADD CONSTRAINT brain_operation_registry_pkey
    PRIMARY KEY (org_id, project_id, operation_id);

CREATE INDEX IF NOT EXISTS idx_memory_scope_created_at
    ON memory (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_created_at
    ON brain_entries (org_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brain_entries_scope_type_created_at
    ON brain_entries (org_id, project_id, type, created_at DESC);

DO $$
DECLARE
    table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'memory', 'memory_idempotency', 'brain_entries',
        'brain_entry_idempotency', 'brain_operation_registry'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format('DROP POLICY IF EXISTS tenant_scope_isolation ON %I', table_name);
        EXECUTE format(
            'CREATE POLICY tenant_scope_isolation ON %I USING (' ||
            'org_id = NULLIF(current_setting(''app.tenant_org_id'', true), '''') AND ' ||
            'project_id = NULLIF(current_setting(''app.tenant_project_id'', true), '''')) ' ||
            'WITH CHECK (' ||
            'org_id = NULLIF(current_setting(''app.tenant_org_id'', true), '''') AND ' ||
            'project_id = NULLIF(current_setting(''app.tenant_project_id'', true), ''''))',
            table_name
        );
    END LOOP;
END
$$;

COMMIT;
