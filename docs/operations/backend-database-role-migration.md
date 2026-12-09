# Backend Database Roles and Migration Operations

**Scope:** Backend runtime database role separation and transactional schema migrations.  
**Database version validated in CI:** PostgreSQL 16.  
**Status:** Repository and disposable CI validation only. This guide does not authorize or report a production rollout.

## 1. Runtime architecture

The API must connect only as `brain_runtime`.

| Role | Login | Purpose |
|---|---:|---|
| `brain` | Yes | PostgreSQL bootstrap administrator; available only to the one-shot migrator service |
| `brain_owner` | No | Owns application objects and the private migration schema |
| `brain_migrator` | Yes | Runs migrations and can explicitly `SET ROLE brain_owner`; does not inherit owner privileges |
| `brain_runtime` | Yes | API queries only; no ownership, schema CREATE, migration access, or administrative attributes |

Runtime grants are intentionally narrow:

- `memory`: SELECT, INSERT; owned sequence: USAGE.
- `memory_idempotency`: SELECT, INSERT, UPDATE.
- `brain_entries`: SELECT, INSERT, DELETE.
- `brain_entry_idempotency`: SELECT, INSERT, UPDATE.
- `public` schema ACLs are explicit: `brain_owner` has USAGE, CREATE; `brain_runtime` has USAGE only; `brain_migrator` has no direct privileges outside `SET ROLE brain_owner`; `PUBLIC` has no privileges. `brain_meta` remains private to `brain_owner`.
- Runtime has no UPDATE/TRUNCATE on `brain_entries`, no table ownership, and no membership in owner/migrator roles.
- Bootstrap normalizes the entire membership graph: `brain_owner` has no memberships and only `brain_migrator` may be its member; `brain_migrator` has exactly one INHERIT-false, SET-true, ADMIN-false membership in `brain_owner` and no inbound members; `brain_runtime` has no memberships and no inbound members.
PostgreSQL 16 records the grantor for each role-membership edge. A role with `ADMIN OPTION` can delegate that membership, and revoking the parent edge with `CASCADE` can remove dependent grants. Bootstrap therefore revokes each edge as its recorded grantor and processes outbound memberships in leaf-first dependency order: delegated child grants are revoked before the parent member loses `ADMIN OPTION`. Independent grants to the same member from different grantors remain separate and are each revoked. If the membership graph is cyclic or inconsistent, bootstrap aborts its transaction with `BOOTSTRAP_ROLE_MEMBERSHIP_GRAPH_INVALID`; it does not continue with a partially normalized graph. The disposable PostgreSQL integration test covers a three-level delegation chain plus an independent direct grant. Do not manually reorder or bypass these revocations.

### Database-level privileges

- Bootstrap revokes **all** database ACL privileges from `PUBLIC`, `brain_owner`, `brain_runtime`, and `brain_migrator` on the database to which it is connected.
- It then grants only `CONNECT` directly to `brain_runtime` and `brain_migrator`. `brain_owner` is `NOLOGIN` and receives no independent Database CONNECT; migrations use the Migrator session followed by explicit `SET ROLE brain_owner`.
- No application role receives Database `CREATE` or `TEMPORARY`. `CREATE` on the `public` schema is a separate, narrower privilege granted only to `brain_owner`; that role can create application objects in the schema without being able to create a new schema or publication at the Database level.
- `public` schema privileges are reconciled independently: Bootstrap first revokes all schema privileges from `PUBLIC` and the three application roles, then grants USAGE/CREATE only to `brain_owner` and USAGE only to `brain_runtime`. Migrator receives no direct `public` privilege; migrations gain Owner authority only after `SET ROLE brain_owner`.
- The one-shot `brain` bootstrap administrator is a superuser and retains its superuser capability; it is not an application connection identity. The API receives only the Runtime URL, and the Migrator service receives its own Migrator URL.
- The repository's 21 Backend source, migration, and test files were scanned for temporary-table usage; no `CREATE TEMP/TEMPORARY TABLE` or `pg_temp` use was found. Do not re-grant Database `TEMPORARY`, `CREATE`, or PUBLIC `CONNECT` without a reviewed requirement and positive/negative PostgreSQL privilege tests.

