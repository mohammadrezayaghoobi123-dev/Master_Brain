# Backend Runtime Roles and Migration Lifecycle Implementation Plan

> **For agentic workers:** Use the host's available task-by-task implementation workflow. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the API's PostgreSQL superuser connection with a least-privilege runtime role and introduce an auditable transactional migration lifecycle.

**Architecture:** A one-shot administrator bootstrap provisions dedicated owner, migrator, and runtime roles and adopts existing application objects. A separate Node.js migration runner uses a session advisory lock, checksum validation, and an atomic ledger; Compose and CI run it before starting/testing the API.

**Tech Stack:** Node.js 26, PostgreSQL 16, `pg`, Docker Compose, GitHub Actions, Node.js built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-09-backend-runtime-roles-migrations-design.md`

## Global Constraints

- Work only on `fix/backend-runtime-roles-migrations-20261209`, based on PR #19 HEAD `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.
- Keep PR #19 unchanged and Draft/Open/Unmerged.
- No merge, deployment, production connection, or live migration.
- Version 1 is Single Workspace; do not add tenant identity, `tenant_id`, or RLS.
- Runtime must not be SUPERUSER, BYPASSRLS, object owner, migrator, or schema creator.
- Only transactional migrations are supported in v1; a lexical PostgreSQL 16 guard rejects transaction-prohibited forms while preserving explicit transaction-safe subscription/REINDEX options; checksum mismatch fails closed.
- Bootstrap must neutralize global and `public`-schema default ACLs for tables, sequences, functions/procedures, and types created by `brain_owner`, plus global default ACLs for schemas; each future object receives only explicit same-transaction Runtime grants.
- Bootstrap must enforce the exact role graph: only `brain_migrator` may SET ROLE to `brain_owner`; Migrator has no inbound members or extra memberships; Runtime has no inbound or outbound memberships; Owner has no inbound memberships and only Migrator as a member.
- Database ACLs must be fail-closed: revoke all database privileges from PUBLIC and application roles, grant only CONNECT to Runtime and Migrator, and grant neither CREATE nor TEMPORARY to application roles.
- `public` schema ACLs must be fail-closed: grant USAGE/CREATE only to Owner, USAGE only to Runtime, and no direct privilege to Migrator or PUBLIC; Migrator acts as Owner only after SET ROLE.
- The SQL guard is not a full parser or catalog-aware analyzer; partitioned-object REINDEX and procedural/dynamic SQL remain PostgreSQL-runtime validated.
- All credentials are environment-supplied; none are committed.
- Keep `mode=semantic` returning the existing 501 contract.

## Review Focus

- A pre-existing persistent volume has tables and sequences owned by the old bootstrap role; adoption must transfer ownership without data loss.
- A pre-existing global or schema-level default ACL must not leak table, sequence, function/procedure, or type privileges to `PUBLIC`, Runtime, or Migrator when a future object is created; a global schema default ACL must not grant USAGE/CREATE on newly created schemas.
- No unintended inbound or outbound role memberships may grant privilege escalation or role-switch paths.
- Database-level grants must not expose CREATE, TEMPORARY, or broad PUBLIC CONNECT; only the Runtime and Migrator service identities may connect using application-role credentials.
- Schema-level grants must not leave implicit `PUBLIC` or Migrator USAGE on `public`; direct schema rights must match the Owner/Runtime/Migrator matrix.
- A process crash after a migration starts but before commit must leave a safely retryable state.
- A process crash after commit but before the client receives confirmation must not reapply the migration.
- A changed migration file must fail closed rather than silently alter an applied migration.
- Runtime must not gain privileges through PUBLIC grants, role membership, schema ownership, or default privileges.

---

### Task 1: Provision least-privilege database roles

**Files:**
- Create: `infra/src/bootstrap.js`
- Create: `infra/test/database-roles.integration.test.js`
- Modify: `infra/test/runtime.integration.test.js`
- Modify: `.github/workflows/runtime-ci.yml`

**Interfaces:**
- Bootstrap consumes `DATABASE_ADMIN_URL`, `BRAIN_RUNTIME_DB_PASSWORD`, and `BRAIN_MIGRATOR_DB_PASSWORD`; exits non-zero without logging credentials if provisioning fails.
- Runtime uses `DATABASE_URL` as `brain_runtime`.
- Integration cleanup uses `TEST_ADMIN_DATABASE_URL`; application requests and read assertions use the API Runtime pool.

