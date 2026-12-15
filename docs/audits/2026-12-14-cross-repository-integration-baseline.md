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
| `master-brain-security-engine` | `main` | `README.md` only (`1a4efaf72683c1b3309030e663d79cf22d50a1e8`) | Main remains bootstrap-only; 25 open Draft PRs contain candidate implementation through AT-03/04/05A, MBTG1 and MBREG1 R1-R4; none merged; PR #23/#24/#25/#26/#27 current exact-head CI green |
| `Chat-gpt` | PR #683 head `573b320cc683d7ff046c639c51730d485307a6e1` | `cloud-engineering-connector/platform-admission-directory-signer/worker.js` and `cloud-engineering-connector/test/platform-admission-scheduler.test.js` exact source/test refs; Cloud CI `49299036756`, Full History Secret Scan `49299036879`, SonarQube Quality Gate PASS (0.99% duplication) | Platform Admission, Scheduler, TenantDirectory, Ledger and Registry integration candidate; no deployment proven |
| `Chat-gpt` | PR #693 head `f90c0fa40232661b72e906bf4351c272bad3c0d9`, base `573b320cc683d7ff046c639c51730d485307a6e1` | Three documentation-only files in Registry terminalization evidence-quorum work; Full History Secret Scan `49299293480` PASS; SonarQube Quality Gate OK on exact head | Design/audit candidate; no runtime terminalization implementation in this PR |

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

The inspected `main` `capabilities.yml` still declares only `policy_enforcement` and `template_provision`; it does not yet register this implemented runtime capability. Draft PR #39 adds `brain_api_runtime` and maps unit/HTTP/readback/PostgreSQL/Hub integration test IDs. On exact PR #39 head `f50ddbd979ef177db82565e42316a535f47def2f`, Runtime Build and Contract CI `49295941772`, Organization Policy `49295941683`, Quality Gate `49295941804`, and PR Quality Checks `49295941807` all succeeded. The PR remains Draft/unmerged, so `main` is unchanged. The workflow proves isolated CI/container smoke, not a live production deployment or its owner/URL.

**Consequence:** The backend source identity is now located: it is `Master_Brain/infra`, not an unidentified separate repository. The remaining UNKNOWN is the live deployment identity/ownership and production runtime state. The Project Brief, capability registry, and runtime implementation are inconsistent and require an approved documentation/capability reconciliation.

### 2.2 MCP Hub is a client/edge, not the memory backend

The MCP Hub README and source describe an MCP stdio server that calls the Brain API through `BRAIN_API_URL`. The backend source has now been located in `Master_Brain/infra`. Protected routes require `BRAIN_API_KEY`, documented as matching backend `API_TOKEN`; the runtime auth middleware enforces a Bearer token and compares it in constant time. Auto-Memory is explicit: a caller must invoke `brain_observe`; stdio MCP does not passively observe the whole conversation. The local SQLite hash store is a deduplication store, not the Brain database.

The Hub package and API contract are versioned `1.1.0`; the backend package is `1.0.0`, and its health response reports the backend package version. That difference is not by itself a compatibility failure: the Hub contract explicitly expects health version `1.0.0`. The exact Hub-main/Backend-main pair passed isolated integration in PR #77 run `49295439179`, with immutable Backend SHA `489d086d38f46165084c7b6c5bf918be83f9fa0a`, disposable PostgreSQL 16, real Hub client integration and Backend process restart. The main-based Hub CI run `49295439222` exposed HIGH GHSA-w3gc-668g-rf8f in `cross-spawn@7.1.0`. Draft PR #78 upgrades the override and lockfile to `7.1.1`; on exact head `bdbb43e0df68ae782197e4cbd2f91312be3e5c05`, Hub CI `49295835614` and pinned Backend integration `49295835524` both succeeded, including npm audit, lockfile integrity, Node 22/24/26 typecheck/unit/native SQLite/build and real Hub integration with Backend restart. PR #78 remains Draft/unmerged, so the vulnerability remains in `main` until authorized merge. The optional `Idempotency-Key` README contradiction is corrected in Draft PR #36; its exact-head Runtime CI `49293578024`, PR Quality `49293577952`, Quality Gate `49293577960` and organization policy `49293577985` succeeded, but `main` remains unchanged.

**Consequence:** Backend source identity, API implementation, PostgreSQL schema/migrations and auth implementation are located in `Master_Brain/infra`. Live deployment identity, source-to-deployed-image provenance, backup/restore operation, and end-to-end Hub↔API verification remain UNKNOWN.