Version 1 is Single Workspace. `source.user_id` is untrusted metadata, not authenticated identity. No tenant isolation or RLS is claimed.

## 2. Secrets

Copy `infra/.env.example` to a private `infra/.env`. Do not commit `infra/.env`.

Generate independent URL-safe database passwords, for example:

```sh
openssl rand -hex 32
```

Set three different values:

- `BRAIN_DB_PASSWORD`: existing PostgreSQL bootstrap administrator password.
- `BRAIN_RUNTIME_DB_PASSWORD`: API Runtime role password.
- `BRAIN_MIGRATOR_DB_PASSWORD`: one-shot Migrator role password.

Also set `BRAIN_API_TOKEN`. The API container must not receive the administrator URL, migrator URL, or any of the three raw database password variables.

The migration runner uses an explicitly supplied `options.connectionString` whenever the property is not `undefined`. An explicit empty string, whitespace-only string, or `null` is rejected with `MIGRATOR_DATABASE_URL_REQUIRED`; it must not silently fall back to `MIGRATOR_DATABASE_URL` from the process environment. The environment variable is used only when the option is omitted or `undefined`. Authentication failures retain PostgreSQL's SQLSTATE (for example, `28P01`) and must not create migration-ledger rows or acquire the migration advisory lock; the disposable CI suite verifies this behavior.

**Existing-volume warning:** changing `POSTGRES_PASSWORD` in Compose or `.env` does not rotate the password of a role in an already-initialized PostgreSQL data directory. For an existing volume, `BRAIN_DB_PASSWORD` must match the administrator role's current database password. If it does not, stop and perform a separately reviewed credential-recovery/rotation procedure; do not assume the environment variable changed the database password.

## 3. Fresh installation

From the repository root:

```sh
cp infra/.env.example infra/.env
# Edit infra/.env and set independent secrets.
docker compose --env-file infra/.env -f infra/docker-compose.yml config --quiet
docker compose --env-file infra/.env -f infra/docker-compose.yml up -d --build
```

Compose ordering is enforced:

1. PostgreSQL becomes healthy.
2. `brain-migrator` runs `bootstrap.js`.
3. `brain-migrator` runs `migrate.js`.
4. The migrator exits successfully.
5. Only then may `brain-api` start.

The one-shot migrator receives administrator and migrator credentials. The API receives only the Runtime connection string and API token.

Verify service state and migration logs:

```sh
docker compose --env-file infra/.env -f infra/docker-compose.yml ps
docker compose --env-file infra/.env -f infra/docker-compose.yml logs --no-color brain-migrator
docker compose --env-file infra/.env -f infra/docker-compose.yml logs --no-color brain-api
```

Verify the migration ledger as the database administrator:

```sh
docker compose --env-file infra/.env -f infra/docker-compose.yml exec -T postgres \
  psql -U brain -d brain -v ON_ERROR_STOP=1 \
  -c "SELECT migration_id, checksum, status, execution_mode FROM brain_meta.schema_migrations ORDER BY migration_id;"
```

Verify the actual API connection identity without printing its connection string:

```sh
docker compose --env-file infra/.env -f infra/docker-compose.yml exec -T brain-api \
  node -e "const {Pool}=require('pg'); const p=new Pool({connectionString:process.env.DATABASE_URL}); p.query('SELECT current_user').then(r=>console.log(r.rows[0].current_user)).finally(()=>p.end());"
```

Expected identity: `brain_runtime`.

## 4. Existing persistent-volume adoption

The migration runner is designed to adopt the current legacy schema without dropping or recreating application tables. The disposable acceptance test covers the pre-runner schema, existing data in all four application tables, table/sequence ownership transfer, no duplicate policy seed, the new migration ledger, and Runtime permissions.

Before any real existing-volume upgrade:

1. Identify the exact PostgreSQL volume and confirm the administrator credential currently works.
2. Stop the API to prevent concurrent application writes.
3. Create a database backup.
4. Verify the archive and rehearse a restore into a separate disposable database.
5. Set the three independent database passwords in the private environment file; preserve the current administrator password for the existing volume.
6. Start PostgreSQL and run the migrator as a foreground, observable operation.
7. Inspect its exit code and logs. Do not start the API if migration failed.
8. Start the API only after successful migration and verify `current_user = brain_runtime`, health, and representative CRUD/idempotency behavior.

Example backup and archive verification:

```sh
docker compose --env-file infra/.env -f infra/docker-compose.yml exec -T postgres \
  pg_dump -U brain -d brain -Fc > ./brain-before-role-migration.dump

pg_restore --list ./brain-before-role-migration.dump
```

A successful `pg_restore --list` is a structural check, not a restore rehearsal. Before a production migration, restore the archive into an isolated PostgreSQL 16 database and validate representative rows and constraints.

For a controlled existing-volume run, with the API stopped and PostgreSQL already healthy:

```sh
docker compose --env-file infra/.env -f infra/docker-compose.yml up --no-deps --force-recreate brain-migrator
```

Run this in the foreground and require exit code zero. Then start the API:

```sh
docker compose --env-file infra/.env -f infra/docker-compose.yml up -d --no-deps --build --force-recreate brain-api
```

Do not manually execute `infra/init.sql`; it is intentionally retired and fails closed. The versioned migration files are the only schema source of truth.

## 5. Migration runner contract and recovery

- Files are ordered by `NNN_name.sql`; IDs and SHA-256 checksums are recorded in `brain_meta.schema_migrations`.
- The runner holds a session advisory lock on a dedicated Migrator connection.
- Lock acquisition uses non-blocking `pg_try_advisory_lock` retries at 100 ms intervals. The default contention deadline is 30 seconds; the programmatic `lockTimeoutMs` option accepts 0–600,000 ms. If the deadline expires, the runner fails closed with `MIGRATION_LOCK_TIMEOUT`, closes its dedicated connection, and applies no migration. This bounds advisory-lock contention only; it is not a network/connect/query timeout. If PostgreSQL grants the session lock but the acquisition acknowledgement is lost, the local acquired flag remains false; closing the dedicated connection still releases the server-side session lock. A regression simulates this acknowledgement-loss boundary and verifies the lock can be acquired by another session afterward.
- It executes as `brain_owner` only after verifying the `brain_migrator` role and its non-inheriting SET-only membership.
- In v1, every migration must execute transactionally. The preflight SQL guard rejects explicit transaction-control statements; `VACUUM`; `DISCARD ALL`; `ALTER SYSTEM`; `CREATE`/`DROP DATABASE`; `CREATE`/`DROP TABLESPACE`; `ALTER DATABASE ... SET TABLESPACE`; concurrent `CREATE`/`DROP INDEX`; `REFRESH MATERIALIZED VIEW CONCURRENTLY`; `REINDEX` with `CONCURRENTLY` enabled; and `REINDEX SCHEMA`, `REINDEX DATABASE`, or `REINDEX SYSTEM`.
- Subscription handling is conditional and fail-closed: `CREATE SUBSCRIPTION` is rejected when it may create a remote replication slot, but `connect = false` or `create_slot = false` is allowed. `ALTER SUBSCRIPTION ... REFRESH PUBLICATION` and `SET`/`ADD`/`DROP PUBLICATION` with the default or explicit `refresh = true` are rejected; an explicit `refresh = false` is allowed. `DROP SUBSCRIPTION` is always rejected because the SQL text cannot establish whether the subscription currently owns a remote replication slot.
- The guard is a conservative lexer, not a complete PostgreSQL grammar or catalog-aware planner. It rejects any raw reference to `pg_advisory_unlock`, `pg_advisory_unlock_shared`, or `pg_advisory_unlock_all` (including references inside comments or string literals), because a PL/pgSQL `EXECUTE` string could otherwise release the runner's session lock. It also rejects `EXECUTE` inside dollar-quoted bodies because those dynamic statements are not statically auditable. This intentionally rejects some harmless text and dynamic-SQL migrations; use static, reviewable SQL instead. It does not prove the behavior of indirect calls into pre-existing functions/procedures. It skips line/nested block comments, quoted strings and identifiers, dollar-quoted bodies without dynamic `EXECUTE`, and recognizes top-level statement boundaries. Catalog-dependent `REINDEX INDEX`/`REINDEX TABLE` on partitioned objects cannot be classified from SQL text alone; PostgreSQL remains the final authority and any such execution error rolls back the migration transaction.
- Migration DDL and the `applied` ledger transition commit atomically.
- A crash before commit leaves a `started` row and the migration can be retried with the same checksum.
- A SQL failure rolls back the DDL and records `failed` plus a sanitized SQLSTATE. A failed migration can be retried unchanged after an external prerequisite is repaired.
- A changed checksum, missing migration file, or order gap fails closed. Never edit an applied migration. A failed/started migration with a changed checksum requires explicit ledger reconciliation under a reviewed recovery procedure; do not bypass the check.
- If COMMIT outcome is ambiguous because the connection drops, rerun the same migration runner. The ledger determines whether it was applied or remains safely retryable.

