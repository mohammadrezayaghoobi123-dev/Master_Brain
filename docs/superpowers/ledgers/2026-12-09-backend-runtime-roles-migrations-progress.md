# Progress ledger — plan: docs/superpowers/plans/2026-12-09-backend-runtime-roles-migrations.md

## Execution environment

- Repository: `mohammadrezayaghoobi123-dev/Master_Brain`
- Isolated remote branch: `fix/backend-runtime-roles-migrations-20261209`
- Branch base: PR #19 HEAD `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`
- No local repository checkout was available; isolation was provided by the dedicated GitHub branch.
- PR #19 remains OPEN / DRAFT / UNMERGED and its head remains unchanged.

## Task 1: complete

- Regression test added before implementation: `infra/test/database-roles.integration.test.js`.
- RED: commit `1712fe8d656c54ce1495b22317b21f5fa0ee73de`; Runtime CI run `48295283649` failed in the PostgreSQL integration test step because the current API database identity was `brain`, not `brain_runtime`.
- Implementation: `infra/src/bootstrap.js`; role setup in Runtime CI; Runtime integration cleanup uses a separate test-only administrator pool.
- Corrective findings:
  - `42P18`: PostgreSQL could not infer the type of the password-formatting parameter. Fixed by explicit text casts in SQL `format` calls.
  - `22P02`: the sequence-discovery query received a scalar instead of a one-element PostgreSQL text array. Fixed by passing a nested array parameter.
  - Existing-table ownership transfer requires the new owner to have CREATE on the target schema before ALTER OWNER. Bootstrap now grants CREATE to `brain_owner` before transferring objects; Runtime remains without CREATE.
- GREEN: commit `215350827962f65c02e94101bb68920b038eab22`; Runtime CI run `48296936713`: **48 passed / 0 failed / 0 skipped**. Bootstrap succeeded twice, proving idempotent rerun in disposable PostgreSQL 16. Compose validation, production image build, and container health smoke passed. Root CI run `48296936765` succeeded.
- Runtime acceptance covers non-superuser/non-BYPASSRLS attributes, no Runtime membership in owner/migrator, exact table/schema/sequence grants, no Runtime ownership, and explicit SET-only Migrator membership.
- No live database, production credential, merge, or deployment was touched.

## Task 2: complete

- Regression test RED: commit `7def5e9465e7f352086d52c349a566eaf46e0e4e`; Runtime CI run `48297490610`; expected PostgreSQL `42P01` because `brain_meta.schema_migrations` did not exist.
- Implementation: `infra/src/migrate.js`; migration files `000_legacy_memory_baseline.sql`, `001_idempotency.sql`, and `002_brain_entries_contract.sql`; package scripts `bootstrap` and `migrate`; CI now provisions roles and applies versioned migrations instead of executing schema SQL directly.
- Runner controls: dedicated `brain_migrator` identity; session advisory lock; `SET ROLE brain_owner`; strict migration filename ordering; SHA-256 checksum enforcement; private `brain_meta.schema_migrations`; durable `started`, `failed`, and `applied` states; transactional DDL + applied-ledger update; safe retry after a started/failed state; fail-closed checksum drift and unknown/missing migration files; rejection of non-transactional SQL.
- Hostile-review corrections: fully qualify application objects because `pg_catalog` precedes `public` in the migration search path; narrow transaction-control detection so PL/pgSQL `DO` blocks are not misclassified; avoid reapplying a row that became applied between ledger inspection and start transition.
- Extended integration coverage includes migration idempotency, checksum mismatch, transactional rollback, SQLSTATE recording, started-state retry, failed-state retry, unsupported concurrent index creation, and rejection of Runtime credentials.
- Final GREEN: commit `a2ba8c963080bf58e60eb8b987f111434fd1430a`; Runtime CI run `48299159792`: **56 passed / 0 failed / 0 skipped**. It applied 3 migrations, ran bootstrap twice, validated Compose, built the production image, and passed the container health smoke. Root CI run `48299160257` succeeded.
- No live database or production credentials were used.

## Task 3: complete

- Compose contract RED: commit `2da37895832e90bde16b0e507dffd2066b7ecfcf`; Runtime CI run `48299730302`: 56 passed / 2 failed / 0 skipped. The failures correctly identified missing independent database passwords and the absent one-shot `brain-migrator` service.
- Implementation commit: `476bf53ae28d89e915820eb29c184613b1915524`.
- `brain-migrator` now receives the administrator URL and migrator URL plus the two provisioning passwords; it runs `bootstrap.js` then `migrate.js`, with `restart: no`.
- `brain-api` receives only `DATABASE_URL` for `brain_runtime`; it depends on PostgreSQL health and successful migrator completion.
- Removed the `init.sql` mount. The old schema DDL file is now a fail-closed retirement notice; migration files are the only schema source of truth.
- Added separate URL-safe admin/runtime/migrator password entries to `.env.example` and Compose contract assertions.
- Final GREEN: Runtime CI `48300153726`: **58 passed / 0 failed / 0 skipped**, three migrations applied, bootstrap rerun succeeded, Compose validation passed, image build and container health smoke passed. Root CI `48300153708` succeeded.
- No production Compose stack or live database was started or modified.

## Task 4: complete

