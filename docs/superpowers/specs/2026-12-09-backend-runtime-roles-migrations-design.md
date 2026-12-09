# Backend Runtime Roles and Migration Lifecycle Design

**Date:** 2026-12-09  
**Status:** Approved for implementation on an isolated branch; not approved for merge or deployment.  
**Repository:** `mohammadrezayaghoobi123-dev/Master_Brain`  
**Starting point:** PR #19 HEAD `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`

## Intent

Remove PostgreSQL superuser privileges from the API connection and establish a deterministic, auditable schema migration path for fresh installations and existing persistent volumes. The change is limited to the Backend runtime database boundary; it does not activate semantic/vector search.

## Goals

- API connects only as `brain_runtime`, a LOGIN role with no superuser, database/role creation, replication, BYPASSRLS, ownership, or migration privileges.
- `brain_owner` is NOLOGIN and owns application objects.
- `brain_migrator` is the only service role permitted to SET ROLE to `brain_owner`; membership is non-inheriting and SET-only.
- Bootstrap is idempotent and can adopt the existing schema, transfer ownership of known application tables and owned sequences, and apply least-privilege grants.
- A single migration runner applies ordered SQL files under a session advisory lock, with SHA-256 checksums and durable started/failed/applied ledger states.
- Version 1 remains Single Workspace: no `tenant_id` or tenant RLS. `source.user_id` remains untrusted source metadata and never establishes authenticated identity.
- Fresh installation and existing-volume adoption are independently tested.

## Non-goals and anti-goals

- No production database connection, live migration, credential rotation, deployment, merge, or modification of PR #19.
- No multi-tenant identity or RLS design without a trusted identity contract.
- No embedding provider, pgvector, worker, outbox, ANN index, or semantic-search activation. `mode=semantic` remains explicitly unavailable.
- No Runtime table ownership, schema CREATE, TRUNCATE, or unrestricted UPDATE privileges.
- No non-transactional migrations in v1; concurrent index creation and other non-transactional DDL are deferred.

## Approaches considered

1. **Keep the shared superuser and rely on API validation:** rejected because application compromise would inherit database-wide administrative authority.
2. **Use a tenant GUC and RLS immediately:** rejected because the current shared Bearer token does not establish a trusted tenant identity; a caller-controlled GUC is not an authentication boundary.
3. **Separate bootstrap, owner, migrator, and runtime roles with a transactional migration runner:** selected. It fixes the proven privilege defect while retaining the current single-workspace API contract and gives fresh/existing databases one auditable migration source of truth.

## Architecture decisions

### Roles

- `brain`: existing PostgreSQL bootstrap administrator created by the official PostgreSQL image. It is used only by the one-shot bootstrap service and never by the API.
- `brain_owner`: NOLOGIN, NOINHERIT, owns application objects and the private `brain_meta` schema. It has no role memberships; its only member is `brain_migrator`.
- `brain_migrator`: LOGIN, NOINHERIT, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS. Its only membership is `brain_owner` with INHERIT FALSE, SET TRUE, ADMIN FALSE; no other roles may be members of Migrator.
- `brain_runtime`: LOGIN, NOINHERIT, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOREPLICATION, NOBYPASSRLS. It has no memberships and no member roles.

### Runtime grants

- `public.memory`: SELECT, INSERT; its owned serial sequence: USAGE.
- `public.memory_idempotency`: SELECT, INSERT, UPDATE.
- `public.brain_entries`: SELECT, INSERT, DELETE.
- `public.brain_entry_idempotency`: SELECT, INSERT, UPDATE.
- Bootstrap revokes all privileges on `public` from `PUBLIC` and the three application roles, then grants USAGE and CREATE to `brain_owner`, USAGE only to `brain_runtime`, and no direct privilege to `brain_migrator`. Migrator can exercise Owner's schema authority only after explicit `SET ROLE`. Runtime receives no access to `brain_meta`.
- No UPDATE on `brain_entries`, TRUNCATE, REFERENCES, TRIGGER, object ownership, or migration-ledger access.

### Bootstrap and migration lifecycle

