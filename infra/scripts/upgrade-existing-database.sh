#!/bin/sh
set -eu

: "${DATABASE_ADMIN_URL:?DATABASE_ADMIN_URL must connect as a PostgreSQL administrator}"
: "${MIGRATION_DATABASE_URL:?MIGRATION_DATABASE_URL must connect as brain_migrator}"
: "${DATABASE_NAME:?DATABASE_NAME must name the intended database}"
: "${PGPASSFILE:?PGPASSFILE must point to a protected PostgreSQL password file}"
: "${BRAIN_DB_APP_PASSWORD:?BRAIN_DB_APP_PASSWORD must be set}"
: "${BRAIN_DB_MIGRATOR_PASSWORD:?BRAIN_DB_MIGRATOR_PASSWORD must be set}"
: "${BRAIN_API_ORG_ID:?BRAIN_API_ORG_ID must be set}"
: "${BRAIN_API_PROJECT_ID:?BRAIN_API_PROJECT_ID must be set}"

if [ ! -f "$PGPASSFILE" ] || [ -L "$PGPASSFILE" ]; then
  echo "Refusing tenant upgrade: PGPASSFILE must be a regular, non-symlink file." >&2
  exit 1
fi

case "$(uname -s 2>/dev/null || printf unknown)" in
  MINGW*|MSYS*|CYGWIN*)
    # Windows libpq relies on NTFS ACLs; POSIX mode bits are not authoritative.
    ;;
  *)
    pgpass_mode=$(stat -c '%a' "$PGPASSFILE" 2>/dev/null) || {
      echo "Refusing tenant upgrade: cannot verify PGPASSFILE permissions." >&2
      exit 1
    }
    case "$pgpass_mode" in
      400|600) ;;
      *)
        echo "Refusing tenant upgrade: PGPASSFILE permissions must be owner-only (0400 or 0600)." >&2
        exit 1
        ;;
    esac
    ;;
esac

# Connection URI credentials and keyword-style password parameters are visible
# in process arguments. Require libpq's protected PGPASSFILE instead.
for connection_string in "$DATABASE_ADMIN_URL" "$MIGRATION_DATABASE_URL"; do
  normalized_connection_string=$(printf '%s' "$connection_string" | tr '[:upper:]' '[:lower:]')
  case "$normalized_connection_string" in
    *://*:*@*|*password=*)
      echo "Refusing tenant upgrade: connection strings must not contain passwords; use PGPASSFILE." >&2
      exit 1
      ;;
  esac
done

# Restrict role passwords to a safe, high-entropy alphabet before writing a
# short-lived mode-0600 psql variable file. Secrets never enter process argv.
for secret in "$BRAIN_DB_APP_PASSWORD" "$BRAIN_DB_MIGRATOR_PASSWORD"; do
  if [ "${#secret}" -lt 32 ]; then
    echo "Refusing tenant upgrade: role passwords must contain at least 32 characters." >&2
    exit 1
  fi
  case "$secret" in
    *[!A-Za-z0-9._~-]*)
      echo "Refusing tenant upgrade: role passwords may contain only URL-safe letters, digits, dot, underscore, tilde, and hyphen." >&2
      exit 1
      ;;
  esac
done

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
umask 077
secret_file=$(mktemp "${TMPDIR:-/tmp}/brain-tenant-upgrade.XXXXXX")
trap 'rm -f "$secret_file"' 0
trap 'exit 1' HUP INT TERM
chmod 600 "$secret_file"
printf "\\set app_password '%s'\n\\set migrator_password '%s'\n" \
  "$BRAIN_DB_APP_PASSWORD" "$BRAIN_DB_MIGRATOR_PASSWORD" > "$secret_file"

admin_database=$(psql -w "$DATABASE_ADMIN_URL" -X -Atqc 'SELECT current_database()')
if [ "$admin_database" != "$DATABASE_NAME" ]; then
  echo "Refusing tenant upgrade: DATABASE_ADMIN_URL targets '$admin_database', not DATABASE_NAME '$DATABASE_NAME'." >&2
  exit 1
fi

# Apply the pre-Stage-1 schema prerequisites atomically. Both migrations are
# additive and idempotent; they create the tables that migration 005 scopes.
psql -w "$DATABASE_ADMIN_URL" -X -1 -v ON_ERROR_STOP=1 \
  -f "$script_dir/../migrations/001_idempotency.sql" \
  -f "$script_dir/../migrations/002_brain_entries_contract.sql"

# Transfer existing schema objects to the least-privilege migration owner.
# The psql variable file is mode 0600 and is removed on every exit path.
psql -w "$DATABASE_ADMIN_URL" -X -1 -v ON_ERROR_STOP=1 \
  -v database_name="$DATABASE_NAME" \
  -f "$secret_file" \
  -f "$script_dir/prepare-tenant-roles.sql"

migration_identity=$(psql -w "$MIGRATION_DATABASE_URL" -X -Atqc "SELECT current_database() || ':' || current_user")
expected_identity="$DATABASE_NAME:brain_migrator"
if [ "$migration_identity" != "$expected_identity" ]; then
  echo "Refusing tenant migration: MIGRATION_DATABASE_URL resolved to '$migration_identity', expected '$expected_identity'." >&2
  exit 1
fi

# Migration 005 and its transaction-local legacy scope are applied together.
psql -w "$MIGRATION_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -v legacy_org_id="$BRAIN_API_ORG_ID" \
  -v legacy_project_id="$BRAIN_API_PROJECT_ID" \
  -f "$script_dir/apply-tenant-isolation.sql"

# Verify the resulting schema and all existing rows against the intended scope.
psql -w "$DATABASE_ADMIN_URL" -X -v ON_ERROR_STOP=1 \
  -v org_id="$BRAIN_API_ORG_ID" \
  -v project_id="$BRAIN_API_PROJECT_ID" \
  -f "$script_dir/../test/verify-tenant-schema.sql"

echo "TENANT_UPGRADE_VERIFIED"