- [x] **Step 1: Add a failing runtime identity test**

Add a PostgreSQL integration test asserting `current_user = 'brain_runtime'`, Runtime role attributes are all least-privilege, Runtime is not a member of owner/migrator, Runtime does not own application tables, and it has exactly the required table/sequence/schema permissions.

- [x] **Step 2: Verify RED on the current workflow**

Run: GitHub Actions workflow `Runtime Build and Contract CI` on this branch after pushing only the test change.  
Expected: the new assertion fails because the current API connection reports `brain`, not `brain_runtime`; no unrelated setup/import failure.

- [x] **Step 3: Implement idempotent bootstrap**

Create/normalize `brain_owner`, `brain_migrator`, and `brain_runtime` using safely quoted password literals; grant `brain_owner` membership to `brain_migrator` with INHERIT FALSE and SET TRUE; create `brain_meta`; revoke Runtime/PUBLIC broad rights on the four known application tables; transfer existing table and owned-sequence ownership; apply the exact Runtime grant matrix. Keep all bootstrap work in one transaction.

- [x] **Step 4: Move CI Runtime traffic to the restricted role**

Set CI `DATABASE_URL` to `brain_runtime`, keep administrator credentials in `DATABASE_ADMIN_URL` and test cleanup only, run bootstrap after the legacy schema setup, and change the integration test's initial TRUNCATE to use the test-only admin pool.

- [x] **Step 5: Verify GREEN**

Run: `Runtime Build and Contract CI` on the exact new commit.  
Expected: role contract, runtime integration, auth, Docker build/smoke, and dependency audit pass with no skipped database integration tests.

- [x] **Step 6: Commit the independently passing role deliverable**

Commit message: `feat(backend): provision least-privilege database roles`.

**Execution evidence (2026-12-09):** RED was observed on commit `1712fe8d656c` in Runtime CI run `48295283649`; the new test failed in the integration-test step because the API connection still authenticated as `brain`. GREEN was observed on commit `215350827962` in Runtime CI run `48296936713`: 48 passed, 0 failed, 0 skipped; bootstrap completed twice; Compose validation, container build, and container health smoke passed. Root CI run `48296936765` also succeeded. Intermediate bootstrap corrections were recorded in commits `87b77d0`, `87b81a9`, and `c90b838`.

### Task 2: Add the transactional migration runner

**Files:**
- Create: `infra/src/migrate.js`
- Create: `infra/test/migrations.integration.test.js`
- Create: `infra/migrations/000_legacy_memory_baseline.sql`
- Modify: `infra/migrations/001_idempotency.sql`
- Modify: `infra/migrations/002_brain_entries_contract.sql`
- Modify: `infra/package.json`

**Interfaces:**
- Export `runMigrations({ connectionString, migrationsDir })`; production defaults to `MIGRATOR_DATABASE_URL` and `infra/migrations`.
- Runner connects as `brain_migrator`, acquires a session advisory lock, executes `SET ROLE brain_owner`, and stores ledger state in `brain_meta.schema_migrations`.
- Migration filename contract: `NNN_[a-z0-9_]+.sql`; execution mode is `transactional`.

- [x] **Step 1: Add failing tests** for ordered application, idempotent second run, checksum mismatch rejection, transactional rollback, and retry of a matching `started` ledger row.
- [x] **Step 2: Verify RED** with `npm test --prefix infra -- --test-name-pattern=migration`; expected failure is the missing runner export/behavior, not a syntax or dependency error.
- [x] **Step 3: Implement runner** with SHA-256 checksums, session advisory lock, committed `started` state, atomic DDL + `applied` update, rollback + sanitized `failed` state, retry of matching `started/failed`, and fail-closed checksum mismatch. Reject unsupported non-transactional statements.
- [x] **Step 4: Add baseline migration** for legacy `memory`, its indexes, idempotent seed, and exact Runtime grants. Add exact Runtime grants to migrations 001 and 002.
- [x] **Step 5: Verify GREEN** with focused migration tests and full `npm test --prefix infra`; expected: all tests pass, PostgreSQL integration tests run with zero skips.
- [x] **Step 6: Commit** as `feat(backend): add transactional migration runner`.