- Created `infra/test/fixtures/legacy-existing-volume.sql` from the exact pre-runner `infra/init.sql` at PR #19 HEAD and added stable markers to all four legacy application tables.
- Added `infra/test/zz-existing-volume.integration.test.js`. The test creates a separate disposable PostgreSQL database, loads the legacy schema/data, runs bootstrap and all migrations, and verifies: legacy rows preserved; idempotency receipts preserved; no duplicate policy seed; all four table owners and the serial sequence owned by `brain_owner`; Runtime connects as `brain_runtime`; Runtime cannot create schema objects or access the private ledger; all three migrations are applied.
- Set Node's test file concurrency to 1 so the cluster-level role normalization in the isolated existing-volume test cannot race the other database integration tests.
- Added `docs/operations/backend-database-role-migration.md` covering fresh install, existing-volume backup/restore rehearsal, role secrets, Compose ordering, migration recovery, rollback boundaries, and explicit non-claims.
- Final GREEN: commit `8ed0f518cf14a81a0f6d96a2e3b8534b1c72f5fa`; Runtime CI run `48301033960`: **59 passed / 0 failed / 0 skipped**; the legacy-volume adoption test passed; three migrations applied; Compose validation, image build, and health smoke passed. Root CI run `48301033975` succeeded.
- Only a disposable CI database was created and dropped. No production database or credentials were accessed.

## Final hostile-review status

- Runtime has no SUPERUSER/BYPASSRLS, no owner/migrator membership, no schema CREATE, no metadata schema access, no table ownership, and no UPDATE/TRUNCATE on `brain_entries`.
- Migrator can explicitly SET ROLE to NOLOGIN owner but does not inherit owner privileges; membership options are tested.
- Migration lock is session-scoped; the connection closes and releases it after success or failure.
- Transactional DDL and the applied-ledger update commit together; failed SQL rolls back before the failed state is recorded. Ambiguous COMMIT does not get overwritten as failed.
- Checksum drift, missing files, order gaps, and unsupported non-transactional SQL fail closed.
- Compose does not mount legacy init DDL; API cannot receive administrator or migrator credentials.
- Existing-volume adoption is tested with data markers and ownership/grant checks; production backup/restore rehearsal remains a deployment prerequisite, not a completed action.


## Follow-up hardening: stale Migrator object grants

- Hostile review found that role-membership normalization did not remove pre-existing direct table/sequence grants from `brain_migrator`. Such grants could survive adoption of a legacy database and violate the intended least-privilege boundary.
- Added a regression test that deliberately grants all table and sequence privileges in `public` to `brain_migrator`, reruns bootstrap, and asserts the direct privileges are removed.
- TDD RED: Runtime CI run `48303622590` failed only at the new regression test: 59 passed / 1 failed. The observed privileges remained true before the fix, proving the test exercised the gap.
- Atomic fix: bootstrap now revokes `brain_migrator` privileges on each managed application table and its owned sequence, and excludes the Migrator role from owner default table/sequence privileges. The intended explicit `SET ROLE brain_owner` path remains intact.
- Exact final implementation commit: `7d63c1b3474420893409b301828db72a6e95ab2b`.
- Exact-head Runtime CI run `48303660086`: SUCCESS; 60 passed / 0 failed / 0 skipped; bootstrap, migrations, idempotency, Compose validation, dependency audit, production image build, and container health smoke all passed.
- Exact-head root CI run `48303660164`: SUCCESS; core CI gate, secrets scan, capabilities, contracts, and structure checks passed. Production checklist and Production Gate were skipped, so this is not production approval.
- No merge, deployment, production database access, or live volume mutation was performed.


## Follow-up hardening: abrupt runner termination and lock recovery

- Added an integration test that starts a real child Node.js Migration Runner, waits until its migration SQL is active after the durable `started` ledger transition, and terminates the child with `SIGKILL`.
- After the child receives `SIGKILL`, the test waits for the exact PostgreSQL backend PID to disappear. The probe migration uses a bounded three-second `pg_sleep`, allowing PostgreSQL to finish the active statement, observe the closed client socket, roll back the open transaction, and release the session advisory lock. No administrator connection or `pg_terminate_backend` is used.
- Verified that backend termination releases the session advisory lock, rolls back the in-flight DDL, and preserves the committed `started` ledger state. A subsequent runner invocation applies the same checksum unchanged and records `applied`.
- The test uses only the disposable PostgreSQL 16 service configured by `runtime-ci.yml`; it does not use a production connection or credential.
- The crash-recovery test and its fixture/cleanup corrections are recorded in commits `af369348a384edd8121317930388c3b2047150a6`, `48f4c5298a0c287b7b20bfd8d847d04236633dd3`, `dc409e392e274e4a7162d9ba3bf2500d3fd2d374`, and `9bca79b64fe397f305dc40ce83a98873dbdb3abf`.
- Final exact-head Runtime CI: run `48314336196` SUCCESS; **63 passed / 0 failed / 0 skipped**. The crash-recovery test passed in 6.18 seconds and the concurrent-runner serialization test passed in 6.09 seconds. Three migrations applied; dependency audit reported zero vulnerabilities; production container build and health smoke passed.
- Final exact-head root CI: run `48314336190` SUCCESS; CI Gate passed. Production Gate was skipped, so this is not production approval.
- PR #19 remains OPEN / DRAFT / UNMERGED. No merge, deployment, production database access, or live volume mutation occurred.


## Follow-up hardening: ambiguous COMMIT acknowledgement