### 2.3 Trusted Security Engine — candidate implementation exists, Main remains bootstrap-only
The current `main` tree is still exactly one file, `README.md`; it contains no executable scanner, trusted workflow, or runtime verifier. The earlier conclusion that no implementation exists anywhere in the repository is stale: 25 open Draft PRs and their stacked branches contain substantial candidate code and tests. The synchronized PR #25/#26 branch tree includes AT-03 request preflight, AT-04 bounded Git-object acquisition, AT-05A deterministic in-memory secret scanning, MBTG1 envelope verification, MBREG1 Trust Bundle validation, authenticated registry snapshot/revision-store adapters, strict raw-JSON parsing, R2 dual-signed rotation statements, R3 pinned admin authorization and Primary/Witness root-rotation orchestration, and R4 reconstruction of the activation schedule from a fresh Witness-history read. These are candidate branch contents only; no PR is merged.
Exact CI evidence: PR #21 run 49249046164 passed 189 tests (184 passed, 5 skipped) on Python 3.11.18 and 3.13.17. PR #23 exact head fe75e668f8de5e9806ae2ca21787ea3d332db85c passed run 49315110957 with 226 tests (221 passed, 5 skipped) on both runtimes. PR #24 exact head 1b1abfd8715e7439468d6eadd256d0271a11a552 passed run 49315165904 with 256 tests (251 passed, 5 skipped) on both runtimes. PR #27 exact head 077dc95d6f8071619676c3752f52303638697871 passed run 49373397928 with 258 tests (253 passed, 5 skipped) on both runtimes. PR #25 synchronized head 5d7b6eddc6907511843dd3bc2d4cd43f78e34191 passed run 49374601895 with 271 tests (266 passed, 5 skipped) on both runtimes. PR #26 synchronized head f42c1c5647845b6e04314388640071d4a44f6249 passed run 49374886537 with 280 tests (275 passed, 5 skipped) on both runtimes. PR #25 compare against PR #27 contains only its two R4 files; PR #26 compare against PR #25 contains only six Snapshot-v2 files. These are unit/compile CI results, not provider-backed or production proof.
The `trusted-scan.yml` candidate is `workflow_dispatch`-only, requires the trusted engine `main` ref, and uses `contents: read`; its script performs bounded object acquisition and invokes the in-memory scanner, but outputs remain `UNKNOWN`. Because the workflow itself is not in Main, it cannot yet be dispatched from Main. No signed evidence/attestation, independent B authentication, replay ledger, authoritative Check publication, provider-backed Witness, live Primary CAS, key custody/rotation/revocation operations, or production anti-rollback anchor has been proven.
**Consequence:** Security Engine is no longer accurately described as README-only development across all branches, but it is still **not operational in Main**. Candidate implementation progress is real; operational capability remains UNKNOWN until stacked PRs are integrated through review, trusted workflow is exercised on an authorized trusted revision, independent trust boundaries and provider durability are verified, and signed evidence is independently consumed.
### 2.4 Chat-gpt integration is a separate candidate chain

The inspected Chat-gpt architecture contract establishes distinct authorities for TenantRegistry, TenantDirectory, Platform Scheduler, Platform Admission Signer, OrchestratorLedger, and queue transport. It explicitly rejects treating matching tenant/task identifiers as proof of linkage and rejects distributed ACID assumptions.

PR #683 remains Draft/open/unmerged at exact head `573b320cc683d7ff046c639c51730d485307a6e1`. Cloud Engineering Connector CI run `49299036756`, Full History Secret Scan run `49299036879`, and SonarQube Quality Gate all succeeded on that exact SHA. Sonar new-code duplication is `0.99%` against the `3%` limit; reliability/security/maintainability/security-hotspot conditions are OK. Staging smoke was skipped; no deployment occurred.

PR #693 remains Draft/open/unmerged at `f90c0fa40232661b72e906bf4351c272bad3c0d9`, synchronized with current parent `573b320cc683d7ff046c639c51730d485307a6e1`. Exact compare against that parent contains only its three documentation files. Full History Secret Scan run `49299293480` succeeded; SonarQube analyzed the exact child SHA at `2026-12-14T13:38:47Z` with Quality Gate OK and zero bugs/vulnerabilities/code smells. This PR contains no runtime terminalization implementation; broader runtime CI is not evidence for this docs-only PR.

## 3. Cross-repository integration gaps

