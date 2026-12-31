# Master Brain Backend Data Contract

**Contract version:** 1.3.1
**Change status:** proposed in the isolated Stage 1 tenant-isolation implementation branch; not approved for merge or deployment.
**Status:** Source-aligned documentation
**Schema baseline:** `infra/init.sql` plus migrations `003_operation_terminalization.sql`, `004_operation_receipt_tombstones.sql`, and `005_tenant_isolation.sql` in the isolated Stage 1 candidate.
**Runtime baseline:** isolated Stage 1 implementation candidate; deployment conformance requires exact-SHA verification.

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

| Field | Type | Constraints |
|---|---|---|
| `id` | `UUID` | Primary key; default `gen_random_uuid()` |
| `org_id` | `TEXT` | NOT NULL; trusted organization scope fixed by this deployment |
| `project_id` | `TEXT` | NOT NULL; trusted project scope fixed by this deployment |
| `type` | `VARCHAR(32)` | NOT NULL; constrained to MemoryType |
| `content` | `TEXT` | NOT NULL; maximum 10,000 characters |
| `summary` | `VARCHAR(200)` | Nullable |
| `tags` | `TEXT[]` | NOT NULL; cardinality 1-10 |
| `source` | `JSONB` | NOT NULL; object with supported `tool` |
| `metadata` | `JSONB` | NOT NULL; defaults to `{}`; must be JSON object |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL; defaults to `NOW()` |

Constraints:
- `id` remains the public record primary key; tenant scope is persisted separately.
- `org_id` and `project_id` are required and are not accepted from request bodies or caller headers.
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
| `idx_brain_entries_scope_created_at` | `org_id, project_id, created_at DESC` | Tenant-scoped recent-entry ordering |
| `idx_brain_entries_scope_type_created_at` | `org_id, project_id, type, created_at DESC` | Tenant-scoped type filtering |

### brain_entry_idempotency
Durable receiver-side idempotency receipts for `POST /api/brain/entries`.

| Field | Type | Constraints |
|---|---|---|
| `org_id` | `TEXT` | NOT NULL; trusted organization scope |
| `project_id` | `TEXT` | NOT NULL; trusted project scope |
| `idempotency_key` | `VARCHAR(255)` | Composite primary key with `org_id` and `project_id`; length 1-255 |
| `request_hash` | `CHAR(64)` | NOT NULL; lowercase hexadecimal SHA-256 |
| `response_body` | `JSONB` | NOT NULL; original BrainEntry response until deletion, then minimal tombstone marker |
| `tombstoned_at` | `TIMESTAMP WITH TIME ZONE` | NULL while active; set atomically with deletion |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL; defaults to `NOW()` |

The primary key is `(org_id, project_id, idempotency_key)`. The schema comment specifies indefinite retention. Deletion atomically redacts the response body and preserves the key/request hash tombstone, preventing replay or disclosure of deleted content. No receipt cleanup/expiry job is defined by this schema.

### brain_operation_registry
Durable serialization and terminalization state for caller-supplied BrainEntry idempotency keys.

| Field | Type | Constraints |
|---|---|---|
| `org_id` | `TEXT` | NOT NULL; trusted organization scope |
| `project_id` | `TEXT` | NOT NULL; trusted project scope |
| `operation_id` | `VARCHAR(255)` | Composite primary key with `org_id` and `project_id`; length 1-255; equals the BrainEntry `Idempotency-Key` |
| `state` | `VARCHAR(16)` | NOT NULL; `open` or `terminalized` |
| `fence_id` | `UUID` | Unique; NULL while open; required after terminalization |
| `terminalized_at` | `TIMESTAMP WITH TIME ZONE` | NULL while open; set atomically with the terminalization fence |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL; defaults to `NOW()` |

The primary key is `(org_id, project_id, operation_id)`. A CHECK constraint requires open rows to have no fence and terminalized rows to have both a fence ID and timestamp. The BrainEntry write route and terminalization route lock the same registry row with `SELECT ... FOR UPDATE` inside their database transactions. A committed receipt is returned as positive evidence; otherwise terminalization creates an immutable fence. Later writes using that key are rejected. Registry rows and fences are retained indefinitely.

## 3. Legacy Memory domain — separate storage

### memory
| Field | Type | Notes |
|---|---|---|
| `id` | `SERIAL` | Primary key |
| `org_id` | `TEXT` | NOT NULL; trusted organization scope fixed by this deployment |
| `project_id` | `TEXT` | NOT NULL; trusted project scope fixed by this deployment |
| `type` | `VARCHAR(50)` | NOT NULL |
| `content` | `TEXT` | NOT NULL |
| `tags` | `TEXT[]` | Defaults to empty array |
| `refs` | `TEXT[]` | Defaults to empty array |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | Defaults to NOW() |
| `updated_at` | `TIMESTAMP WITH TIME ZONE` | Defaults to NOW() |

Indexes: GIN on `tags`, btree on `type`, descending btree on `created_at`, and scope-prefixed indexes for organization/project queries.

### memory_idempotency
Legacy idempotency receipts for `/memory/append`; not interchangeable with `brain_entry_idempotency`. Its request-hash and response semantics are defined by the legacy route implementation.

| Field | Type | Notes |
|---|---|---|
| `org_id` | `TEXT` | NOT NULL; trusted organization scope |
| `project_id` | `TEXT` | NOT NULL; trusted project scope |
| `idempotency_key` | `VARCHAR(255)` | Composite primary key with `org_id` and `project_id`; length 1-255 |
| `request_hash` | `CHAR(64)` | NOT NULL; lowercase hexadecimal SHA-256 |
| `response_body` | `JSONB` | NOT NULL; stored replay response |
| `created_at` | `TIMESTAMP WITH TIME ZONE` | NOT NULL; defaults to NOW() |

## 4. Tenant isolation

Stage 1 remains single-tenant per deployment: `BRAIN_API_ORG_ID` and `BRAIN_API_PROJECT_ID` are required startup configuration and are the only trusted scope values. The API does not accept tenant identity from request headers or bodies.

All five persistent tables (`memory`, `memory_idempotency`, `brain_entries`, `brain_entry_idempotency`, and `brain_operation_registry`) carry `org_id` and `project_id`, enforce both values as NOT NULL, and use PostgreSQL Row-Level Security with `FORCE ROW LEVEL SECURITY`. Policies apply both `USING` and `WITH CHECK` predicates against transaction-local `app.tenant_org_id` and `app.tenant_project_id` settings. Runtime queries use one acquired client and one transaction for setting scope and accessing tenant tables.

The runtime role `brain_app` must be non-superuser, non-BYPASSRLS, and must not own tenant tables. `brain_migrator` owns schema objects and performs schema changes. These controls do not protect against PostgreSQL superusers, BYPASSRLS roles, arbitrary SQL execution through an injection flaw, or a fully compromised application process.
## 5. Consistency rules
1. BrainEntry API uses only `brain_entries` and `brain_entry_idempotency`.
2. Legacy Memory API uses `memory` and `memory_idempotency`.
3. Do not infer that data in one domain exists in the other.
4. Do not rename or repurpose columns to make the domains appear equivalent.
5. Source/schema tests do not prove deployed DB state; migration identity is separate evidence.

## 6. Explicitly out of scope
This schema does not define Task, Artifact, Audit, Executor, Ledger, Dashboard, or cross-service correlation records. Those boundaries require separately owned contracts and migration evidence.
