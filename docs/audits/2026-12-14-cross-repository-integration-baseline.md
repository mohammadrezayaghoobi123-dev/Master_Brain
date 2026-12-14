# Master Brain Cross-Repository Integration Baseline

**Date:** 2026-12-14  
**Status:** Read-only architecture audit; remediation plan only  
**Branch:** `audit/cross-repo-integration-baseline-20261214`  
**Production authorization:** NONE  
**Merge authorization:** NONE  
**Evidence rule:** Findings below are limited to the exact repository files and refs listed. Missing evidence is UNKNOWN, not PASS.

## 1. Scope and inspected evidence

| Repository | Ref | File / evidence | Observed role |
|---|---|---|---|
| `Master_Brain` | `main` | `README.md` blob `188329ca0f41dc4ea2ffdaa562234f64de91130a`; `docs/PROJECT_BRIEF.md` blob `5bad09e333f9ff47b447fba166159b805a7590b3`; `capabilities.yml` blob `b851cda8ae4a7f67a8021e4a811803352476ca28`; `infra/README.md` blob `7c30b48b6e54ea151d954ab07459f7e9d8072780`; `infra/package.json` blob `0411ae0150bc98ec8fa4da1e41cbe75afc9fd75f`; `infra/src/index.js` blob `98e2dbcd320a5280904988041971eac77b6a6a5e`; `infra/src/auth.js` blob `c0ebe53e86a45e0479a37bc375878becb7d1d6d9`; `infra/migrations/001_idempotency.sql` blob `cdf774e607543d3a0f12a8bb6be97955c99dac8a`; `infra/migrations/002_brain_entries_contract.sql` blob `dc71907fbc5ceb18b025489339eb225f25b37032`; `.github/workflows/runtime-ci.yml` blob `21b5cae8ff371e07845def608d08d2c4dbbecf0c` | Governance/policy root **and** an implemented Node.js/Express Brain API runtime backed by PostgreSQL; deployment status not established |
| `Master-Brain-MCP-Hub` | `main` | `README.md` blob `ff87cd81242b0fb04db7fbee13b24c60721118ec`; `CONTRACTS/api_contract.md` blob `dc6013c1bd578cfd9a93aaac0c9664792c590377`; `CONTRACTS/data_contract.md` blob `5e7ba695ee2c7d2d17fe294626342569109bdbfc`; `src/brain/client.ts` blob `847199aa1f0c623749227e5ecb1c4b2132e5d6f2`; `src/index.ts` blob `eeac622af9bb6bdb154fcc2ff4a78796376e1027`; `package.json` blob `e70ca2473cd703f90957bf5ae9450d3540380226` | MCP protocol edge and HTTP client to an external Brain Backend |
| `master-brain-security-engine` | `main` | `README.md` blob `09e0a249a780ed7d53c47b128063734b048523ff` | Intended isolated trusted execution plane; README states bootstrap-only |
| `Chat-gpt` | PR #683 head `69021f3644aa2b1a2b8d60ab0bbc871c90904046` | `docs/architecture/2026-12-10-platform-admission-registry-ledger-integration-contract.md` blob `4065b6c38398f232e3c6c3e306e44eb45efaf494`; PR #683 source/test file inventory | Platform Admission, Scheduler, TenantDirectory, Ledger and Registry integration candidate |
| `Chat-gpt` | PR #693 head `e3cd2bdfd154ab4b7bf8441e4ab5c6fae4ec61a0` | Three documentation-only files in Registry terminalization evidence-quorum work | Design/audit candidate; no runtime terminalization implementation in this PR |

This is a bounded baseline, not a complete inventory of every repository, deployment, environment, secret, or live service. No secrets were read.

## 2. Verified architecture facts

### 2.1 Master_Brain contains both governance and a Brain API runtime; its project brief is stale

`Master_Brain/docs/PROJECT_BRIEF.md` says there is no runtime service, lists endpoints as N/A, and says the repository is not deployable. That statement conflicts with the actual `infra/` subtree:
- `infra/src/index.js` implements an Express Brain API, including `/health`, `/api/brain/health`, `/api/brain/entries`, and the documented Brain read/search/delete routes.
- `infra/src/auth.js` implements fail-closed Bearer-token authentication using `API_TOKEN` and constant-time token comparison.
- `infra/package.json` identifies the runtime package as `brain-api` version `1.0.0`.
- `infra/migrations/001_idempotency.sql` and `002_brain_entries_contract.sql` define PostgreSQL idempotency and canonical BrainEntry storage.
- `infra/README.md` documents Docker Compose installation, migration order, idempotency, runtime configuration, and the explicit limitation that semantic search returns 501 until a semantic retrieval backend exists.
- `.github/workflows/runtime-ci.yml` provisions disposable PostgreSQL 16, runs runtime/integration tests, audits production dependencies, validates Compose, builds a container, and smoke-tests the container.