### Server-side termination and recovery evidence

Two PostgreSQL 16 integration regressions exercise real backend termination through the isolated CI-only test controller:

- **After durable `started`:** the controller terminates the runner while migration SQL is active. PostgreSQL rolls back the migration transaction; the committed ledger row remains `started`; migration DDL is absent; the dedicated session closes and releases its advisory lock; an unchanged retry applies the migration and transitions the ledger to `applied`.
- **While waiting for the advisory lock:** a separate session holds the migration lock. The test pauses the runner only after PostgreSQL has returned `false` from `pg_try_advisory_lock`, then terminates that backend. The test verifies that no migration ledger row was created, the holder still owns the lock, and the lock becomes available after the holder releases it.

The controller role exists only in the ephemeral PostgreSQL CI service and is provisioned with the minimum test permissions needed to inspect backend activity, terminate the test runner, and read the migration ledger. It is not a Runtime, Migrator, or Production credential.

- **During `COMMIT`:** a test-only deferred constraint trigger waits on a second advisory lock held by the isolated controller. The controller waits until `pg_stat_activity` reports the runner's `COMMIT` query blocked on an advisory lock, then terminates that backend. The test verifies `MIGRATION_COMMIT_OUTCOME_UNKNOWN`, durable ledger status `started`, absence of migration DDL, release of the runner's session lock, and successful retry after removing the test trigger.
- The migration runner's dedicated PostgreSQL Client now handles the driver's separate `error` EventEmitter event. The active query Promise remains the authoritative operation-error path, so a connection loss during COMMIT is reported as `MIGRATION_COMMIT_OUTCOME_UNKNOWN` rather than crashing the Node.js process with an unhandled EventEmitter error.
- This server-side COMMIT termination test is distinct from the existing simulated post-commit acknowledgement-loss test; both failure modes have separate coverage.

### Runtime grants for new migration objects

The database-level ACL policy above is separate from object default privileges. Database `CONNECT` is granted only to Runtime and Migrator; Database `CREATE` and `TEMPORARY` are not granted to `PUBLIC` or any application role.

The object default-privilege policy is intentionally **fail-closed**. Bootstrap resets the full PostgreSQL 16 default-ACL surface for objects created by `brain_owner`:

- Global and `public`-schema defaults for `TABLES`, `SEQUENCES`, `FUNCTIONS` (which includes procedures), and `TYPES` (including domains).
- Global defaults for `SCHEMAS`. PostgreSQL does not support an `IN SCHEMA` clause for schema default privileges, so schema ACL normalization is global-only.

The revocations remove default grants to `PUBLIC`, `brain_runtime`, and `brain_migrator`. Per-schema defaults are additive to global defaults; a schema-scoped `REVOKE` cannot cancel a global `GRANT`, so both applicable levels are reset. The migration runner executes each migration after `SET ROLE brain_owner`, so this policy applies to migration-created objects.

