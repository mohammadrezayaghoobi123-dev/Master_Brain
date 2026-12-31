# Master Brain Backend API Contract

**Contract version:** 1.3.1
**Change status:** proposed in the isolated Stage 1 tenant-isolation implementation branch; not approved for merge or deployment.
**Status:** Source-aligned documentation
**Implementation baseline:** isolated Stage 1 tenant-isolation candidate; deployment conformance requires exact-SHA and live-environment verification.
**Database baseline:** `infra/init.sql` plus migrations `003_operation_terminalization.sql`, `004_operation_receipt_tombstones.sql`, and `005_tenant_isolation.sql` in the isolated Stage 1 candidate.
**Consumer baseline:** Master Brain MCP Hub PR #76 candidate `src/brain/client.ts` and `src/types/index.ts` at `3bfbaff21089b09aa425736c17c3e37ad5b5610d` (Draft/open; not merged or active Main).

This document describes the implemented HTTP interface. It does not claim that an endpoint is deployed or reachable in a particular environment. A deployment must be verified separately.

## 1. Conventions
- Requests and JSON responses use UTF-8 JSON.
- Protected routes require `Authorization: Bearer <API_TOKEN>`.
- The Hub configures `BRAIN_API_KEY`; it must match the Backend `API_TOKEN`.
- Only `GET /api/brain/health` is public within the Brain API.
- Error responses use `{ "error": "..." }`. Error strings are machine-significant only where explicitly listed.
- Unknown request properties are rejected for BrainEntry creation and BrainEntry source objects.
- Paths are relative to the Backend service root.

### Common HTTP behavior
- Every protected Brain route returns `401 { "error": "Unauthorized" }` when the bearer token is missing or invalid.
- All `/api/brain/*` routes are rate limited. Defaults are `RATE_LIMIT_WINDOW_MS=60000` and `RATE_LIMIT_MAX=100`; configured values are validated at startup. Exceeding the limit returns `429` with `{ "error": "Too many requests, please try again later" }`.
- JSON request bodies larger than 1 MB are rejected by the Express JSON parser with HTTP `413`. The parser's default error body is not part of the Brain API response contract.

## 2. Brain API endpoints

### GET /api/brain/health
**Authentication:** none. Checks database connectivity with `SELECT 1`.
- `200`: `{ "status": "ok", "version": "<version>" }`
- The response `version` is the service/package version (`process.env.npm_package_version`, with source fallback `1.0.0`), not this document's API contract version `1.3.1`.
- `500`: `{ "status": "error" }`

### GET /api/brain/identity
**Authentication:** required. Returns the service identity configured for this single-tenant Backend deployment.
- Required environment: `BRAIN_API_ORG_ID` and `BRAIN_API_PROJECT_ID`, each a non-empty scope identifier matching the configured identifier syntax. Startup fails closed when BRAIN_API_ORG_ID or BRAIN_API_PROJECT_ID is missing or invalid; the process does not begin listening.
- `200`: `{ "identityVersion": 1, "orgId": "...", "projectId": "...", "role": "service" }`.
- No per-request `503` identity fallback exists; invalid or missing scope prevents startup.
- One Backend deployment represents one organization/project scope; this endpoint does not claim shared-process multi-tenant isolation.

### POST /api/brain/operations/resolve
**Authentication:** required. Read-only lookup of the committed receipt for an exact `operationId`, equal to the value supplied as `Idempotency-Key`.
- Request: `{ "operationId": "..." }`; value must contain 1–255 printable ASCII characters.
- `200` absent: `{ "found": false }`. Observational only; it MUST NOT prove that an in-flight write cannot still commit.
- `200` present: `{ "found": true, "status": 201, "entry": BrainEntry }`.
- `409`: `IDEMPOTENCY_RESULT_TOMBSTONED` when the original BrainEntry has been deleted; the deleted response body is never returned.
- `400`: invalid request; `401`: unauthorized; `500`: database or malformed receipt failure.
- This endpoint never creates a fence or changes operation state.

### POST /api/brain/operations/terminalize
**Authentication:** required. Atomically fences an operation without a committed receipt, or returns its positive receipt.
- Request: `{ "operationId": "..." }`; validation matches the resolve endpoint.
- This endpoint and `POST /api/brain/entries` serialize on the same `brain_operation_registry` row inside PostgreSQL transactions.
- Positive receipt: `200 { "operationId": "...", "found": true, "status": 201, "entry": BrainEntry }`.
- No receipt: `200 { "operationId": "...", "found": false, "terminalized": true, "fenceId": "UUID", "terminalizedAt": "ISO-8601" }`.
- `409`: `IDEMPOTENCY_RESULT_TOMBSTONED` when the receipt belongs to a deleted BrainEntry; no deleted content is returned.
- Repeated terminalization returns the same fence ID and timestamp.
- Later `POST /api/brain/entries` using a terminalized key returns `409` and creates no BrainEntry.
- `400`: invalid request; `401`: unauthorized; `500`: database or malformed receipt failure.
- A positive receipt wins over terminalization; a terminalization fence wins over any later write. An observational `found:false` never releases local UNKNOWN state.

### POST /api/brain/entries
**Authentication:** required. Creates one BrainEntry in `brain_entries`.

| Field | Type | Required | Constraints |
|---|---|---:|---|
| `type` | string | yes | `decision`, `fix`, `learning`, `pattern`, `preference`, `config`, `error`, `context`, `conversation` |
| `content` | string | yes | Maximum 10,000 characters; empty string is accepted by current runtime validation |
| `summary` | string | no | Maximum 200 characters |
| `tags` | string[] | yes | 1–10 non-empty strings |
| `source` | object | yes | Supported fields below; unknown keys rejected |
| `metadata` | object | no | JSON object; defaults to `{}` |