- Added deterministic fault-injection coverage for the case where PostgreSQL has committed both migration DDL and the `applied` ledger transition, but the runner observes an error while receiving the COMMIT acknowledgement.
- The test intercepts the runner client's COMMIT response only after the underlying PostgreSQL COMMIT has succeeded, then verifies the runner reports `MIGRATION_COMMIT_OUTCOME_UNKNOWN` rather than recording a false `failed` state.
- Verified that the durable ledger remains `applied`, the created relation exists, and a subsequent run skips the migration instead of executing it twice.
- This is a deterministic acknowledgement-loss simulation for the committed outcome. The separate killed-process test covers rollback/retry when the migration transaction is terminated before commit; this test does not claim to emulate every network partition timing.
- Test commit: `293615822a85d9e44d1e6ea18594a070d7e249a6`.
- Exact-head Runtime CI run `48314870197`: SUCCESS; **64 passed / 0 failed / 0 skipped**; three baseline migrations applied; dependency audit reported zero vulnerabilities; production container build and health smoke passed.
- Exact-head root CI run `48314870217`: SUCCESS; CI Gate passed. Production Gate was skipped, so this is not production approval.
- PR #19 remains OPEN / DRAFT / UNMERGED. No merge, deployment, production database access, or live volume mutation occurred.


## Follow-up hardening: missing-file and ledger-order-gap guards

- Added disposable PostgreSQL integration coverage for both fail-closed paths:
  - Removing a migration file already represented in the ledger returns `MIGRATION_FILE_MISSING`.
  - Marking an earlier migration `failed` while a later migration remains `applied` returns `MIGRATION_ORDER_GAP`.
- The order-gap test restores the original `applied` ledger state in a `finally` block, so the shared disposable CI database is not left corrupted if the assertion fails.
- No production migration logic changed; this commit characterizes and protects the existing validation contract.
- Test commit: `1854b24154d9cfee4e2f9c3339106d894b2107fa`.
- Exact-head Runtime CI run `48315674137`: SUCCESS; **66 passed / 0 failed / 0 skipped**. Missing-file, order-gap, killed-process recovery, ambiguous-COMMIT recovery, and concurrent-runner tests all passed. Three baseline migrations applied; dependency audit reported zero vulnerabilities; production container build and health smoke passed.
- Exact-head root CI run `48315674430`: SUCCESS; CI Gate passed. Production Gate was skipped.
- PR #19 remains OPEN / DRAFT / UNMERGED; no merge, deployment, production database access, or live volume mutation occurred.


## Follow-up hardening: missing migration and ledger-order validation

- Added integration tests for a migration file removed after its ledger row was applied and for a non-applied earlier ledger row followed by an applied later row.
- Both cases fail closed with the intended stable error codes: `MIGRATION_FILE_MISSING` and `MIGRATION_ORDER_GAP`.
- The order-gap fixture restores the ledger row to its original `applied` state in `finally`, preventing cross-test contamination.
- Test commit: `1854b24154d9cfee4e2f9c3339106d894b2107fa`.
- Exact-head Runtime CI run `48315971443`: SUCCESS; **66 passed / 0 failed / 0 skipped**; three baseline migrations applied; dependency audit reported zero vulnerabilities; production container build and health smoke passed.
- Exact-head root CI run `48315971392`: SUCCESS; CI Gate passed. Production Gate was skipped.
- PR #19 remains OPEN / DRAFT / UNMERGED; no merge, deployment, production database access, or live volume mutation occurred.


## Follow-up hardening: strict migration ledger schema validation

- Replaced the prior required-column-name-only check with a strict catalog-backed contract for the private migration ledger.
- The runner now verifies the exact seven-column set, each column's PostgreSQL type, nullability, and default expression; it also verifies the primary key and all five required CHECK invariants.
- The constraint contract fails closed when any constraint is missing, weakened (including a missing regex end anchor), additional, or marked `NOT VALID`. The table's PUBLIC/Runtime/Migrator privileges are revoked before structural validation so a malformed legacy ledger is not left exposed when validation aborts.
- Added real PostgreSQL integration regressions for a wrong column type, missing primary key, missing checksum check, weakened checksum regex, unexpected extra constraint, and an unvalidated required constraint.
- The first schema-drift regressions exposed that the runner did not inspect the column type or required constraints. The next validation pass exposed a driver/catalog representation mismatch for the primary-key columns; the runner now checks the canonical primary-key definition rather than relying on an unsupported array parser.
- Runtime CI exact-head run `48320077971`: SUCCESS; **72 passed / 0 failed / 0 skipped**. Fresh bootstrap and three migrations succeeded; strict schema-drift tests, crash recovery, concurrent-runner serialization, and ambiguous-commit recovery passed; dependency audit reported zero vulnerabilities; production container build and health smoke passed.
- Root CI exact-head run `48320078129`: SUCCESS; CI Gate passed. Production Gate was skipped; this is not production approval.
- Branch HEAD: `50461f2fd4710f9f244d2da5f2afd395d3bb0fcc`. PR #19 remains OPEN / DRAFT / UNMERGED; it is 58 commits ahead and 0 behind. No merge, deployment, production database access, or live volume mutation occurred.


## Follow-up hardening: one-to-one ledger CHECK invariant matching