| ID | Gap | Current disposition | Required proof before PASS |
|---|---|---|---|
| MB-INT-001 | `PROJECT_BRIEF.md` says no runtime exists while `Master_Brain/infra` contains a Node/Express/PostgreSQL Brain API and runtime CI | Confirmed source/documentation contradiction; live deployment remains UNKNOWN | Reconcile Project Brief and capability registry against `infra`; identify deployed URL/environment/owner and prove deployed image ↔ source SHA |
| MB-INT-002 | Governance capability registry omits the operational components | Confirmed documentation gap | Approved capability inventory with owner, provider repo/ref, contract, consumers, side effects, criticality and test IDs |
| MB-INT-003 | Exact current Hub main `07c0a5c` ↔ Backend main `489d086` integration run `49295439179` passed. Draft PR #78 fixes HIGH GHSA-w3gc-668g-rf8f; exact-head Hub CI `49295835614` and pinned Backend integration `49295835524` both pass on Hub head `bdbb43e0` / Backend `489d086`. | Integration and remediation PASS on PR #78; `main` still vulnerable until authorized merge | Keep PR #78 Draft pending review/authorization; after merge verify main SHA and repeat npm audit/integration on exact deployed pair. |
| MB-INT-004 | Auto-Memory is caller-triggered, not ambient | Confirmed limitation | Explicit, tested producer integration at approved hooks/call sites; no claim of passive capture |
| MB-INT-005 | Security Engine main is README-only, while 25 open Draft PRs contain candidate AT-03/04/05A, MBTG1 and MBREG1 R1-R4 code. PR #23/#24/#27/#25/#26 exact-head CI is green; current synchronized heads are PR #27 `077dc95`, PR #25 `3f5ffad`, and PR #26 `0420c5d` with 258/273/282 tests per runtime respectively. | Candidate implementation exists; Main/operational capability remains UNKNOWN | Verify trusted workflow on an authorized Main revision; prove B authentication, replay resistance, signed evidence, provider-backed independent Witness and key lifecycle before any PASS claim |
| MB-INT-006 | Chat-gpt Registry terminalization remains design/audit stage | Confirmed blocker | Durable Ledger terminal receipt, Directory ACK, Registry resolution receipt and Ledger confirmation with exact-scope replay tests |
| MB-INT-007 | PR #683 exact head `573b320` passes Cloud Engineering Connector CI `49299036756`, Full History Secret Scan `49299036879` and SonarQube Quality Gate; new-code duplication is `0.99%` (limit `3%`). | All three exact-head CI/security/quality gates PASS; staging smoke skipped | Keep PR Draft pending authorized review; no production readiness claim until deployment identity and staging smoke are proven. |
| MB-INT-008 | PR #693 synchronized head `f90c0fa` has only the three documentation files against current base `573b320`; Full History Secret Scan `49299293480` succeeded and SonarQube Quality Gate is OK on the exact child SHA. | Documentation diff scope, secret scan and Sonar PASS; terminalization runtime remains design-only | Do not describe the design PR as runtime implementation or production readiness; runtime work remains blocked by missing policy/source/receipt implementation evidence. |
| MB-INT-010 | Historical `docs/PRODUCTION_READINESS_EVIDENCE_AUDIT.md` is pinned to 2026-12-01 / Backend revision `68d59c046c8fb5e6084fdc415ebc52de413d7581` and states canonical BrainEntry append requires `Idempotency-Key`; current API contract and current runtime source define the header as optional, with receiver-side replay protection only when supplied. This is a historical-baseline/current-contract drift, not proof the old audit was wrong at its revision. | Historical audit is not a current contract authority | Preserve the historical snapshot; add a dated follow-up that compares current source/contract and explicitly states the optional-header semantics, then rerun current exact-head tests. |
| MB-INT-011 | Hub PR #77 exposed HIGH GHSA-w3gc-668g-rf8f in `cross-spawn@7.1.0`. PR #78 upgrades override and lockfile to 7.1.1; exact-head Hub CI `49295835614` passes npm audit ≥moderate, lockfile metadata and Node 22/24/26 typecheck/unit/native SQLite/build; exact-pair integration `49295835524` also passes. | Dependency remediation and current-pair integration PASS on PR #78 exact head; merge/deploy not performed | Keep PR #78 Draft until authorized review; after any dependency change rerun npm audit and integration on exact head. |
| MB-INT-012 | Candidate Wrangler service targets resolve by name to their respective Worker configs; Scheduler signer bindings are covered by `platform-admission-service-contract.test.js`. Read-only Cloudflare discovery for deployed `chat-gpt111` found no Service Binding despite complete deployed-binding/incoming-service coverage, and the four candidate target Workers were not found in the connected account. | Candidate source wiring PASS at config-name/test level; live deployment and end-to-end connectivity UNKNOWN. PR #683 remains unmerged, so no live deployment is expected from that candidate alone. | After separately authorized deployment, verify exact Cloudflare bindings and signed end-to-end contract tests on the deployed versions; do not infer runtime connectivity from Wrangler config or unit tests. |
| MB-INT-013 | Generic MBREG1 Primary/Witness orchestration ignored the returned Journal records after `mark_primary_committed()` and `mark_witness_pending()`. Regression tests reproduced stale-state and wrong-request-ID acknowledgements being accepted without verification. | Fixed on PR #27 and synchronized into PR #25/#26. Exact-head CI PASS: PR #27 run `49373397928` (258 tests/runtime), PR #25 run `49374601895` (271 tests/runtime), PR #26 run `49374886537` (280 tests/runtime). | Keep all three PRs Draft; do not claim provider durability or independent Witness based on this acknowledgement fix. |
| MB-INT-014 | Schema-v2 snapshot verification read Witness-derived activation schedule before checking Ed25519 signature; an invalid signature caused an external schedule read. | Reproduced by PR #26 run `49317284174`; fixed by resolving key only from the locally validated Trust Bundle, verifying signature, then reading/validating activation schedule. Final PR #26 exact-head CI `49374886537` PASS (280 tests/runtime). | Preserve signature-before-Witness-read ordering; retain regression test and require exact-head CI after future changes. |
| MB-INT-015 | MBREG1 R1/R2 and shared-vector work existed as sibling Draft PRs #19/#20/#21/#22 on the same PR #18 base, creating a duplicate-integration hazard. | PR #22 contains PR #19 shared-vector artifacts byte-for-byte, PR #21's 19 Trust Bundle tests byte-for-byte, all ten PR #20 R1 tests, and an extended Trust Bundle implementation. Exact PR #22 head `8f9a3e2722c00edc9532ec77ad26d92e761d46b2`, CI `49252777531`: 208 tests/runtime, 203 passed, 5 skipped, both Python 3.11.18 and 3.13.17. PR #19/#20/#21 descriptions now mark them superseded. | Keep #19/#20/#21 Draft and do not merge independently; carry the consolidated PR #22 lineage forward, then verify every dependent PR on exact head. |
| MB-INT-016 | Specialized `commit_root_rotation_with_witness()` ignored the `mark_witness_pending()` acknowledgement on Witness failure, unlike the generic transaction path; wrong state or foreign request ID was not rejected. | RED reproduced on PR #25 test-only head `4b27d9f8` / run `49390178737` (two expected failures). Fixed on PR #25 head `3f5ffad2` / run `49390300178` (273 tests/runtime, 268 passed, 5 skipped) and synchronized into PR #26 head `0420c5d6` / run `49390565976` (282 tests/runtime, 277 passed, 5 skipped), both runtimes green. | Retain exact-state and exact-request checks in every specialized transaction path; any new path must test both malformed acknowledgement variants before acceptance. Provider durability remains a separate UNKNOWN gate. |
| MB-INT-009 | `infra/README.md` contained contradictory optional-key wording. PR #36 corrects the later bullet to state that a missing key is accepted without receiver-side replay protection; exact-head Runtime CI `49293578024`, PR Quality `49293577952`, Quality Gate `49293577960` and organization policy `49293577985` all succeeded. | Documentation correction PASS on PR #36 exact head; PR remains Draft/unmerged | Keep the API contract unchanged; merge only through the approved PR flow. |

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
- Current exact Hub-main/Backend-main pair passed isolated integration in run `49295439179`; the PR #78 patched dependency branch also passes pinned integration in run `49295835524`.
- Verify durable persistence by readback from the authoritative backend, not from local Hub dedup state.
- Test explicit Auto-Memory invocation and retain the documented caller-triggered limitation.
- Live deployment identity, source-to-image provenance, production data, backup/restore and production recovery remain UNKNOWN.
- Do not modify the API contract or data contract without explicit compatibility review.
- Verify durable persistence by readback from the authoritative backend, not from local Hub dedup state.
- Test restart/retry behavior and explicit Auto-Memory invocation.
- Do not modify the API contract or data contract without explicit compatibility review.