Source object:
- Required `tool`: `claude-code`, `codex`, `cursor`, `api`, `manual`, or `auto-memory`.
- Optional string fields: `session_id`, `project`, `file`, `user_id`.
- Unknown source keys are rejected.

**Idempotency extension**
- `Idempotency-Key` is optional.
- If supplied, it must contain 1–255 printable ASCII characters (code points 33–126).
- The receiver hashes canonical JSON with SHA-256 and prefix `brain-entry-request-v1\n`.
- A new key creates the entry and stores its response receipt in the same DB transaction.
- Same key + same request replays the stored response with `200`.
- Same key + different request returns `409`.
- A key already terminalized without a receipt returns `409`; no BrainEntry is created.
- Invalid key syntax returns `400`.
- Receipts are stored in `brain_entry_idempotency`; the schema comment specifies indefinite retention.

**Responses**
- `201`: newly created BrainEntry.
- `200`: idempotent replay of the original BrainEntry.
- `400`: invalid body, unsupported property, invalid source, or invalid idempotency key.
- `409`: key reused with a different request.
- `500`: internal/database failure.

Response shape:
```json
{
  "id": "UUID string",
  "type": "decision",
  "content": "Example",
  "summary": "Optional summary",
  "tags": ["example"],
  "source": { "tool": "api" },
  "timestamp": "2026-12-11T00:00:00.000Z",
  "metadata": {}
}
```
The server assigns `id` and `timestamp`. `summary` is omitted when absent in storage; `metadata` is returned as an object.

### GET /api/brain/recent
**Authentication:** required.
- `limit`: integer 1–50; default 10.
- `type`: optional BrainEntry type.
Returns an array ordered by `created_at DESC`.
- `200`: array; `400`: invalid limit/type; `500`: internal/database failure.

### GET /api/brain/search
**Authentication:** required.
- `q`: required non-empty string, maximum 500 characters.
- `mode`: `keyword` or `hybrid`; default `hybrid`.
- `type`: optional BrainEntry type.
- `tags`: optional comma-separated tag filters; each tag maximum 255 characters.
- `limit`: integer 1–50; default 10.

Search semantics:
- Both modes build PostgreSQL `ILIKE` patterns as `%` + `q` + `%`. The query is not escaped: `%` and `_` inside `q` retain PostgreSQL LIKE wildcard semantics and are not treated as literal characters.
- `keyword`: case-insensitive `ILIKE` matching over `content` and `summary` using the pattern described above.
- `hybrid`: the same content/summary matching plus PostgreSQL `simple` full-text matching and case-insensitive substring matching over stored tags. The same `%` and `_` wildcard behavior applies to the tag substring clause.
- `tags`: optional comma-separated exact filter. Values are trimmed, then compared case-sensitively using PostgreSQL array overlap (`tags && ...`); an entry matches if it contains at least one listed tag. Multiple filter tags are OR-combined. This exact filter is distinct from the hybrid `q`-based tag substring clause.
- `semantic`: unavailable; returns `501` with `{ "error": "SEMANTIC_SEARCH_UNAVAILABLE" }`.
- Other modes return `400`.

Success response:
```json
{ "entries": [], "total": 0, "query": "example", "mode": "hybrid" }
```
- `200`: search result; `400`: invalid query/mode/type/tags/limit; `501`: semantic search unavailable; `500`: internal/database failure.

**Consumer constraint:** the Hub TypeScript union includes `semantic`, but this Backend implementation does not support it. Consumers MUST treat `501` as explicit unavailability, never as an empty successful result, and MUST NOT retry or substitute `keyword` or `hybrid` automatically.

### GET /api/brain/stats
**Authentication:** required. Returns:
- `totalEntries`: integer.
- `entriesByType`: object keyed by BrainEntry type.
- `entriesBySource`: object keyed by source tool.
- `lastUpdated`: ISO-8601 string or `null` when empty.
- `storageSize`: string or null; currently always null because a global PostgreSQL relation size is not a tenant-attributable statistic.
- `200`: statistics object; `500`: internal/database failure.

### DELETE /api/brain/entries/:id
**Authentication:** required. `:id` must be a UUID.
- `200`: `{ "ok": true }` when one row is deleted.
- `400`: invalid UUID.
- `404`: no matching entry.
- `500`: internal/database failure.
Deletion and receipt redaction are atomic. The idempotency key and request hash remain reserved, but the original response body is replaced by a minimal tombstone marker. Subsequent receipt resolution, terminalization, or replay returns HTTP `409` with `IDEMPOTENCY_RESULT_TOMBSTONED`; deleted content is not returned.

## 3. Separate legacy Memory API
The legacy `/memory/append` API and `memory` / `memory_idempotency` tables are separate from the BrainEntry API and its `brain_entries` / `brain_entry_idempotency` tables. Do not conflate payloads, identifiers, retention behavior, or storage records.

## 4. Explicitly out of contract
- Semantic/vector search success.
- Dashboard endpoints or runtime behavior.
- Cross-service task, artifact, audit, or execution-status propagation.
- Deployment identity, availability, and production acceptance.
These require separate implementation and evidence.

## 5. Change control
Implementation changes that alter this contract must update corresponding contract tests and the consumer contract in the same reviewed change chain. A green unit test or source snapshot alone does not establish deployment conformance.