**Every migration that adds an application object must explicitly grant only the operations required by the API to `brain_runtime`, in the same migration transaction.** Do not add blanket schema-wide grants or rely on privileges inherited from an older object. Objects not required by Runtime receive no Runtime grant.

For a table, replace the example privileges with the endpoint's proven requirements:

```sql
REVOKE ALL PRIVILEGES ON TABLE public.example_records FROM PUBLIC, brain_runtime, brain_migrator;
GRANT SELECT, INSERT ON TABLE public.example_records TO brain_runtime;
```

If Runtime must call `nextval`/`currval` on a sequence, explicitly grant only the required sequence access. The current policy uses `USAGE`:

```sql
REVOKE ALL PRIVILEGES ON SEQUENCE public.example_records_id_seq FROM PUBLIC, brain_runtime, brain_migrator;
GRANT USAGE ON SEQUENCE public.example_records_id_seq TO brain_runtime;
```

If Runtime must execute a stored function or procedure, explicitly grant `EXECUTE` to Runtime only after reviewing its body and security mode:

```sql
REVOKE ALL PRIVILEGES ON FUNCTION public.example_function(integer) FROM PUBLIC, brain_runtime, brain_migrator;
GRANT EXECUTE ON FUNCTION public.example_function(integer) TO brain_runtime;
```

Do not grant sequence access, function execution, or type usage when Runtime does not need it. If a custom type is used by Runtime, grant only the needed `USAGE` on that type. Keep ownership with `brain_owner`; never grant object ownership, schema `CREATE`, or migration-ledger access to Runtime. Include positive and negative privilege assertions for every new table, sequence, function/procedure, type, and schema in PostgreSQL integration tests. Existing-volume bootstrap reconciliation is a separate adoption path and does not replace explicit grants in future migration files.

## 6. Rollback boundaries

This repository change does not implement automatic down migrations.

- If bootstrap fails, do not start the API; inspect the error code and restore the previous application configuration if required.
- If a migration fails, the current migration transaction is rolled back. Preserve the ledger row and logs for diagnosis; do not delete the row or modify the migration file casually.
- Bootstrap may already have transferred table ownership and adjusted grants before a later migration fails. The previous API, when using the old `brain` superuser connection, remains able to access those objects. Keep the old image/configuration available until Runtime validation passes.
- If committed data must be reverted, use a verified backup and a rehearsed restore/cutover. Do not improvise ownership reversals or claim that a code rollback restores database state.
- Keep the backup until application-level verification and the agreed recovery window are complete.

## 7. Explicit non-claims

- No production database was accessed or migrated by this implementation.
- No production credentials were used.
- No merge, deployment, or live volume mutation was performed.
- No multi-tenant isolation is implemented.
- Semantic/vector search remains unavailable; the existing semantic mode continues to return HTTP 501.


## Initial migrator connection failure

The runner installs a PostgreSQL Client `error` listener before calling `connect()`. The active `connect()` Promise remains the authoritative rejection path. A CI integration regression starts the runner in a child process against an unavailable loopback endpoint, verifies the child exits promptly with the expected `ECONNREFUSED` classification rather than an unhandled EventEmitter crash, and confirms the protected migration ledger is unchanged and the migration advisory lock remains available.


### Advisory-lock timeout clock source

The advisory-lock contention deadline is measured with Node.js `performance.now()`, not wall-clock time. This is intentional: wall-clock corrections (including NTP adjustments or manual clock changes) must not extend or prematurely expire a duration-based lock wait. The configured `lockTimeoutMs` remains a duration in milliseconds; the monotonic clock changes only deadline measurement, not the retry cadence, error code, or lock-release behavior. A PostgreSQL 16 integration regression moves `Date.now()` backward while a competing session holds the advisory lock and requires the runner to reject with `MIGRATION_LOCK_TIMEOUT` within a bounded interval, then verifies that the runner's dedicated connection released its lock resources. This is CI/disposable-database evidence, not a production rollout claim.