- Added a hostile schema fixture that combines the migration-ID and checksum regular-expression invariants into one CHECK while replacing the second required CHECK with an unrelated extra constraint. This preserves the total constraint count and proves that a count-only check is insufficient.
- The regression initially passed through the old validator, demonstrating that one CHECK definition could satisfy multiple required fragments. The validator now consumes each CHECK definition at most once while matching the five independent required invariants, then rejects any unmatched CHECK.
- Runtime CI exact-head run `48321408784`: SUCCESS; **73 passed / 0 failed / 0 skipped**. The combined-constraint regression, strict column/constraint drift tests, NOT VALID rejection, crash recovery, concurrent-runner serialization, and ambiguous-commit recovery passed. Dependency audit reported zero vulnerabilities; production container build and health smoke passed.
- Root CI exact-head run `48321408488`: SUCCESS; CI Gate passed. Production Gate was skipped; this is not production approval.
- Branch HEAD: `27c843be9df7f97b2dd5d52475bd4eec731e8e32`. PR #19 remains OPEN / DRAFT / UNMERGED; it is 62 commits ahead and 0 behind. No merge, deployment, production database access, or live volume mutation occurred.
## Follow-up hardening: PostgreSQL 16 transactional SQL classification

- Audited the migration SQL lexer against PostgreSQL 16 command documentation and expanded the adversarial matrix for transaction-control commands, `CREATE`/`DROP DATABASE`, `CREATE`/`DROP TABLESPACE`, `ALTER DATABASE ... SET TABLESPACE`, `DISCARD ALL`, concurrent index create/drop, `REINDEX` option and object forms, materialized-view refresh, and subscription operations.
- Test-first commit `67510efa1d599809b177ea6067be381cb10c4d6d` exposed the missing tablespace guard and the false-positive rejection of `ALTER SUBSCRIPTION ... refresh = false`: Runtime CI run `48327955751` recorded **77 passed / 2 failed / 0 skipped**.
- Expanded matrix commit `9f6ad988dec5167226c2c11ad902e1212f9307b2` recorded **87 passed / 12 failed / 0 skipped** in Runtime CI run `48328425998`, individually identifying uncovered `REINDEX` variants, tablespace operations, `ALTER DATABASE ... SET TABLESPACE`, `DISCARD ALL`, and default-refresh publication changes, plus the safe `refresh = false` false positive.
- Classifier fix commit `4056e5d0d679bf73d3fa384cd90eb9e40d8e12d4` passed exact-head Runtime CI run `48328790341`: **99 passed / 0 failed / 0 skipped**. Root CI run `48328790562` and CI Gate succeeded; dependency audit reported zero vulnerabilities, production image build and container health smoke passed.
- A second test-first pass added the conditional `CREATE SUBSCRIPTION` contract. Test commit `0da0da65f2adc815736f7ada3bb16351600003d6` recorded **100 passed / 4 failed / 0 skipped** in Runtime CI run `48329113174`, confirming that all three safe no-slot forms were incorrectly rejected by the unconditional guard.
- Subscription fix commit `214c42ef1f515ad5137f470445c4aa4836b4949c` passed exact-head Runtime CI run `48329389559`: **104 passed / 0 failed / 0 skipped**; three baseline migrations applied, zero dependency vulnerabilities, production container build and health smoke passed. Root CI run `48329389768` and CI Gate succeeded; Production Gate was skipped.
- `CREATE SUBSCRIPTION` now remains rejected if it may create a remote replication slot, while `connect = false` or `create_slot = false` is permitted. Publication changes with default/true refresh remain rejected; explicit `refresh = false` is permitted. `DROP SUBSCRIPTION` remains conservatively blocked because remote replication-slot association is not derivable from SQL text.
- The guard remains a lexical preflight, not a complete parser or catalog-aware planner. `REINDEX INDEX/TABLE` against partitioned objects and procedural/dynamic SQL cannot be fully classified from text; PostgreSQL runtime validation remains authoritative and transaction failure rolls back the migration.
- Branch HEAD at this checkpoint: `214c42ef1f515ad5137f470445c4aa4836b4949c`. PR #19 remains OPEN / DRAFT / UNMERGED; no merge, deployment, production database access, or live volume mutation occurred.
## Follow-up hardening: global and schema-level default ACL normalization

- Hostile review found that Bootstrap only revoked default object privileges with `IN SCHEMA public`. PostgreSQL documents that per-schema default privileges are additive to global defaults, so a schema-level REVOKE cannot cancel a global GRANT. This meant an old global ACL could still leak permissions to `PUBLIC`, `brain_runtime`, and `brain_migrator` on newly created objects.
- Test-only commit `6711f9eac1d9f3cb4abc87dd3c4ebce53910a115` added a PostgreSQL regression that seeds global TABLE and SEQUENCE grants, reruns Bootstrap, and creates a new `BIGSERIAL` table as `brain_owner`. Runtime CI `48330816498`: **104 passed / 1 failed / 0 skipped**; all six negative privilege assertions exposed the intended global ACL leakage. Root CI `48330816399` passed.
- Code commit `48f681b310765298c43e4c22641ccc7d4a675056` adds global default-privilege revocations for TABLES and SEQUENCES while retaining the existing `public`-schema revocations. Runtime CI `48331268817`: **105 passed / 0 failed / 0 skipped**; Root CI `48331268975` passed. Three migrations applied; dependency audit found zero vulnerabilities; production container build and health smoke passed.
- Test-only commit `213c7952860d908a513ed97714f31db2e904f4c8` added a function regression, injecting global and `public`-schema EXECUTE defaults and creating a function under `brain_owner`. Runtime CI `48331650151`: **105 passed / 1 failed / 0 skipped**; Runtime and Migrator retained EXECUTE and PUBLIC retained EXECUTE, demonstrating a second default-ACL exposure. Root CI `48331650129` passed.
- Code commit `1a7abcf53d90485104ff2effe1b866a8f4f84255` adds global and `public`-schema default revocations for FUNCTIONS (including procedures), removing default EXECUTE from PUBLIC, Runtime, and Migrator. Runtime CI `48331956176`: **106 passed / 0 failed / 0 skipped**; Root CI `48331956487` passed. Three migrations applied, dependency audit found zero vulnerabilities, production container build and health smoke passed. Production Gate was skipped.
- The global and per-schema policies are now explicitly tested for tables, sequences, and functions; application migrations must grant Runtime only the exact operations required, in the same transaction. No merge, deployment, Production database access, or live volume mutation occurred.
## Follow-up hardening: complete role graph and PostgreSQL default ACL surface