**Execution evidence (2026-12-09):** RED was observed on commit `7def5e9465e7` in Runtime CI run `48297490610`: 48 passed, 1 failed, 0 skipped; the expected missing-ledger error was PostgreSQL `42P01`. The runner and baseline migrations were implemented, then corrected after CI exposed an unsafe `pg_catalog`-first search path for unqualified CREATE statements. Migration DDL is now explicitly schema-qualified. A second hostile test pass exposed a false positive where the transaction-control validator treated a PL/pgSQL `DO ... BEGIN` block as a top-level transaction command; the validator was narrowed to require a transaction-control semicolon, and a race guard was added for an already-applied row. Final GREEN: commit `a2ba8c963080` in Runtime CI run `48299159792`: **56 passed / 0 failed / 0 skipped**; 3 migrations applied; checksum mismatch, non-transactional rejection, failure rollback, started-state recovery, failed-state retry, runtime-role rejection, and repeated-run idempotency tests passed. Root CI run `48299160257` also succeeded. Docker Compose validation, production image build, and container health smoke passed.

### Task 3: Wire Compose and CI to bootstrap and migrate before API startup

**Files:**
- Modify: `infra/docker-compose.yml`
- Modify: `infra/.env.example`
- Modify: `.github/workflows/runtime-ci.yml`
- Modify: `infra/init.sql`

- [x] **Step 1: Add failing Compose contract assertions** proving API receives only Runtime DB credentials and depends on a successful one-shot migrator.
- [x] **Step 2: Verify RED** with the existing Compose validation step; expected failure is missing migrator service / admin credential isolation.
- [x] **Step 3: Implement orchestration**: add `brain-migrator` one-shot service; run bootstrap then migrations; make API depend on successful completion; remove the schema init mount; keep admin and migrator credentials out of API environment; add URL-safe password placeholders to `.env.example`.
- [x] **Step 4: Switch CI initialization** from direct `psql -f init.sql` and manual migration execution to bootstrap + migration runner. Keep PostgreSQL admin URL only in setup and test cleanup. Add a legacy-volume fixture path to validate adoption.
- [x] **Step 5: Retire duplicate schema DDL** from `init.sql` with an explicit fail-closed message directing operators to the migration runner.
- [x] **Step 6: Verify GREEN** with Compose JSON assertions, Runtime Build and Contract CI, and all repository CI checks on the exact branch commit.
- [x] **Step 7: Commit** as `feat(backend): gate API startup on database migrations`.

**Execution evidence (2026-12-09):** RED was observed on commit `2da37895832e` in Runtime CI run `48299730302`: 56 passed, 2 failed, 0 skipped; the expected contract failures were missing runtime/migrator credentials in `.env.example` and the absent `brain-migrator` Compose service. GREEN: commit `476bf53ae28d89e915820eb29c184613b1915524`, Runtime CI run `48300153726`: **58 passed / 0 failed / 0 skipped**; 3 migrations applied, bootstrap completed twice, Compose validation passed, production image built, and container health smoke passed. Root CI run `48300153708` also succeeded.

### Task 4: Document operational adoption and hostile-review evidence

**Files:**
- Create: `infra/test/fixtures/legacy-existing-volume.sql`
- Create: `docs/operations/backend-database-role-migration.md`
- Modify: `docs/architecture/2026-12-05-atomic-integration-hostile-audit.md` only if the existing path is present at the implementation base; otherwise add a dated Backend evidence note.

- [x] **Step 1: Add existing-volume acceptance test** that creates a disposable database with the pre-runner schema, runs bootstrap/migrations, and verifies rows, ownership, and Runtime permissions remain valid.
- [x] **Step 2: Verify the existing adoption behavior** against a disposable database initialized from the pre-runner schema; the test passed without changing application data.
- [x] **Step 3: Implement fixture and operations guide** covering backup/restore preconditions, existing-volume bootstrap, role/password inputs, migration state recovery, rollback boundaries, and explicit prohibition on running against production from this branch.
- [x] **Step 4: Verify GREEN** with fresh-install and existing-volume CI paths, full Runtime suite, Compose validation, and repository CI.
- [x] **Step 5: Perform hostile review** of privileges, PUBLIC grants, role membership, checksum drift, lock release, transaction boundaries, startup ordering, credential exposure, and rollback.
- [x] **Step 6: Commit** as `docs(backend): document database migration operations`.