### Gate D — Integrate and verify the Security Engine independently
- Security Engine `main` is exactly bootstrap-only (`README.md`). Candidate code remains on unmerged Draft branches; no PR described below is operational Main capability.
- PR #23 exact head `fe75e668f8de5e9806ae2ca21787ea3d332db85c`: CI run `49315110957` passed 226 tests (221 passed, 5 skipped) on Python 3.11.18 and 3.13.17.
- PR #22 is the consolidation point for the earlier parallel MBREG1 work based on PR #18. Exact head `8f9a3e2722c00edc9532ec77ad26d92e761d46b2`; CI run `49252777531` passed 208 tests (203 passed, 5 skipped) on both Python runtimes. Its shared-vector test and transaction fixture are byte-identical to PR #19; its Trust Bundle test suite is byte-identical to PR #21 and includes all PR #20 R1 tests; the Trust Bundle implementation is extended with validator-issued object identity. PR #19/#20/#21 are therefore superseded historical Draft candidates, not additional merge/stack steps. Their PR bodies now explicitly prohibit independent merge/re-stacking; they remain open pending final disposition.
- PR #24 exact head `1b1abfd8715e7439468d6eadd256d0271a11a552`: CI run `49315165904` passed 256 tests (251 passed, 5 skipped) on both runtimes.
- PR #27 is the journal-acknowledgement fix branch, based on PR #24. Exact head `077dc95d6f8071619676c3752f52303638697871`; CI run `49373397928` passed 258 tests (253 passed, 5 skipped) on both runtimes. It verifies exact state and request identity returned by both `mark_primary_committed()` and `mark_witness_pending()`.
- PR #25 is stacked on PR #27. It now includes a specialized root-rotation journal-acknowledgement fix. The defect was reproduced by test-only head `4b27d9f8eb9be49341b50cb8835a7ce1cca5a321`, run `49390178737`: both new tests failed on Python 3.11 because `mark_witness_pending()` returned the wrong state or wrong request ID, while the implementation leaked the original `Witness offline` error. Fixed head `3f5ffad2b91f2c083a410f7eb5909763a25734e4`, exact-head run `49390300178`: 273 tests/runtime, 268 passed, 5 skipped, both Python 3.11.18 and 3.13.17; compileall passed. Compare to PR #27 base contains only the two R4 source/test files.
- PR #26 is stacked on PR #25. Two-parent synchronization head `0420c5d6216bb49efbdc227ea4b6057655d103dd` has parents prior PR #26 head `f42c1c5647845b6e04314388640071d4a44f6249` and current PR #25 head `3f5ffad2b91f2c083a410f7eb5909763a25734e4`. Compare from current PR #25 base contains only six Snapshot-v2 files; the root-rotation source/test preserve PR #25's pending-journal acknowledgement guard. The v2 signature-ordering defect was reproduced in run `49317284174`; final exact-head CI run `49390565976` passed 282 tests/runtime (277 passed, 5 skipped) on both runtimes.
- PRs #25, #26 and #27 remain Draft/open/unmerged. The synchronized stack is PR #24 → PR #27 → PR #25 → PR #26; exact-head CI is green for all three candidate branches. PR #25 and #26 now both include the specialized pending-journal acknowledgement guard and its two adversarial regression tests.
- R4 orchestration is adapter-injected. The source contract assigns durability, linearizability, uniqueness and independent failure domains to adapters; it does not implement those provider guarantees itself. The supplied `SQLiteWitnessTransactionJournal` and `SQLiteMonotonicRevisionStore` are local/development adapters and do not provide host-independent anti-rollback. Restoring their host/database can roll state back.
- No concrete production Primary/Witness provider adapter or independently operated Witness service was found in the inspected Security Engine branches. No provider-backed CAS, remote quorum, cross-region recovery, externally anchored sequence, or provider durability proof was found.
- Chat-gpt PR #683 contains separately configured admission/scheduler/signer Workers. The service-contract test verifies candidate service names, but connected-account Cloudflare discovery did not find the four candidate targets and the live `chat-gpt111` diagram showed no Service Binding. This is unverified deployment state because PR #683 is unmerged; it does not prove absence from every account or independent Witness trust.
- The Security Engine `trusted-scan.yml` candidate is manual-only and requires `refs/heads/main`; it performs request preflight and bounded acquisition but is not a signed verdict pipeline. B-side envelope authentication, durable replay consumption, independently verifiable signed evidence, authoritative Check publication, provider-backed Witness, and production anti-rollback remain NOT ESTABLISHED.
- Missing provider/deployment evidence remains UNKNOWN; do not activate or describe the security plane as operational until the independent provider, key lifecycle, recovery, and signed-evidence acceptance gates are met.

### Gate E — Complete Chat-gpt candidate chain
- PR #683 exact head `573b320cc683d7ff046c639c51730d485307a6e1`: Cloud Engineering Connector CI `49299036756`, Full History Secret Scan `49299036879`, and SonarQube Quality Gate passed; new-code duplication was 0.99% against a 3% limit. Staging smoke was skipped.
- Read-only Cloudflare architecture discovery on 2026-12-14 observed deployed Worker `chat-gpt111` (deployment `8ba62286-395e-4082-9d69-29e40c4e9f09`, 100% on version `b4667a11-aa74-49ca-8d29-2f7b62608de0`). Discovery coverage for deployed bindings and incoming services was complete; only the rate-limit resource and workers.dev entry were returned, with no Service Binding. The candidate source names are internally consistent: Ledger `ADMISSION_SIGNER -> chat-gpt111-admission-signer` matches `admission-signer/wrangler.toml`; Ledger `PLATFORM_ADMISSION_SCHEDULER -> chat-gpt111-platform-admission-scheduler` matches the Scheduler config; Scheduler `PLATFORM_ADMISSION_SIGNER -> master-brain-platform-admission-signer` matches the Platform Admission Signer config; and Scheduler `DIRECTORY_POLICY_SIGNER -> chat-gpt111-platform-admission-directory-signer` matches the Directory Signer config. The service-contract test verifies the Scheduler's two signer targets, but does not by itself prove deployment or live traffic. Read-only Cloudflare lookups did not find the four target Workers in the connected account. Because PR #683 is still unmerged, this is an unverified candidate deployment state—not a proven source-name mismatch or a production defect. The live `chat-gpt111` deployment has no observed service binding in the connected account; this does not prove that the Workers are absent from every account. Live Ledger-to-Scheduler/Signer connectivity remains UNKNOWN.
- PR #693 synchronized head `f90c0fa40232661b72e906bf4351c272bad3c0d9` contains only three documentation/design files against parent `573b320...`; Full History Secret Scan `49299293480` and SonarQube Quality Gate passed. It does not implement runtime terminalization.
- Registry terminalization remains design-only. Do not implement the four receipt transitions until independent evidence sources, authoritative admission-time policy, deployment isolation, key custody, and durable Ledger/Directory/Registry transaction boundaries are demonstrated.
- No merge/deploy or Main/Production mutation is implied by this audit.