- Role graph regression commit `98735c08f7793e502a93a5a3de2d34bdaaee9a31` seeded unexpected member roles under `brain_runtime` and `brain_migrator`. Runtime CI `48332821222` recorded **106 passed / 1 failed / 0 skipped** and identified both inbound member edges. Code commit `b2d120aa3694884bdacd48caf163a8d07fbbbb42` added inbound-member cleanup for both roles while preserving only `brain_migrator` → `brain_owner` (INHERIT FALSE, SET TRUE, ADMIN FALSE). Runtime CI `48333167260`: **107 passed / 0 failed / 0 skipped**; Root CI `48333167209` passed; dependency audit, image build, and health smoke passed.
- Custom-type ACL test commit `cd1e8d8cf071668797f148d63335656f977a28c5` seeded global and `public`-schema default `USAGE` grants on TYPES. Runtime CI `48333674433`: **107 passed / 1 failed / 0 skipped**; newly created ENUM types inherited USAGE for Runtime, Migrator, and PUBLIC. Code commit `07668dad536331868fef51cc73b4163cbfaa84fe` added global and schema-level `REVOKE ALL ON TYPES`. Runtime CI `48335162528`: **108 passed / 0 failed / 0 skipped**; Root CI `48335161874` passed; three migrations applied, zero dependency vulnerabilities, production image build and health smoke passed.
- Schema ACL test commit `dc8c7992f3c3aee479242c4f135f9884bfc258da` initially used the wrong hard-coded database name and failed with PostgreSQL `3D000`; this was a test-harness error, not accepted as a security RED. Harness correction commit `da9e043d1fc7d94389c6f0dac1d5cfd268069c0f` derives the database identifier from `current_database()` and revokes the temporary CREATE privilege in cleanup. Runtime CI `48335894333`: **108 passed / 1 failed / 0 skipped**; the corrected test exposed leaked USAGE and CREATE on a newly created schema for Runtime, Migrator, and PUBLIC. Root CI `48335894243` passed.
- Code commit `a8bb2f98827b0256bbe4b8ea3d9ca6a2dddf7b57` added the global-only `REVOKE ALL ON SCHEMAS` default-privilege reset. Runtime CI `48336187550`: **109 passed / 0 failed / 0 skipped**; Root CI `48336187385` passed; three migrations applied, zero dependency vulnerabilities, production image build and container health smoke passed. Production Gate was not run; this is not production approval.
- Bootstrap now resets every PostgreSQL 16 default-privilege object class supported by `ALTER DEFAULT PRIVILEGES`: global plus `public`-schema defaults for TABLES, SEQUENCES, FUNCTIONS/ROUTINES, and TYPES; global defaults only for SCHEMAS because PostgreSQL does not allow an `IN SCHEMA` clause for schema defaults. This removes implicit access for `PUBLIC`, `brain_runtime`, and `brain_migrator` on future objects.
- The exact role graph is enforced: `brain_owner` has no memberships and only `brain_migrator` as a member; `brain_migrator` has exactly one non-inheriting SET-only Owner membership and no inbound members; `brain_runtime` has no inbound or outbound role memberships. No merge, deployment, Production database access, or live volume mutation occurred.
## Follow-up hardening: Database-level CREATE, TEMPORARY, and CONNECT ACLs

