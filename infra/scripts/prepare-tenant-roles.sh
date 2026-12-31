#!/bin/sh
set -eu

: "${DATABASE_ADMIN_URL:?DATABASE_ADMIN_URL must be set to an administrator connection}"
: "${BRAIN_DB_APP_PASSWORD:?BRAIN_DB_APP_PASSWORD must be set}"
: "${BRAIN_DB_MIGRATOR_PASSWORD:?BRAIN_DB_MIGRATOR_PASSWORD must be set}"
: "${BRAIN_DB_NAME:?BRAIN_DB_NAME must be set to the target database name}"

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
psql "$DATABASE_ADMIN_URL" \
  -v ON_ERROR_STOP=1 \
  -v database_name="$BRAIN_DB_NAME" \
  -v app_password="$BRAIN_DB_APP_PASSWORD" \
  -v migrator_password="$BRAIN_DB_MIGRATOR_PASSWORD" \
  -f "$script_dir/prepare-tenant-roles.sql"
