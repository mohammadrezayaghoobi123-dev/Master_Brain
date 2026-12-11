# Master Brain Backend Data Contract

**Contract version:** 1.2.0
**Status:** Source-aligned documentation
**Schema baseline:** `infra/init.sql` at `489d086d38f46165084c7b6c5bf918be83f9fa0a`
**Runtime baseline:** `infra/src/index.js` at the same commit

This document describes the PostgreSQL tables used by the BrainEntry API. It is not a claim about a deployed database's current migration state; deployment/schema identity must be verified independently.

## 1. BrainEntry domain

### MemoryType

The allowed `brain_entries.type` values are:

```text
decision | fix | learning | pattern | preference | config | error | context | conversation
```

### BrainEntry

| Field | PostgreSQL representation | API representation | Constraints |
|---|---|---|---|
| `id` | `UUID` | string | Primary key; default `gen_random_uuid()` |
| `type` | `VARCHAR(32)` | MemoryType string | NOT NULL; constrained to the enum above |
| `content` | `TEXT` | string | NOT NULL; maximum 10,000 characters |
| `summary` | `VARCHAR(200)` | string or omitted | Nullable |
| `tags` | `TEXT[]` | string[] | NOT NULL; cardinality 1–10 |
| `source` | `JSONB` | MemorySource object | NOT NULL; object with supported `tool` |
| `metadata` | `JSONB` | object | NOT NULL; defaults to empty object and must be a JSON object |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `timestamp` ISO-8601 string | NOT NULL; defaults to `NOW()`; serialized as UTC ISO-8601 |

The API maps database `created_at` to response field `timestamp`. The database does not store a separate `timestamp` column.

### MemorySource

The source JSON object must contain:
- `tool`: one of `claude-code`, `codex`, `cursor`, `api`, `manual`, `auto-memory`.

Optional string fields:
- `session_id`
- `project`
- `file`
- `user_id`

The API rejects unsupported source keys. The database CHECK constraint enforces object shape and the supported `tool` value; runtime validation enforces the optional field types and rejects unknown keys.

## 2. BrainEntry persistence tables

### brain_entries

Canonical BrainEntry records for the Brain API. This table is separate from the legacy `memory` table.

Relevant constraints:
- `id` primary key.
- `type`, `content`, `tags`, `source`, and `metadata` are NOT NULL.
- `type` constrained to the MemoryType set.
- `content` length at most 10,000.
- `tags` cardinality between 1 and 10.
- `source` must be a JSON object containing an allowed `tool`.
- `metadata` must be a JSON object.

Indexes:
| Index | Definition | Purpose |
|---|---|---|
| `idx_brain_entries_created_at` | `created_at DESC` | Recent-entry ordering |
| `idx_brain_entries_type_created_at` | `type, created_at DESC` | Recent entries filtered by type |
| `idx_brain_entries_tags` | GIN on `tags` | Tag filtering |
| `idx_brain_entries_source_tool` | Expression index on `source->>'tool'` | Source-tool aggregation/filtering |

### brain_entry_idempotency

Durable receiver-side idempotency receipts for `POST /api/brain/entries`.

| Field | Type | Constraints |
|---|---|---|
| `idempotency_key` | `VARCHAR(255)` | Primary key; length 1–255 |
| `request_hash` | `CHAR(64)` | NOT NULL; lowercase hexadecimal SHA-256 |
| `response_body` | `JSONB` | NOT NULL; stores the original BrainEntry response |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL; defaults to `NOW()` |

The schema comment specifies indefinite retention to prevent an old retry from duplicating a write. The API creates/claims the receipt, inserts the BrainEntry, and stores the response body in one database transaction. No receipt cleanup or expiry job is defined by this schema.

## 3. Legacy Memory domain — separate storage

The following legacy tables are not the BrainEntry API's persistence model:

### memory

| Field | Type | Notes |
|---|---|---|
| `id` | `SERIAL` | Primary key |
| `type` | `VARCHAR(50)` | NOT NULL |
| `content` | `TEXT` | NOT NULL |
| `tags` | `TEXT[]` | Defaults to empty array |
| `refs` | `TEXT[]` | Defaults to empty array |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | Defaults to NOW() |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | Defaults to NOW() |

Indexes: GIN on `tags`, btree on `type`, and descending btree on `created_at`.

### memory_idempotency

Legacy idempotency receipts for `/memory/append`; not interchangeable with `brain_entry_idempotency`. Its request-hash and response semantics are defined by the legacy route implementation.

## 4. Consistency rules

1. The BrainEntry API uses only `brain_entries` and `brain_entry_idempotency`.
2. The legacy Memory API uses `memory` and `memory_idempotency`.
3. Do not infer that data in one domain is present in the other.
4. Do not rename or repurpose columns to make the two domains appear equivalent.
5. A successful schema/source test does not prove a deployed database has this schema; deployment migration identity remains a separate evidence requirement.

## 5. Explicitly out of scope

This schema does not define Task, Artifact, Audit, Executor, Ledger, Dashboard, or cross-service correlation records. Those boundaries require separately owned contracts and migration evidence.
