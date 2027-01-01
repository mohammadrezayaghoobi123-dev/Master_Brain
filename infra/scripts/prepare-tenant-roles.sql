-- Run once against an existing database as its current PostgreSQL administrator.
-- Passwords are passed as psql variables; never commit real values here.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'brain_migrator') THEN
    EXECUTE 'CREATE ROLE brain_migrator';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'brain_app') THEN
    EXECUTE 'CREATE ROLE brain_app';
  END IF;
END
$$;

ALTER ROLE brain_migrator WITH LOGIN PASSWORD :'migrator_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
ALTER ROLE brain_app WITH LOGIN PASSWORD :'app_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

DO $role_guard$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_roles AS candidate
    WHERE (candidate.rolsuper OR candidate.rolbypassrls
       OR candidate.rolcreaterole OR candidate.rolcreatedb OR candidate.rolreplication)
      AND pg_has_role('brain_app', candidate.rolname, 'MEMBER')
  ) THEN
    RAISE EXCEPTION 'brain_app is a member of a role with elevated privileges';
  END IF;
END
$role_guard$;

GRANT CONNECT ON DATABASE :"database_name" TO brain_migrator, brain_app;
ALTER DATABASE :"database_name" OWNER TO brain_migrator;
ALTER SCHEMA public OWNER TO brain_migrator;
GRANT CREATE, USAGE ON SCHEMA public TO brain_migrator;
GRANT USAGE ON SCHEMA public TO brain_app;

ALTER TABLE IF EXISTS public.memory OWNER TO brain_migrator;
ALTER TABLE IF EXISTS public.memory_idempotency OWNER TO brain_migrator;
ALTER TABLE IF EXISTS public.brain_entries OWNER TO brain_migrator;
ALTER TABLE IF EXISTS public.brain_entry_idempotency OWNER TO brain_migrator;
ALTER TABLE IF EXISTS public.brain_operation_registry OWNER TO brain_migrator;
ALTER SEQUENCE IF EXISTS public.memory_id_seq OWNER TO brain_migrator;
