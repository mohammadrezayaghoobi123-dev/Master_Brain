#!/bin/sh
set -eu

: "${MIGRATION_DATABASE_URL:?MIGRATION_DATABASE_URL must use the brain_migrator role}"
: "${BRAIN_API_ORG_ID:?BRAIN_API_ORG_ID must be set}"
: "${BRAIN_API_PROJECT_ID:?BRAIN_API_PROJECT_ID must be set}"

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
psql "$MIGRATION_DATABASE_URL" \
  -v ON_ERROR_STOP=1 \
  -v legacy_org_id="$BRAIN_API_ORG_ID" \
  -v legacy_project_id="$BRAIN_API_PROJECT_ID" \
  -f "$script_dir/apply-tenant-isolation.sql"
