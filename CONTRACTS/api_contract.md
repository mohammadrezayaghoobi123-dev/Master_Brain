# Master Brain Backend API Contract

**Contract version:** 1.2.0
**Status:** Source-aligned documentation
**Implementation baseline:** `infra/src/index.js` at `489d086d38f46165084c7b6c5bf918be83f9fa0a`
**Database baseline:** `infra/init.sql` at the same commit
**Consumer baseline:** Master Brain MCP Hub `src/brain/client.ts` and `src/types/index.ts` at Hub main `07c0a5c392a50fbd1b4adde93be033f406e76243`

This document describes the implemented HTTP interface. It does not claim that an endpoint is deployed or reachable in a particular environment. A deployment must be verified separately.

## 1. Conventions
- Requests and JSON responses use UTF-8 JSON.
- Protected routes require `Authorization: Bearer <API_TOKEN>`.
- The Hub configures `BRAIN_API_KEY`; it must match the Backend `API_TOKEN`.
- Only `GET /api/brain/health` is public within the Brain API.
- Error responses use `{ "error": "..." }`. Error strings are machine-significant only where explicitly listed.
- Unknown request properties are rejected for BrainEntry creation and BrainEntry source objects.
- Paths are relative to the Backend service root.

## 2. Brain API endpoints

### GET /api/brain/health
**Authentication:** none. Checks database connectivity with `SELECT 1`.
- `200`: `{ "status": "ok", "version": "<version>" }`
- `500`: `{ "status": "error" }`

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
- `keyword`: case-insensitive substring search over `content` and `summary`.
- `hybrid`: substring search plus PostgreSQL simple-text full-text matching and tag substring matching.
- `semantic`: unavailable; returns `501` with `{ "error": "SEMANTIC_SEARCH_UNAVAILABLE" }`.
- Other modes return `400`.

Success response:
```json
{ "entries": [], "total": 0, "query": "example", "mode": "hybrid" }
```
- `200`: search result; `400`: invalid query/mode/type/tags/limit; `501`: semantic search unavailable; `500`: internal/database failure.

**Consumer constraint:** the Hub TypeScript union includes `semantic`, but this Backend implementation does not support it. Consumers must treat `501` as explicit unavailability, never as an empty successful result.

### GET /api/brain/stats
**Authentication:** required. Returns:
- `totalEntries`: integer.
- `entriesByType`: object keyed by BrainEntry type.
- `entriesBySource`: object keyed by source tool.
- `lastUpdated`: ISO-8601 string or `null` when empty.
- `storageSize`: PostgreSQL human-readable relation-size string.
- `200`: statistics object; `500`: internal/database failure.

### DELETE /api/brain/entries/:id
**Authentication:** required. `:id` must be a UUID.
- `200`: `{ "ok": true }` when one row is deleted.
- `400`: invalid UUID.
- `404`: no matching entry.
- `500`: internal/database failure.
This endpoint does not document deletion of idempotency receipts.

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
