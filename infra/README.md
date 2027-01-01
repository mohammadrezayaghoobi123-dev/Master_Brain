# Brain API Runtime

## Configuration

Copy `.env.example` to `.env` and replace every `replace-with-*` placeholder. Use distinct high-entropy passwords for the PostgreSQL administrator, `brain_app`, and `brain_migrator`, and a separate API token. Set real deployment-specific `BRAIN_API_ORG_ID` and `BRAIN_API_PROJECT_ID` values. Never commit `.env`.

- `BRAIN_DB_PASSWORD` is the PostgreSQL bootstrap administrator password; it is not used by the API runtime.
- `BRAIN_DB_APP_PASSWORD` is the password for the least-privilege `brain_app` runtime role.
- `BRAIN_DB_MIGRATOR_PASSWORD` is the password for the separate `brain_migrator` schema-owner/migration role.
- `BRAIN_API_TOKEN` is required by the API at startup. An empty or whitespace-padded value causes startup to fail.
- `BRAIN_API_ORG_ID` and `BRAIN_API_PROJECT_ID` are both required. They bind this deployment to one configured organization/project identity; startup fails closed if either is absent or invalid.
- `BRAIN_DB_QUERY_TIMEOUT_MS` defaults to 10000 milliseconds and bounds each PostgreSQL statement. Values must be positive integers no greater than 600000; invalid values cause startup to fail.
- `RATE_LIMIT_WINDOW_MS` defaults to 60000 milliseconds (maximum 86400000); `RATE_LIMIT_MAX` defaults to 100 requests per window (maximum 1000000). Both must be positive integers; invalid or out-of-range values cause startup to fail.
- `DB_POOL_MAX` defaults to 10 PostgreSQL connections per API process (maximum 100). It must be a positive integer; invalid or out-of-range values cause startup to fail.

Rate limiting uses Express's `req.ip`. The Runtime does not enable proxy trust automatically. When deploying behind a reverse proxy, establish the exact proxy topology and configure only the trusted proxy hops before relying on per-client-IP limits; do not trust arbitrary forwarded headers.

The `/health` endpoint is unauthenticated and reports database readiness. It returns a generic database error; internal connection details are written only as a safe error code.

## Fresh installation

From this directory:

```sh
cp .env.example .env
# Edit .env and provide unique secrets.
docker compose up --build -d
docker compose ps
docker compose logs --tail=100 brain-api
```

The fresh-volume init.sql creates the legacy memory tables, the canonical brain_entries table, and both idempotency receipt tables.

## Existing database upgrade

PostgreSQL's `/docker-entrypoint-initdb.d` scripts run only when the data volume is initialized. An existing volume therefore needs an explicit, ordered upgrade. Do not deploy the Stage 1 API until this procedure has completed and the verification script reports success.

**Operational preconditions**
- Schedule a maintenance window and stop or quiesce API writes for the duration of the schema/ownership change.
- Take a database backup and verify that it can be restored before proceeding.
- Confirm that `DATABASE_ADMIN_URL` connects to the intended database as a PostgreSQL administrator allowed to create/alter roles and transfer database, schema, table, and sequence ownership.
- Confirm that `MIGRATION_DATABASE_URL` will connect to the same database as `brain_migrator` after role preparation.
- Choose the one deployment identity for the existing rows. The migration refuses to reassign rows whose existing scope conflicts with it.

From this directory, provide these environment variables through your secret manager or protected deployment environment (do not put real passwords in shell history):
- `DATABASE_ADMIN_URL`: administrator connection string for the target database, with no embedded password.
- `MIGRATION_DATABASE_URL`: connection string for `brain_migrator` on the same database, with no embedded password.
- `PGPASSFILE`: path to a PostgreSQL password file containing the matching admin and migrator entries. Create it through the secret manager or protected shell with owner-only permissions (`chmod 600`). Do not put passwords in either connection string.
- `DATABASE_NAME`: exact target database name.
- `BRAIN_DB_APP_PASSWORD` and `BRAIN_DB_MIGRATOR_PASSWORD`: new runtime and migration-role passwords.
- `BRAIN_API_ORG_ID` and `BRAIN_API_PROJECT_ID`: the intended deployment scope.

Run the guarded upgrade entrypoint:

```sh
sh ./scripts/upgrade-existing-database.sh
```

The entrypoint verifies that both connection strings contain no embedded passwords and that PGPASSFILE is a regular, non-symlink file. On POSIX systems it enforces owner-only 0400 or 0600 permissions; on Windows, store the file in a directory whose NTFS ACL excludes other users because POSIX mode bits are not authoritative. It verifies the administrator connection targets `DATABASE_NAME` before making changes, applies the additive prerequisite migrations 001 and 002, transactionally creates/configures the separated roles and transfers ownership of the five tenant tables to `brain_migrator`, verifies that the migration connection resolves to the expected database and role, applies migration 005 in one transaction, and runs the tenant schema/role/RLS verification. The verifier rejects `brain_app` membership in any role with SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB, or REPLICATION privileges; `NOINHERIT` alone is insufficient because a member may still be able to `SET ROLE`. Role passwords must be at least 32 characters and use only URL-safe letters, digits, dot, underscore, tilde, and hyphen. They are written to a temporary mode-0600 psql variable file, never passed as process arguments, and removed on exit. It exits non-zero on a mismatch or failed verification. A successful run prints `TENANT_UPGRADE_VERIFIED`.

