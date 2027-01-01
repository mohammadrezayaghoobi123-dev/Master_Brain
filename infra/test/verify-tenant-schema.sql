\set ON_ERROR_STOP on
SELECT set_config('app.tenant_org_id', :'org_id', false);
SELECT set_config('app.tenant_project_id', :'project_id', false);

DO $$
DECLARE
  v_table_name text;
  rls record;
  policy_state record;
  role_state record;
  migrator_state record;
  pk_definition text;
  expected_tables text[] := ARRAY[
    'memory',
    'memory_idempotency',
    'brain_entries',
    'brain_entry_idempotency',
    'brain_operation_registry'
  ];
BEGIN
  SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolinherit
    INTO role_state
  FROM pg_roles WHERE rolname = 'brain_app';
  IF NOT FOUND OR role_state.rolsuper OR role_state.rolbypassrls
     OR role_state.rolcreaterole OR role_state.rolcreatedb OR role_state.rolinherit THEN
    RAISE EXCEPTION 'brain_app has an unsafe PostgreSQL role attribute';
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
  IF has_schema_privilege('brain_app', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'brain_app must not have CREATE privilege on public schema';
  END IF;

  SELECT rolsuper, rolbypassrls INTO migrator_state
  FROM pg_roles WHERE rolname = 'brain_migrator';
  IF NOT FOUND OR migrator_state.rolsuper OR migrator_state.rolbypassrls THEN
    RAISE EXCEPTION 'brain_migrator must be neither SUPERUSER nor BYPASSRLS';
  END IF;

  FOR v_table_name IN SELECT unnest(expected_tables)
  LOOP
    SELECT c.relrowsecurity, c.relforcerowsecurity
      INTO rls
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_table_name;

    IF NOT FOUND OR NOT rls.relrowsecurity OR NOT rls.relforcerowsecurity THEN
      RAISE EXCEPTION 'RLS and FORCE RLS must both be enabled on public.%', v_table_name;
    END IF;

    IF (
      SELECT COUNT(*)
      FROM information_schema.columns AS c
      WHERE c.table_schema = 'public'
        AND c.table_name = v_table_name
        AND c.column_name IN ('org_id', 'project_id')
        AND c.is_nullable = 'NO'
    ) <> 2 THEN
      RAISE EXCEPTION 'public.% must have NOT NULL org_id and project_id', v_table_name;
    END IF;

    SELECT qual, with_check INTO policy_state
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = v_table_name
      AND policyname = 'tenant_scope_' || v_table_name;

    IF NOT FOUND
       OR policy_state.qual IS NULL
       OR policy_state.with_check IS NULL
       OR position('org_id' IN policy_state.qual) = 0
       OR position('project_id' IN policy_state.qual) = 0
       OR position('app.tenant_org_id' IN policy_state.qual) = 0
       OR position('app.tenant_project_id' IN policy_state.qual) = 0
       OR position('org_id' IN policy_state.with_check) = 0
       OR position('project_id' IN policy_state.with_check) = 0
       OR position('app.tenant_org_id' IN policy_state.with_check) = 0
       OR position('app.tenant_project_id' IN policy_state.with_check) = 0 THEN
      RAISE EXCEPTION 'Tenant RLS policy must scope both org/project in USING and WITH CHECK on public.%', v_table_name;
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM public.memory WHERE org_id IS NULL OR project_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.memory_idempotency WHERE org_id IS NULL OR project_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.brain_entries WHERE org_id IS NULL OR project_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.brain_entry_idempotency WHERE org_id IS NULL OR project_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.brain_operation_registry WHERE org_id IS NULL OR project_id IS NULL) THEN
    RAISE EXCEPTION 'Null tenant scope found in one or more tenant tables';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.memory
    WHERE org_id <> current_setting('app.tenant_org_id')
       OR project_id <> current_setting('app.tenant_project_id')
  ) OR EXISTS (
    SELECT 1 FROM public.memory_idempotency
    WHERE org_id <> current_setting('app.tenant_org_id')
       OR project_id <> current_setting('app.tenant_project_id')
  ) OR EXISTS (
    SELECT 1 FROM public.brain_entries
    WHERE org_id <> current_setting('app.tenant_org_id')
       OR project_id <> current_setting('app.tenant_project_id')
  ) OR EXISTS (
    SELECT 1 FROM public.brain_entry_idempotency
    WHERE org_id <> current_setting('app.tenant_org_id')
       OR project_id <> current_setting('app.tenant_project_id')
  ) OR EXISTS (
    SELECT 1 FROM public.brain_operation_registry
    WHERE org_id <> current_setting('app.tenant_org_id')
       OR project_id <> current_setting('app.tenant_project_id')
  ) THEN
    RAISE EXCEPTION 'Database contains rows outside the configured single-deployment scope';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = ANY (expected_tables)
      AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = 'brain_app')
  ) THEN
    RAISE EXCEPTION 'brain_app must not own any tenant table';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = ANY (expected_tables)
      AND c.relowner <> (SELECT oid FROM pg_roles WHERE rolname = 'brain_migrator')
  ) THEN
    RAISE EXCEPTION 'brain_migrator must own every tenant table';
  END IF;

  IF pg_has_role('brain_app', 'brain_migrator', 'MEMBER') THEN
    RAISE EXCEPTION 'brain_app must not be a member of brain_migrator';
  END IF;

  SELECT pg_get_constraintdef(oid) INTO pk_definition
  FROM pg_constraint
  WHERE conrelid = 'public.memory_idempotency'::regclass AND contype = 'p';
  IF pk_definition IS NULL OR position('org_id, project_id, idempotency_key' IN pk_definition) = 0 THEN
    RAISE EXCEPTION 'memory_idempotency primary key is not tenant scoped';
  END IF;

  SELECT pg_get_constraintdef(oid) INTO pk_definition
  FROM pg_constraint
  WHERE conrelid = 'public.brain_entry_idempotency'::regclass AND contype = 'p';
  IF pk_definition IS NULL OR position('org_id, project_id, idempotency_key' IN pk_definition) = 0 THEN
    RAISE EXCEPTION 'brain_entry_idempotency primary key is not tenant scoped';
  END IF;

  SELECT pg_get_constraintdef(oid) INTO pk_definition
  FROM pg_constraint
  WHERE conrelid = 'public.brain_operation_registry'::regclass AND contype = 'p';
  IF pk_definition IS NULL OR position('org_id, project_id, operation_id' IN pk_definition) = 0 THEN
    RAISE EXCEPTION 'brain_operation_registry primary key is not tenant scoped';
  END IF;
END
$$;

SELECT 'TENANT_SCHEMA_VERIFIED' AS result;
