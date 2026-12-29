# Master Brain Backend Data Contract

**Contract version:** 1.3.0
**Change status:** proposed in Draft PR #72; not approved for merge or deployment.
**Status:** Source-aligned documentation
**Schema baseline:** `infra/init.sql` plus migration `003_operation_terminalization.sql` in Draft PR #72.
**Runtime baseline:** Draft PR #72 candidate; deployment conformance requires exact-SHA verification.

This document describes PostgreSQL tables used by the BrainEntry API. It does not claim that a deployed database has this migration state; deployment/schema identity must be verified independently.

## 1. BrainEntry domain

### MemoryType
`decision | fix | learning | pattern | preference | config | error | context | conversation`

### BrainEntry
| Field | PostgreSQL representation | API representation | Constraints |
|---|---|---|---|
| `id` | `UUID` | string | Primary key; default `gen_random_uuid()` |
| `type` | `VARCHAR(32)` | MemoryType string | NOT NULL; constrained to enum |
| `content` | `TEXT` | string | NOT NULL; maximum 10,000 characters |
| `summary` | `VARCHAR(200)` | string or omitted | Nullable |
| `tags` | `TEXT[]` | string[] | NOT NULL; cardinality 1–10 |
| `source` | `JSONB` | MemorySource object | NOT NULL; object with supported `tool` |
| `metadata` | `JSONB` | object | NOT NULL; defaults to `{}`; must be JSON object |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | `timestamp` ISO-8601 | NOT NULL; defaults to `NOW()`; serialized as UTC ISO-8601 |

The API maps database `created_at` to response field `timestamp`; there is no separate database `timestamp` column.

### MemorySource
Required `tool`: `claude-code`, `codex`, `cursor`, `api`, `manual`, or `auto-memory`.
Optional string fields: `session_id`, `project`, `file`, `user_id`.
The API rejects unsupported source keys. The database CHECK enforces object shape and allowed `tool`; runtime validation enforces optional field types and rejects unknown keys.

## 2. BrainEntry persistence tables

### brain_entries
Canonical BrainEntry records for the Brain API, separate from legacy `memory`.

Constraints:
- `id` primary key.
- `type`, `content`, `tags`, `source`, and `metadata` are NOT NULL.
- `type` constrained to MemoryType.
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
| `response_body` | `JSONB` | NOT NULL; original BrainEntry response until deletion, then minimal tombstone marker |
| `tombstoned_at` | `TIMESTAMP WITH TIME ZONE` | NULL while active; set atomically with deletion |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL; defaults to `NOW()` |

The schema comment specifies indefinite receipt retention. Deletion atomically redacts the response body and preserves the key/request hash tombstone, preventing replay or disclosure of deleted content. No receipt cleanup/expiry job is defined by this schema.

### brain_operation_registry
Durable serialization and terminalization state for caller-supplied BrainEntry idempotency keys.

| Field | Type | Constraints |
|---|---|---|
| `operation_id` | `VARCHAR(255)` | Primary key; length 1–255; equals the BrainEntry `Idempotency-Key` |
| `state` | `VARCHAR(16)` | NOT NULL; `open` or `terminalized` |
| `fence_id` | `UUID` | Unique; NULL while open; required after terminalization |
| `terminalized_at` | `TIMESTAMP WITH TIME ZONE` | NULL while open; set atomically with the terminalization fence |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL; defaults to `NOW()` |

A CHECK constraint requires open rows to have no fence and terminalized rows to have both a fence ID and timestamp. The BrainEntry write route and terminalization route lock the same registry row with `SELECT ... FOR UPDATE` inside their database transactions. A committed receipt is returned as positive evidence; otherwise terminalization creates an immutable fence. Later writes using that key are rejected. Registry rows and fences are retained indefinitely.

## 3. Legacy Memory domain — separate storage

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
1. BrainEntry API uses only `brain_entries` and `brain_entry_idempotency`.
2. Legacy Memory API uses `memory` and `memory_idempotency`.
3. Do not infer that data in one domain exists in the other.
4. Do not rename or repurpose columns to make the domains appear equivalent.
5. Source/schema tests do not prove deployed DB state; migration identity is separate evidence.

## 5. Explicitly out of scope
This schema does not define Task, Artifact, Audit, Executor, Ledger, Dashboard, or cross-service correlation records. Those boundaries require separately owned contracts and migration evidence.