**Execution evidence (2026-12-09):** The legacy-volume fixture was built from the exact pre-runner `infra/init.sql` at PR #19 HEAD and seeded with marker rows in `memory`, `memory_idempotency`, `brain_entries`, and `brain_entry_idempotency`. Runtime CI run `48301033960` on commit `8ed0f518cf14a81a0f6d96a2e3b8534b1c72f5fa` passed **59/59 tests, 0 failed, 0 skipped**. The disposable existing-volume test created a separate database, ran role bootstrap and all three migrations, verified legacy row preservation, verified the seed was not duplicated, verified table and sequence ownership by `brain_owner`, verified the Runtime grant matrix and private ledger, and dropped the disposable database. Root CI run `48301033975` also succeeded. The operations runbook was added; no live database was touched.

## Follow-up hardening: inherited default ACLs

- Added a disposable PostgreSQL regression that injects global default grants on tables and sequences for `PUBLIC`, `brain_runtime`, and `brain_migrator`, reruns bootstrap, then creates a `BIGSERIAL` table as `brain_owner`. The initial probe on commit `6711f9eac1d9f3cb4abc87dd3c4ebce53910a115` exposed all six expected privilege leaks: Runtime table SELECT, Migrator table INSERT, and sequence USAGE for both roles plus both PUBLIC ACLs. Runtime CI `48330816498`: **104 passed / 1 failed / 0 skipped**.
- Commit `48f681b310765298c43e4c22641ccc7d4a675056` added global revocation for table and sequence default privileges while retaining the per-schema revocations. Runtime CI `48331268817`: **105 passed / 0 failed / 0 skipped**; Root CI `48331268975` passed; dependency audit reported zero vulnerabilities, all three migrations applied, production image build and container health smoke passed.
- Added a second disposable regression seeding global and `public`-schema `EXECUTE` defaults for functions, then creating a function under `brain_owner`. Runtime CI `48331650151` on test commit `213c7952860d908a513ed97714f31db2e904f4c8` recorded **105 passed / 1 failed / 0 skipped**; Runtime and Migrator could execute the function and PUBLIC retained EXECUTE.
- Commit `1a7abcf53d90485104ff2effe1b866a8f4f84255` added global and `public`-schema revocations for `FUNCTIONS` (including procedures). Runtime CI `48331956176`: **106 passed / 0 failed / 0 skipped**; Root CI `48331956487` passed; zero dependency vulnerabilities, three migrations applied, production image build and container health smoke passed. Production Gate was skipped; this is not production approval.
- An initial test-only commit `ed1ffd1ef1a3a55d1844c28e3bc2d31fcf7a3af8` had a JavaScript SQL-string quoting error (Runtime CI `48330706717`); the test quoting was corrected in `6711f9e...` before the intended PostgreSQL privilege regression was accepted as RED. This did not change production code.
- Bootstrap now revokes risky default privileges at both global and schema levels for tables, sequences, and functions/procedures. Future migration objects must explicitly grant Runtime access in the same transaction, with tests for both positive and negative privileges.
## Completion contract

- Every new behavior has a test observed failing first for the intended reason and then passing.
- Full Runtime CI runs PostgreSQL integration tests with zero skips.
- Runtime effective privileges match the matrix in the design doc.
- Global and `public`-schema default ACLs for tables, sequences, functions/procedures, and types, plus global schema default ACLs, fail closed; new Runtime access is explicitly granted and integration-tested.
- Role membership graph exactly matches the Owner/Migrator/Runtime contract and has PostgreSQL integration coverage.
- Database ACLs grant CONNECT only to Runtime and Migrator; CREATE and TEMPORARY are revoked from PUBLIC and all application roles.
- `public` schema grants match the intended matrix: Owner USAGE/CREATE, Runtime USAGE, no Migrator or PUBLIC privileges outside SET ROLE.
- Fresh install and legacy-volume adoption both pass.
- PR #19 remains unchanged and Draft/Open/Unmerged.
- No merge, deployment, or live database operation occurs.

