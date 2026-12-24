# Brain API Runtime

## Configuration

Copy `.env.example` to `.env` and replace both values with unique, high-entropy secrets. Never commit `.env`.

- `BRAIN_DB_PASSWORD` is required by Compose.
- `BRAIN_API_TOKEN` is required by the API at startup. An empty or whitespace-padded value causes startup to fail.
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

PostgreSQL's `/docker-entrypoint-initdb.d` scripts run only when the data volume is initialized. For an existing volume, take and verify a database backup, then apply the additive migration before deploying the new API image:

```sh
docker compose exec -T postgres psql -U brain -d brain < migrations/001_idempotency.sql
docker compose exec -T postgres psql -U brain -d brain < migrations/002_brain_entries_contract.sql
```

On PowerShell:

```powershell
Get-Content .\migrations\001_idempotency.sql | docker compose exec -T postgres psql -U brain -d brain
Get-Content .\migrations\002_brain_entries_contract.sql | docker compose exec -T postgres psql -U brain -d brain
```

Migration 001 adds the legacy /memory/append receipt table. Migration 002 adds the canonical Hub contract tables. Both are additive: they do not rewrite or delete existing legacy memory rows. Apply both migrations in order before deploying a version that exposes /api/brain/*.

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
- `POST /api/brain/entries` stores rows in `brain_entries`; the `Idempotency-Key` header is optional, and when supplied its receipt is recorded in `brain_entry_idempotency`.
- Idempotency keys are scoped to their API surface. Reusing the same key once on each API does not replay across surfaces and does not create a cross-surface conflict. Same-key replay and payload-conflict detection apply within each surface independently.
- `/memory/*` reads only the legacy `memory` table. `/api/brain/*` reads only `brain_entries`. A write to one surface is not automatically copied, migrated, or made visible through the other surface.
- A legacy append without an idempotency key remains non-idempotent. A BrainEntry append without the header also creates a row but has no idempotency receipt; an invalid supplied key is rejected. Callers must not automatically retry an ambiguous no-key write.
- The separate tables preserve legacy compatibility; they do not establish unified search, cross-surface deduplication, or automatic data reconciliation. Any future unification requires an explicit migration/reconciliation design, collision policy, rollback plan, and approved contract change.

The disposable PostgreSQL integration test verifies these boundaries by reusing the same key and payload identity across both APIs, replaying within each API, testing per-surface 409 conflicts, and proving that reads and persisted rows remain isolated.

## Graceful shutdown

The Runtime handles SIGTERM and SIGINT by stopping acceptance of new HTTP connections, allowing active requests to drain, and then closing the PostgreSQL pool. The default shutdown deadline is 10 seconds; set SHUTDOWN_TIMEOUT_MS to override it. If the deadline expires, remaining connections are force-closed and the process exits non-zero. Tests cover the HTTP-server drain helper and idempotent shutdown, plus real child-process signal wiring: an active `/health` request drains on SIGTERM and exits 0; a held request that exceeds a short test deadline is force-closed and exits 1. Runtime CI runs these tests against the exact candidate.

Runtime CI also launches a separate Node.js process, sends SIGTERM while a delayed HTTP response is active, and verifies that the response finishes before the PostgreSQL pool closes. This process-signal test runs on Linux CI; the local Windows suite skips it because Windows does not provide equivalent POSIX signal delivery semantics.
## Browser-origin policy

Cross-origin browser access is disabled by default. When browser access is required, set BRAIN_CORS_ORIGIN in the local Compose .env file to a comma-separated allowlist of exact origins (scheme and host, with port when non-default). Do not use a wildcard in a production deployment. The API advertises only GET, POST, and DELETE methods.


## Private Security Engine TBFW sidecar (opt-in)

The default Runtime Compose stack remains unchanged. To add the private TBFW transport boundary, use the additional `docker-compose.tbfw.yml` overlay.

1. Clone the Security Engine repository into a separate local checkout. Pin that checkout to exact commit `71a30440ccb99a359617281d1ed1d10556737132` (the validated immutable pin for the sidecar build inputs; PR #32 later advanced with witness-transaction source, fixture, and test changes outside those pinned package/service build inputs); do not build from a mutable branch. PR #32 is still Draft/unmerged, so this opt-in stack is for controlled integration validation only and is not a production release.
2. Copy `.env.example` to `.env` and set the existing Brain secrets. Set `TBFW_ENGINE_CONTEXT` to the absolute path of that Security Engine checkout and `TBFW_ENGINE_EXPECTED_SHA` to its exact 40-character commit SHA.
3. From this directory, verify the pinned checkout and clean build context before building:

```sh
node scripts/verify-tbfw-engine-context.js
```

The script reads only the two TBFW pin values from `.env`, verifies `git rev-parse HEAD`, requires a clean checkout, and checks that the required runtime source files are present. The Compose image tag and OCI revision label carry the same expected SHA.
4. Create a random service-token file outside both repositories. It must contain at least 32 visible ASCII bytes and no whitespace or trailing newline. Do not print it or commit it. For example:

```sh
python -c "import pathlib,secrets; pathlib.Path('/absolute/path/tbfw-service-token').write_bytes(secrets.token_urlsafe(48).encode('ascii'))"
```

5. Set `TBFW_SERVICE_SECRET_FILE` to the absolute path of that file.
6. From this directory, start the opt-in overlay:

```sh
docker compose --env-file .env -f docker-compose.yml -f docker-compose.tbfw.yml up --build -d
docker compose --env-file .env -f docker-compose.yml -f docker-compose.tbfw.yml ps
```

The overlay adds `tbfw-service` on a dedicated `tbfw_internal` network marked `internal: true`; only `brain-api` and the sidecar join that network. The sidecar is not attached to the default network shared with PostgreSQL, has internal port 8787 only, and has no host-published port. The Node API remains on the default network for PostgreSQL and also joins `tbfw_internal`; it receives the secret file read-only and calls the fixed internal URL `http://tbfw-service:8787`. The dedicated `tbfw_data` volume is mounted only in the Python sidecar; the Node container never mounts or opens the TBFW SQLite store.

### Current readiness limitation

The sidecar image is deliberately liveness-only. Its `/healthz` endpoint reports process liveness, not a verified floor or quorum. The production entry point does not load the deterministic CI monitor and no independently qualified production monitor/signing provider is currently wired in. Consequently, authenticated `POST /v1/read-head` and `POST /v1/advance-head` calls return `503 TBFW_RUNTIME_NOT_READY`.

The Node client accepts only the fixed private Compose destination `http://tbfw-service:8787` during normal execution. Loopback destinations (`127.0.0.1` and `localhost`) are rejected by default and are permitted only when the process is explicitly running with `NODE_ENV=test`; the application does not expose a production environment switch to relax this destination policy.

The Master Brain API proxy endpoints are:

- `POST /api/tbfw/read-head`
- `POST /api/tbfw/advance-head`

Both require the existing `BRAIN_API_TOKEN`. Sidecar network failures, timeouts, malformed responses, and non-2xx responses become `TBFW_SERVICE_UNAVAILABLE` with `mutationCount: null`; the API does not automatically retry an ambiguous write. The original JSON bytes are forwarded so the Security Engine can reject duplicate JSON members. No TBFW result authorizes root rotation.

This overlay proves the private transport boundary and fail-closed behavior only. It does not prove production monitor independence, key custody, host-independent anti-rollback, backup/restore resistance, Registry revocation, or root-rotation readiness. Do not treat it as production trust-floor activation.

### SQLite store ownership and lifecycle boundary

The trusted SQLite implementation is owned by the Security Engine package
`mbreg1-tbfw-store`. The Master Brain files `tbfw/sqlite_store.py` and
`tbfw/sqlite_store.mjs` are CI-only conformance mirrors used to test Python /
JavaScript behavior; they are not runtime authorities and must not be wired into
the API container. The API remains a transport proxy, and the private sidecar is
the only intended future owner of the `tbfw_data` volume.

The package is installed in the candidate sidecar image, but the current
production entry point deliberately creates no adapter and does not open the
SQLite database. The volume mount therefore does not imply an initialized or
active TBFW database. Provider qualification must precede any adapter bootstrap.

The Security Engine Draft candidate advances SQLite storage to schema version 2 via `PRAGMA user_version`. It validates the known v1 layout and migrates it transactionally, recording one `LEGACY_STATE_SNAPSHOT` baseline per existing partition before enabling the append-only, per-partition event chain. The baseline explicitly carries `NO_PRE_V2_EVENT_HISTORY`; it does not fabricate earlier state transitions. Witness finalization does not clear a prior freeze: the trusted adapter must independently re-read and verify the current external checkpoint, after which a separate atomic `unfreeze_after_verified_checkpoint` transition checks the exact witnessed-head and proof digests. SQLite triggers and digest-chain validation provide local integrity controls only, not host-independent anti-rollback or tamper-proof storage. This is a reviewed v1-to-v2 migration, not a general forward-migration framework; future schema changes require separately reviewed migrations.
The event-history table is append-only under ordinary SQL operations and its
per-partition digest chain is revalidated on reads. This is a local database
integrity control, not a tamper-proof ledger: an actor with database-file or DDL
authority can replace the file, remove triggers, rewrite the chain, or restore
an older internally valid snapshot. The adapter can classify a local head that
is behind an authenticated external checkpoint, but provider-backed checkpoint
custody, independent rollback floor, restore authorization, and adversarial
backup/restore qualification remain UNKNOWN. The six external evidence vectors
(ISO-010–012 and ISO-016–018) remain UNKNOWN and must not be inferred from local
tests. The v1-to-v2 migration is specifically tested; it is not a general
forward-migration framework.