- A PostgreSQL regression was added in test commit `b21af34aeb86157055e1ee6cab9211b00708b9f3`, seeding Database `CREATE` grants to `PUBLIC` and all three application roles. Runtime CI `48337117966` recorded **109 passed / 1 failed / 0 skipped**; Runtime, Migrator, Owner, and PUBLIC retained CREATE.
- Fix commit `3f3beb41538d1da1ee62140b509544302fd1b0d6` added a dynamic, database-name-safe `REVOKE CREATE ON DATABASE` for PUBLIC and application roles. Runtime CI `48337492869`: **110 passed / 0 failed / 0 skipped**; Root CI `48337492709` passed; three migrations applied, zero dependency vulnerabilities, production image build and health smoke passed.
- A full source/migration/test scan of 21 Backend files found no `CREATE TEMP/TEMPORARY TABLE` or `pg_temp` usage. A separate regression in test commit `f045e58672863ba8f52652d24aa3e8f1c6279fa4` seeded Database TEMPORARY grants to PUBLIC and all application roles. Runtime CI `48338272148`: **110 passed / 1 failed / 0 skipped**; Runtime, Migrator, Owner, and PUBLIC retained TEMPORARY.
- Fix commit `e973416aaa7f2479e5892b9b3103e987e85a8968` expanded the database ACL reset to revoke both CREATE and TEMPORARY. Runtime CI `48338569602`: **111 passed / 0 failed / 0 skipped**; Root CI `48338569467` passed; zero dependency vulnerabilities, three migrations applied, production image build and health smoke passed.
- A separate regression in test commit `dda404d593a9b24c7eee334621af0134dd3638b5` verified the intended connection contract: Runtime and Migrator can connect; Owner and PUBLIC cannot. Runtime CI `48339084055`: **111 passed / 1 failed / 0 skipped**; PUBLIC and Owner still had CONNECT.
- Fix commit `8471660de3f1a347eb2df9c10ce00a4353fe772c` now revokes all Database ACL privileges from PUBLIC and the three application roles, then grants CONNECT directly to Runtime and Migrator only. Runtime CI `48339433212`: **112 passed / 0 failed / 0 skipped**; Root CI `48339433112` passed; zero vulnerabilities, three migrations applied, production image build and health smoke passed.
- The resulting database privilege contract is: `brain_runtime` and `brain_migrator` have CONNECT only; `brain_owner` has no independent Database CONNECT; no application role or PUBLIC has Database CREATE or TEMPORARY. The one-shot `brain` superuser remains the bootstrap administrator. The API receives only Runtime credentials; the Migrator service receives only Migrator and bootstrap credentials.
- No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.
## Follow-up hardening: direct `public` schema privilege boundary

- Added a PostgreSQL regression on test commit `18d25b0701fb3535ef90143dfd6387d989c3e19b` to verify `public` schema ACLs directly. Runtime CI `48340407577` recorded **112 passed / 1 failed / 0 skipped**: Runtime and Owner had the expected rights, but `PUBLIC` still had an ACL entry and `brain_migrator` retained direct USAGE outside `SET ROLE`.
- Code commit `b9e55facc1bdae57bbfc78b01778bab0d691dbe6` now revokes all privileges on `public` from `PUBLIC`, Owner, Runtime, and Migrator before re-granting only USAGE/CREATE to Owner and USAGE to Runtime. Migrator receives no direct Schema privilege and must explicitly `SET ROLE brain_owner` to run migrations.
- Runtime CI exact-head run `48340718533`: **113 passed / 0 failed / 0 skipped**; Root CI `48340718075` and CI Gate succeeded. Three migrations applied; dependency audit reported zero vulnerabilities; production image build and container health smoke passed. Production Gate was skipped; this is not Production approval.
- Direct schema contract is now enforced: Owner USAGE/CREATE; Runtime USAGE only; Migrator no direct privilege (Owner only after SET ROLE); PUBLIC no privileges. Private `brain_meta` remains inaccessible to Runtime and Migrator.
- No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.

## Follow-up hardening: grantor-aware role membership revocation

- Test commits `cee604c59526bbf3ed39197fc569275984b1072a` and `f411da0c58916eddb9726624fbfeef1ae7cdec35` added PostgreSQL regressions for delegated `ADMIN OPTION` memberships and independent grants to the same downstream member.
- Runtime CI on implementation commit `b40ab5d8a408dab408d5b0e61094e96df27e7bce`, run `48354050903`, exposed a real PostgreSQL 16 authorization failure: **120 passed / 1 failed / 0 skipped**. The first grantor-aware implementation revoked a parent membership before processing a delegated child, so the child grantor had already lost `ADMIN OPTION`.
- Fix commit `1707756139d8646d49c4c2b35cec2aa57f26a6d5` topologically orders role-membership revocations leaf-first, executes each revocation as its recorded grantor with `CASCADE`, retains independent grantor rows, and fails closed on a cyclic/inconsistent graph. Exact-head Runtime CI run `48355381988`: **121 passed / 0 failed / 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI check suite on the same SHA passed its applicable checks; Production Gate was skipped.
- A further adversarial regression expanded the chain to `brain_runtime → admin_probe → downstream_probe → leaf_probe`, while preserving a second independent direct grant to `downstream_probe`. Test commit `1528b615beb6e7f635da5f3ab193688744f20753` passed the exact-head Runtime integration test and all applicable Root CI checks; the Runtime job completed successfully, including dependency audit, image build, and health smoke.
- The algorithm's ordering is based on the grantor/member OIDs from `pg_auth_members`, not role-name sorting. Child edges are processed before every parent edge that supplied their grantor's membership. Multiple independent grants are preserved as distinct graph edges until each has been revoked.
- PR #19 remains OPEN / DRAFT / UNMERGED and unchanged. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.
## Follow-up hardening: real PostgreSQL backend termination