### Gate F — Record the exact-head audit CI result
- Audit head `424652b4866b077e26733a61bcc26f482459bcfb` passed Quality Gate run `49390994500`, PR Quality Checks run `49390994523`, Organization Policy run `49390994509`, and Runtime Build and Contract CI run `49390994517`.
- Runtime CI completed all steps successfully: PostgreSQL runtime/integration tests, production dependency audit, Docker Compose validation, production container build, and container smoke test.
- A separate push-triggered `.github/workflows/ci.yml` run `49390984516` on this audit branch concluded failure but returned zero jobs (`total_count=0`). No job-level failure evidence was available; cause remains UNKNOWN. The four PR workflows above are separate exact-head runs and all passed.
- This is exact-head branch CI evidence only. It does not establish a deployed service identity, production data path, live deployment, backup/restore, or production recovery.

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


## 8. Exact-head integration refresh — 2026-12-15

This section supersedes earlier pending/stale CI notes only where the exact SHA and run are stated. It does not change the overall blocked status or authorize integration into Main/Production.

### 8.1 Backend governance registration

- PR #37 current head `49c4eb470615aebe0048dfbe050d735581f77c81` updates `docs/ARCHITECTURE.md` and `docs/PROJECT_BRIEF.md`; Runtime Build and Contract CI `49294004709`, Quality Gate `49294004475`, PR Quality Checks `49294004629`, and org-policy-enforce `49294004582` all passed.
- PR #39 now registers the source-verified `brain_api_runtime` capability in `capabilities.yml` and enumerates its unit, HTTP, PostgreSQL readback and Hub integration test obligations. A consistency defect was found during review: the detailed test-plan section included the capability, but the top-level `docs/TEST_PLAN.md` overview matrix omitted it.
- Atomic correction: add the `brain_api_runtime | HTTP | unit, http, readback, integration | Defined` overview row. Only `docs/TEST_PLAN.md` changed in this correction.
- PR #39 exact head `75a1623c9bc4eac91b890956214482d66c2ff069`: Runtime Build and Contract CI `49556058690`, PR Quality Checks `49556058743`, Quality Gate `49556058700`, and org-policy-enforce `49556058786` all completed SUCCESS. Runtime CI included PostgreSQL tests, production dependency audit, Compose validation, container build and smoke test.
- PRs #37 and #39 remain separate Draft/open candidates based on Main. Their independent green checks do not mean their changes are present in Main or in one integrated candidate branch.

### 8.2 MCP Hub / Backend current candidate chain

- PR #73 exact head `fbdbee31c8aac768214b045a3305f286d23ed854`: Hub CI `48759358705` and pinned Backend integration `48759358703` passed.
- PR #74 exact head `b582139d56648601ecb8ac276cc3f5a776038613`: CI run `49551856156` passed all 8 jobs. The workflow now selects the Backend immutable pin conditionally: the child contract PR uses candidate Backend PR #21 `aac2aae8d038de47a43cef3777ad91d86b05c53f`; other PR #74/Integration checks use Backend Main `489d086d38f46165084c7b6c5bf918be83f9fa0a`.
- PR #76 exact head `85b61175b039247b52a3cf76baa1a7f05b8a7fd6`, based exactly on PR #74 head `b582139d56648601ecb8ac276cc3f5a776038613`: CI run `49552358621` passed all 8 jobs, including the fail-closed P1 gate, real DNS EAI_AGAIN classification, Node 22/24/26, dependency audit and disposable PostgreSQL integration against the pinned Backend candidate. The integration assertions include empty-store `lastUpdated: null`, non-empty ISO timestamp, replay/conflict, post-commit response loss, process-restart durability, reads, auth and delete.
- PR #77's exact current Hub-main/Backend-main pair passed run `49295439179`, including immutable Backend SHA verification and PostgreSQL/Hub-client process-restart integration.
- PR #78 exact head `bdbb43e0df68ae782197e4cbd2f91312be3e5c05` passed Hub CI `49295835614` and pinned Backend integration `49295835524`, removing the identified `cross-spawn@7.1.0` HIGH advisory from that candidate dependency tree by upgrading to 7.1.1. **PR #78 remains unmerged; Hub Main therefore retains the vulnerable dependency until an authorized integration.**
- PRs #73/#74/#76 and #77/#78 are not one linear chain: #73→#74→#76 is the Integration candidate stack; #77/#78 are Main-based audit/remediation candidates. Do not silently retarget or merge them across those distinct baselines.

### 8.3 MBREG1 cross-language conformance and formal-model refresh

