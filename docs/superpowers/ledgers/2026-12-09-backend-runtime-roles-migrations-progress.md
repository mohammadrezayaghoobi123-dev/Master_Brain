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

## Task 2: pending

- Deliverable: transactional migration runner with session advisory lock, SHA-256 checksum ledger, recoverable started/failed/applied states, baseline legacy-memory migration, and exact per-migration Runtime grants.