- The CI-provisioning commit `5753efa5b4bb0a3fe079ea2f11f1cf02cb9808fa` correctly added an isolated controller role and connection string, but hostile review of its exact diff found it had also deleted both server-side termination tests. The resulting green run had only 125 tests and was not accepted as evidence for those scenarios.
- Restoration commit `40244710d29efffcafbe6db215c8deae181c2403` restored both regressions. Its first exact-head run exposed an escaping defect in the lock-wait child harness: **126 passed / 1 failed / 0 skipped**; the failure was a 10-second timeout waiting for the child backend, not a migration-runner defect.
- The lock-wait test was then made deterministic in `505f4fcaea2873e9826a446f941037212c7f53e0`: the child test harness intercepts the real false result from `pg_try_advisory_lock`, pauses that same PostgreSQL session in a visible query, and allows the isolated controller to terminate it. Assertions now verify the competing holder still owns the lock (a separate controller attempt must return false), the migration ledger has no row, and the lock is available after the holder releases it.
- Exact-head Runtime CI run `48383741033`: **127 passed / 0 failed / 0 skipped**. Both `server-side termination after durable started state` and `server-side termination while waiting for the advisory lock` passed. The run also passed PostgreSQL bootstrap/idempotency, three migrations, dependency audit (**0 vulnerabilities**), Compose validation, production container build, and health smoke.
- Exact-head Root CI run `48383741000`: CI Gate and all applicable checks passed; Production Gate was skipped. This is candidate/CI evidence, not Production approval.
- Remaining boundary: server-side termination during the actual COMMIT operation is still unverified. Existing ambiguous-COMMIT-acknowledgement coverage simulates loss of the acknowledgement after the database commits and must not be represented as a real backend termination during COMMIT.
- PR #19 remains OPEN / DRAFT / UNMERGED with original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.

## Follow-up hardening: server-side termination during COMMIT

- Test-only commit `bc6b102de0fa989fe52c8c4b18694d8441e03d33` added a real PostgreSQL COMMIT-phase termination regression. The first run recorded **127 passed / 1 failed / 0 skipped** and exposed a production defect: when PostgreSQL terminated the backend during a deferred-trigger advisory wait inside COMMIT, node-postgres emitted a separate unhandled Client `error` event and Node exited before the runner could return its classified commit error.
- Fix commit `f9f30f5bf0afa454f453a6a91d26365cc2ef90dd` attached an error listener to the runner's dedicated Client. The active query Promise continues to carry the operation failure; the listener prevents the driver's secondary EventEmitter event from crashing the process. The subsequent run proved the child received the expected exit code for `MIGRATION_COMMIT_OUTCOME_UNKNOWN`; a test assertion mismatch was then corrected in `ab50ec05827801725f5c2a1923524214ebcc6b70`.
- The COMMIT regression uses a deferred constraint trigger that blocks on a second advisory lock held by the CI-only controller. It waits for the runner's `COMMIT` query to appear in `pg_stat_activity` with `wait_event_type='Lock'` and `wait_event='advisory'`, then calls `pg_terminate_backend`.
- The test verifies the runner returns `MIGRATION_COMMIT_OUTCOME_UNKNOWN`, the durable ledger row remains `started`, DDL and deferred-trigger side effects roll back, the runner's session lock is released, and a clean retry applies the migration after the test trigger is removed.
- Exact-head Runtime CI run `48386568340` on `ab50ec05827801725f5c2a1923524214ebcc6b70`: **128 passed / 0 failed / 0 skipped**. All three real backend-termination tests passed; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed.
- Exact-head Root CI run `48386567914`: CI Gate and all applicable checks passed; Production Gate was skipped. This remains candidate/CI evidence, not Production approval.
- The post-commit acknowledgement-loss test remains separate: it simulates acknowledgement loss after the database has committed, whereas this new test kills the backend while COMMIT is blocked before commit completion.
- PR #19 remains OPEN / DRAFT / UNMERGED with original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.
- Documentation-head revalidation on exact SHA `d3af8ff26b0321f783d77ba1481a2d2b467f61d3`: Runtime CI run `48387179549` passed **128 / 128 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48387179642`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remained OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.

## Follow-up hardening: explicit connection-string precedence

- Test-only commit `a37b197417b831ec17dd5f85fa19bfbd304769bf` added a regression requiring explicit empty-string and null connection values to fail with `MIGRATOR_DATABASE_URL_REQUIRED`, rather than falling back to the environment.
- RED was observed on exact SHA `a37b197417b831ec17dd5f85fa19bfbd304769bf`: **129 passed / 1 failed / 0 skipped**. The failure was the expected `Missing expected rejection`: the empty string silently selected `process.env.MIGRATOR_DATABASE_URL`.
- Minimal fix commit `7b16bed7d3ae6a2e631ed17644e9f5094492050d` changed fallback semantics to use the environment only when `options.connectionString === undefined`. Explicit `''` and `null` now reach the required-value validator and fail closed.
- The authentication-rejection characterization added at `8ce64d4b40e403db880c499ce415ac63368f674a` passed: invalid migrator credentials return PostgreSQL SQLSTATE `28P01`, do not change the migration-ledger row count, and leave the migration advisory lock available.
- Exact-head Runtime CI run `48390725407` on `7b16bed7d3ae6a2e631ed17644e9f5094492050d`: **130 passed / 0 failed / 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed.
- Exact-head Root CI run `48390725256`: CI Gate and all applicable checks passed; Production Gate skipped.
- PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.

## Follow-up hardening: whitespace-only connection strings

- Test-only commit `8642bc712611dddc0a81668032c3e9dc44dac96f` added a regression requiring whitespace-only migrator URLs to fail validation before DNS or TCP connection attempts.
- RED was observed on exact SHA `8642bc712611dddc0a81668032c3e9dc44dac96f`: **130 passed / 1 failed / 0 skipped**. The runner accepted the whitespace string and attempted DNS resolution, producing `EAI_AGAIN` rather than the required `MIGRATOR_DATABASE_URL_REQUIRED`.
- Minimal fix commit `fd94bb6386886ceebd3dcbd763931f3390eafb95` changed `requiredConnectionString` to reject values whose `trim().length` is zero. It does not trim or rewrite nonblank connection strings.
- Exact-head Runtime CI run `48392096737` on `fd94bb6386886ceebd3dcbd763931f3390eafb95`: **131 passed / 0 failed / 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed.
- Exact-head Root CI run `48392096413`: CI Gate and all applicable checks passed; Production Gate skipped.
- PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.

- Documentation-head revalidation on exact SHA `e675b58a9a80c16d57e596650c043e6006a21898`: Runtime CI run `48392568338` passed **131 / 131 tests, 0 failed, 0 skipped**; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48392568286`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remained OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.


