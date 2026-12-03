# Project State: Master_Brain

**Snapshot date:** 2026-12-03  
**Repository:** `mohammadrezayaghoobi123-dev/Master_Brain`  
**Status:** Active development; Production release not approved

## 1. Project Goal

The repository maintains organization-wide policy and governance controls and contains an executable persistent-memory API. This is the observed as-built state of the repository, not an owner-approved expansion of product scope.

## 2. Scope: As Built vs. Authority

| Area | Observed state | Authority / release status |
|---|---|---|
| Governance and policy | Policies, templates, capabilities, test plans, CI and quality gates exist | Active |
| Runtime API | Node.js 26 / Express service exists under `infra/` | Implemented in source; product-scope authority still needs reconciliation |
| Persistence | PostgreSQL 16 schema contains separate legacy Memory and canonical BrainEntry tables and receipt tables | Implemented; no unified-store migration claimed |
| API contracts | Generic placeholders remain in `CONTRACTS/api_contract.md` | Frozen; requires authorized contract update before API redesign |
| Data contracts | Generic examples/placeholders remain in `CONTRACTS/data_contract.md` | Frozen; requires authorized contract update before schema redesign |
| Authentication | Shared static Bearer token from environment, fail-closed at startup | Frozen; no expiry or per-user authorization proven |
| Frontend | Quick Start states that browser login, dashboard, and profile screens are not provided | Not present in this repository snapshot |
| Deployment | Compose exposes local API on `127.0.0.1:8080` | Local workflow only; Production deployment unverified |

## 3. Technology Snapshot

| Component | Current implementation |
|---|---|
| Runtime | Node.js 26, Express 4.22.3 |
| Database | PostgreSQL 16 |
| Database client | pg 8.23.1 with a bounded connection pool |
| Logging | Pino 10.4.0 and pino-http 11.0.0 |
| Rate limiting | express-rate-limit 8.7.5 |
| API documentation | swagger-ui-express 5.0.1 and `infra/src/swagger.json` |
| Container | Node 26 Alpine image; non-root runtime user |
| Local orchestration | Docker Compose; API port bound to loopback |

## 4. Runtime Data Boundaries

The legacy `/memory/*` API writes to `memory` and uses `memory_idempotency`. The canonical `/api/brain/*` API writes to `brain_entries` and uses `brain_entry_idempotency`. These namespaces are intentionally separate in the current implementation. Cross-surface synchronization, migration of legacy rows, unified visibility, and conflict reconciliation are not established.

## 5. Current Verification Snapshot

| Evidence | Exact revision / run | Result | Boundary |
|---|---|---|---|
| Backend `main` | `489d086d38f46165084c7b6c5bf918be83f9fa0a` | Current main; unchanged | No write was made to main. |
| PR #2 | Pre-refresh PR HEAD `1d0e2916d18b6249622a5ec389a3ac2a12b9480a`; Runtime test changes last made at `3483aa539e7c1b2c760066dd39c845ce6171b365` | OPEN / DRAFT / unmerged; 75 commits ahead, 0 behind at pre-refresh HEAD | The current evidence-only update is a child of the verified HEAD; the branch remains based on current `main` (`489d086d...`). |
| PR Runtime Build and Contract CI | run `47102896533` on exact pre-refresh PR HEAD `1d0e2916` | PASS; 41 tests, 0 failed / 0 skipped; PostgreSQL 16; dependency audit 0 vulnerabilities; Compose validation; container build and health smoke | The following documentation-only commit does not alter Runtime behavior; CI evidence remains from the verified parent. |
| Repository Python guardrails | Organization-policy run `47102896447`, unit job | PASS; 46 tests, 0 failed | Guardrail tests only; does not satisfy release readiness. |
| Quality Gate / PR Quality Checks | runs `47102896464` / `47102896451` | PASS | Repository quality and PR quality checks only. |
| Root PR CI | run `47102896445` | Core CI Gate PASS; overall FAIL because 0/120 checklist items are complete; Production Gate FAIL | The fail-closed release gate is working as configured. |
| Organization Policy | run `47102896447` | Non-release checks and guardrail unit tests PASS; production-readiness and aggregate gate FAIL on 0/120 | No gate was bypassed or weakened. |
| Root Node lint/test execution | Root CI run `47102896445`, `Lint & Test` job | Node setup, dependency install, lint, and test steps SKIPPED because no root `package.json` exists | This is not a real lint/test pass. `infra/package.json` also has no lint script; REL-092 and REL-097 remain OPEN. |
| Production checklist | current source `PRODUCTION_CHECKLIST.md` | 0/120 complete; 120 open | No checkboxes were modified, waived, or reclassified. |
| Evidence matrix | current `docs/PRODUCTION_CHECKLIST_EVIDENCE_MATRIX.md` | 67 PASS / 24 PARTIAL / 19 OPEN / 3 UNKNOWN / 1 BLOCKED_AUTHORITY / 1 BLOCKED_EXTERNAL / 4 N/A_PENDING_AUTHORITY / 1 N/A | PASS is limited to cited source/test behavior; it does not mark checklist items complete. |
| Internal hostile review | Recorded adversarial verification passes | PARTIAL | Source, contract, and CI evidence have been challenged; deployed runtime, concurrency, and live-environment proofs remain open. No independent human reviewer is required under the current workflow directive. |
| Branch protection | GitHub API permission response | UNKNOWN | Connected integration received HTTP 403; protection is neither confirmed enabled nor disabled. |
| Production deployment | No independently verifiable live environment | UNKNOWN | DNS/TLS, live secrets, production traffic, backup/restore, monitoring, and rollback remain unverified. |

