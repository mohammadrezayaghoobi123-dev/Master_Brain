\set ON_ERROR_STOP on
SET ROLE brain_migrator;
SELECT set_config('app.tenant_org_id', :'org_id', false);
SELECT set_config('app.tenant_project_id', :'project_id', false);
\ir ../init.sql