- Chat-gpt PR #701 current exact head `b7975b56af475b9aa015b4f0b754729e61039e06` passed Cloud Engineering Connector CI `49546307663` and Full History Secret Scan `49546307656`.
- Security Engine PR #29 current exact head `8096f02cea7cff13052065cdfd16fdf48610cf99` passed Security Engine CI `49546295104`.
- Both branches contain the MBREG1 Witness protocol vector at identical Git blob SHA `4efd74c8e741aa132eb96e50cc6ee22f4c72cd4f`. This is direct evidence that the two language implementations consume byte-identical canonical vector content. It does **not** by itself prove equivalent runtime behavior, independent deployment, provider durability or operational Witness trust-domain separation.
- Master_Brain PR #50 exact head `e7ccdce72ef23374c2cfddd28e5598c01468d3a6`, run `49554062840`: JSON Schema 2020-12 validation passed for 24 closed/stimulus-complete vectors; six validator-rejection tests and seven independent reference-oracle tests passed. The oracle is test-only and symbolic; it is not a cryptographic verifier or production adapter.
- Master_Brain PR #51 exact head `1bbe0cbc459545409f77747dc8a665ef67dec276`, formal verification run `49555752182`: TLC safety and conditional-liveness workflow passed. The recovery configuration explored 2,011 generated / 900 distinct states with no error. This is bounded model-checking evidence for the specified finite model, not an unbounded proof or runtime/provider guarantee.
- The Security Engine open-PR inventory has grown beyond the prior 25-item snapshot; a current open-PR search returned 27 candidates. Superseded siblings and parallel branches must be reconciled before any merge train is formed.

### 8.4 Remaining integration blockers — still NOT PASS

1. **No production deployment provenance:** no verified deployed Backend image digest ↔ source SHA, Hub endpoint ↔ backend identity, or deployed Chat-gpt service bindings.
2. **No independent production Witness/Anchor:** current MBREG1 PRs implement candidate verifiers/adapters and local test fixtures; provider-backed independent failure domains, key custody, admin separation, WORM/monotonic external anchor and restore proof remain UNKNOWN.
3. **No end-to-end Task→Artifact→Ledger→Scheduler→Executor→Dashboard acceptance:** candidate PRs across Chat-gpt are numerous and stacked, but green isolated CI does not establish a single integrated exact-ref deployment path.
4. **No verified branch-protection enforcement:** the GitHub integration receives HTTP 403 for branch-protection settings. Required-check enforcement remains UNKNOWN, even though candidate workflows pass.
5. **No authorized Main/Production integration:** all relevant candidates remain Draft/open/unmerged; no deployment or production data-path proof is implied.

**Updated overall status:** `BLOCKED — CANDIDATE CI AND CROSS-LANGUAGE VECTORS IMPROVED; MAIN INTEGRATION, DEPLOYMENT PROVENANCE, INDEPENDENT WITNESS/ANCHOR, AND BRANCH-PROTECTION ENFORCEMENT REMAIN UNKNOWN.`


## Cross-Repository Conformance Gate — implementation candidate 2026-12-15

- New Draft PR #52: `feat/cross-repository-conformance-gate-20261215-main`, exact current head `5191ce241113287d1b0502b41dd207c4e479549d`, based directly on Main `489d086d38f46165084c7b6c5bf918be83f9fa0a`.
- The gate pins immutable snapshots for Chat-gpt, Security Engine, MCP Hub, Backend API contract candidate, and Backend runtime/migration.
- It checks Git origin identity, exact checkout commit, Git blob IDs, required API contract markers, and byte-identical MBREG1 vectors. It reads selected source files only and does not execute external repository code.
- Exact-head unit run `49561687669`: 8 focused tests PASS, including rejection of wrong commit, wrong origin, wrong blob, missing required contract marker, path traversal, duplicate source IDs and divergent vector bytes.
- Exact-head organization policy `49561687551`, PR Quality `49561687640`, Quality Gate `49561687418`, and Runtime/PostgreSQL CI `49561687595`: SUCCESS.
- End-to-end source checkout job fails closed because Actions secret `CROSS_REPO_READ_TOKEN` is not configured. Security Engine is private; the gate does not skip it or claim it verified. Required credential: read-only Contents access to `mohammadrezayaghoobi123-dev/master-brain-security-engine`.
- This candidate verifies source identity and declared contract/vector conformance only. It does not establish deployed runtime identity, production Witness/Anchor independence, provider anti-rollback, or full Task→Artifact→Ledger→Scheduler→Executor→Dashboard acceptance.
- PR #52 remains Draft/open/unmerged. No Main/Production mutation, merge, or deployment.

**Updated overall status remains BLOCKED** until the private-source credential is configured, the full conformance job passes, and the wider end-to-end integration/deployment evidence gaps are closed.


## Atomic conformance hardening and Main-contract drift — 2026-12-15

### PR #52 hardening refresh

- PR #52 exact head advanced from `5191ce241113287d1b0502b41dd207c4e479549d` to `d7cab0d8d5ffa3a900698c0d1d6c0470be90e0d7` in one atomic Git tree commit.
- All `actions/checkout` uses are pinned to immutable commit `11bd71901bbe5b1630ceea73d27597364c9af683` (v4.2.2); all `actions/setup-python` uses are pinned to `a26af69be951a213d495a4c3e4e4022e16d87065` (v5.6.0). This includes the token-bearing private Security Engine checkout.
- Added negative tests for a wrong equivalence-group protocol identifier and a missing pinned file. The focused conformance unit job passed on the new exact head.
- Exact-head check runs observed: `quality-gates`, `ci:structure`, `ci:brief`, `ci:testplan`, `ci:capabilities`, `ci:gate`, and `quality-gate` passed. The Runtime build/auth/PostgreSQL check was still in progress at the time of this audit refresh.
- The full conformance job still fails closed at the explicit credential precondition: Actions secret `CROSS_REPO_READ_TOKEN` is absent/unavailable. The Security Engine checkout and subsequent source comparisons are skipped; therefore no full cross-repository PASS is claimed.
- PR #52 remains Draft/open/unmerged. Main and Production remain unchanged.

### Directly observed API-contract version drift

