\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('app.legacy_org_id', :'legacy_org_id', true);
SELECT set_config('app.legacy_project_id', :'legacy_project_id', true);
\ir ../migrations/005_tenant_isolation.sql
COMMIT;
