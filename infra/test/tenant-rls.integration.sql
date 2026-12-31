\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('app.tenant_test_marker', :'test_marker', true);

-- Seed three scopes as the migration owner. B differs by organization;
-- C differs by project. Reusing idempotency keys proves the composite keys.
SET LOCAL ROLE brain_migrator;

SELECT set_config('app.tenant_org_id', 'tenant-rls-org-a', true);
SELECT set_config('app.tenant_project_id', 'tenant-rls-project-a', true);
INSERT INTO public.memory (org_id, project_id, type, content, tags, refs)
VALUES ('tenant-rls-org-a', 'tenant-rls-project-a', 'note', current_setting('app.tenant_test_marker') || ':memory:a', ARRAY['rls'], ARRAY['ci']);
INSERT INTO public.memory_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
VALUES ('tenant-rls-org-a', 'tenant-rls-project-a', current_setting('app.tenant_test_marker') || ':memory-key', repeat('a', 64), '{"scope":"a"}'::jsonb);
INSERT INTO public.brain_entries (id, org_id, project_id, type, content, tags, source, metadata)
VALUES ('11111111-1111-4111-8111-111111111111', 'tenant-rls-org-a', 'tenant-rls-project-a', 'decision', current_setting('app.tenant_test_marker') || ':brain:a', ARRAY['rls'], '{"tool":"api"}'::jsonb, '{}'::jsonb);
INSERT INTO public.brain_entry_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
VALUES ('tenant-rls-org-a', 'tenant-rls-project-a', current_setting('app.tenant_test_marker') || ':brain-key', repeat('b', 64), '{"scope":"a"}'::jsonb);
INSERT INTO public.brain_operation_registry (org_id, project_id, operation_id, state)
VALUES ('tenant-rls-org-a', 'tenant-rls-project-a', current_setting('app.tenant_test_marker') || ':operation-key', 'open');

SELECT set_config('app.tenant_org_id', 'tenant-rls-org-b', true);
SELECT set_config('app.tenant_project_id', 'tenant-rls-project-a', true);
INSERT INTO public.memory (org_id, project_id, type, content, tags, refs)
VALUES ('tenant-rls-org-b', 'tenant-rls-project-a', 'note', current_setting('app.tenant_test_marker') || ':memory:b', ARRAY['rls'], ARRAY['ci']);
INSERT INTO public.memory_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
VALUES ('tenant-rls-org-b', 'tenant-rls-project-a', current_setting('app.tenant_test_marker') || ':memory-key', repeat('a', 64), '{"scope":"b"}'::jsonb);
INSERT INTO public.brain_entries (id, org_id, project_id, type, content, tags, source, metadata)
VALUES ('22222222-2222-4222-8222-222222222222', 'tenant-rls-org-b', 'tenant-rls-project-a', 'decision', current_setting('app.tenant_test_marker') || ':brain:b', ARRAY['rls'], '{"tool":"api"}'::jsonb, '{}'::jsonb);
INSERT INTO public.brain_entry_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
VALUES ('tenant-rls-org-b', 'tenant-rls-project-a', current_setting('app.tenant_test_marker') || ':brain-key', repeat('b', 64), '{"scope":"b"}'::jsonb);
INSERT INTO public.brain_operation_registry (org_id, project_id, operation_id, state)
VALUES ('tenant-rls-org-b', 'tenant-rls-project-a', current_setting('app.tenant_test_marker') || ':operation-key', 'open');

SELECT set_config('app.tenant_org_id', 'tenant-rls-org-a', true);
SELECT set_config('app.tenant_project_id', 'tenant-rls-project-c', true);
INSERT INTO public.memory (org_id, project_id, type, content, tags, refs)
VALUES ('tenant-rls-org-a', 'tenant-rls-project-c', 'note', current_setting('app.tenant_test_marker') || ':memory:c', ARRAY['rls'], ARRAY['ci']);
INSERT INTO public.memory_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
VALUES ('tenant-rls-org-a', 'tenant-rls-project-c', current_setting('app.tenant_test_marker') || ':memory-key', repeat('a', 64), '{"scope":"c"}'::jsonb);
INSERT INTO public.brain_entries (id, org_id, project_id, type, content, tags, source, metadata)
VALUES ('33333333-3333-4333-8333-333333333333', 'tenant-rls-org-a', 'tenant-rls-project-c', 'decision', current_setting('app.tenant_test_marker') || ':brain:c', ARRAY['rls'], '{"tool":"api"}'::jsonb, '{}'::jsonb);
INSERT INTO public.brain_entry_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
VALUES ('tenant-rls-org-a', 'tenant-rls-project-c', current_setting('app.tenant_test_marker') || ':brain-key', repeat('b', 64), '{"scope":"c"}'::jsonb);
INSERT INTO public.brain_operation_registry (org_id, project_id, operation_id, state)
VALUES ('tenant-rls-org-a', 'tenant-rls-project-c', current_setting('app.tenant_test_marker') || ':operation-key', 'open');

RESET ROLE;
SET LOCAL ROLE brain_app;
SELECT set_config('app.tenant_org_id', 'tenant-rls-org-a', true);
SELECT set_config('app.tenant_project_id', 'tenant-rls-project-a', true);

DO $$
DECLARE
  marker text := current_setting('app.tenant_test_marker', true);
  blocked boolean;