The inspected `capabilities.yml` still declares only `policy_enforcement` and `template_provision`; it does not register this implemented runtime capability. The workflow proves a CI design exists, not that a production deployment is live or that its operational owner/URL is known.

**Consequence:** The backend source identity is now located: it is `Master_Brain/infra`, not an unidentified separate repository. The remaining UNKNOWN is the live deployment identity/ownership and production runtime state. The Project Brief, capability registry, and runtime implementation are inconsistent and require an approved documentation/capability reconciliation.

### 2.2 MCP Hub is a client/edge, not the memory backend

The MCP Hub README and source describe an MCP stdio server that calls the Brain API through `BRAIN_API_URL`. The backend source has now been located in `Master_Brain/infra`. Protected routes require `BRAIN_API_KEY`, documented as matching backend `API_TOKEN`; the runtime auth middleware enforces a Bearer token and compares it in constant time. Auto-Memory is explicit: a caller must invoke `brain_observe`; stdio MCP does not passively observe the whole conversation. The local SQLite hash store is a deduplication store, not the Brain database.

The Hub package and API contract are versioned `1.1.0`; the backend package is `1.0.0`, and its health response reports the backend package version. That difference is not by itself a compatibility failure: the Hub contract explicitly expects health version `1.0.0`. The inspected backend source implements the canonical BrainEntry route/type surface, and the Hub client derives a deterministic request idempotency key. Historical cross-repository proof exists: Hub PR #44 was merged as `bad5b45e19239afc65785a42d9875ddcdc83ec86`; integration run `46874421627` passed one real Hub-client integration test against immutable Backend commit `a2ac64f2b6d602059f7a3b2c9f31c7a4e6bc8104` and disposable PostgreSQL 16. The current Hub main `07c0a5c392a50fbd1b4adde93be033f406e76243` contains that merge and the effectively-once evidence PR #50; its normal CI run `46992408282` succeeded. The current Hub integration workflow pins Backend main `489d086d38f46165084c7b6c5bf918be83f9fa0a`. Backend main is one documentation-only commit ahead of the tested pin; compare confirms the only changed file is `infra/README.md`, with no runtime source change. The exact current Hub-main/Backend-main pair has now passed the isolated integration workflow: Hub PR #77 run `49295439179` asserted Backend SHA `489d086d38f46165084c7b6c5bf918be83f9fa0a`, provisioned disposable PostgreSQL 16, ran the real Hub client integration including a Backend process restart, and completed successfully. The separate Hub CI run `49295439222` failed only `npm audit --audit-level=moderate` because the repository pins vulnerable `cross-spawn@7.1.0`; Node 22/24/26 typecheck, unit, native SQLite smoke and build jobs passed. A focused fix PR #78 upgrades the override/lockfile to patched `7.1.1`; it remains unverified pending exact-head CI. The runtime README still has one internal optional-key wording contradiction (MB-INT-009), with a focused documentation fix PR #36.

**Consequence:** Backend source identity, API implementation, PostgreSQL schema/migrations and auth implementation are located in `Master_Brain/infra`. Live deployment identity, source-to-deployed-image provenance, backup/restore operation, and end-to-end Hub↔API verification remain UNKNOWN.

### 2.3 Trusted Security Engine is not operationally implemented

Its README defines a strong intended trust boundary: target PR content is untrusted; do not execute it; evidence must bind immutable repository/PR/base/head/policy/scanner/run identity; incomplete evidence is UNKNOWN. The live `main` root contents API returned only `README.md`; `.github/workflows/` and `src/` returned 404 (not found). The README itself says scanner code, workflow dispatch, Sigstore signing, and target-object intake are not implemented.

**Consequence:** This repository is currently a README-only design placeholder, not an independent functioning security verifier or evidence issuer. It must remain UNKNOWN for operational capability until executable source, isolated workflow, immutable intake, provenance, signing/key lifecycle and adversarial tests are implemented and independently verified.

### 2.4 Chat-gpt integration is a separate candidate chain

The inspected Chat-gpt architecture contract establishes distinct authorities for TenantRegistry, TenantDirectory, Platform Scheduler, Platform Admission Signer, OrchestratorLedger, and queue transport. It explicitly rejects treating matching tenant/task identifiers as proof of linkage and rejects distributed ACID assumptions.