## Follow-up hardening: grantor-aware role membership graph

- [x] Add regression coverage for delegated `ADMIN OPTION` memberships and independent grantors for one downstream member.
- [x] Observe the initial implementation fail on PostgreSQL 16: Runtime CI `48354050903` on `b40ab5d8a408dab408d5b0e61094e96df27e7bce`, **120 passed / 1 failed / 0 skipped**, with `permission denied to revoke role "brain_runtime"` after the parent membership had been revoked.
- [x] Revoke delegated membership edges in leaf-first topological order, as each recorded grantor, using `CASCADE`; reject an inconsistent/cyclic graph transactionally.
- [x] Verify GREEN on exact implementation SHA `1707756139d8646d49c4c2b35cec2aa57f26a6d5`: Runtime CI `48355381988`, **121 passed / 0 failed / 0 skipped**; 3 migrations applied; zero dependency vulnerabilities; Compose validation, container build, and health smoke passed; applicable Root CI checks passed.
- [x] Extend the regression to a three-level delegated chain plus an independent direct grant; exact test commit `1528b615beb6e7f635da5f3ab193688744f20753` passed its PostgreSQL integration step and all applicable Root CI checks. Final check-run evidence is recorded on that SHA.
- [x] Refresh documentation evidence after final exact-head run completion and re-check PR #19 remains unchanged. Documentation-head verification on `f2c3c55e44cca5c8f35f44221c2b2de1d883549e`, Runtime CI `48356305605`: **121 passed / 0 failed / 0 skipped**; dependency audit, Compose validation, container build, health smoke, and applicable Root CI checks passed. PR #19 remained OPEN / DRAFT / UNMERGED with its original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.

## Follow-up hardening: bounded migration advisory-lock contention

- [x] Add a PostgreSQL integration regression that holds the session lock from an independent connection and requires a short configured deadline to fail with `MIGRATION_LOCK_TIMEOUT`.
- [x] Observe the intended RED on test-only commit `c808e3cd5c1cc320c5d0c5d1e24addde16df4085`: Runtime CI run `48358159808`, **121 passed / 1 failed / 0 skipped**; the new assertion timed out because the runner waited indefinitely for `pg_advisory_lock`.
- [x] Replace the blocking lock request with bounded `pg_try_advisory_lock` retries, defaulting to 30 seconds and allowing `lockTimeoutMs` from 0 through 600,000 ms. The lock is marked acquired only after PostgreSQL returns true; timeout exits through the existing dedicated-session cleanup path without applying a migration.
- [x] Update the concurrency regression to observe non-blocking retry attempts rather than waiting for a PostgreSQL advisory-lock wait event.
- [x] Verify exact implementation/test head `ecd95b3b71bc0246c1600aa636d1e73d0efde7a9`: Runtime CI run `48358903781` passed **122 / 122 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48358903465` passed its applicable checks; Production Gate was skipped.
- [x] Refresh documentation evidence after the exact documentation-head CI run and reconfirm PR #19 remains unchanged. Documentation-head Runtime CI run `48359424149`: **122 passed / 0 failed / 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48359424120`: CI Gate and all applicable checks passed; Production Gate was skipped. PR #19 remains OPEN / DRAFT / UNMERGED with original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.


## Follow-up hardening: prevent migration SQL from releasing the runner lock

- [x] Add a regression for a PL/pgSQL dollar-quoted body that invokes `pg_advisory_unlock_all()` through dynamic `EXECUTE`.
- [x] Observe RED on test-only commit `4b808490399b6126fb17e2b722c0f2d1f0c95aa8`: Runtime CI run `48361492643`, **121 passed / 2 failed / 0 skipped** (the nested assertion and its parent suite both report the same uncovered dynamic-unlock case).
- [x] Extend the lexical preflight to reject raw references to all three advisory-unlock functions even inside comments/string literals, and reject `EXECUTE` inside dollar-quoted bodies. This prevents a migration's procedural dynamic SQL from releasing the same session lock held by the runner. The policy is deliberately conservative; it does not claim to analyze indirect calls into pre-existing stored routines.
- [x] Verify corrected implementation on exact SHA `f69eefb659995459a84d21aa92093c16cb43e83c`: Runtime CI run `48361810517` passed **123 / 123 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed; applicable Root CI checks and CI Gate passed.
- [x] Add an explicit regression that rejects otherwise harmless dynamic `EXECUTE` inside a dollar-quoted body, so the static-audit boundary is enforced independently of the unlock-name check.
- [x] Revalidate the documentation head on exact SHA after the run completes and reconfirm PR #19 remains unchanged. Documentation-head Runtime CI run `48362886858`: **124 passed / 0 failed / 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48362886864`: CI Gate and all applicable checks passed; Production Gate was skipped. PR #19 remains OPEN / DRAFT / UNMERGED with original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.