## Follow-up hardening: initial migrator connection failure

- Test-only commit `d91b6dfc9031d5f34e98b2060113216c3b1c0817` added a child-process regression for initial TCP connection failure. Its first exact-head run failed because the child script was joined with a literal backslash-n sequence; this was a test-harness construction defect, not evidence of a runner failure.
- Harness correction commit `49dc70ad889df0a6b9fe92cd23ce033b3348f73e` uses actual newline separators so the child executes the intended `runMigrations` call.
- Exact-head Runtime CI run `48394178927`: **132 passed / 0 failed / 0 skipped**; the initial-connection-failure regression passed, the child exited with the expected `ECONNREFUSED` classification, the ledger count remained unchanged, and the advisory lock was available. 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed.
- Exact-head Root CI run `48394178890`: CI Gate and all applicable checks passed; Production Gate skipped.
- Hostile review: the failure is isolated in a child process; a 5-second parent-side timeout prevents a leaked child from hanging CI; the test verifies the primary connection error is handled, no ledger mutation occurs, and no migration lock is retained.
- PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`; no merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.

- Documentation-head revalidation on exact SHA `c0a1af2683f880f2857e3d942e78e1bdb2c57a4c`: Runtime CI run `48394637738` passed **132 / 132 tests, 0 failed, 0 skipped**; the initial-connection-failure regression passed; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48394637914`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remained OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.

- Exact-head Runtime CI run `48395080923` on `ab3434c7d943a1bb59f337448bf2cf78981149f3`: **132 passed / 0 failed / 0 skipped**. Confirmed regression cases: initial connection failure without unhandled Client error; server-side backend termination after durable `started`; termination while waiting for the migration advisory lock; and termination while `COMMIT` is blocked in a deferred advisory-lock trigger. The COMMIT case returned `MIGRATION_COMMIT_OUTCOME_UNKNOWN`, preserved durable `started`, rolled back migration DDL, released the runner session lock, and remained retryable. Runtime also applied 3 migrations, reported 0 dependency vulnerabilities, passed Compose validation, production container build, and health smoke. Root CI run `48395080972`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.

- Documentation-head revalidation on exact SHA `8ff1592f32d0c2b003ef8e4ca19b218f9c90251d`: Runtime CI run `48407651608` passed **132 / 132 tests, 0 failed, 0 skipped**; explicitly verified initial connection refusal, backend termination after durable `started`, termination during advisory-lock wait, and backend termination during a blocked `COMMIT`. Three migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48407651493`: CI Gate and all applicable checks passed; Production Gate skipped. PR #19 remained OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`.


## Follow-up hardening: monotonic advisory-lock timeout deadline

- Test-only commit `e9c40849173258acb39f5ce9983de36b9f0bd425` added a regression that moves `Date.now()` backward while a separate PostgreSQL session holds the advisory lock. Exact-head Runtime CI run `48410237145` recorded **132 passed / 1 failed / 0 skipped**; the timeout remained pending beyond the 500 ms bound, proving that wall-clock rollback extended the wait. This was accepted RED evidence.
- Fix commit `2bd60ad5aac956d491a95dc1971c0072b8a1e968` replaced wall-clock deadline arithmetic with Node.js `performance.now()` for both deadline creation and remaining-time calculation. Retry cadence, timeout range, error code, and dedicated-client cleanup are unchanged.
- Exact-head Runtime CI run `48410749484` on `2bd60ad5aac956d491a95dc1971c0072b8a1e968`: **SUCCESS**. All job steps completed successfully, including PostgreSQL bootstrap, versioned migrations, bootstrap idempotency, Docker Compose validation, runtime/PostgreSQL integration tests, production dependency audit, production container build, and health smoke.
- Hostile review: backward/forward wall-clock adjustments cannot influence the monotonic duration deadline. Zero timeout and the existing 0–600,000 ms validation remain governed by the unchanged surrounding logic. The regression holds the competing lock and verifies bounded timeout and lock cleanup. Runtime CI success is exact-SHA candidate evidence only; it is not production approval.
- PR #19 remains OPEN / DRAFT / UNMERGED at original head `029cafd87d3f25e7dcfe06d076059fde7d48bb5a`. No merge, deployment, Production database access, Production secrets use, or live volume mutation occurred.


- Documentation commit `f2e4c5bc09485c08f211fd1b24a95fc51594b3ac` received exact-HEAD validation: Runtime CI run `48412982169` passed **133 / 133 tests, 0 failed, 0 skipped**; backward wall-clock adjustment regression passed in 120.7 ms; 3 migrations applied; dependency audit reported 0 vulnerabilities; Compose validation, production container build, and health smoke passed. Root CI run `48412982006` passed **46 / 46 Python tests** and all applicable capability, contract, secret-scan, structure, and CI Gate checks; Production Gate was skipped. This is CI evidence only, not a production deployment or approval.
