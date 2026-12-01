# Brain API Runtime

## Configuration

Copy `.env.example` to `.env` and replace both values with unique, high-entropy secrets. Never commit `.env`.

- `BRAIN_DB_PASSWORD` is required by Compose.
- `BRAIN_API_TOKEN` is required by the API at startup. An empty or whitespace-padded value causes startup to fail.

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

The fresh-volume `init.sql` creates the memory table and the idempotency receipt table.

## Existing database upgrade

PostgreSQL's `/docker-entrypoint-initdb.d` scripts run only when the data volume is initialized. For an existing volume, take and verify a database backup, then apply the additive migration before deploying the new API image:

```sh
docker compose exec -T postgres psql -U brain -d brain < migrations/001_idempotency.sql
```

On PowerShell:

```powershell
Get-Content .\migrations\001_idempotency.sql | docker compose exec -T postgres psql -U brain -d brain
```

The migration only creates `memory_idempotency`; it does not rewrite or delete existing memory rows.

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
