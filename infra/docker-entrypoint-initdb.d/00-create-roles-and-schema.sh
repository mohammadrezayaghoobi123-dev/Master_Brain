#!/bin/sh
set -eu

: "${BRAIN_DB_APP_PASSWORD:?BRAIN_DB_APP_PASSWORD must be set}"
: "${BRAIN_DB_MIGRATOR_PASSWORD:?BRAIN_DB_MIGRATOR_PASSWORD must be set}"
: "${BRAIN_API_ORG_ID:?BRAIN_API_ORG_ID must be set}"
: "${BRAIN_API_PROJECT_ID:?BRAIN_API_PROJECT_ID must be set}"

psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v ON_ERROR_STOP=1 \
  -v database_name="$POSTGRES_DB" \
  -v app_password="$BRAIN_DB_APP_PASSWORD" \
  -v migrator_password="$BRAIN_DB_MIGRATOR_PASSWORD" <<'SQL'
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

GRANT CONNECT ON DATABASE :"database_name" TO brain_migrator, brain_app;
GRANT CREATE, USAGE ON SCHEMA public TO brain_migrator;
GRANT USAGE ON SCHEMA public TO brain_app;
SQL

psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v ON_ERROR_STOP=1 \
  -v org_id="$BRAIN_API_ORG_ID" \
  -v project_id="$BRAIN_API_PROJECT_ID" \
  -f /schema/scripts/bootstrap-schema.sql