Pre-refresh PR HEAD `1d0e2916d18b6249622a5ec389a3ac2a12b9480a` was based on current Backend `main` `489d086d38f46165084c7b6c5bf918be83f9fa0a` (75 ahead / 0 behind); no write occurred to `main`. This evidence-only update is a child of that verified HEAD and does not change Runtime behavior. The latest Runtime test-source changes are at `3483aa539e7c1b2c760066dd39c845ce6171b365`; exact runtime CI run `47102896533` on pre-refresh HEAD passed 41/41. PR #2 remains Draft/Open. `REL-012` remains PARTIAL: exact Runtime evidence covers 13 invalid BrainEntry bodies, 10 malformed Legacy `limit` forms on both read routes, empty/repeated Legacy and Canonical enum filters, repeated Canonical tags, malformed UUIDs, 17 invalid Legacy `/memory/append` bodies with row/receipt count invariance, 8 invalid plus 4 valid Legacy `/memory/search` q/tag input boundaries, and real-result assertions for q-only substring match, exact tag match, q-and-tag conjunction, tag-prefix rejection, and unmatched q/tag results. Search fixture rows remain unchanged by search. The integration harness uses `RATE_LIMIT_MAX=1000` only for its shared test server to avoid exhausting the default 100-request window; `auth.test.js` independently verifies both API route families still return 429 after the first request with limit 1. This is a test-only setting, not a Runtime or Production change. `REL-016` remains OPEN pending owner-approved nested metadata bounds. `REL-092`/`REL-097` remain OPEN because no real linter ran. `REL-109` is PASS based on the source-aligned Quick Start FAQ; `REL-110` remains OPEN because no support owner/contact is authorized.

**Release decision: NOT APPROVED for Production.** Keep PR #2 Draft/Open until the 120 requirements have evidence-backed closure or formally authorized scope dispositions, internal hostile verification is recorded for the exact candidate, and real deployment controls are verified.

## 6. Frozen Decisions

The following remain frozen under the repository's authorization policy:

- API paths and names in `CONTRACTS/api_contract.md`.
- Database tables and fields in `CONTRACTS/data_contract.md`.
- Authentication mechanism.
- Core data models.

This documentation update does not modify these decisions. It does not approve any new endpoint, table, field, auth mode, or runtime product scope.

## 7. Release Gate

**Decision: NOT APPROVED for Production.**

The root `PRODUCTION_CHECKLIST.md` contains 120 actual tasks and none are marked complete. No item is checked, waived, or reclassified by this snapshot. Source code and disposable CI evidence do not substitute for production environment evidence.

## 8. Next Engineering Steps

1. Keep PR #2 Draft/Open; do not merge to Production while the 120-item release gate is failing.
2. Close the 19 OPEN matrix requirements one by one with an implementation owner, exact exit test, and dependency; preserve UNKNOWN and authority-blocked items.
3. Obtain the required owner decision for the discrepancy between the governance-only Project Brief and the implemented Runtime service, and for all scope-dependent N/A classifications.
4. Verify provider-side credential revocation/rotation and repository-history exposure independently; current-tree redaction is not revocation.
5. Verify an approved hosting topology, DNS/TLS, reverse-proxy client identity, live secret configuration, database migration, backup/restore, monitoring, and rollback in a real non-production environment.
6. Complete and record the internal hostile-verification passes against the exact candidate, and verify branch protection/rulesets with a permissioned GitHub connection. Branch protection remains UNKNOWN until the required read access is available.

## 9. Changelog

| Date | Change |
|---|---|
| 2026-12-02 | Replaced the empty template snapshot with repository facts and explicit evidence boundaries; no API, data, authentication, or production checklist changes. |
| 2026-12-02 | Refreshed stale PR/base and Runtime CI references against current main; preserved the 120-item release block. |
| 2026-12-03 | Reconciled PR #2 to current main, corrected the optional BrainEntry idempotency documentation/OpenAPI contract, added a regression test, and refreshed exact-head CI evidence; Production remains blocked at 0/120. |
| 2026-12-03 | Added exact-head evidence for invalid BrainEntry input validation and Quick Start FAQ; repaired REL-012 traceability test regression without weakening assertions; refreshed the release snapshot at `62bc18c`. |
| 2026-12-03 | Added test-first strict legacy `limit` validation for `/memory/recent` and `/memory/search`; verified 37/37 Runtime tests on PostgreSQL 16, preserved the 0/120 Production block, and refreshed exact-head evidence at `982f5cd`. |
| 2026-12-03 | Added test-first Legacy/Canonical filter and UUID boundary coverage; corrected empty Legacy `type` filter handling; verified 38/38 Runtime tests on PostgreSQL 16 and refreshed `REL-012` without upgrading its PARTIAL status. |
| 2026-12-03 | Restored the explicit `typeof` / `Array.isArray` source references required by the evidence-integrity guardrail; kept its assertions and REL-012 PARTIAL status unchanged. |
| 2026-12-03 | Added 17 Legacy `/memory/append` invalid-input regression cases with row/receipt count invariance; verified 39/39 Runtime tests on PostgreSQL 16; preserved REL-012 PARTIAL and the 0/120 Production block. |
| 2026-12-03 | Added 8 invalid and 4 valid Legacy `/memory/search` q/tag boundary cases; verified 40/40 Runtime tests on PostgreSQL 16; refreshed evidence without changing Runtime behavior or the 0/120 Production block. |
| 2026-12-03 | Added Legacy `/memory/search` result assertions for q substring, exact tag, AND semantics and negative matches; isolated the integration suite's shared rate-limit budget without changing Runtime policy; verified 41/41 Runtime tests on PostgreSQL 16. |
