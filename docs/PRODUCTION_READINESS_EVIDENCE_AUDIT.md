# Production Readiness Evidence Audit

- Audit date: 2026-12-01
- Repository: mohammadrezayaghoobi123-dev/Master_Brain
- Audited revision: 68d59c046c8fb5e6084fdc415ebc52de413d7581
- Scope: current Memory API Runtime and repository production-readiness checklist
- Decision: NOT APPROVED for production deployment

## Status vocabulary

- PASS: implemented and supported by reproducible evidence at the audited revision.
- PARTIAL: implementation exists, but an important part of the requirement or deployment verification is missing.
- OPEN: required implementation or evidence is absent.
- UNKNOWN: repository evidence is insufficient. Unknown is neither pass nor fail.
- N/A: does not apply to the current API-only product surface; requires explicit product-scope approval.

No production checklist item is marked complete by this audit. No evidence is inferred from a green CI result outside the exact test scope.

## Executive summary

The baseline PRODUCTION_CHECKLIST.md contains 120 unchecked Markdown task lines:

| Section | Unchecked lines | Evidence assessment |
|---|---:|---|
| API Security | 22 | PARTIAL |
| API Documentation | 15 | PARTIAL |
| Logging | 15 | PARTIAL |
| Error Handling | 11 | PARTIAL |
| Health Check | 6 | PASS for local Runtime contract only |
| Environment & Secrets | 7 | PARTIAL |
| Database | 8 | PARTIAL |
| Tests | 7 | PASS for Runtime scope; wider coverage UNKNOWN |
| CI/CD | 7 | PARTIAL |
| User Guides | 12 | PARTIAL; UI screenshots N/A until a real UI exists |
| Monitoring | 10 | OPEN |
| **Total** | **120** | |

The count is the number of unchecked source task lines, not 120 independent security vulnerabilities. The checklist contains broad, overlapping, and UI-specific requirements. It must be mapped to evidence and product scope rather than bulk-checked.

## Runtime scope and contract

The Runtime exposes two API families:

- Canonical Hub BrainEntry API: /api/brain/health, /api/brain/entries, /api/brain/recent, /api/brain/search, /api/brain/stats, and /api/brain/entries/:id.
- Legacy Memory API: /health and /memory/* routes.

Canonical BrainEntry data is stored separately in brain_entries with UUID identifiers, type, content, summary, tags, source, metadata, and timestamp. Legacy memory rows and legacy routes remain separate.

The canonical append route requires Idempotency-Key. Same-key/same-request replays the original response; same-key/different-request returns 409. The receipt and row are committed in one PostgreSQL transaction. Legacy append retains optional idempotency behavior.

Search modes are keyword and hybrid. Semantic mode explicitly returns 501 SEMANTIC_SEARCH_UNAVAILABLE. No semantic retrieval capability is claimed.

## Evidence by area

### 1. API Security — PARTIAL

PASS evidence:
- API_TOKEN is required at startup; empty or surrounding-whitespace values fail closed.
- Bearer authentication compares tokens with timingSafeEqual and uses a uniform 401 response.
- Rate limiting is mounted before JSON parsing for both /memory and /api/brain.
- A regression test reproduces the previous gap: before the fix, /api/brain/recent returned 401 twice instead of 401 then 429. After the fix, both route families return 401 then 429 with RATE_LIMIT_MAX=1.
- Canonical BrainEntry validation restricts entry types, allowed top-level fields, source tool values, and basic string/array shapes.
- SQL values are parameterized; route-specific SQL fragments are fixed code, not user-provided SQL.

PARTIAL / OPEN:
- CORS is disabled by default. Compose passes optional BRAIN_CORS_ORIGIN as a comma-separated exact-origin allowlist; tests prove configured origins are allowed and unlisted origins are denied.
- CORS advertises only GET, POST, and DELETE, matching the implemented method set. Per-route method scoping is not implemented; preflight policy should be verified against the actual browser client.
- Proxy-aware client IP behavior is not verified for the actual hosting topology. Do not claim per-client rate limiting behind a reverse proxy until trust-proxy behavior is configured and tested.
- Authentication is one static shared API token. Expiry, per-user identity, scoped authorization, and token rotation workflows are not implemented.
- The authenticated DELETE route uses the shared token; no per-user or role-based delete authorization is evidenced.
- BrainEntry tag values, source string lengths, and nested metadata depth/size do not have complete field-level bounds beyond the JSON body limit. Add schema constraints and adversarial tests.
- XSS output encoding is a consuming UI responsibility; this repository does not establish a UI rendering security boundary.

### 2. API Documentation — PARTIAL

PASS evidence:
- OpenAPI 3.0.3 document exists with BearerAuth and both legacy and canonical routes.
- /api-docs is mounted.
- BrainEntry request schema, idempotency outcomes, route parameters, and semantic-search 501 behavior are documented.

PARTIAL / UNKNOWN:
- The production server URL in the OpenAPI document has not been verified for DNS, ownership, TLS, deployment, or reachability.
- Browser-based Swagger Try it out has not been independently exercised against a deployed service.
- All endpoint error-response matrices should be compared against the actual handler behavior.

### 3. Logging — PARTIAL

PASS evidence:
- Pino and pino-http are used; production emits structured logs, LOG_LEVEL is configurable, and development uses pino-pretty.
- Request logs retain method/path/status/timing.
- Authorization, cookies, x-api-key, Idempotency-Key, query and parameter values are redacted.
- The request serializer strips query-string values from req.url. A regression test proves a unique query marker is absent from both stdout and stderr.
- Database errors are logged with safe error codes rather than raw connection details.

PARTIAL / OPEN:
- Authentication failures and rate-limit hits are not emitted as separately classified security events.
- Full underlying error stacks are not retained; only safe codes/statuses are logged. If internal stack capture is required, use a reviewed serializer that cannot leak credentials, request bodies, or PII.
- A complete PII classification, log retention, access, and deletion policy is not evidenced.

### 4. Error Handling and Shutdown — PARTIAL

PASS evidence:
- Malformed JSON returns bounded 400; oversized JSON returns bounded 413.
- Public error responses do not expose parser internals or database connection strings.
- Unknown routes return a 404 JSON response.
- SIGTERM and SIGINT handlers are wired to the graceful-shutdown helper.
- The shutdown helper stops accepting new HTTP requests, drains active requests, then closes the PostgreSQL pool. Its bounded deadline force-closes remaining connections and exits non-zero.
- A real HTTP-server test verifies an active delayed response finishes before the pool closes; a separate helper test verifies shutdown idempotency.
- Runtime CI run `46696487442` on exact Backend PR head `68d59c046c8fb5e6084fdc415ebc52de413d7581` passed two process-level tests: (1) a live `/health` request drains on an actual child-process SIGTERM and the child exits with code 0; (2) a held request reaches the 100 ms shutdown deadline, its connection is force-closed, and the child exits with code 1.

OPEN:
- Client-disconnect behavior and additional signal-race permutations are not yet covered.
- Full internal error detail is not retained.

### 5. Health Check — PASS for local Runtime contract; deployment UNKNOWN

- /health and /api/brain/health are unauthenticated readiness checks.
- /health queries PostgreSQL and reports status, timestamp, version, database state, and latency.
- Database failure returns HTTP 500 and a generic message without connection details.
- Runtime CI built the container and passed its health smoke test.

This does not prove that any staging or production deployment exists or is healthy.

### 6. Environment and Secrets — PARTIAL

PASS evidence:
- Compose requires BRAIN_DB_PASSWORD and BRAIN_API_TOKEN.
- The example file contains placeholders rather than actual credentials.
- Runtime API secrets are read from environment variables.
- CI uses disposable credentials and a disposable database.

OPEN / UNKNOWN:
- Optional Runtime settings are not comprehensively documented in .env.example.
- Current-file inspection and npm audit do not prove a full Git-history secret scan.
- Verify .env ignore rules, secret-store integration, and secret rotation separately.
- A credential previously exposed in repository status material has a separate redaction PR. Redacting the current file does not revoke the credential or remove it from Git history. Revoke/rotate it at the issuing provider and verify history remediation before treating it as safe.

### 7. Database — PARTIAL

PASS evidence:
- PostgreSQL pool has configurable maximum size, idle timeout, connection timeout, and a pool error handler.
- Parameterized queries and indexes for common lookup paths exist.
- Migrations 001 and 002 are additive and separate legacy memory from canonical BrainEntry storage.
- Idempotency receipt, insert, and stored response are committed in a single transaction.
- PostgreSQL 16 integration tests run in disposable CI.

PASS evidence:
- Runtime PostgreSQL statements use a validated DB_QUERY_TIMEOUT_MS setting (default 10000 ms, maximum 600000 ms); invalid values fail startup. Docker Compose maps BRAIN_DB_QUERY_TIMEOUT_MS to DB_QUERY_TIMEOUT_MS.
- Runtime CI runs 46696482143 (push) and 46696487442 (PR) on exact Backend PR head 68d59c046c8fb5e6084fdc415ebc52de413d7581 passed a real PostgreSQL timeout test: SELECT pg_sleep(0.2) with a 50 ms statement limit was cancelled with SQLSTATE 57014.

OPEN:
- Production timeout budgets have not been workload-tuned against a representative deployment; the 10-second default is a code-level default, not an approved production SLO.
- Existing-volume migration has not been performed against a real deployment database.
- Backup and restore have not been verified against a real deployment database.
- Idempotency receipts are retained indefinitely. This prevents old retries becoming duplicate writes but creates unbounded storage growth; capacity monitoring and an explicit retention/guarantee decision are required.

### 8. Tests — PASS for current Runtime CI scope; broader coverage UNKNOWN

Evidence on exact Backend PR head `68d59c046c8fb5e6084fdc415ebc52de413d7581`:
- Runtime Build and Contract CI runs `46696482143` (push) and `46696487442` (PR): **23 passed, 0 failed, 0 skipped** against disposable PostgreSQL 16.
- Suite includes fail-closed auth, DB timeout configuration validation and real PostgreSQL statement cancellation (SQLSTATE 57014), bounded 400/413 errors, request-log redaction including query-string values, rate limiting on both route families, default-deny/exact-allowlist CORS, atomic PostgreSQL idempotency/concurrency, HTTP-server drain, shutdown idempotency, and two actual child-process SIGTERM tests (successful drain and forced timeout).
- Both Runtime runs passed production dependency audit, Docker Compose configuration and CORS allowlist mapping validation, Docker image build, and container health smoke test.
- Quality Gate `46696487413`, PR Quality Checks `46696487507`, and organization policy `46696488646` all succeeded.
- Local Windows Node.js 24 suite: **15 passed, 0 failed, 4 skipped**. PostgreSQL tests require a local database; the two process-signal tests intentionally skip on Windows and ran successfully in Linux CI.
- Hub PR #35 pins Backend commit `68d59c046c8fb5e6084fdc415ebc52de413d7581` and runs the actual Hub `BrainClient` against the real Backend process and disposable PostgreSQL 16.
- Hub-to-Backend integration runs `46696559777` (PR) and `46696543127` (push): both **SUCCESS**; the exact-run log confirms the immutable Backend SHA and **1 test passed**.
- Hub CI run `46696559331`: **SUCCESS**; Node.js 22/24/26 quality jobs and moderate+ dependency audit passed.
- This proves compatibility only for the tested Hub revision, pinned Backend commit, and disposable CI environment; it does not prove a deployed Hub or production topology.
Limits:
- No coverage threshold or comprehensive subsystem coverage report is recorded.
- Runtime CI does not validate all Master Brain subsystems.
- Client-disconnect and signal-race permutations remain untested.

### 9. CI/CD — PARTIAL

PASS evidence:
- Runtime CI is active on PRs to main and feature/fix/hotfix pushes.
- PR Quality Checks, Quality Gate, and organization policy checks passed for the audited head.

OPEN:
- infra/package.json has no lint script; npm run lint --if-present silently skips lint when absent. A green step is not proof of linting.
- No deployment workflow is authorized or evidenced.
- Repository branch protection and required review rules are not evidenced.
- The separate governance-gates PR correctly fails its production-readiness gate while required checklist items remain open. Do not weaken that gate to obtain a green result.

### 10. User Guides — PARTIAL

- The former placeholder login/dashboard/profile guide has been replaced by an operator/developer Quick Start for the actual API.
- It documents local Docker Compose, secrets, health, authentication, BrainEntry append, idempotency, and migration boundaries.
- Screenshots for a nonexistent browser/mobile UI must not be fabricated. End-user UI onboarding is N/A until an actual UI exists and product scope is confirmed.

### 11. Monitoring — OPEN

No Sentry-equivalent error tracking, metrics export, alerting rules, or deployment monitoring configuration is evidenced. Define approved provider, data minimization, retention, alert thresholds, ownership, and incident response before implementation.

## Highest-priority blockers

| Priority | Finding | Required exit evidence |
|---|---|---|
| P2 | Shutdown client-disconnect and signal-race coverage is incomplete | Add deterministic client-abort and signal-race integration cases |
| P0 | Actual deployment topology is unknown | Reviewed inventory of host, reverse proxy, TLS, trust-proxy, database, and secrets store |
| P1 | Browser-origin allowlist must match deployment clients | Reviewed origin inventory and production preflight matrix |
| P0 | Shared token has no scoped identity or expiry | Threat-model decision, rotation/expiry plan, authorization tests |
| P1 | BrainEntry nested fields lack complete bounds | Schema-level constraints and fuzz/adversarial tests |
| P2 | Query timeout default has not been workload-tuned | Load test against a production-like workload and approved latency/timeout budget |
| P1 | Idempotency receipts grow indefinitely | Capacity forecast and explicit retention/guarantee decision |
| P1 | No deterministic lint or coverage gate | CI-enforced lint and coverage threshold |
| P1 | Exposed provider credential requires rotation | Provider-side revocation, replacement, and history verification |
| P1 | Branch protection and hostile-verification evidence | Required status checks, protected main, recorded internal hostile verification |
| P2 | Monitoring absent | Staging telemetry, SLOs, alert test, incident runbook |

## Release decision

**NOT APPROVED for merge-to-production or deployment.**

Runtime CI is green for the tested code paths. That is not equivalent to production readiness. No staging deployment, live database migration, backup/restore exercise, or production deployment has been performed. Internal hostile review is the designated review method; it does not replace missing environment proofs. Keep the Runtime PR in Draft until remaining P0 controls, internal hostile verification, and repository release gates are satisfied.

## Verification refresh — 2026-12-02

This addendum refreshes CI and governance evidence without rewriting the earlier audit baseline. The detailed implementation observations above remain tied to their explicitly cited source revisions and runs; this refresh does not silently transfer old test evidence to new code.

### Exact candidate and checklist

- CI evidence snapshot: `47ad742431216e39599ef8bd25ce5d2b08d38760`.
- The audit-refresh documentation commit is `0e28e1f193de0338b2df5d78284001954c3d1f95`; it changes only this evidence-audit document. PR #2 remains OPEN / DRAFT / unmerged.
- The CI runs listed below were executed against the evidence snapshot (`47ad742...`), not the later documentation-only commit. The documentation-only commit has not yet been independently re-run through CI.
- Candidate base: `main` at `d328600877af19d5c364a14abeaa38fed61bce2a`.
- `PRODUCTION_CHECKLIST.md` is unchanged between `main` and this candidate (blob `49d7482eff005e567d6cb83afe0bf63e4c7c4991`).
- The checked-in parser `scripts/ci/check_production_checklist.py` and its unit tests are present. It excludes fenced code examples and fails closed on zero tasks or any open task.
- Latest exact-head CI still reports **0 complete / 120 open**. The first failing requirement is reported at line 15; this is a real unresolved checklist state, not a parser crash or zero-job workflow.

### Latest exact-head CI evidence

| Run | Scope | Result | What it proves |
|---|---|---|---|
| `46853642722` | Organization policy, exact candidate head | FAIL aggregate | Unit tests, Quality Gate, secret scan, project brief, capabilities, structure and test-plan checks succeeded; Production Readiness failed on 120 open tasks; aggregate correctly failed closed. |
| `46853642746` | Root CI, exact candidate head | Core CI Gate PASS; Production Gate FAIL | Structure, contracts, capabilities, branch-name, secret scan, User Guide and root test-job contract succeeded; checklist and Production Gate failed on 120 open tasks. |
| `46853642879` | Runtime build/auth/PostgreSQL contract, exact candidate head | SUCCESS | Disposable PostgreSQL 16 became healthy; init and both additive migrations ran; Runtime integration suite completed with 0 skipped tests; dependency audit reported 0 vulnerabilities; container build and health smoke test passed. |

The organization-policy unit-test job ran the repository Python guardrail suite: **25 tests passed, 0 failed**. The Quality Gate and PR Quality Checks also succeeded on this candidate. A green Runtime CI result proves only the tested candidate and disposable CI environment; it does not prove a live deployment, production database, production proxy configuration, backup/restore, or release readiness.

Some Runtime test logs intentionally contain simulated health-check failure and unsupported semantic-search responses. Their associated assertions passed; those log lines are not evidence of an unexpected CI failure.

### Governance and adversarial boundary

- Repository rulesets API returned an empty list. The branch-protection endpoint returned HTTP 403 (integration permission denied), so branch protection is **UNKNOWN / NOT VERIFIED** in this refresh; do not infer a definitive protection state from the denied request.
- These CI runs are automation evidence only; they do not complete the required internal hostile-verification passes.
- The checklist was not edited, no requirement was marked complete, and no gate was weakened.
- No merge, deployment, live database migration, credential revocation, or Git-history rewrite was performed.
- Provider-side revocation of the previously exposed credential remains unverified. Current-tree redaction is containment, not revocation or history remediation.
- The project-scope conflict and frozen-contract approval requirements remain authority blockers.

### Updated release decision

**NOT APPROVED for merge-to-production or deployment.** Keep PR #2 Draft. The next valid work is requirement-by-requirement evidence mapping and closure of implementation/evidence gaps, while scope-dependent N/A decisions require owner authority. Do not mark checklist items complete merely because related code or tests exist.

## Requirement-level evidence mapping — 2026-12-02

- Added `docs/PRODUCTION_CHECKLIST_EVIDENCE_MATRIX.md` containing one row for each of the **120** real checklist task lines, tied to the exact source line and checklist blob.
- The matrix separates code/test PASS from deployment proof and preserves PARTIAL, OPEN, UNKNOWN, authority-blocked, external-blocked, and pending-scope classifications.
- Candidate CI snapshot: `fb68158b832afef24380007693312c00c26a468c`. Root CI run `46855411241` and organization policy run `46855410267` correctly failed the Production Gate on 0 complete / 120 open; 25 Python guardrail tests passed. Runtime CI `46855410295` passed `npm test --prefix infra` with 0 skipped tests, PostgreSQL 16 integration/migrations, dependency audit (0 vulnerabilities), container build, and health smoke.
- The matrix is an engineering evidence baseline, not a declaration that all assessments are final or a waiver of owner authority. Its new documentation commit will be tested against its exact commit in CI; all earlier CI evidence remains pinned to the snapshot above.
- No source checklist boxes changed. No Runtime contract/schema, production service, database, secret, branch protection, merge, or deployment was changed.


## Current-main verification refresh — 2026-12-02

- Current `main`: `a2ac64f2b6d602059f7a3b2c9f31c7a4e6bc8104`.
- Runtime CI run `46892196352` on that exact SHA: **SUCCESS**; 34 tests passed, 0 skipped; PostgreSQL 16 integration/migrations; dependency audit reported 0 vulnerabilities; Docker Compose environment mapping assertions passed; production container build and health smoke passed.
- Runtime tuning settings are now wired and validated: `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `DB_POOL_MAX`, and `DB_QUERY_TIMEOUT_MS`. REL-002 in the evidence matrix is therefore PASS for code/config behavior. REL-003 remains PARTIAL because the real reverse-proxy topology and trusted client-IP semantics are unknown.
- PR #2 candidate `5e4f3dec04f8a7ac22307c182521ffdd9bf2c662`: Root CI run `46910581627` passed the core CI Gate and failed only the Production Checklist/Production Gate; Organization Policy run `46910581742` passed 38 Python guardrail tests and failed the Production Readiness aggregate because the checklist still has 120 open items; Runtime CI `46910581770`, Quality Gate `46910581580`, and PR Quality `46910581734` succeeded.
- This is a targeted evidence refresh, not a claim that the 120 requirements are complete. No source checklist item was checked, no gate weakened, no contract/schema changed, and no deployment or merge performed.

## Exact-head integration and API-contract reconciliation — 2026-12-03

### Branch and change integrity

- Current Backend `main`: `489d086d38f46165084c7b6c5bf918be83f9fa0a`; `main` was not modified.
- PR #2 head: `03c5498454dbe68986169da0f6bcc31468d8252e`; base is the same current `main` SHA.
- Exact comparison: **52 commits ahead / 0 behind**. The prior one-commit base drift was reconciled in merge commit `03c5498454dbe68986169da0f6bcc31468d8252e`, whose parents are PR head `824c9f1b93341e866f138ec5c8cdd7d61014e11c` and current main `489d086d38f46165084c7b6c5bf918be83f9fa0a`.
- PR #2 remains **OPEN / DRAFT / unmerged**. `mergeable=true` is only GitHub's mergeability calculation, not release approval.

### Adversarial API-contract finding and repair

- The canonical BrainEntry runtime accepts POST without `Idempotency-Key`; an absent header creates the entry without a replay receipt. A supplied valid key enables replay protection; invalid supplied values are rejected.
- `infra/README.md` contained two contradictory statements claiming a missing key was rejected. `infra/src/swagger.json` also marked the header `required: true`.
- Added `infra/test/swagger-contract.test.js`. The first exact-head Runtime CI run `47091109080` produced the expected RED result: **35 tests, 1 failure**, with `actual: true` and `expected: false` for `Idempotency-Key.required`. The failure was the contract mismatch, not test setup.
- Corrected README and OpenAPI: header now `required: false`, 1–255 printable ASCII characters when supplied, with the no-header/non-idempotent behavior explicitly documented. Existing Runtime integration coverage also verifies a no-header request creates the row and does not create an idempotency receipt.
- The earlier NUL/encoding secret-scanner repair remains in the same PR branch and its UTF-16, UTF-32, unknown-NUL, and invalid-UTF-8 tests are part of the Python guardrail suite.

### Fresh exact-head CI evidence

| Run | Result | Exact evidence / boundary |
|---|---|---|
| Push CI `47091347186` | PASS | Secrets, structure, capabilities, contracts, root guardrail test contract, and core CI Gate succeeded. |
| Push Runtime `47091347348` | PASS | **35 tests passed / 0 failed**, PostgreSQL 16 integration, dependency audit 0 vulnerabilities, Compose validation, container build, and smoke test. |
| PR Quality Gate `47091362098` | PASS | Repository quality and secret scan succeeded on exact PR head. |
| PR Quality Checks `47091362067` | PASS | Project Brief and capabilities checks succeeded on exact PR head. |
| PR Runtime `47091362531` | PASS | **35 tests passed / 0 failed**, PostgreSQL 16 integration, dependency audit 0 vulnerabilities, Compose validation, container build, and smoke test. |
| PR Root CI `47091362069` | Core CI Gate PASS; overall FAIL | Production Checklist reports **0 complete / 120 open**; dependent Production Gate correctly fails. |
| Organization Policy `47091362188` | Non-release checks PASS; aggregate FAIL | Python guardrail suite **46 passed / 0 failed**; production-readiness fails on the same **0 complete / 120 open** checklist. |

### Governance and release boundary

- Source checklist remains **0/120 complete / 120 open**. The evidence inventory remains 66 PASS / 24 PARTIAL / 20 OPEN / 3 UNKNOWN / 1 BLOCKED_AUTHORITY / 1 BLOCKED_EXTERNAL / 4 N/A_PENDING_AUTHORITY / 1 N/A. No row or checkbox was reclassified by this CI refresh.
- Formal GitHub review submissions: **0**; inline review threads: **0**. Independent human review is not required under the current workflow directive; internal hostile verification is the review method and remains PARTIAL until each pass is recorded.
- Branch protection remains **UNKNOWN** because the connected integration received HTTP 403 for the permissioned endpoint.
- No merge, production deployment, live migration, credential rotation/revocation, DNS/TLS change, monitoring deployment, or backup/restore exercise was performed.

**Disposition: NOT APPROVED for merge-to-production or deployment.** Keep PR #2 Draft/Open. The code-level contract correction is verified in disposable CI, but the 120-item production gate, internal hostile verification, authority decisions, and real-environment proofs remain open.

## Exact-head verification and evidence-integrity repair — 2026-12-03 (PR head `62bc18c`)

### Branch and release state

- Backend `main`: `489d086d38f46165084c7b6c5bf918be83f9fa0a` (unchanged).
- PR #2 head: `62bc18cbb9ad48f88f9d96e07e0ca20185bd2a6b`; base is current `main`; exact comparison: **58 ahead / 0 behind**.
- PR #2 remains **OPEN / DRAFT / unmerged**. Formal reviews and inline review threads: **0 / 0**.

### Verified work since the prior snapshot

- `scripts/ci/scan_secrets.py` now scans UTF-16/UTF-32 BOM-marked supported files and fails closed on unknown NUL-containing or invalidly encoded text files. Tests cover UTF-16, UTF-32, unknown-NUL, and invalid UTF-8.
- `infra/README.md` and `infra/src/swagger.json` now agree with Runtime behavior: BrainEntry `Idempotency-Key` is optional; when absent, create is non-idempotent and produces no idempotency receipt. `infra/test/swagger-contract.test.js` guards the OpenAPI contract.
- Runtime integration tests now cover 13 invalid BrainEntry request bodies and verify structured HTTP 400 responses without new `brain_entries` rows or idempotency receipts. This strengthens REL-012 but does not close query/read/search or legacy route validation gaps; REL-012 remains PARTIAL.
- `guides/QUICK_START.md` now documents the unauthenticated health endpoints and a source-aligned FAQ for API scope, auth errors, rate limits, optional idempotency, and conflicts. The exact-head User Guide check passed. Matrix REL-109 is PASS; REL-110 remains OPEN because no authorized support owner/contact exists.
- A matrix-evidence edit temporarily caused `test_type_check_evidence_describes_actual_typed_validation` to fail because its REL-012 evidence text no longer named `validateBrainEntryInput` / `typeof` / `Array.isArray`. The exact failing assertion was observed. Restoring those verified source references in the matrix (without changing the test or status) returned the 46-test Python guardrail suite to green.

### Exact-head CI evidence

| Run | Result | Exact scope / boundary |
|---|---|---|
| Push CI `47092824074` | PASS | Structure, contracts, capabilities, secrets scan, 46 Root guardrail tests, and core CI Gate. |
| Push Runtime `47092823838` | PASS | Runtime and PostgreSQL contract, dependency audit, Compose validation, container build, and smoke test. |
| PR Runtime `47092833696` | PASS | **36 tests passed / 0 failed / 0 skipped**, PostgreSQL 16, dependency audit 0 vulnerabilities, Compose validation, container build and smoke test. Disposable CI only. |
| PR Quality Gate `47092833521` | PASS | Repository quality and secret scanning. |
| PR Quality Checks `47092833790` | PASS | Project Brief and capabilities checks. |
| PR Root CI `47092834174` | Core CI Gate PASS; overall FAIL | Production Checklist reports **0 complete / 120 open**; Production Gate correctly fails. |
| Organization Policy `47092834008` | Non-release checks PASS; aggregate FAIL | Python guardrail suite **46 passed / 0 failed**; production-readiness fails on the same **0 complete / 120 open** checklist. |

### Current checklist and evidence inventory

- Source checklist remains **0 complete / 120 open**. No checkbox was changed, waived, or reclassified.
- Current evidence inventory: **67 PASS / 24 PARTIAL / 19 OPEN / 3 UNKNOWN / 1 BLOCKED_AUTHORITY / 1 BLOCKED_EXTERNAL / 4 N/A_PENDING_AUTHORITY / 1 N/A = 120**.
- PASS remains narrowly scoped to the cited behavior/test. It does not mean the corresponding source checklist item is complete or that a live environment is ready.
- `REL-012` remains PARTIAL; 13 invalid BrainEntry HTTP body cases are now covered, but query/read/search and legacy route validation are incomplete. `REL-016` remains OPEN pending owner-approved nested metadata bounds. `REL-109` is now PASS; `REL-110` remains OPEN.
- The checklist and production-readiness failures are intentional. Do not mark the checklist complete, lower thresholds, or bypass the gate to obtain a green aggregate.

### Environment, authority, and non-actions

- Branch protection remains UNKNOWN because the connected integration received HTTP 403 for the permissioned endpoint.
- No independent human reviewer is required; internal hostile verification is the designated review method.
- No merge to main, live migration, credential rotation/revocation, DNS/TLS update, monitoring deployment, backup/restore exercise, or Staging/Production deployment was performed.

**Disposition: NOT APPROVED for merge-to-production or deployment.** Keep PR #2 Draft/Open. The exact-head engineering checks pass, but the 120-item release gate, authority decisions, internal hostile verification, and live-environment evidence remain outstanding.


## Exact-head legacy query validation repair — 2026-12-03 (PR #2 head `982f5cdf742a018571bea732aafe4f4dc4ad5662`)

### Scope and hostile finding

- Backend `main`: `489d086d38f46165084c7b6c5bf918be83f9fa0a` (unchanged).
- PR #2 is OPEN / DRAFT / unmerged; exact comparison to current main: **62 commits ahead / 0 behind**.
- Hostile review found that legacy `/memory/recent` and `/memory/search` used `parseInt(...)` followed by clamping/defaulting. That accepted or silently transformed malformed values such as zero, a fractional value, a numeric prefix with suffix, or values above the documented maximum. The OpenAPI contract specifies an integer range of 1–100.
- Test-first commit `1e1ea06521365f6b04a6b158c6803faa3feaa0e7` added the regression matrix. PR Runtime run `47095076703` demonstrated the expected red result: `/memory/recent?limit=0` was accepted instead of returning HTTP 400.
- Implementation commit `f850a7e73f5f69ac65a87ec6aadcb5852aa292dc` adds a strict `parseMemoryLimit` parser and applies it to both legacy read routes. Omitted values retain the previous route-specific defaults (10 and 20); valid integer values 1–100 are accepted; malformed, duplicate, non-integer, zero, and out-of-range values return HTTP 400. No data model, auth, persistence, API path, or OpenAPI limit was changed.
- Follow-up commit `982f5cdf742a018571bea732aafe4f4dc4ad5662` adds adversarial LF/CR query cases. They are rejected by the existing parser; no speculative parser change was made.

### Exact-head verification

| Check | Exact evidence | Result and boundary |
|---|---|---|
| PR Runtime Build and Contract CI | run `47095555794`, exact head `982f5cd` | **37 passed / 0 failed / 0 skipped**, PostgreSQL 16 disposable service; dependency audit 0 vulnerabilities; Compose validation, production container build, and health smoke passed. |
| Root CI | run `47095555865` | Core CI Gate PASS; overall FAIL because source checklist is **0 complete / 120 open**; Production Gate correctly fails. |
| Organization Policy | run `47095555809` | Python guardrail suite **46 passed / 0 failed**; non-release policy jobs PASS; production readiness and aggregate gate correctly fail on **0/120**. |
| Quality Gate / Repository Quality and Secret Scan | runs `47095555705` / `47095555818` | PASS within the scope of those quality and secret-scan jobs. |

### Residual gaps and release decision

- `REL-012` remains **PARTIAL**. The new legacy query-limit coverage does not complete canonical/legacy query and filter combinations, malformed UUID coverage, or the legacy append field-type matrix. The 13 invalid BrainEntry body cases remain covered.
- `REL-016` remains **OPEN** until approved nested metadata depth, key-count, per-value length, and aggregate-size bounds are defined; no arbitrary numeric limits were introduced.
- The evidence inventory remains **67 PASS / 24 PARTIAL / 19 OPEN / 3 UNKNOWN / 1 BLOCKED_AUTHORITY / 1 BLOCKED_EXTERNAL / 4 N/A_PENDING_AUTHORITY / 1 N/A = 120**. The source checklist remains **0 complete / 120 open**. No checkbox, release threshold, or status was weakened.
- Root `Lint & Test` reports a successful job, but the root Node setup/install/lint/test steps are **SKIPPED** because there is no root `package.json`; this is not proof of a real linter. `REL-092` and `REL-097` remain OPEN.
- Formal human-review submissions: **0** (not a release prerequisite); internal hostile verification remains PARTIAL. Branch protection remains UNKNOWN (permission endpoint HTTP 403). No merge, live migration, credential rotation/revocation, DNS/TLS update, monitoring deployment, backup/restore, rollback rehearsal, or Production/Staging deployment was performed.

**Disposition: NOT APPROVED for merge-to-production or deployment.** Keep PR #2 Draft/Open. All code-level evidence above is limited to the exact source and disposable CI environment.


## Exact-head Legacy/Canonical filter-boundary repair — 2026-12-03 (code/test candidate `ab5f2025185827a3f59f0f0edb83419fd16b8210`)

### Hostile finding and TDD evidence

- Backend `main`: `489d086d38f46165084c7b6c5bf918be83f9fa0a` (unchanged); PR #2 remains OPEN / DRAFT / unmerged and is **65 commits ahead / 0 behind**.
- Source comparison found a filter-parity defect: Canonical Brain recent/search routes rejected an explicitly supplied empty `type`, but Legacy `/memory/recent` used `if (type && ...)`, which treated `?type=` as an omitted filter. The published `MemoryType` is an enum, so an empty supplied value is invalid.
- Test-only commit `0d7ff7551d3c721311d2e7aa992bed26e67ca203` added a public HTTP regression test spanning Legacy and Canonical empty/repeated enum filters, repeated Canonical tags, malformed UUID, valid enum filters, and store-count invariance. PR Runtime run `47097540144` observed the expected red result: `empty legacy Memory type` did not return HTTP 400. PostgreSQL setup completed; failure was the expected assertion, not an environment/setup error.
- Minimal implementation commit `ab5f2025185827a3f59f0f0edb83419fd16b8210` changes the Legacy filter check to validate whenever `type !== undefined`, and rejects non-string or non-enum values. Omitted filter behavior and all API/schema/data/auth contracts remain unchanged.

### Exact-head verification

| Check | Exact evidence | Result and boundary |
|---|---|---|
| PR Runtime Build and Contract CI | run `47097729253`, exact code/test candidate `ab5f202` | **38 passed / 0 failed / 0 skipped**, PostgreSQL 16 disposable service; dependency audit 0 vulnerabilities; Compose validation, production container build, and health smoke passed. |
| Root CI | run `47097729235` | Core CI Gate PASS; overall FAIL because source checklist is **0 complete / 120 open**; Production Gate correctly fails. |
| Organization Policy | run `47097729231` | Python guardrail suite **46 passed / 0 failed**; non-release policy jobs PASS; production readiness and aggregate gate correctly fail on **0/120**. |
| Quality Gate / Repository Quality and Secret Scan | runs `47097729165` / `47097729216` | PASS within the scope of those quality and secret-scan jobs. |

### Residual gaps and release decision

- `REL-012` remains **PARTIAL**. The latest HTTP suite now covers the above filter boundaries, 13 invalid BrainEntry POST bodies, and 10 malformed `limit` forms on both Legacy read routes. It does not complete the entire Legacy `/memory/search` q/tag matrix or all invalid Legacy append `type`/`content`/`tags`/`refs` combinations.
- `REL-016` remains **OPEN** until approved nested metadata depth, key-count, per-value length, and aggregate-size bounds are defined; no arbitrary numeric limits were introduced.
- The evidence inventory remains **67 PASS / 24 PARTIAL / 19 OPEN / 3 UNKNOWN / 1 BLOCKED_AUTHORITY / 1 BLOCKED_EXTERNAL / 4 N/A_PENDING_AUTHORITY / 1 N/A = 120**. The source checklist remains **0 complete / 120 open**. No checkbox, release threshold, or status was weakened.
- Root `Lint & Test` is a successful workflow job, but the root Node setup/install/lint/test steps are **SKIPPED** because no root `package.json` exists; this is not proof of a real linter. `REL-092` and `REL-097` remain OPEN.
- Formal GitHub review submissions: **0**; inline review threads: **0** (not a release prerequisite under the current workflow directive). Internal hostile verification remains PARTIAL; branch protection remains UNKNOWN (permission endpoint HTTP 403). No merge, live migration, credential rotation/revocation, DNS/TLS update, monitoring deployment, backup/restore, rollback rehearsal, or Production/Staging deployment was performed.

**Disposition: NOT APPROVED for merge-to-production or deployment.** Keep PR #2 Draft/Open. All code-level evidence above is limited to the exact source and disposable CI environment.


## Evidence-integrity regression and wording repair — 2026-12-03

- The documentation refresh at `2cfbc2d5aa8e22f6f0b554b1af162d4233fa1571` triggered the repository's existing 46-test Python guardrail suite. That suite found one failed assertion: `test_type_check_evidence_describes_actual_typed_validation` could no longer find the normalized source terms `typeof` and `Array.isArray` in the `REL-012` evidence description.
- Root cause was documentation wording only: the row summarized the validator as “type/shape checks” rather than preserving the concrete source guards that the evidence-integrity test requires.
- The evidence text has been corrected to state that `validateBrainEntryInput` uses `typeof` and `Array.isArray`. The test file, assertion strength, source implementation, and `REL-012 = PARTIAL` status are unchanged.
- The exact-head verification for this wording repair must confirm the complete Python guardrail suite returns to 46/46; until that run completes, this note records the repair but does not claim verification.


## Legacy Memory append invalid-input coverage — 2026-12-03 (exact candidate `cdffc72117b368a9f35a8418d06d3d1a30739e9b`)

- Added a coverage-only PostgreSQL HTTP test for 17 invalid `POST /memory/append` bodies: non-string/unsupported/empty type; non-string/empty/oversized content; non-array/null tags and refs; non-string or oversized array members; over-limit collection counts; and array request body.
- Each request includes a unique valid `Idempotency-Key` to make unintended receipt writes observable. The test snapshots both `memory` and `memory_idempotency` row counts before and after the matrix and requires exact equality. No Runtime production code, API contract, schema, auth, or data model changed in this coverage-only step.
- Exact PR Runtime run `47098674321`: **39 passed / 0 failed / 0 skipped**, PostgreSQL 16; dependency audit 0 vulnerabilities; Docker Compose validation, container build, and health smoke passed.
- Root CI run `47098674268`: core CI Gate PASS; overall failure remains the intentional **0 complete / 120 open** Production Checklist gate. Organization Policy run `47098674376`: **46 Python guardrail tests passed**; all non-release checks passed; production-readiness/aggregate gate still fail on 0/120.
- `REL-012` remains **PARTIAL** because broader Legacy `/memory/search` q/tag filter boundaries and some other query combinations remain incomplete. `REL-016` remains OPEN pending owner-approved nested metadata bounds.
- Evidence inventory remains **67 PASS / 24 PARTIAL / 19 OPEN / 3 UNKNOWN / 1 BLOCKED_AUTHORITY / 1 BLOCKED_EXTERNAL / 4 N/A_PENDING_AUTHORITY / 1 N/A = 120**. No independent human review is required; internal hostile verification remains PARTIAL. No merge, live migration, credential rotation/revocation, DNS/TLS update, monitoring deployment, backup/restore, rollback, or Production/Staging deployment was performed.

**Disposition: NOT APPROVED for merge-to-production or deployment.** Keep PR #2 Draft/Open.


## Legacy Memory search query-boundary coverage — 2026-12-03 (exact source/test candidate `7de00c0b5de7c0e23885d5da9a7f07682215c6df`)

### Hostile source review and change scope

- Current Backend `main`: `489d086d38f46165084c7b6c5bf918be83f9fa0a`; it was not modified. The exact source/test candidate compares **71 commits ahead / 0 behind**.
- The latest candidate commit changes only `infra/test/runtime.integration.test.js`; it does not change Runtime production code, Swagger/OpenAPI, database migrations, API paths, authentication, or persistence.
- Review of the Legacy `/memory/search` handler and OpenAPI contract confirmed that `q` and `tag` are optional string parameters with maximum lengths 500 and 255 and no `minLength`. Accordingly, empty supplied values remain accepted as documented optional-filter behavior. Repeated, array-shaped, object-shaped, and over-length values are rejected.
- The new HTTP test covers 8 invalid q/tag forms (repeated q/tag, array q/tag, object q/tag, and over-length q/tag) and 4 valid boundaries (empty q, empty tag, q at 500 characters, and tag at 255 characters). It also snapshots the Legacy Memory row count and verifies search requests do not mutate it.
- This is a coverage-only commit, not a red-green production bug fix. No test assertion was weakened and no implementation behavior was changed.

### Exact-candidate CI evidence

| Check | Exact evidence | Result and boundary |
|---|---|---|
| PR Runtime Build and Contract CI | run `47099573857`, exact candidate `7de00c0` | **40 passed / 0 failed / 0 skipped**, PostgreSQL 16 disposable service; dependency audit 0 vulnerabilities; Compose validation, production container build, and health smoke passed. |
| Root CI | run `47099573821` | Core CI Gate PASS; overall FAIL because the source checklist is **0 complete / 120 open**; Production Gate correctly fails. Root Node Setup/Install/Lint/Test steps were SKIPPED because no root `package.json` exists. |
| Organization Policy | run `47099574031` | **46 Python guardrail tests passed**; non-release policy jobs PASS; production-readiness and aggregate gate correctly fail on **0/120**. |
| Quality Gate / PR Quality Checks | runs `47099573872` / `47099574335` | PASS within the scope of those quality checks. |

### Residual gaps and release decision

- `REL-012` remains **PARTIAL**. Input-shape and size boundaries for Legacy `/memory/search` are now covered, but exact q-only substring, tag-only exact-match, combined q-and-tag conjunction, and negative search-result semantics still need explicit HTTP assertions.
- `REL-016` remains **OPEN** until approved nested metadata depth, key-count, per-value length, and aggregate-size bounds are defined.
- The evidence inventory remains **67 PASS / 24 PARTIAL / 19 OPEN / 3 UNKNOWN / 1 BLOCKED_AUTHORITY / 1 BLOCKED_EXTERNAL / 4 N/A_PENDING_AUTHORITY / 1 N/A = 120**. The source checklist remains **0 complete / 120 open**. No checkbox, release threshold, or status was weakened.
- Root lint evidence remains absent: root Node setup/install/lint/test steps were skipped, and `infra/package.json` has no lint script. `REL-092` and `REL-097` remain OPEN.
- Formal human-review submissions: **0** (not a release prerequisite); internal hostile verification remains PARTIAL. Branch protection remains UNKNOWN (permission endpoint HTTP 403). PR #2 remains OPEN / DRAFT / unmerged.

**Disposition: NOT APPROVED for merge-to-production or deployment.** No merge, live migration, credential rotation/revocation, DNS/TLS update, monitoring deployment, backup/restore, rollback rehearsal, Staging, or Production deployment was performed.


## Legacy Memory search result semantics and test-rate isolation — 2026-12-03 (exact candidate `3483aa539e7c1b2c760066dd39c845ce6171b365`)

### Search contract coverage

- Added one real HTTP/PostgreSQL integration test for Legacy `GET /memory/search`.
- Three fixtures are created through the actual `POST /memory/append` route with unique idempotency keys and unique content/tags. The test verifies the API returns three distinct IDs before searching.
- Assertions prove: (1) q-only case-insensitive substring results include exactly two fixture rows; (2) tag-only results match exactly the complete stored tag; (3) q plus tag uses conjunction and returns exactly the intersection; (4) tag-prefix lookalikes do not match; and (5) missing q and missing tag return empty arrays. The row count remains exactly three after all searches.
- This is test-only characterization of existing query behavior. The Runtime SQL handler, API schema, database migrations, authentication, and response format were not changed.
- The earlier boundary test remains in place: 8 malformed repeated/array/object/over-length q/tag forms return 400, while 4 documented optional/maximum-length values return 200.

### Hostile failure analysis and test harness correction

- First execution with the expanded test, exact run `47101697493` on commit `550155022953b0dd809793635d23c38a86ca0a71`, reported **39 passed / 2 failed**. The new search semantics test itself passed. A later existing append assertion failed with HTTP 429 rather than 201.
- Root cause was traced to the single shared API server in `runtime.integration.test.js`: the default rate-limit window is 60 seconds with a maximum of 100 requests; the expanded integration suite exceeded that request budget before its final store-isolation test.
- The test harness now sets `RATE_LIMIT_MAX=1000` only before requiring the app in `runtime.integration.test.js`. This remains a bounded test-only override and leaves all Runtime/Production defaults unchanged. Separate `auth.test.js:196-230` tests spawn their own child process with `RATE_LIMIT_MAX=1` and `RATE_LIMIT_WINDOW_MS=60000`, asserting a 401 followed by 429 on both `/memory/recent` and `/api/brain/recent`.
- The exact corrected candidate Runtime run `47102000342` completed **41 passed / 0 failed / 0 skipped**. PostgreSQL 16 service, locked dependency installation, dependency audit (0 vulnerabilities), Compose configuration validation, production container build, and health smoke all succeeded.

### Exact-candidate gates

| Check | Run | Result |
|---|---:|---|
| PR Runtime Build and Contract CI | `47102000342` | **SUCCESS** — 41/41 tests; no skipped tests; PostgreSQL 16; 0 dependency vulnerabilities; Compose, image build, health smoke passed. |
| Root CI | `47102000327` | Core CI Gate SUCCESS; overall FAILURE only because the source checklist reports **0 complete / 120 open** and Production Gate correctly fails. |
| Organization Policy | `47102000419` | **46 Python guardrail tests passed**; non-release jobs PASS; production-readiness and aggregate gate correctly fail on **0/120**. |
| Quality Gate / PR Quality Checks | `47102000414` / `47102000382` | SUCCESS. |

The root `Lint & Test` job reports a successful job outcome but its Node Setup, dependency install, lint, and test steps are all SKIPPED because the repository root has no `package.json`. `infra/package.json` has no lint script either. No linter execution is claimed; REL-092 and REL-097 remain OPEN.

### Residual state and disposition

- `REL-012` remains **PARTIAL**. This slice closes the Legacy Memory search q/tag result semantics, not the complete API-wide type/shape/input matrix.
- `REL-016` remains **OPEN** until approved metadata depth, key-count, per-value length, and aggregate-size bounds are defined.
- Evidence inventory remains **67 PASS / 24 PARTIAL / 19 OPEN / 3 UNKNOWN / 1 BLOCKED_AUTHORITY / 1 BLOCKED_EXTERNAL / 4 N/A_PENDING_AUTHORITY / 1 N/A = 120**. Source checklist remains **0 complete / 120 open**; no checkboxes were changed, waived, or reclassified.
- Backend `main` remains `489d086d38f46165084c7b6c5bf918be83f9fa0a` and unmodified. Current PR candidate compares **74 ahead / 0 behind**. PR #2 remains OPEN / DRAFT / unmerged.
- Formal human-review submissions remain **0** (not a release prerequisite); internal hostile verification remains PARTIAL. Branch protection remains UNKNOWN because the permission API returned HTTP 403.
- Hub integration remains pinned to Backend `main` `489d086d38f46165084c7b6c5bf918be83f9fa0a`; its separate one-test integration run verifies `main`, not this candidate branch.

**Disposition: NOT APPROVED for merge-to-production or deployment.** No main merge, live migration, credential rotation/revocation, DNS/TLS update, monitoring deployment, external backup/restore, rollback rehearsal, Staging, or Production deployment was performed.


## Exact PR-head verification after Legacy search semantic coverage — 2026-12-03

- Pre-refresh PR HEAD: `1d0e2916d18b6249622a5ec389a3ac2a12b9480a`; current Backend `main`: `489d086d38f46165084c7b6c5bf918be83f9fa0a`; compare: **75 ahead / 0 behind**. The current audit-document refresh is a child commit and is documentation-only.
- Runtime Build and Contract CI run `47102896533` on that exact pre-refresh HEAD: **41 passed / 0 failed / 0 skipped**. PostgreSQL 16 integration, dependency audit (0 vulnerabilities), Compose configuration validation, production container build, and health smoke succeeded.
- Quality Gate `47102896464` and PR Quality Checks `47102896451`: SUCCESS.
- Organization Policy `47102896447`: 46 Python guardrail tests passed; all non-release policy jobs passed; `ci:production-readiness` and aggregate `ci:gate` correctly failed because the checklist is 0 complete / 120 open.
- Root CI `47102896445`: branch, secrets, guide, contracts, capabilities, structure and Core CI Gate passed; `Check Production Checklist` failed on 0/120 and Production Gate failed dependently. Root Node setup/install/lint/test steps were skipped, so no real lint run is claimed.
- The four documentation files refreshed by this follow-on commit keep REL-012 PARTIAL, REL-016 OPEN, REL-092/097 OPEN, and Production NOT APPROVED. No source checklist items were checked, waived, deleted, or reclassified.
