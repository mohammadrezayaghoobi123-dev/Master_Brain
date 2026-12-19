# API Contract — Master Brain Backend

**Version:** 1.1.1
**Last verified against:** `infra/src/index.js` at Backend main `489d086d38f46165084c7b6c5bf918be83f9fa0a`
**Contract rule:** Clients may rely only on the routes and behavior documented here. Runtime changes that alter this surface require a reviewed contract update.

## 1. Shared conventions

- Base URL: deployment-configured; no production hostname is asserted by this repository contract.
- Request body format: `application/json`.
- Protected routes: `Authorization: Bearer <BRAIN_API_KEY>`; the Hub's `BRAIN_API_KEY` must match Backend `API_TOKEN`.
- Health routes are unauthenticated.
- Error response shape: `{ "error": "..." }`; internal stack traces and database details are not returned.
- The Runtime applies rate limiting to `/memory/*` and `/api/brain/*` before JSON parsing.
- CORS is disabled by default unless an exact-origin allowlist is configured.

## 2. Canonical BrainEntry API

This is the canonical API used by `Master-Brain-MCP-Hub/src/brain/client.ts`. It persists to `brain_entries`, independently of the legacy Memory API.

### GET /api/brain/health

**Auth:** None

Returns HTTP 200 when PostgreSQL is reachable:

```json
{ "status": "ok", "version": "1.0.0" }
```

Returns HTTP 500 with `{ "status": "error" }` when the database check fails.

### POST /api/brain/entries

**Auth:** Required

Request:

```json
{
  "type": "decision",
  "content": "string (maximum 10000 characters)",
  "summary": "string (optional, maximum 200 characters)",
  "tags": ["one to ten non-empty strings"],
  "source": {
    "tool": "claude-code",
    "session_id": "optional string",
    "project": "optional string",
    "file": "optional string",
    "user_id": "optional string"
  },
  "metadata": {}
}
```

Allowed `type` values: `decision`, `fix`, `learning`, `pattern`, `preference`, `config`, `error`, `context`, `conversation`.

Allowed `source.tool` values: `claude-code`, `codex`, `cursor`, `api`, `manual`, `auto-memory`. Unknown top-level or source fields are rejected. `metadata`, when supplied, must be a JSON object.

**Idempotency-Key is an optional extension, not a required header.** When supplied, it must contain 1–255 printable ASCII characters (code points 33–126). The Backend hashes the canonical request and atomically commits the receipt, BrainEntry and replay response in one PostgreSQL transaction.

| Condition | HTTP | Behavior |
|---|---:|---|
| New request, with or without key | 201 | Returns the created BrainEntry |
| Same key and same canonical request | 200 | Returns the original stored BrainEntry |
| Same key reused with a different request | 409 | Rejects the conflict |
| Malformed supplied key or invalid request | 400 | Rejects the request |
| Missing/invalid Bearer credential | 401 | Rejects the request |

Without the header, the create request is non-idempotent. A caller must not automatically retry an ambiguous write without reusing the exact same key and payload.

Response fields: `id` (UUID string), `type`, `content`, `tags`, `source`, `timestamp` (ISO-8601 string), `metadata` (object), and `summary` when present.

### GET /api/brain/recent

**Auth:** Required

Query parameters:
- `limit`: integer 1–50; default 10.
- `type`: optional canonical BrainEntry type.

Returns an array of BrainEntry records, newest first.

### GET /api/brain/search

**Auth:** Required

Query parameters:
- `q`: required non-empty string, maximum 500 characters.
- `mode`: `keyword` or `hybrid`; default `hybrid`.
- `type`: optional canonical BrainEntry type.
- `tags`: optional comma-separated tags; each tag maximum 255 characters.
- `limit`: integer 1–50; default 10.

Response:

```json
{ "entries": [], "total": 0, "query": "…", "mode": "hybrid" }
```

`keyword` uses substring matching. `hybrid` combines substring, PostgreSQL full-text and tag matching. `semantic` is not implemented and returns HTTP 501 with `SEMANTIC_SEARCH_UNAVAILABLE`; do not advertise semantic retrieval as available.

### GET /api/brain/stats

**Auth:** Required

Returns `totalEntries`, `entriesByType`, `entriesBySource`, `lastUpdated`, and `storageSize`. `lastUpdated` is an ISO-8601 string or `null` when the table is empty.

### DELETE /api/brain/entries/:id

**Auth:** Required

The path ID must be a UUID. Returns HTTP 200 with `{ "ok": true }` when one record is deleted, HTTP 400 for an invalid UUID, HTTP 404 when no record exists, and HTTP 500 on an internal failure.

## 3. Legacy Memory API

These routes are retained for compatibility. They read and write the separate `memory` table and are not aliases for the canonical BrainEntry API.

### POST /memory/append

**Auth:** Required

Request fields: `type` (one of `policy`, `decision`, `learning`, `code`, `error`, `fix`, `note`, `task`), `content` (1–50000 characters), `tags` (array of at most 20 strings, default empty), and `refs` (array of at most 20 strings, default empty).

`Idempotency-Key` is optional and, when supplied, must contain 1–255 printable ASCII characters. With a key, the receipt, row and response are committed atomically; same-key/same-payload replay returns HTTP 200, conflicting reuse returns HTTP 409, and the first write returns HTTP 201. Without a key, the append is non-idempotent and returns HTTP 201.

### GET /memory/recent

**Auth:** Required

Optional `limit` (default 10, clamped to 1–100) and `type` filter. Returns legacy memory rows newest first.

### GET /memory/search

**Auth:** Required

Optional `tag` (maximum 255 characters), `q` (maximum 500 characters), and `limit` (default 20, clamped to 1–100). Returns legacy memory rows matching the supplied filters.

### GET /memory/stats

**Auth:** Required

Returns `total` and `by_type` aggregates for the legacy Memory table.

## 4. Runtime and documentation routes

- `GET /health`: unauthenticated PostgreSQL readiness check; HTTP 200 on success and 500 on database failure.
- `GET /api-docs`: Swagger UI.
- Unknown routes return HTTP 404 with `{ "error": "Not found" }`.

## 5. Storage and compatibility boundaries

- `/api/brain/*` uses `brain_entries` and `brain_entry_idempotency`.
- `/memory/*` uses `memory` and `memory_idempotency`.
- Reads do not cross these stores; writes are not automatically copied or reconciled.
- Idempotency scopes are per API surface. Reusing a key across the two surfaces does not create cross-surface replay or conflict.
- There is no unified search, cross-surface deduplication, or automatic migration between the two domains.

## Changelog

| Version | Change |
|---|---|
| 1.1.1 | Replaced generic endpoint placeholders with the implemented canonical and legacy API surfaces; corrected optional idempotency and empty-stats semantics. |