- Backend Main baseline `489d086d38f46165084c7b6c5bf918be83f9fa0a` contains `CONTRACTS/api_contract.md` at Git blob `4ba9d50b2426a434c3677f23cf750f607dcc8c89`; its declared version is **1.0.0**, with generic placeholder business-endpoint content.
- Backend contract candidate `aac2aae8d038de47a43cef3777ad91d86b05c53f` contains `CONTRACTS/api_contract.md` at Git blob `42ed50f76086450adf0d1218e1858728930a5e62`; its declared version is **1.2.0** and includes the Brain API contract assertions consumed by the MCP Hub candidate.
- This is a source-level Main-versus-candidate contract discrepancy, not evidence that the candidate is already active. The PR #52 manifest deliberately pins both the candidate contract and the Main runtime baseline separately.
- Backend Main `CONTRACTS/data_contract.md` also still contains generic template placeholders (for example `[YOUR_TABLE]` and an unspecified database choice). Do not treat this file as a complete authoritative data model.
- No attempt was made to rewrite Main contracts or infer a production data schema. The next safe step is a reviewed contract reconciliation artifact that maps each live runtime endpoint, request/response shape, database migration, Hub client expectation, and compatibility/version transition to exact refs and tests.

**Updated overall status remains BLOCKED.** Source identity/unit controls are stronger, but private-source checkout is blocked, the Main API contract remains at 1.0.0 while the candidate is 1.2.0, and full Task→Artifact→Ledger→Scheduler→Executor→Dashboard acceptance is not established.


## Platform candidate DAG refresh — 2026-12-15

Read-only exact PR metadata and commit comparisons show that the platform candidate is not one synchronized merge train. The following refs are observed snapshots; do not infer operational integration from their individual existence or predecessor CI.

| PR | Current head | Base ref / SHA | Changed files | State | Integration boundary |
|---|---|---|---:|---|---|
| Chat-gpt #599 Scheduler | 8ae771ea27e8d91bc8c9cbe392f1e3895fb293cd | main / c17d5385a62d2d1ea3be7ff7577b52be7ffafb8b | 67 | Draft/open | 367 commits ahead; body verification note references a different SHA b40d0b..., so the body evidence is stale relative to current head. |
| Chat-gpt #603 Executor + bounded admission | 8e1776aac0cf2fc9649f43b51614e304b355bfe2 | feature/admission-queue-capacity-atomic-20261205 / 30f67e0d8fc0e48d398fa46fbc3b6a5e70e78b27 | 53 | Draft/open | 242 commits ahead of its base; Executor Gateway and AT-002 artifact ownership are candidate implementations. VERIFYING remains fail-closed pending signed manifest verification and independent durable-storage read-back. |
| Chat-gpt #561 Dashboard | ff5645e6a5c313e4c3fa16fb50c2d9270a4aceab | #603 historical head a74f12f7103406afead5cb3bde10dbcc791efc61 | 22 | Draft/open | The current #603 head is four commits ahead of the Dashboard's base; exact compare reports #561's base is an ancestor, not the current #603 head. Reconcile and rerun exact-head dashboard checks before treating it as synchronized. Browser, accessibility, responsive and staging acceptance remain unproven. |
| Chat-gpt #611 TenantDirectory control plane | c953b6ba5b47048927cd7dc8eb5112607bca5fcb | PR #605 head 8cf79c819fac274dbcc10c9c0c3302b89032dd8f | 10 | Draft/open | Separate control-plane/revocation stack; not a substitute for Registry v15 claim reconciliation or terminal ACK. |
| Chat-gpt #618 TenantRegistry v1 | d6997b6c728af3c21d1c2b41928575d64ecc8122 | audit branch 398dd25f2f609c55efeaca84e623608cc9b1a009 | 34 | Draft/open | Candidate v14 shape is explicitly not canonical; schema-v15 reconciliation remains required. No ACK, terminal receipt or Scope Lock release is authorized. |
| Chat-gpt #683 Scheduler/Directory Signer linkage | 573b320cc683d7ff046c639c51730d485307a6e1 | PR #649 head 9cdb3635aaa675256f9bf0bfd06192747aadc19b | 28 | Draft/open | Registry-bound Task Admission linkage only; it does not complete the Registry terminal lifecycle. |
| Chat-gpt #693 Registry terminalization design | f90c0fa40232661b72e906bf4351c272bad3c0d9 | #683 head 573b320cc683d7ff046c639c51730d485307a6e1 | 3 | Draft/open | Documentation/design only; no runtime terminal receipt or Directory ACK implementation. |

### Required reconciliation order

1. Reconcile #599 against its exact current head and the intended Main/Integration baseline; do not accept its stale verification SHA.
2. Reconcile #603's base and its current Executor/Artifact contract against the current Ledger and Scheduler candidate refs.
3. Synchronize #561 to the exact accepted #603 parent only after the parent contract is frozen; rerun Dashboard unit, browser, accessibility, responsive and staging tests.
4. Resolve TenantDirectory/TenantRegistry schema-v15 lineage and migration compatibility before stacking #611/#618 or #683.
5. Implement Registry terminal receipt → exact Directory ACK → Scope Lock completion only after the signed evidence and state-machine contracts are approved and tested. PR #693 is design evidence, not implementation.
6. Build one source-pinned acceptance matrix across Task, Artifact, Ledger, Scheduler, Executor and Dashboard. Every row must identify exact repo/ref, authoritative owner, request/response schema, state transition, durable receipt, idempotency/replay rule, failure recovery, tests and deployment evidence.

### Scope correction

PR #603's pull-request description was corrected to state the current owner scope: OpenClaw is excluded from Master Brain architecture, dependency, integration and acceptance requirements. The correction changed PR metadata only; no source file or runtime was modified.