PR #683 is still Draft/open/unmerged. Its exact-head CI and secret-scan runs recorded in the repository were successful on `69021f3644aa2b1a2b8d60ab0bbc871c90904046`, but the SonarQube comment reports 6.1% duplication against a 3% limit. No passing current-head Sonar evidence is established.

PR #693 is still Draft/open/unmerged at `e3cd2bdfd154ab4b7bf8441e4ab5c6fae4ec61a0`. Its Full History Secret Scan run `49292564988` completed successfully on that exact SHA. No combined status or other pull_request workflow run was returned for that SHA. Therefore Typecheck, tests, Build, npm audit and SonarQube remain UNKNOWN / not evidenced, even though the full-history secret scan is green.

## 3. Cross-repository integration gaps

| ID | Gap | Current disposition | Required proof before PASS |
|---|---|---|---|
| MB-INT-001 | `PROJECT_BRIEF.md` says no runtime exists while `Master_Brain/infra` contains a Node/Express/PostgreSQL Brain API and runtime CI | Confirmed source/documentation contradiction; live deployment remains UNKNOWN | Reconcile Project Brief and capability registry against `infra`; identify deployed URL/environment/owner and prove deployed image ↔ source SHA |
| MB-INT-002 | Governance capability registry omits the operational components | Confirmed documentation gap | Approved capability inventory with owner, provider repo/ref, contract, consumers, side effects, criticality and test IDs |
| MB-INT-003 | Exact current Hub main `07c0a5c` ↔ Backend main `489d086` integration run `49295439179` passed with immutable Backend SHA assertion, disposable PostgreSQL and Backend process restart; separate Hub CI npm audit job fails on vulnerable cross-spawn 7.1.0 | Integration PASS; dependency-security gate BLOCKED pending PR #78 | Verify PR #78 updates cross-spawn to 7.1.1 and passes npm audit; retain exact-pair integration test and re-run after merge |
| MB-INT-004 | Auto-Memory is caller-triggered, not ambient | Confirmed limitation | Explicit, tested producer integration at approved hooks/call sites; no claim of passive capture |
| MB-INT-005 | Security Engine main tree contains only `README.md`; no `src/` or `.github/workflows/` tree exists | Confirmed implementation absence / blocking | Implement isolated workflow, immutable intake, scanner digest, signed evidence, key custody/rotation/revocation and independent adversarial tests before assigning operational capability |
| MB-INT-006 | Chat-gpt Registry terminalization remains design/audit stage | Confirmed blocker | Durable Ledger terminal receipt, Directory ACK, Registry resolution receipt and Ledger confirmation with exact-scope replay tests |
| MB-INT-007 | PR #683 exact-head Cloud CI and full-history scan pass after two behavior-preserving deduplication refactors, but latest Sonar result remains 6.1% duplication vs 3% threshold; exact block locations unavailable | Confirmed quality blocker | Obtain Sonar issue-level duplication locations; make only targeted refactor; rerun tests and obtain passing Quality Gate on exact head |

| MB-INT-008 | PR #693 Full History Secret Scan run `49295188280` succeeded on synchronized head `f32a725`; current base is `f9ef41d`, and the child diff is only the three docs files | Secret scan PASS on exact current child head; broader CI remains UNKNOWN | Typecheck/tests/Build/npm audit/Sonar are still required if this PR is to claim runtime/production readiness; no runtime code is in this PR |

| MB-INT-010 | Historical `docs/PRODUCTION_READINESS_EVIDENCE_AUDIT.md` is pinned to 2026-12-01 / Backend revision `68d59c046c8fb5e6084fdc415ebc52de413d7581` and states canonical BrainEntry append requires `Idempotency-Key`; current API contract and current runtime source define the header as optional, with receiver-side replay protection only when supplied. This is a historical-baseline/current-contract drift, not proof the old audit was wrong at its revision. | Historical audit is not a current contract authority | Preserve the historical snapshot; add a dated follow-up that compares current source/contract and explicitly states the optional-header semantics, then rerun current exact-head tests. |
| MB-INT-011 | Hub PR #77 CI exposed HIGH GHSA-w3gc-668g-rf8f in `cross-spawn@7.1.0`. PR #78 upgrades override and lockfile to 7.1.1; exact-head Hub CI run `49295835614` passes npm audit ≥moderate, lockfile metadata and Node 22/24/26 typecheck/unit/native SQLite/build. Current pinned Backend integration run `49295835524` was still in progress at last poll. | Dependency remediation CI PASS; exact-pair integration rerun pending | Poll run `49295835524` to completion; retain npm audit and all Node matrix checks on exact PR #78 head. |
| MB-INT-009 | `infra/README.md` first describes `Idempotency-Key` as optional for `POST /api/brain/entries` and says missing key can create without a receipt; a later bullet says append without a valid key is rejected. The inspected API implementation permits absence and rejects only a supplied invalid key; Hub client computes/sends deterministic keys. | Confirmed documentation contradiction; implementation is internally consistent with the earlier optional-extension paragraph | Correct the later README bullet to state: no key is accepted but not receiver-idempotent; Hub sends a key; never automatically retry an ambiguous unkeyed write. Keep API contract change-free unless separately approved. |