## Follow-up hardening: ambiguous advisory-lock acquisition acknowledgement

- [x] Add a deterministic PostgreSQL integration regression that lets `pg_try_advisory_lock` succeed on the server, then simulates loss of the acknowledgement before the runner sets its local `lockAcquired` flag.
- [x] Verify that the dedicated connection is closed, PostgreSQL releases the session lock, an observer can acquire and release the same lock, and a clean retry applies the migration.
- [x] Verify on exact test SHA `e65764fa2a371d46ab7106eb543248f52136a145`: Runtime CI run `48366882746` passed **125 / 125 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed; applicable Root CI checks and CI Gate passed.
- [x] Historical hostile-test limitation: the first direct-termination attempt was discarded because the test-admin identity lacked the protected-ledger read permission and the COMMIT-phase observer did not reliably reach its target. That attempt left no code changes and is not evidence. The later isolated CI controller harness now provides verified server-side termination coverage after durable `started` and while waiting for the advisory lock; actual server-side termination during COMMIT remains open.
- [x] Revalidate the updated documentation head and reconfirm PR #19 remains unchanged. Documentation-head Runtime CI run `48367651368`: **125 passed / 0 failed / 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48367651545`: CI Gate and all applicable checks passed; Production Gate was skipped. PR #19 remains OPEN / DRAFT / UNMERGED with original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.

## Follow-up hardening: deterministic server-side termination coverage

- [x] Restore the two PostgreSQL backend-termination regressions that were accidentally removed while provisioning the CI controller. The first run after restoration exposed a malformed child-process newline escape and timed out; this was treated as a test-harness defect, not as passing evidence.
- [x] Make the lock-wait regression deterministic: after a real `pg_try_advisory_lock` result of `false`, the test-only child pauses on the same backend so the controller can terminate it. Verify the holder still owns the lock, no migration ledger row was created, and the lock is available after the holder releases it.
- [x] Verify both server-side termination tests on exact SHA `505f4fcaea2873e9826a446f941037212c7f53e0`. Runtime CI run `48383741033`: **127 passed / 0 failed / 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed.
- [x] Verify exact-head Root CI run `48383741000`: CI Gate and all applicable checks passed; Production Gate skipped.
- [x] Hostile review: the post-`started` case asserts durable `started`, absence of migration DDL, lock release, and successful retry. The lock-wait case asserts no ledger row, holder lock retention, and availability only after holder release. The lock-wait test's deliberate pause is confined to the child test harness and is reached only after PostgreSQL reports a failed nonblocking lock attempt.
- [x] Actual server-side termination during COMMIT is now verified by a deferred-trigger advisory-lock wait, backend termination, durable `started` assertion, DDL rollback assertion, runner-lock release assertion, and successful retry. Keep it distinct from simulated post-commit acknowledgement loss.
- [x] Confirm PR #19 remains OPEN / DRAFT / UNMERGED at its original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.

## Follow-up hardening: server-side termination during COMMIT