**Integration conclusion:** multiple substantial candidate implementations exist, but the branch graph is fragmented, some verification records are stale, Dashboard is based on a historical Executor parent, TenantRegistry v14/v15 lineage is unresolved, and terminalization remains design-only. The full platform is therefore **BLOCKED / NOT END-TO-END ACCEPTED**.


## Exact-head platform refresh — 2026-12-15

This update supersedes earlier Scheduler (#599) status rows that refer to prior SHAs.

- Chat-gpt PR #599 current head: `74dc4b76ca70a6c85e16eb71a4701358f7701dde`; 68 files, 371 commits; Draft/open/unmerged. Exact-head test, Gitleaks, allowlist integrity, SonarCloud and Gitar passed. Staging smoke was skipped. The latest acceptance-matrix row also records Full History Secret Scan as passed; new-code coverage remains 0.0%, so do not equate green static analysis with test coverage or staging acceptance.
- Chat-gpt PR #603 current head: `8e1776aac0cf2fc9649f43b51614e304b355bfe2`; 53 files, 242 commits; Draft/open/unmerged. Artifact verification remains fail-closed pending signed manifest verification and independent durable read-back.
- Chat-gpt PR #561 current head: `ff5645e6a5c313e4c3fa16fb50c2d9270a4aceab`; its base remains historical Executor SHA `a74f12f7103406afead5cb3bde10dbcc791efc61`, not current #603 head `8e1776a...`. No rebase or parent synchronization was performed; browser, keyboard, screen-reader, responsive and staging acceptance remain unproven.
- Chat-gpt PR #618 remains at `d6997b6c728af3c21d1c2b41928575d64ecc8122`; v14 candidate and v15 reconciliation design only. Migration from both v14 shapes remains unproven.
- Chat-gpt PR #683 remains at `573b320cc683d7ff046c639c51730d485307a6e1`; branch CI/security checks passed but staging was skipped. Terminal receipt, exact Directory ACK and Scope Lock release remain unproven.
- Chat-gpt PR #693 remains at `f90c0fa40232661b72e906bf4351c272bad3c0d9`; documentation/design only, not a runtime implementation.
- Master_Brain PR #52 remains blocked at the private Security Engine checkout because `CROSS_REPO_READ_TOKEN` is absent/unavailable. Its 10 focused tests and runtime CI pass, but the five-source end-to-end conformance result is not established.
- Master_Brain PR #35 current head at the start of this refresh was `ea95b259c8fdfe41c01599589840569389e11ec7`; exact-head Test Plan and Runtime CI were still running when inspected. Recheck before reporting completion.

Owner-scope correction in Chat-gpt PR #603: all contradictory optional/deferred OpenClaw language in its description was replaced with the current owner decision that OpenClaw is excluded from Master Brain architecture, dependency, integration and acceptance scope. This was a PR-description-only change.

**Disposition remains BLOCKED / NOT END-TO-END ACCEPTED.** No Main/Production mutation, merge, live migration, secret provisioning or deployment was performed.


## Backend API/Data contract reconciliation — 2026-12-15

Added `docs/CONTRACTS/API_DATA_RECONCILIATION_2026-12-15.md` as a source-pinned audit artifact. It distinguishes generic Backend Main v1.0 templates from the v1.2.0 candidate, records exact runtime/schema/Hub blobs, identifies stale consumer-baseline metadata, separates BrainEntry from legacy Memory and Hub-local SQLite, and defines falsifiable acceptance tests. No Main contract or runtime was modified.

**Classification:** source-level BrainEntry API/domain alignment provisionally supported; Main documentation canonicalization open; deployed conformance unknown; Task/Artifact/platform integration not accepted.


## Exact-head and Gate workflow refresh — 2026-12-15

- Master_Brain PR #52 advanced to exact HEAD 84629d78602fbcd9e44aaf0524c30f9195ca7782. The workflow now triggers only on pull_request synchronize/open events, removing duplicate push + PR check runs. The 10-test conformance unit job passed. The full conformance job still fails at the credential precondition; all five source checkouts and the verifier are skipped. CROSS_REPO_READ_TOKEN remains unavailable. Runtime Build and Contract CI and org-policy checks were still in progress at the last poll; PR Quality Checks and Quality Gate passed.
- Master_Brain PR #35 is currently cfb74b120c8a3f150a1a997fd3b99cd48fe53002, Draft/open/unmerged, two documentation files. Its acceptance matrix now includes an exact-head refresh table for PRs #35/#52, MCP Hub #74/#76, Chat-gpt #599/#603/#561/#611/#618/#683/#693 and Security Engine #29. This table is an inventory only, not a combined runtime proof.
- MCP Hub PR #76 exact HEAD 85b61175b039247b52a3cf76baa1a7f05b8a7fd6 remains Draft/open/unmerged; exact-head CI run 49552358621 passed all eight jobs. PR #74 parent remains Draft/open/unmerged.
- Chat-gpt PRs #599, #603, #561, #611, #618, #683 and #693 remain Draft/open/unmerged at the exact heads and bases recorded in the acceptance matrix. Dashboard #561 is still based on historical Executor SHA a74f12f..., not current #603 SHA 8e1776a.... TenantRegistry v15 migration and terminalization remain unproven.
- Security Engine PR #29 current observed head is 8096f02cea7cff13052065cdfd16fdf48610cf99, Draft/open/unmerged. The code-level verifier tests do not establish live independent witness provider, operator separation or key custody.
- No Main/Production ref changed; no merge, deployment, secret provisioning, live migration or operational key change occurred.


## Contract consumer-pin correction — 2026-12-15

Backend PR #21 was updated atomically at exact HEAD `991ad8cc841db43c6675c36d1221c274f34f86b6`: `CONTRACTS/api_contract.md` now references Hub PR #76 candidate commit `85b61175b039247b52a3cf76baa1a7f05b8a7fd6`, replacing the stale Hub Main reference. The PR remains Draft/open/unmerged and its new exact-head CI is queued/in progress. The candidate reference is corrected; activation and deployed conformance are not implied.
