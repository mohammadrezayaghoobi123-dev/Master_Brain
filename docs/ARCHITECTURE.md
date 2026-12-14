# ARCHITECTURE

## System overview (implemented source topology)

```
MCP Hub / approved API clients
          |
          | HTTPS/HTTP + Bearer API token
          v
Master_Brain / infra
Node.js + Express Brain API
          |
          | parameterized SQL / pg pool
          v
      PostgreSQL
```

This diagram describes source-level interfaces only. It does not assert that a live staging or production deployment exists. The MCP Hub is a separate repository and client; it is not the Brain database or API runtime.

## Implemented components

### 1. Brain API runtime

- **Source:** `infra/src/index.js`
- **Framework:** Express on Node.js.
- **Package:** `brain-api`, version `1.0.0`.
- **Default port:** 8080 in the container configuration.
- **Authentication:** fail-closed Bearer token from `API_TOKEN`; constant-time token comparison.
- **Rate limiting:** `express-rate-limit` for `/memory` and `/api/brain`.
- **CORS:** disabled by default; exact origin allowlist configured through runtime environment.
- **Logging:** Pino and pino-http; sensitive headers and query/parameter data are redacted.
- **Input handling:** JSON body limit and route-level schema validation.
- **Shutdown:** SIGTERM/SIGINT drain and PostgreSQL pool shutdown with bounded deadline.

### 2. Database and persistence

- **Database:** PostgreSQL.
- **Driver:** `pg` with bounded pool and statement timeout.
- **Query model:** parameterized SQL; no ORM is declared by the runtime package.
- **Canonical store:** `brain_entries` with UUID identifiers, type, content, summary, tags, source, metadata and timestamp.
- **Legacy store:** separate `memory` table and `/memory/*` API surface.
- **Migrations:** additive migrations under `infra/migrations`.
- **Idempotency:** canonical BrainEntry requests accept an optional `Idempotency-Key`; when supplied, request hash, row and response receipt are committed transactionally. Missing key is accepted without receiver-side replay protection. Legacy append behavior is separately defined.

The canonical and legacy APIs are separate storage surfaces. They do not provide cross-surface synchronization, deduplication or automatic reconciliation.

### 3. MCP Hub integration

The separate `Master-Brain-MCP-Hub` repository uses `BRAIN_API_URL` and `BRAIN_API_KEY` to call the Brain API. The protected backend routes expect a Bearer token matching `API_TOKEN`. Auto-Memory is explicit: callers must invoke `brain_observe`; MCP stdio does not passively capture the entire conversation.

The Hub contract and runtime implementation must be tested together on pinned source revisions. A matching route name or version string alone is not end-to-end proof.

### 4. Search capability boundary

- `keyword`: substring-based search.
- `hybrid`: substring, PostgreSQL full-text and tag matching.
- `semantic`: returns `501 SEMANTIC_SEARCH_UNAVAILABLE` until a semantic retrieval backend is implemented.

Do not advertise semantic retrieval as implemented.

## Runtime request flow

1. CORS policy evaluation.
2. Structured request logging with sensitive-value redaction.
3. Rate-limit check on protected API families.
4. JSON parsing and bounded body handling.
5. Bearer authentication on protected routes.
6. Input/schema validation.
7. Parameterized PostgreSQL operation.
8. Transactional idempotency receipt when a valid key is supplied.
9. Response formatting and structured logging.

Exact middleware ordering is defined by `infra/src/index.js`; this list is a conceptual summary, not a substitute for source review.

## Build, test and container workflow

- Runtime source, package lock, migrations and tests live under `infra/`.
- `.github/workflows/runtime-ci.yml` provisions disposable PostgreSQL 16, runs runtime and database integration tests, audits production dependencies, validates Docker Compose, builds a container and smoke-tests its health endpoint.
- A successful CI container smoke test proves only that test image/run; it does not prove a live staging or production deployment.
- Existing-volume migration requires a verified backup and ordered application of the additive migrations, as documented in `infra/README.md`.

## Security and operational limitations

Implemented source controls include fail-closed shared-token auth, rate limiting, configurable default-deny CORS, parameterized SQL, input validation, redacted structured logs and graceful shutdown.

The following are not established by source presence alone:
- Per-user identity, scoped authorization, token expiry or automated token rotation.
- Trusted reverse-proxy topology and client-IP rate-limit correctness in a real deployment.
- Production TLS, DNS, deployment ownership, image provenance and environment configuration.
- Verified backup/restore, live migration rehearsal, monitoring/alerting and rollback.
- Semantic retrieval, vector store or embedding pipeline.

## Decisions and evidence

Architecture decisions are recorded in `docs/DECISIONS.md` and `ops/DECISIONS.md` where applicable. Runtime readiness claims must cite exact source revisions and reproducible test/deployment evidence. Missing or unverifiable evidence is UNKNOWN, not PASS.