- [x] Add a real PostgreSQL COMMIT-phase termination regression using a deferred constraint trigger blocked on a separate advisory lock held by the isolated CI controller. The test waits for the runner's active `COMMIT` query and advisory wait event before terminating its backend.
- [x] Observe RED on test-only commit `bc6b102de0fa989fe52c8c4b18694d8441e03d33`: **127 passed / 1 failed / 0 skipped**. The failure exposed an actual production defect: node-postgres emitted a secondary unhandled Client `error` event during backend termination, causing Node.js to exit before `MIGRATION_COMMIT_OUTCOME_UNKNOWN` could be surfaced.
- [x] Implement the minimal runner fix in `f9f30f5bf0afa454f453a6a91d26365cc2ef90dd`: attach a Client error listener while retaining the active query Promise as the operation error channel. Confirm the child process now receives the expected `MIGRATION_COMMIT_OUTCOME_UNKNOWN` exit mapping; correct the test assertion in `ab50ec05827801725f5c2a1923524214ebcc6b70`.
- [x] Verify exact HEAD `ab50ec05827801725f5c2a1923524214ebcc6b70`. Runtime CI run `48386568340`: **128 passed / 0 failed / 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed.
- [x] Verify exact-head Root CI run `48386567914`: CI Gate and all applicable checks passed; Production Gate skipped.
- [x] Hostile review: COMMIT is observed blocked on the deferred advisory trigger before termination; the test asserts the durable `started` row, absent migration DDL, no deferred side effect, release of the runner's separate advisory lock, and successful unchanged retry. The acknowledgement-loss-after-commit test remains independent and is not substituted for this scenario.
- [x] Confirm PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.

- [x] Revalidate this documentation head on exact SHA `d3af8ff26b0321f783d77ba1481a2d2b467f61d3`: Runtime CI run `48387179549` passed **128 / 128 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48387179642`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remains OPEN / DRAFT / UNMERGED with original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.

## Follow-up hardening: explicit connection-string precedence

- [x] Add a behavioral regression for explicitly supplied empty and null connection strings while a valid environment fallback exists.
- [x] Observe RED on `a37b197417b831ec17dd5f85fa19bfbd304769bf`: **129 passed / 1 failed / 0 skipped**; the explicit empty value incorrectly fell back to the valid environment URL, so the test reported `Missing expected rejection`.
- [x] Implement the minimal fix in `7b16bed7d3ae6a2e631ed17644e9f5094492050d`: fallback to `MIGRATOR_DATABASE_URL` only when `options.connectionString === undefined`; explicit empty and null values are rejected by `requiredConnectionString`.
- [x] Verify exact HEAD `7b16bed7d3ae6a2e631ed17644e9f5094492050d`: Runtime CI run `48390725407` passed **130 / 130 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed.
- [x] Verify exact-head Root CI run `48390725256`: CI Gate and all applicable checks passed; Production Gate skipped.
- [x] Hostile review: omitted and `undefined` options retain environment fallback; `''` and `null` no longer select another credential source; invalid credentials are separately tested to return SQLSTATE `28P01` without ledger mutation or a retained advisory lock.
- [x] Confirm PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.

## Follow-up hardening: whitespace-only connection strings

- [x] Add a behavioral regression requiring a whitespace-only connection string to fail before DNS/TCP connection attempts.
- [x] Observe RED on `8642bc712611dddc0a81668032c3e9dc44dac96f`: **130 passed / 1 failed / 0 skipped**; the invalid value reached DNS resolution and produced `EAI_AGAIN` instead of `MIGRATOR_DATABASE_URL_REQUIRED`.
- [x] Implement the minimal validation fix in `fd94bb6386886ceebd3dcbd763931f3390eafb95`: reject values when `value.trim().length === 0`; preserve nonblank URL bytes exactly.
- [x] Verify exact HEAD `fd94bb6386886ceebd3dcbd763931f3390eafb95`: Runtime CI run `48392096737` passed **131 / 131 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed.
- [x] Verify exact-head Root CI run `48392096413`: CI Gate and all applicable checks passed; Production Gate skipped.
- [x] Hostile review: omitted/undefined still uses the environment fallback; explicit empty, null, and whitespace-only values fail closed; nonblank URLs are passed unchanged; invalid credentials are separately verified to return `28P01` without ledger mutation or a retained lock.
- [x] Confirm PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.

- [x] Revalidate this documentation head on exact SHA `e675b58a9a80c16d57e596650c043e6006a21898`: Runtime CI run `48392568338` passed **131 / 131 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48392568286`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remains OPEN / DRAFT / UNMERGED with original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.


## Follow-up hardening: initial migrator connection failure