## 4. Required integration contract before implementation

No repository should silently become another repository's authority. Each inter-service edge must specify:
1. Producer and consumer repository, immutable release/ref, and deployment identity.
2. Canonical request/response schema and compatibility policy.
3. Authentication issuer, audience, key purpose, key ID, rotation/revocation and trust domain.
4. Tenant/project/resource/environment scope and canonical digest inputs.
5. Idempotency key semantics, durable receipt, replay behavior and conflict handling.
6. Timeout/transport uncertainty semantics; UNKNOWN must not be upgraded to success.
7. Data ownership, retention, deletion, backup, restore and migration authority.
8. Observability fields and trace correlation without exposing credentials or sensitive payloads.
9. Unit, contract, integration, adversarial and recovery test identifiers.
10. Rollback and forward-compatibility procedure.

A shared task ID, repository name, API version string, or green isolated test suite is not sufficient evidence of end-to-end integration.

## 5. Atomic remediation sequence

### Gate A — Reconcile the located Brain Backend with governance and deployment records
- Treat `Master_Brain/infra` as the located backend source; do not create or assume a second backend.
- Reconcile `docs/PROJECT_BRIEF.md` and `capabilities.yml` with the implemented runtime, after confirming the intended ownership and capability taxonomy.
- Identify the actual deployed URL/environment/owner and prove deployed image ↔ immutable source SHA; until then deployment state remains UNKNOWN.
- Compare the backend implementation against Hub API Contract 1.1.0 and preserve the documented `1.0.0` backend health version.
- Stop any deployment-facing change if service authority or deployment provenance is ambiguous.

### Gate B — Establish the cross-repo capability registry
- Add only evidence-backed capabilities to `capabilities.yml`.
- For each capability require owner, source repo/ref, interface contract, consumer, criticality, side-effect classification and named tests.
- Do not label planned or bootstrap-only components as operational.

### Gate C — Verify MCP ↔ Backend contract
- Test health, authentication failure, authorization, schema validation, error normalization, idempotency replay and conflicting-key rejection.
- Verify durable persistence by readback from the authoritative backend, not from local Hub dedup state.
- Test restart/retry behavior and explicit Auto-Memory invocation.
- Do not modify the API contract or data contract without explicit compatibility review.

### Gate D — Implement and verify the Security Engine independently
- Keep target repository code untrusted and never execute it in the trusted plane.
- Pin policy/scanner digests and bind evidence to immutable source/run identity.
- Implement signing and key lifecycle only after threat model and isolation review.
- Missing or unverifiable evidence remains UNKNOWN.

### Gate E — Complete Chat-gpt candidate chain
- Resolve PR #683 Sonar duplication with exact findings, no speculative refactor.
- Finish and verify PR #693 exact-head scan.
- Keep Registry terminalization blocked until independent evidence sources, policy snapshot and all signed receipt transitions are proven.
- No merge/deploy or Main/Production mutation is implied by this audit.

## 6. Explicit exclusions and safety invariants

- OpenClaw is not a Master Brain component, dependency, acceptance gate or integration blocker unless explicitly reintroduced by the owner.
- OpenCode remains standalone and outside this architecture.
- No secrets, production credentials or private keys were read or copied.
- No Main/Production files, bindings, secrets, databases or deployments were changed.
- No PR was merged and no deployment was performed.
- No exactly-once claim is permitted; use durable idempotency, at-least-once delivery, immutable receipts and reconciliation.
- Contradiction => DISPUTED; missing/insufficient evidence => UNKNOWN; neither may be treated as PASS.

## 7. Acceptance criteria for this baseline

This document is accepted as an audit artifact only when:
- Every finding cites an exact source ref/blob or is explicitly labeled UNKNOWN.
- A reviewer can reproduce the repository/ref/file inventory.
- Planned capabilities are distinguishable from implemented capabilities.
- No unresolved gap is silently represented as integrated or production-ready.

**Overall integration status:** `BLOCKED — GOVERNANCE/RUNTIME CONTRACT DRIFT, UNVERIFIED DEPLOYMENT PROVENANCE, AND TRUSTED EVIDENCE GAPS`.
