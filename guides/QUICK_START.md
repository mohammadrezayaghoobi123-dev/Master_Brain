# Brain API Quick Start

This repository provides a backend API. It does not currently provide the browser login, dashboard, or profile screens described by the former placeholder guide.

This guide starts the local API and verifies an authenticated memory write using Docker Compose and Windows PowerShell.

## Prerequisites

- Docker Desktop with the Compose plugin enabled
- Git, if you are cloning the repository
- Windows PowerShell (the commands below use PowerShell syntax)

The API is published only on the local loopback interface at `http://127.0.0.1:8080`.

## 1. Configure local secrets

From the repository root:

```powershell
Set-Location .\infra
Copy-Item .env.example .env
notepad .env
```

Replace both example values with unique, high-entropy values:

- `BRAIN_DB_PASSWORD`: password used by the local PostgreSQL container
- `BRAIN_API_TOKEN`: Bearer token required by protected API routes

Save the file. Do not commit `.env`, paste these values into issues, or reuse production credentials for local development.

## 2. Start the API

Run from the `infra` directory:

```powershell
docker compose up --build -d
docker compose ps
```

Wait until PostgreSQL is healthy and the `brain-api` container reports healthy.

Inspect logs when startup fails:

```powershell
docker compose logs --tail=100 postgres
docker compose logs --tail=100 brain-api
```

The API refuses to start when `BRAIN_API_TOKEN` is missing, empty, or padded with surrounding whitespace.

## 3. Verify service health

The health endpoint is intentionally unauthenticated and reports database readiness:

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8080/health"
```

Expected result: `status` is `ok` and `db.status` is `connected`.

If this request fails, check `docker compose ps` and the container logs before changing firewall or database settings.

## 4. Authenticate and read recent memories

Read the API token from the local environment file without printing it:

```powershell
$tokenLine = Get-Content .env | Where-Object { $_ -match '^BRAIN_API_TOKEN=' } | Select-Object -First 1
if (-not $tokenLine) { throw "BRAIN_API_TOKEN is missing from .env" }
$token = $tokenLine.Substring("BRAIN_API_TOKEN=".Length)
if ([string]::IsNullOrWhiteSpace($token) -or $token.StartsWith("replace-with-")) {
    throw "Set a unique BRAIN_API_TOKEN in .env before continuing"
}
$headers = @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Uri "http://127.0.0.1:8080/api/brain/recent" -Headers $headers
```

Protected `/api/brain/*` and legacy `/memory/*` routes require the `Authorization: Bearer <token>` header. Missing or invalid credentials return HTTP 401.

## 5. Save a test memory

Use a stable idempotency key when testing retries. The same key and payload are replay-safe; reusing the key with a different payload returns HTTP 409.

```powershell
$payload = @{
    type = "decision"
    content = "Local Brain API quick-start verification"
    tags = @("quickstart", "local-test")
    source = @{ tool = "manual"; project = "local-quickstart" }
    metadata = @{ purpose = "contract-smoke-test" }
}
$body = $payload | ConvertTo-Json -Depth 5
$headers["Idempotency-Key"] = "quickstart-local-note-001"

Invoke-RestMethod `
    -Method Post `
    -Uri "http://127.0.0.1:8080/api/brain/entries" `
    -Headers $headers `
    -ContentType "application/json" `
    -Body $body
```

Repeat the exact request with the same idempotency key to verify replay behavior. The first accepted write returns HTTP 201; the same key and payload return HTTP 200 with the original response. Do not reuse the example key for unrelated data.

## 6. Stop the local stack

From the `infra` directory:

```powershell
docker compose down
```

This stops and removes the containers but preserves the named PostgreSQL volume.

**Warning:** `docker compose down -v` also deletes the local database volume and its data. Use it only when you intentionally want to destroy the local database.

## Existing database upgrades

For an existing PostgreSQL volume, do not assume that `init.sql` will run again. Follow the backup, verification, and additive migration procedure in [infra/README.md](../infra/README.md) before deploying the updated API image.

## Next engineering steps

- Run the automated checks described in [infra/README.md](../infra/README.md).
- Set BRAIN_CORS_ORIGIN in infra/.env to a comma-separated allowlist of exact browser origins when cross-origin browser access is required. Leave it empty to keep cross-origin access disabled.
- Review the API and data contracts under `CONTRACTS/`.
- Treat deployment readiness as a separate gate; a successful local quick start does not authorize staging or production deployment.