The role-preparation transaction changes database/schema/table ownership and is not undone by a later failure in migration 005. Keep the verified backup and maintenance window until the API has been deployed and smoke-tested under the `brain_app` role. Do not use the PostgreSQL bootstrap administrator as the API's `DATABASE_URL`; the API must connect as `brain_app`.

On PowerShell, run the script from WSL or Git Bash with the required environment variables set in that protected shell. Do not manually skip the role preparation or migration identity checks.



## Append idempotency contract

`POST /memory/append` accepts an optional `Idempotency-Key` header containing 1–255 visible ASCII characters.

- First request for a key and payload: `201 Created`.
- Repeated request with the same key and the same normalized payload: `200 OK` with the original stored response body.
- Reuse of a key with a different payload: `409 Conflict`.
- Requests without the header retain legacy non-idempotent behavior and can create duplicates.

The request hash is SHA-256 over the validated `type`, `content`, `tags`, and `refs`. The key reservation, memory insert, and response receipt are committed in one PostgreSQL transaction. Concurrent requests for the same key are serialized by the primary-key constraint.

Receipts are retained indefinitely. This is intentional: deleting a receipt can make an old retry create a duplicate. The receipt table will grow with keyed append traffic; any future retention policy must explicitly weaken and document the deduplication guarantee before it is introduced.

The Hub must keep ambiguous write outcomes quarantined and must not automatically retry writes unless it reuses the exact same idempotency key and payload.

## Verification

```sh
npm ci
npm test
```

The PostgreSQL integration tests run when `RUN_DB_INTEGRATION_TESTS=1` and `DATABASE_URL`, `API_TOKEN`, and a migrated test database are provided. CI provisions a disposable PostgreSQL 16 service and runs these tests against the actual API.


## Canonical Hub API contract

The /api/brain/* routes implement the Hub's BrainEntry contract independently of the legacy /memory/* API:

- GET /api/brain/health — unauthenticated database readiness.
- POST /api/brain/entries — authenticated full BrainEntry persistence. `Idempotency-Key` is an optional API extension, not a required request field. When supplied, the key is bound to the canonical request hash and stored response in one PostgreSQL transaction: the first write returns 201, same-key/same-request replay returns 200, and same-key/different-request reuse returns 409. Without the header, the API accepts the create request (201) but does not create an idempotency receipt, so the caller must not automatically retry an ambiguous write. The current Master Brain MCP Hub sends a deterministic idempotency key for each save.
- GET /api/brain/recent, GET /api/brain/search, and GET /api/brain/stats — authenticated reads.
- DELETE /api/brain/entries/:id — authenticated UUID deletion.

The canonical records use a separate brain_entries table with UUID IDs, source, summary, metadata, tags, and timestamps. The legacy memory table, integer IDs, refs field, and /memory/* routes remain available and are not rewritten.

Search modes: keyword uses substring search; hybrid combines substring, PostgreSQL full-text, and tag matching. semantic returns 501 SEMANTIC_SEARCH_UNAVAILABLE until a semantic retrieval backend is implemented. No semantic capability is implied by the hybrid lexical implementation.

## Idempotency and storage surface boundaries

The legacy Memory API and the canonical Brain API are separate compatibility surfaces, not aliases over one shared record store.

- `POST /memory/append` stores rows in `memory` and uses `memory_idempotency` when an optional key is supplied.
- `POST /api/brain/entries` stores rows in `brain_entries` and requires a key recorded in `brain_entry_idempotency`.
- Idempotency keys are scoped to their API surface. Reusing the same key once on each API does not replay across surfaces and does not create a cross-surface conflict. Same-key replay and payload-conflict detection apply within each surface independently.
- `/memory/*` reads only the legacy `memory` table. `/api/brain/*` reads only `brain_entries`. A write to one surface is not automatically copied, migrated, or made visible through the other surface.
- A legacy append without an idempotency key remains non-idempotent. A BrainEntry append without a valid idempotency key is rejected.
- The separate tables preserve legacy compatibility; they do not establish unified search, cross-surface deduplication, or automatic data reconciliation. Any future unification requires an explicit migration/reconciliation design, collision policy, rollback plan, and approved contract change.

The disposable PostgreSQL integration test verifies these boundaries by reusing the same key and payload identity across both APIs, replaying within each API, testing per-surface 409 conflicts, and proving that reads and persisted rows remain isolated.

## Graceful shutdown

The Runtime handles SIGTERM and SIGINT by stopping acceptance of new HTTP connections, allowing active requests to drain, and then closing the PostgreSQL pool. The default shutdown deadline is 10 seconds; set SHUTDOWN_TIMEOUT_MS to override it. If the deadline expires, remaining connections are force-closed and the process exits non-zero. Tests cover the HTTP-server drain helper and idempotent shutdown, plus real child-process signal wiring: an active `/health` request drains on SIGTERM and exits 0; a held request that exceeds a short test deadline is force-closed and exits 1. Runtime CI runs these tests against the exact candidate.

Runtime CI also launches a separate Node.js process, sends SIGTERM while a delayed HTTP response is active, and verifies that the response finishes before the PostgreSQL pool closes. This process-signal test runs on Linux CI; the local Windows suite skips it because Windows does not provide equivalent POSIX signal delivery semantics.
## Browser-origin policy

Cross-origin browser access is disabled by default. When browser access is required, set BRAIN_CORS_ORIGIN in the local Compose .env file to a comma-separated allowlist of exact origins (scheme and host, with port when non-default). Do not use a wildcard in a production deployment. The API advertises only GET, POST, and DELETE methods.
