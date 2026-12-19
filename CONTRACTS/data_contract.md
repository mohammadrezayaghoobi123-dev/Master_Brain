# Data Contract — Master Brain Backend

**Version:** 1.1.1
**Last verified against:** `infra/init.sql` at Backend main `489d086d38f46165084c7b6c5bf918be83f9fa0a`
**Rule:** No silent field, type, constraint, index, or storage-boundary changes. Runtime/schema changes require a reviewed contract update and additive migration where applicable.

## 1. Two separate persistence domains

The Backend currently exposes two distinct data surfaces:

1. Canonical BrainEntry domain: `brain_entries` and `brain_entry_idempotency`.
2. Legacy Memory domain: `memory` and `memory_idempotency`.

They are intentionally separate. There is no implicit cross-copy, shared ID namespace, cross-domain deduplication, unified query, or reconciliation process.

## 2. Canonical BrainEntry domain

### BrainEntry wire type

| Field | Type | Required | Constraint / meaning |
|---|---|---:|---|
| `id` | string | server | UUID primary key |
| `type` | MemoryType | yes | One of the enum values below |
| `content` | string | yes | Maximum 10,000 characters |
| `summary` | string | no | Maximum 200 characters |
| `tags` | string[] | yes | 1–10 items; each item is a non-empty string |
| `source` | MemorySource | yes | JSON object with an allowed `tool` |
| `timestamp` | ISO-8601 string | server | Derived from database `created_at`; never a Date object on the wire |
| `metadata` | object | server/default | JSON object; defaults to `{}` |

### MemoryType

```
decision | fix | learning | pattern | preference | config | error | context | conversation
```

### MemorySource

| Field | Type | Required | Constraint |
|---|---|---:|---|
| `tool` | enum string | yes | `claude-code`, `codex`, `cursor`, `api`, `manual`, `auto-memory` |
| `session_id` | string | no | Optional provenance |
| `project` | string | no | Optional provenance |
| `file` | string | no | Optional provenance |
| `user_id` | string | no | Optional provenance |

Unknown top-level BrainEntry fields and unknown MemorySource fields are rejected by the current runtime validator. `metadata` must be a JSON object. The database additionally enforces the canonical type set, content length, tag cardinality, source object/tool presence, and metadata object type.

### PostgreSQL table: brain_entries

- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `type VARCHAR(32) NOT NULL` with the canonical enum CHECK constraint.
- `content TEXT NOT NULL` with `char_length(content) <= 10000`.
- `summary VARCHAR(200)`.
- `tags TEXT[] NOT NULL` with cardinality between 1 and 10.
- `source JSONB NOT NULL` with object/tool CHECK constraints.
- `metadata JSONB NOT NULL DEFAULT '{}'::jsonb` with object CHECK constraint.
- `created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()`.

Indexes:
- `idx_brain_entries_created_at` on `created_at DESC`.
- `idx_brain_entries_type_created_at` on `(type, created_at DESC)`.
- `idx_brain_entries_tags` GIN on `tags`.
- `idx_brain_entries_source_tool` on expression `(source->>'tool')`.

## 3. Canonical idempotency receipt

Table: `brain_entry_idempotency`.

| Column | Type | Constraint |
|---|---|---|
| `idempotency_key` | VARCHAR(255) | Primary key; length 1–255 |
| `request_hash` | CHAR(64) | Lowercase hexadecimal SHA-256 |
| `response_body` | JSONB | Stored original BrainEntry response |
| `created_at` | TIMESTAMPTZ | Defaults to NOW() |

The Hub sends a deterministic SHA-256 idempotency key. The API contract nevertheless treats the header as optional for compatibility. When a key is supplied, the Backend atomically commits the receipt, BrainEntry row and replay body. Receipts are retained indefinitely; no automatic expiry or cleanup is implemented. Any retention change must explicitly revise the replay guarantee and include a migration/capacity analysis.

## 4. Legacy Memory domain

### Legacy Memory row

| Field | Type | Meaning |
|---|---|---|
| `id` | SERIAL | Integer primary key |
| `type` | VARCHAR(50) | Legacy type |
| `content` | TEXT | Legacy content |
| `tags` | TEXT[] | Defaults to empty array |
| `refs` | TEXT[] | Defaults to empty array |
| `created_at` | TIMESTAMPTZ | Defaults to NOW() |
| `updated_at` | TIMESTAMPTZ | Defaults to NOW() |

Legacy accepted types: `policy`, `decision`, `learning`, `code`, `error`, `fix`, `note`, `task`.

Indexes:
- `idx_memory_tags` GIN on `tags`.
- `idx_memory_type` on `type`.
- `idx_memory_created_at` on `created_at DESC`.

### Legacy idempotency receipt

Table: `memory_idempotency`. It has the same four columns and constraints as the canonical receipt table, but its keys and replay results are scoped only to `POST /memory/append`.

## 5. Local MCP Hub deduplication is not Backend storage

The MCP Hub's optional local SQLite `content_hashes` table is a separate Auto-Memory deduplication mechanism. It is not the PostgreSQL Brain database, is not authoritative for BrainEntry persistence, and must not be treated as a substitute for Backend idempotency receipts.

## 6. Migration and compatibility rules

- Fresh-volume initialization is defined by `infra/init.sql`.
- Existing-volume changes use ordered additive migrations under `infra/migrations/`.
- Migration 001 creates the legacy `memory_idempotency` receipt table.
- Migration 002 creates the canonical `brain_entries` and `brain_entry_idempotency` tables and indexes.
- Do not rewrite or delete legacy Memory rows as part of canonical BrainEntry changes.
- Any future cross-domain consolidation requires a separate design covering identity mapping, duplicate resolution, source-of-truth selection, backfill verification, rollback and compatibility.

## Changelog

| Version | Change |
|---|---|
| 1.1.1 | Replaced generic schema placeholders with the actual canonical and legacy PostgreSQL schemas and clarified storage isolation. |