BEGIN
  IF (SELECT COUNT(*) FROM public.memory WHERE content LIKE marker || ':memory:%') <> 1 THEN
    RAISE EXCEPTION 'memory SELECT leaked or hid a tenant row';
  END IF;
  IF (SELECT COUNT(*) FROM public.memory_idempotency WHERE idempotency_key = marker || ':memory-key') <> 1 THEN
    RAISE EXCEPTION 'memory_idempotency SELECT leaked or hid a tenant row';
  END IF;
  IF (SELECT COUNT(*) FROM public.brain_entries WHERE content LIKE marker || ':brain:%') <> 1 THEN
    RAISE EXCEPTION 'brain_entries SELECT leaked or hid a tenant row';
  END IF;
  IF (SELECT COUNT(*) FROM public.brain_entries WHERE id IN (
    '22222222-2222-4222-8222-222222222222'::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid
  )) <> 0 THEN
    RAISE EXCEPTION 'Direct cross-tenant BrainEntry UUID access was not isolated';
  END IF;
  IF (SELECT COUNT(*) FROM public.brain_entry_idempotency WHERE idempotency_key = marker || ':brain-key') <> 1 THEN
    RAISE EXCEPTION 'brain_entry_idempotency SELECT leaked or hid a tenant row';
  END IF;
  IF (SELECT COUNT(*) FROM public.brain_operation_registry WHERE operation_id = marker || ':operation-key') <> 1 THEN
    RAISE EXCEPTION 'brain_operation_registry SELECT leaked or hid a tenant row';
  END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.memory (org_id, project_id, type, content, tags, refs)
    VALUES ('tenant-rls-org-b', 'tenant-rls-project-a', 'note', marker || ':blocked-memory-org', ARRAY['rls'], ARRAY['ci']);
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'memory accepted cross-organization INSERT'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.memory (org_id, project_id, type, content, tags, refs)
    VALUES ('tenant-rls-org-a', 'tenant-rls-project-c', 'note', marker || ':blocked-memory-project', ARRAY['rls'], ARRAY['ci']);
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'memory accepted cross-project INSERT'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.memory_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
    VALUES ('tenant-rls-org-b', 'tenant-rls-project-a', marker || ':blocked-memory-key-org', repeat('c', 64), '{}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'memory_idempotency accepted cross-organization INSERT'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.memory_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
    VALUES ('tenant-rls-org-a', 'tenant-rls-project-c', marker || ':blocked-memory-key-project', repeat('c', 64), '{}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'memory_idempotency accepted cross-project INSERT'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.brain_entries (id, org_id, project_id, type, content, tags, source, metadata)
    VALUES ('44444444-4444-4444-8444-444444444444', 'tenant-rls-org-b', 'tenant-rls-project-a', 'decision', marker || ':blocked-brain-org', ARRAY['rls'], '{"tool":"api"}'::jsonb, '{}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'brain_entries accepted cross-organization INSERT'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.brain_entries (id, org_id, project_id, type, content, tags, source, metadata)
    VALUES ('55555555-5555-4555-8555-555555555555', 'tenant-rls-org-a', 'tenant-rls-project-c', 'decision', marker || ':blocked-brain-project', ARRAY['rls'], '{"tool":"api"}'::jsonb, '{}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'brain_entries accepted cross-project INSERT'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.brain_entry_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
    VALUES ('tenant-rls-org-b', 'tenant-rls-project-a', marker || ':blocked-brain-key-org', repeat('d', 64), '{}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'brain_entry_idempotency accepted cross-organization INSERT'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.brain_entry_idempotency (org_id, project_id, idempotency_key, request_hash, response_body)
    VALUES ('tenant-rls-org-a', 'tenant-rls-project-c', marker || ':blocked-brain-key-project', repeat('d', 64), '{}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'brain_entry_idempotency accepted cross-project INSERT'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.brain_operation_registry (org_id, project_id, operation_id, state)
    VALUES ('tenant-rls-org-b', 'tenant-rls-project-a', marker || ':blocked-operation-org', 'open');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'brain_operation_registry accepted cross-organization INSERT'; END IF;

  blocked := false;
  BEGIN
    INSERT INTO public.brain_operation_registry (org_id, project_id, operation_id, state)
    VALUES ('tenant-rls-org-a', 'tenant-rls-project-c', marker || ':blocked-operation-project', 'open');
  EXCEPTION WHEN insufficient_privilege THEN blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'brain_operation_registry accepted cross-project INSERT'; END IF;
END
$$;

SELECT set_config('app.tenant_org_id', '', true);
SELECT set_config('app.tenant_project_id', '', true);
DO $$
DECLARE marker text := current_setting('app.tenant_test_marker', true);
BEGIN
  IF (SELECT COUNT(*) FROM public.memory WHERE content LIKE marker || ':memory:%') <> 0
     OR (SELECT COUNT(*) FROM public.memory_idempotency WHERE idempotency_key = marker || ':memory-key') <> 0
     OR (SELECT COUNT(*) FROM public.brain_entries WHERE content LIKE marker || ':brain:%') <> 0
     OR (SELECT COUNT(*) FROM public.brain_entry_idempotency WHERE idempotency_key = marker || ':brain-key') <> 0
     OR (SELECT COUNT(*) FROM public.brain_operation_registry WHERE operation_id = marker || ':operation-key') <> 0 THEN
    RAISE EXCEPTION 'Tenant RLS did not fail closed when transaction-local scope was missing';
  END IF;
END
$$;

ROLLBACK;