- [x] Add an isolated child-process integration test for an unavailable loopback PostgreSQL endpoint; assert prompt exit with `ECONNREFUSED`, unchanged migration ledger, and advisory-lock availability.
- [x] Correct the test harness newline construction after the first run exposed a malformed child script; do not treat that initial harness failure as a product defect.
- [x] Verify exact-head Runtime CI run `48394178927`: **132 passed / 0 failed / 0 skipped**; the initial connection failure regression passed; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed.
- [x] Verify exact-head Root CI run `48394178890`: CI Gate and all applicable checks passed; Production Gate skipped.
- [x] Hostile review: the child process is bounded by a 5-second timeout; the test proves the connection failure does not crash Node through an unhandled Client event, and does not mutate the ledger or retain the migration lock.
- [ ] Revalidate the documentation head on exact SHA and reconfirm PR #19 remains unchanged.

- [x] Revalidate this documentation head on exact SHA `c0a1af2683f880f2857e3d942e78e1bdb2c57a4c`: Runtime CI run `48394637738` passed **132 / 132 tests, 0 failed, 0 skipped**; the initial-connection-failure regression passed; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48394637914`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remains OPEN / DRAFT / UNMERGED with original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.

- [x] Revalidate exact documentation/source HEAD `ab3434c7d943a1bb59f337448bf2cf78981149f3`: Runtime CI run `48395080923` passed **132 / 132 tests, 0 failed, 0 skipped**. Verified initial connection failure, server-side termination after durable `started`, while waiting for advisory lock, and during a deterministically blocked `COMMIT`; the COMMIT test confirmed `MIGRATION_COMMIT_OUTCOME_UNKNOWN`, durable `started`, rollback of migration DDL, session-lock release, and retryability. Runtime applied 3 migrations, dependency audit reported 0 vulnerabilities, Compose validation, production container build, and health smoke passed. Root CI run `48395080972`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remains OPEN / DRAFT / UNMERGED with original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.

- [x] Revalidate this documentation head on exact SHA `8ff1592f32d0c2b003ef8e4ca19b218f9c90251d`: Runtime CI run `48407651608` passed **132 / 132 tests, 0 failed, 0 skipped**, including initial connection refusal, server-side termination after durable `started`, while waiting for the advisory lock, and during a deterministically blocked `COMMIT`. Three migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48407651493`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.


## Follow-up hardening: monotonic advisory-lock timeout deadline

- [x] Add a behavioral regression that moves the wall clock backward during a held advisory-lock wait and requires bounded timeout behavior.
- [x] Observe RED on exact SHA `e9c40849173258acb39f5ce9983de36b9f0bd425`: **132 passed / 1 failed / 0 skipped**; the lock wait exceeded the 500 ms test bound because a `Date.now()`-based deadline moved backward.
- [x] Implement the minimal fix in `2bd60ad5aac956d491a95dc1971c0072b8a1e968`: use Node.js `performance.now()` for both deadline creation and remaining-time calculation; preserve retry cadence, timeout validation, error classification, and dedicated-client cleanup.
- [x] Verify exact-head Runtime CI run `48410749484` on `2bd60ad5aac956d491a95dc1971c0072b8a1e968`: **SUCCESS**. PostgreSQL bootstrap/migrations/idempotency, runtime and PostgreSQL integration tests, dependency audit, Compose validation, production container build, and health smoke all completed successfully.
- [x] Hostile review: wall-clock jumps no longer influence elapsed-time calculation; zero timeout remains immediate; the existing upper-bound validation and `MIGRATION_LOCK_TIMEOUT` contract are unchanged; the dedicated Client still closes on failure, releasing any server-side session lock. The integration test holds the competing lock and verifies bounded rejection and cleanup.
- [x] Confirm branch HEAD is exactly `2bd60ad5aac956d491a95dc1971c0072b8a1e968`; PR #19 remains OPEN / DRAFT / UNMERGED at `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.
- [x] Revalidate documentation commit `f2e4c5bc09485c08f211fd1b24a95fc51594b3ac` on its exact HEAD: Runtime CI run `48412982169` passed **133 / 133 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48412982006` passed **46 / 46 Python tests**; capability, contract, secret-scan, structure, and CI Gate checks passed; Production Gate was skipped. PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.