- Bootstrap connects using the existing administrator credential, creates/normalizes the three application roles, creates `brain_meta`, transfers ownership of existing application tables and their owned sequences, revokes broad inherited privileges on those objects, and grants the exact runtime permissions.
- Bootstrap normalizes inbound and outbound role memberships, preserving only `brain_migrator` → `brain_owner` with INHERIT FALSE, SET TRUE, ADMIN FALSE.
- Bootstrap revokes all Database privileges from `PUBLIC`, `brain_owner`, `brain_runtime`, and `brain_migrator`, then grants only Database `CONNECT` directly to `brain_runtime` and `brain_migrator`. It does not grant Database `CREATE` or `TEMPORARY`; the one-shot `brain` superuser remains bootstrap-only. It separately resets the `public` schema ACL and grants only Owner USAGE/CREATE and Runtime USAGE; Migrator and PUBLIC receive no direct Schema privilege.
- Bootstrap resets global defaults for schemas and global plus `public`-schema defaults for tables, sequences, functions/procedures, and types, revoking default grants from `PUBLIC`, Runtime, and Migrator. Per-schema defaults are additive to global defaults; new migration objects require explicit same-transaction Runtime grants where needed.
- Migration runner connects using `MIGRATOR_DATABASE_URL`, obtains a session advisory lock on its dedicated connection, switches to `brain_owner`, and applies lexicographically ordered `NNN_name.sql` files.
- Ledger lives in `brain_meta.schema_migrations`, outside Runtime's schema access. It records migration ID, SHA-256 checksum, status, start/completion timestamps, sanitized error code, and execution mode.
- Transactional migration DDL and the transition to `applied` commit in the same transaction. A durable `started` record precedes that transaction; a crash before commit leaves a retryable `started` record. A failed transaction is rolled back and then recorded as `failed`. A checksum mismatch fails closed.
- All v1 migrations are transactional. A preflight lexical guard rejects transaction-control statements and PostgreSQL 16 operations that cannot run in a transaction, including database/tablespace create/drop, `ALTER DATABASE ... SET TABLESPACE`, `DISCARD ALL`, `VACUUM`, `ALTER SYSTEM`, concurrent index operations, concurrent materialized-view refresh, and non-transactional `REINDEX` forms.
- Subscription statements are condition-aware: `CREATE SUBSCRIPTION` is accepted only when `connect = false` or `create_slot = false`; publication changes are rejected when their `refresh` option is true/default and accepted when explicitly false. `DROP SUBSCRIPTION` remains fail-closed because remote-slot ownership is external catalog state.
- The guard is a lexical preflight, not a complete parser or catalog-aware analyzer. Partitioned-object `REINDEX INDEX/TABLE` restrictions and procedural/dynamic SQL cannot be fully classified from the migration text; PostgreSQL execution errors still abort and roll back the enclosing migration transaction.
- Migration files become the only schema source of truth. The legacy `init.sql` schema bootstrap is retired; the initial legacy `memory` schema and seed are represented by an idempotent baseline migration.

### Orchestration

- Compose runs a one-shot `brain-migrator` service after PostgreSQL health and before API startup.
- Only that service receives administrator and migrator credentials. The API receives only `DATABASE_URL` for `brain_runtime` and its API token.
- CI uses disposable PostgreSQL 16 and verifies the exact branch commit. Test-only cleanup uses a separate admin connection; application queries use the runtime connection.

## Rollout and rollback boundary

This branch changes repository code and CI only. No live database is touched. Existing-volume adoption requires a verified backup and a rehearsed restore before any future deployment. If the runtime connection fails after rollout, rollback is to restore the previous API image/configuration while retaining the new additive roles and grants; ownership rollback is a separate, explicitly rehearsed database operation and must not be improvised.

## Open constraints

- Existing production/staging volume inventory, backup, and restore are not available in this repository-only task; deployment readiness remains UNKNOWN until independently evidenced.
- Password values must be supplied through environment/secret management and URL-safe encoding; no credentials are committed.
- Semantic search remains NOT IMPLEMENTED and NOT ACTIVATED.
