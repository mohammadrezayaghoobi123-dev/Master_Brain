#!/bin/sh
set -eu

: "${DATABASE_ADMIN_URL:?DATABASE_ADMIN_URL must connect as a PostgreSQL administrator}"
: "${MIGRATION_DATABASE_URL:?MIGRATION_DATABASE_URL must connect as brain_migrator}"
: "${DATABASE_NAME:?DATABASE_NAME must name the intended database}"
: "${BRAIN_DB_APP_PASSWORD:?BRAIN_DB_APP_PASSWORD must be set}"
: "${BRAIN_DB_MIGRATOR_PASSWORD:?BRAIN_DB_MIGRATOR_PASSWORD must be set}"
: "${BRAIN_API_ORG_ID:?BRAIN_API_ORG_ID must be set}"
: "${BRAIN_API_PROJECT_ID:?BRAIN_API_PROJECT_ID must be set}"

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

admin_database=$(psql "$DATABASE_ADMIN_URL" -X -Atqc 'SELECT current_database()')
if [ "$admin_database" != "$DATABASE_NAME" ]; then
  echo "Refusing tenant upgrade: DATABASE_ADMIN_URL targets '$admin_database', not DATABASE_NAME '$DATABASE_NAME'." >&2
  exit 1
fi

# Apply the pre-Stage-1 schema prerequisites atomically. Both migrations are
# additive and idempotent; they create the tables that migration 005 scopes.
psql "$DATABASE_ADMIN_URL" -X -1 -v ON_ERROR_STOP=1 \
  -f "$script_dir/../migrations/001_idempotency.sql" \
  -f "$script_dir/../migrations/002_brain_entries_contract.sql"

# Transfer the existing schema objects to the least-privilege migration owner
# before running migration 005. Keep role/ownership preparation transactional.
psql "$DATABASE_ADMIN_URL" -X -1 -v ON_ERROR_STOP=1 \
  -v database_name="$DATABASE_NAME" \
  -v app_password="$BRAIN_DB_APP_PASSWORD" \
  -v migrator_password="$BRAIN_DB_MIGRATOR_PASSWORD" \
  -f "$script_dir/prepare-tenant-roles.sql"

migration_identity=$(psql "$MIGRATION_DATABASE_URL" -X -Atqc "SELECT current_database() || ':' || current_user")
expected_identity="$DATABASE_NAME:brain_migrator"
if [ "$migration_identity" != "$expected_identity" ]; then
  echo "Refusing tenant migration: MIGRATION_DATABASE_URL resolved to '$migration_identity', expected '$expected_identity'." >&2
  exit 1
fi

# Migration 005 and its transaction-local legacy scope are applied together.
psql "$MIGRATION_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -v legacy_org_id="$BRAIN_API_ORG_ID" \
  -v legacy_project_id="$BRAIN_API_PROJECT_ID" \
  -f "$script_dir/apply-tenant-isolation.sql"

# Verify the resulting schema and all existing rows against the intended scope.
psql "$DATABASE_ADMIN_URL" -X -v ON_ERROR_STOP=1 \
  -v org_id="$BRAIN_API_ORG_ID" \
  -v project_id="$BRAIN_API_PROJECT_ID" \
  -f "$script_dir/../test/verify-tenant-schema.sql"

echo "TENANT_UPGRADE_VERIFIED"
