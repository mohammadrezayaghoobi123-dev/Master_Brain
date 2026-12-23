# MASTER BRAIN — PHASE 01 FINAL AUDIT

Date: 2026-12-16  
Method: atomic engineering, exact-SHA evidence, fail-closed disposition.

## 1. Executive verdict

**Overall disposition: PARTIALLY_ACCEPTED**

The repository inventory and immutable baseline were established for the four demonstrated repositories. The Hub↔Backend API candidate relationship has strong exact-head integration evidence. The Master_Brain conformance workflow's manifest/checkout drift was reproduced by a test-first failure and corrected in an isolated candidate branch; its 23-test unit suite now passes.

**Cross-repository integrity is not proven.** The conformance verifier itself could not run because GitHub Actions lacked a usable `CROSS_REPO_READ_TOKEN` for the private Security Engine repository. Critical Registry terminalization and artifact-verification contracts also remain incomplete. Current Chat-gpt PR #701 security/quality checks fail.

## 2. What is genuinely fixed or verified

1. Master_Brain PR #52 candidate now declares all eight immutable source checkouts in the conformance manifest's exact source set. The new regression test produced RED on the original drifted workflow and GREEN on final candidate SHA `d8a823a852fd66ba23a1e9203ec1256aab55b44e` (23/23 tests).
2. Hub PR #76 and Backend PR #21 both document API contract version 1.2.0. Hub exact-head CI verifies the real client against an immutable Backend Main snapshot, disposable PostgreSQL, and Backend process restart recovery.
3. The 1.0.0 versus 1.2.0 discrepancy is a namespace distinction: Backend service package version 1.0.0 is not the API contract version 1.2.0. Hub package version 1.1.0 is separate again.
4. Source inspection confirms the Platform Admission Scheduler prepares the Registry claim before Ledger Task creation. Ledger creates Task, Admission Receipt, claim candidate and Outbox in one local transaction.
5. Artifact verification remains fail-closed: Ledger rejects `VERIFYING` while the authoritative verifier is unavailable.
6. Security Engine PR #30's Python–JavaScript parity gate passed for its exact pinned snapshots. This does not cover the current Chat-gpt PR #701 head.

## 3. What remains broken or unknown

### Critical

- `CROSS_REPO_READ_TOKEN` is missing/empty in Actions. Final Master_Brain PR #52 run `49773842736` passed unit tests but failed credential preflight. Cross-repository conformance was skipped.
- Registry terminalization lacks a separately persisted signed Ledger Terminal Receipt and Directory terminal ACK receipt/event. TenantRegistry's consumer requires evidence the current Directory operation receipt cannot produce.
- Chat-gpt PR #706 now wires the historical reservation proof reader into TenantRegistry resolution as an additional provenance predicate. It does not prove terminal effect or ACK; the independent signed Ledger Terminal Receipt and Directory terminal-ACK chain remains open.

### High

- No authoritative Artifact Verifier API/receipt store was found; artifact digest alone is not integrity proof.
- Chat-gpt PR #701 exact-head npm audit failed, Gitleaks allowlist fingerprint checks failed, and full-history scan reported six baseline findings. The findings were not exposed or presumed false positives.
- Security Engine PR #30 parity workflow pins an older Chat-gpt snapshot, not current PR #701.
- Dashboard runtime identity and freshness semantics are UNKNOWN.
- Cross-service restart/recovery across Ledger, Directory, Registry and external effects is not proven.
- Legacy Master_Brain `.github/workflows/ci.yml` run `49773835785` failed without retrievable job records; unresolved.

## 4. Repository baseline

| Repository | Main baseline | Candidate baseline |
|---|---|---|
| Master_Brain | `489d086d38f46165084c7c6b5bf918be83f9fa0a` | PR #21 `1e693fca2824b90e64d470b5190321a45710c058`; PR #52 `d8a823a852fd66ba23a1e9203ec1256aab55b44e` |
| Master-Brain-MCP-Hub | `07c0a5c392a50fbd1b4adde93be033f406e76243` | PR #76 `3bfbaff21089b09aa425736c17c3e37ad5b5610d` |
| Chat-gpt | `c17d5385a62d2d1ea3be7ff7577b52be7ffafb8b` | PR #683 `8440c484f0e7f3ed599561228c6209e50be4477d`; PR #693 `7f30ea6121e0177a7398d689de314d4b2add8d0d`; PR #706 `d2475e6d2bc2573cf324f2d2c43f273bd490ea07`; PR #701 `5435c7ea2fd9f614b8c40a533e6af0488e413917` |
| master-brain-security-engine | `1a4efaf72683c1b3309030e663d79cf22d50a1e8` | PR #29 `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`; PR #30 `890af421d10d6ea9a3e3f466c2e3919caf1a9438` |

## 5. Contract integrity

- **Brain API:** Hub and Backend API contract 1.2.0; candidate compatibility verified by Hub PR #76 exact-head integration run `49664210273`. Deployed environment remains UNKNOWN.
- **Task Admission:** signed Scheduler/Directory proofs and Platform Admission grant bind task and scope. Scheduler source prepares Registry claim before Ledger Task creation. The full deployed chain is not independently proven.
- **Registry reservation:** PR #706 wires historical Directory reservation proof into TenantRegistry as admission provenance. Latest cross-tenant regression and full-history scan are not yet verified.
- **Registry terminal state:** incompatible/incomplete. No independent immutable signed Ledger Terminal Receipt and no Directory terminal ACK binding its digest.
- **Artifacts:** verifier unavailable; Ledger fails closed.
- **MBREG1:** fixture copies are byte-identical at declared pins; current PR #701 candidate is not parity-verified.
- **Dashboard:** UNKNOWN.

## 6. Implementation record

The only code/workflow candidate correction in this phase is on Master_Brain PR #52 branch `feat/cross-repository-conformance-gate-20261215-main`, final SHA `d8a823a852fd66ba23a1e9203ec1256aab55b44e`:

- `tests/ci/test_cross_repository_conformance.py`: test-first exact checkout/manifest set assertion.
- `.github/workflows/cross-repository-conformance.yml`: align immutable source refs and add the three missing TBFW checkouts in the conformance job.
- Rollback: normal revert commit on that isolated branch; no history rewrite.

No runtime terminalization, artifact, schema, migration, or deployed-service correction was made because the required contracts/evidence remain insufficient.

## 7. CI and verification summary

- Master_Brain PR #52 final candidate: unit 23/23 PASS; Runtime Build/Contract PASS; Quality Gate PASS; PR Quality PASS; org policy PASS; conformance BLOCKED by missing private read token; legacy CI failure opaque.
- Backend PR #21: 43 tests, 0 skipped; runtime/auth/PostgreSQL/container checks PASS.
- Hub PR #76: exact-head CI PASS; eight jobs; Backend integration including restart PASS; P1 release gate PASS; Node 22/26 benchmark skipped, Node 24 benchmark passed.
- Chat-gpt PR #706 predecessor head `e65ecf5560aa79889631bde30cc711e2bcab49c1`: Connector CI and allowlist integrity passed; staging smoke skipped; full-history scan was still in progress at the last check. Latest head `efec25f4e024fb963d9cefd9fe95d34c42a8f25b` adds cross-tenant proof-replay coverage; Connector CI and full-history scan are in progress, so no current-head PASS is claimed.
- Chat-gpt PR #683: exact-head CI, full-history scan and allowlist integrity passed on that SHA.
- Chat-gpt PR #701: npm audit, Gitleaks allowlist integrity and full-history scan failed.
- Security Engine PR #30: exact-head parity and Python unit CI passed for its pinned source set.

See `EXACT_HEAD_CI_EVIDENCE.md` for run IDs and exact SHAs.

## 8. Security and adversarial disposition

Executed tests are distinguished from static reasoning in `SECURITY_AND_FAILURE_FINDINGS.md`. No Production attack, live service penetration test, or cross-service fault-injection campaign was run. Six Gitleaks baseline findings on PR #701 remain untriaged. No secret values were exposed.

## 9. Blockers and owner action

1. Configure `CROSS_REPO_READ_TOKEN` as a fine-grained read-only Actions secret with private Security Engine Contents: Read; rerun the conformance workflow at the exact candidate SHA.
2. Keep PR #701 blocked until npm audit, allowlist fingerprint and six baseline findings are resolved.
3. Implement the independent Ledger Terminal Receipt → Directory terminal ACK → TenantRegistry consumer chain before any Registry Scope Lock release.
4. Implement a genuine Artifact Verifier receipt contract before allowing VERIFYING.
5. Establish Dashboard runtime identity/freshness and cross-service recovery evidence.

## 10. Scope integrity

Verified from the actions performed in this phase:

- Main/default branches: untouched.
- Production branches and deployed services: untouched.
- Production databases and live infrastructure: untouched.
- Secrets: no values read, exposed, or modified.
- No merge, deploy, publish, migration, force-push or history rewrite occurred.
- All implementation changes were confined to isolated candidate branches. Documentation in this audit branch is also isolated.

## 11. Final disposition

**PARTIALLY_ACCEPTED**

Repository discovery, immutable baselines, API contract alignment, the conformance checkout regression correction, and selected exact-head CI evidence are established. Full acceptance is prohibited because the private cross-repository conformance job did not run, Registry terminalization remains incomplete, artifact verification is unavailable, and the current MBREG1 consumer candidate has failing security gates.

## 12. Recommended next engineering priority

**Complete the Registry terminalization proof chain without releasing the Scope Lock:** persist a signed immutable Ledger Terminal Receipt backed by independent evidence, obtain a Directory terminal ACK receipt/event bound to its digest, and wire TenantRegistry to validate both before its existing atomic resolution/lock-release transaction. This is the highest-impact correctness blocker because current producer evidence cannot satisfy the consumer's terminal predicates; treating reservation evidence or Task state as a substitute would violate the fail-closed contract.


## 2026-12-19 addendum — canonical Backend and repository-chain correction

This addendum supersedes the Phase 01 Backend identification that named `Master_Brain/infra` as the selected canonical Backend. The selected canonical service/source is `Activi-AI/The-Brain`; the active implementation candidate is in its confirmed personal fork `mohammadrezayaghoobi123-dev/The-Brain` PR #1 → PR #2. The organization repository is read-only through the current GitHub connection; no organization PR #2 was found. The fork's Main matches the organization Main at `a7717602ed448d9e121f271434df0a1c1fa087bb`.

### New exact-head result

- Backend PR #2 head `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828`: CI run `50372938710` SUCCESS.
- Hub PR #79 head `40b1bf692c1a5a08a417a620e4ac0e1693530988`: exact-pair integration run `50398135552` SUCCESS against Backend SHA `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828`; Hub CI run `50398135594` SUCCESS.

This is the strongest current candidate-level Hub↔Backend integration evidence in this audit. It is not production deployment evidence and does not close the single-service-principal limitation, dynamic Actor authentication, multi-tenant authorization, or unsupported semantic/hybrid search.

### Remaining branch-topology defect

Hub PR #81 head `50f45b34cc60f0b68a14bb3400035d34a85834ae` is based on `53b7b727d0f789f949b6c0f0600f80d2c53ee948`, not current PR #79 head `40b1bf692c1a5a08a417a620e4ac0e1693530988`. GitHub compare reports divergence: 12 commits on PR #79 are absent from PR #81 and 8 commits are unique to PR #81. Its own CI/integration pass remains valid for its own exact snapshot, but it is not a verified continuation of the latest PR #79 chain. Reconcile the branch ancestry and rerun exact-head CI before merge consideration.

### Updated disposition

The Hub↔canonical Backend candidate edge is now **PROVISIONALLY SUPPORTED** by exact-pair CI. Organization-source promotion, merge, deployment, live credential provisioning, per-user Actor authentication, and production recovery remain **UNKNOWN / NOT VERIFIED**. The former PostgreSQL Backend under `Master_Brain/infra` is not canonical and must not be dual-written.

No merge, deployment, migration, production change, or live secret change was made by this addendum.


## 2026-12-19 addendum — write idempotency semantic gap

The canonical Backend + Hub candidate path now has exact-pair CI evidence, but a further source audit found that Hub idempotency keys are derived solely from the canonical request payload. This makes the Hub's behavior permanent content-addressed deduplication: any two independent save calls with equivalent payloads always replay the same stored entry because Backend idempotency records have no expiry.

The current tests prove this behavior; they do not establish that it is the intended product semantic. The API contract currently describes retry safety but does not disclose that intentional duplicate entries are impossible through this client. The Backend API without an Idempotency-Key can create distinct entries, so the Hub's behavior is stricter than the Backend's.

Disposition: **SEMANTIC DECISION REQUIRED / NOT CLOSED**. Decide between (a) intentional permanent content deduplication, documented and tested as a product invariant, or (b) request-scoped idempotency using a caller-supplied stable operation key, allowing distinct intentional saves of identical payloads. Do not silently change the key derivation or retention semantics. Comments recording this finding were added to Hub PR #79 and Backend PR #2.


## 2026-12-19 addendum — replay-after-delete false-success path

The idempotency audit found a higher-severity cross-operation defect. Hub computes the idempotency key from the complete payload. Backend permanently stores the original response snapshot. Backend soft-delete updates only the memory tombstone and append-only audit; it does not retire or bind the idempotency receipt to the tombstone. Active search/recent omit deleted rows.

A later Hub save of the identical payload therefore replays the old deleted entry response rather than creating an active entry. The caller receives a successful BrainEntry response, but the returned ID is not visible in active search/recent. This is a false-success/data-recovery defect.

The existing Backend tests separately verify idempotent replay, soft delete, and persistence across restart; the inspected test suite does not compose replay-after-delete. Finding recorded in Backend PR #2 and Hub PR #79 comments. Status: **HIGH / OPEN**. A regression test and an explicit operation-key/tombstone policy are required before claiming the write lifecycle is fully correct. No runtime code or database was changed by this audit.


### Hub tool-level operation identity limitation

At the exact Hub PR #79 head, `src/tools/save.ts` exposes no caller-supplied `operationId` or `idempotencyKey`; the MCP `brain_save` schema accepts only content/type/tags/summary/project. The handler passes only the payload to `BrainClient.save()`, which always derives the idempotency key from that payload. Thus no current MCP caller can intentionally distinguish a new identical save from a retry or request a new key after a soft-delete. Any request-scoped fix must update the MCP schema/definition, handler, client, Backend contract and integration tests together.


## 2026-12-19 addendum — exact-head CI closure and regression-test recheck

This addendum records a fresh read-only verification. It does not change the runtime contract or close the open write-lifecycle defect.

### PR #55 exact-head CI

At PR #55 head `29e668fde4eaa8e5a529993a607d8d4deefae8e0`, GitHub Actions now reports all four pull_request workflow runs completed successfully:

- Runtime Build and Contract CI — run `50406325662` — SUCCESS.
- Quality Gate — run `50406325647` — SUCCESS.
- PR Quality Checks — run `50406325644` — SUCCESS.
- org-policy-enforce — run `50406325612` — SUCCESS.

This supersedes the earlier queued/in-progress snapshot for this exact SHA. It proves those four checks for this documentation/audit branch snapshot only; it does not establish merge approval, runtime deployment, production readiness, or closure of findings in other repositories.

### Backend/Hub lifecycle test recheck

The following exact candidate snapshots were re-read:

- Backend PR #2 `src/http-app.test.ts`, blob `198ae33a093940e4ec85b374bbb124565bf24cea`: tests idempotent HTTP replay/key conflict and separately tests soft delete/search visibility; no composed replay-after-soft-delete regression case was found in this file.
- Hub PR #79 `tests/brain-client.test.ts`, blob `353489f448bec760a390fd6687389b36f42eaa9e`: asserts equivalent canonical payloads produce the same idempotency key.
- Hub PR #79 `tests/brain-backend.integration.test.ts`, blob `166b94584473c88a89c5fd92b2544b992a6a174b`: covers concurrent/sequential replay, response loss, restart durability and deletion visibility, but does not assert that saving the same payload after deletion creates a new active entry or returns a stable tombstone-specific conflict.

Runtime source recheck remains consistent with the open finding: Hub `brain_save` exposes no caller-supplied operation identity; Backend replays the stored response before creating a new entry; soft delete does not retire or tombstone-bind the idempotency record. Status remains **HIGH / OPEN**.

### Candidate chain disposition

Backend PR #2 and Hub PR #79 exact-head CI runs remain SUCCESS at their previously recorded immutable SHAs. Hub PR #81 also has successful checks for its own SHA, but a fresh compare still reports divergence from PR #79: 12 commits exist only on PR #79 and 8 only on PR #81. The branches must be reconciled and exact-head checks rerun before any merge consideration. No rebase, cherry-pick, merge, runtime code change, migration, or deployment was performed by this addendum.


## 2026-12-19 addendum — test-first Backend tombstone replay regression candidate

### PR #55 exact-head CI closure

At PR #55 exact head `9289d2f2eb4e1f570dc4293be89ece87755418fc`, all four pull_request workflows are now completed successfully:

- Runtime Build and Contract CI — run `50407214882` — SUCCESS.
- Quality Gate — run `50407215063` — SUCCESS.
- PR Quality Checks — run `50407214866` — SUCCESS.
- org-policy-enforce — run `50407214880` — SUCCESS.

This is documentation/audit branch verification only. It does not close runtime findings in Backend, Hub, Ledger, Registry, or Artifact verification.

### Backend RED-phase candidate

- Repository: `mohammadrezayaghoobi123-dev/The-Brain`.
- Draft PR #6: `https://github.com/mohammadrezayaghoobi123-dev/The-Brain/pull/6`.
- Branch: `feature/brain-tombstone-replay-red-20261219`.
- Base: Backend PR #2 branch at exact SHA `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828`.
- Current candidate SHA: `e49851d474f78e5e9f9464101c9efc66b59ee131`.
- Only changed file: `src/http-app.test.ts`; no runtime source, schema, migration, Main, Production or secrets changed.
- New HTTP regression sequence: create with an Idempotency-Key → soft-delete the created entry → retry the same request/key. Required invariant: replay must not be returned as a successful save; tombstone remains intact and active recent remains empty. The test intentionally does not prescribe an HTTP status/code, leaving the precise typed error contract open.
- Exact-head push CI run `50407463796` is currently in progress on Node 22 and Node 24. RED failure has not yet been observed; do not label the test RED until the run completes and the failure is confirmed to be the new assertion rather than setup/build noise.

### Next TDD gate

1. Confirm the exact-head run fails at the tombstone replay assertion on both Node versions (or classify any environment failure separately).
2. Only after confirmed RED, implement the smallest Backend transactional replay check on this isolated branch: resolve the stored response's entry ID within the same org/project scope, inspect `deletedAt`, and return a stable typed non-success outcome when tombstoned. Do not restore the row, mutate the immutable idempotency receipt, or delete history.
3. Add assertions for typed outcome and preservation of tombstone/audit state after the API error contract is explicitly selected.
4. Rerun Node 22/24 full CI; then add the Hub-side operation ID propagation in a separate compatible candidate and run exact-pair integration against the exact Backend SHA.
5. Keep PR #6 and parent PR #2 Draft/unmerged; no deploy or production migration.


## 2026-12-19 addendum — Backend tombstone replay guard implemented and Hub pair verified

### Backend TDD evidence

The test-only Backend candidate at SHA `e49851d474f78e5e9f9464101c9efc66b59ee131` produced the expected RED result on both Node 22 and Node 24 in workflow run `50407463796`. The failure was the new assertion itself: after create → soft-delete → same-key replay, the HTTP response was still successful (`true !== false`). On Node 22, 33 existing tests passed and the new regression was the only failure.

The isolated Backend candidate then added a transactional replay guard at current PR #6 head `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc`:

- Resolve the original response's entry ID within the same org/project scope while inside the existing immediate SQLite transaction.
- Reject a replay when the entry is tombstoned with HTTP 409 `IDEMPOTENCY_RESULT_TOMBSTONED`.
- Reject a replay when the referenced entry no longer exists with HTTP 409 `IDEMPOTENCY_RESULT_UNAVAILABLE`.
- Preserve the immutable idempotency receipt and deleted row; do not restore data or erase history.

Exact-head Backend workflow run `50407641968` completed SUCCESS on Node 22 and Node 24. Node 22 log confirms TypeScript build, 34/34 tests, and npm audit with 0 vulnerabilities. Node 24 log confirms the tombstone regression passes and npm audit with 0 vulnerabilities. PR #6 remains Draft/open/unmerged and is stacked on Backend PR #2 exact SHA `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828`.

### Hub exact-pair verification

A new Hub candidate was created as Draft PR #82, head `197afd74f36d1236b74bf555375f8ab8629cae7c`, based on Hub PR #79 head `40b1bf692c1a5a08a417a620e4ac0e1693530988`. Its integration workflow pins Backend PR #6 exact candidate SHA `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc`.

Changes in Hub PR #82:

- Exact immutable Backend pin updated in the integration workflow.
- Real Hub BrainClient integration now creates an entry, deletes it, retries the same payload/key, requires a 409 error, and verifies the tombstoned ID is absent from recent and keyword search.
- API contract documents the two typed replay errors.

Exact-head Hub runs completed SUCCESS:

- Hub to canonical The-Brain integration — run `50407862533`; real integration test executed (1 test passed, not skipped).
- Master Brain MCP Hub CI — run `50407862542`; Node 22.14.0, Node 24, Node 26, and npm-audit-moderate-plus all SUCCESS.

PR #82 remains Draft/open/unmerged. No deployment, Main modification, migration, live secret, or production data operation was performed.

### Remaining write-contract gap

The tombstone false-success path is closed in these isolated candidate snapshots, but Hub still derives `Idempotency-Key` from canonical request content. Caller-supplied stable operation IDs and the ability to create two intentional identical-content entries remain unimplemented. That work must separately update the MCP input schema, handler, client, Backend contract and exact-pair integration. Do not claim full write-lifecycle completion until this is addressed.


## 2026-12-19 addendum — caller-stable operation ID candidate verified end to end

A backward-compatible Hub candidate adds optional caller-supplied operation identity without changing behavior for existing callers that omit it.

- Hub Draft PR #83: `https://github.com/mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub/pull/83`.
- Exact head: `1af0fa84765b066c2ced0622b9f422b596dc827f`.
- Base source: Hub PR #82 candidate; Backend pin remains The-Brain PR #6 exact SHA `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc`.
- `BrainClient.save(entry, operationId?)` validates 1–255 printable ASCII and forwards a supplied ID unchanged as `Idempotency-Key`; if omitted, the legacy canonical-content-derived key remains.
- MCP `brain_save` exposes the optional ID in both Zod and JSON schemas and passes it through the handler.
- Unit tests cover retry reuse and reject blank, control-character, non-ASCII and overlength IDs before network dispatch.
- Real Hub↔Backend integration covers same payload with two distinct IDs producing two entries, same-ID replay returning the original, response-loss + Backend restart retry reusing the same ID, and tombstoned replay returning a conflict.

Exact-head checks:

- Hub integration run `50408328481`: SUCCESS; one real HTTP integration test executed and passed (not skipped).
- Hub CI run `50408328465`: SUCCESS on Node 22.14.0, Node 24, Node 26 and npm-audit-moderate-plus.

Compatibility semantics are explicit: omitted ID preserves old deduplication; supplied ID opts into caller-defined logical operation identity. A new logical save, including identical content, must use a new ID; retries of the same operation must reuse the exact same ID, including after timeout/restart. Operation IDs do not establish user identity or authorization.

PR #83 remains Draft/open/unmerged. No merge, deployment, migration, live secret, Main or Production change was performed.


### Verification refresh — Hub operation ID schema/handler parity

At Hub PR #83 current head `34823acd510783309789c292f60d30360197fc43`, the Hub CI run `50408666840` completed SUCCESS across Node 22.14.0, Node 24 and Node 26, plus npm-audit-moderate-plus. The new `tests/save-tool-schema.test.ts` passed all 8 tests, covering optional schema acceptance, blank/control/non-ASCII/overlength rejection, JSON Schema/Zod constraint parity, and unchanged operationId forwarding from `brain_save` handler to BrainClient.

The exact-pair integration at the immediately preceding Hub head `1af0fa84765b066c2ced0622b9f422b596dc827f` completed SUCCESS in run `50408328481` (one real integration test passed, not skipped). The latest head `34823acd510783309789c292f60d30360197fc43` has a new integration run `50408666854` still in progress at the Hub checkout step; therefore latest-head exact-pair integration is **PENDING**, not yet re-certified. The integration test body and Backend pin are unchanged from the preceding passing head; only schema validation parity/handler tests were added afterward.

PR #83 remains Draft/open/unmerged. Do not mark its exact-pair gate fully closed until run `50408666854` completes successfully on the current SHA.

## 2026-12-19 verification refresh — Hub operation ID exact-pair green; Registry consumer gap

### Hub PR #83 latest exact-head result

At Hub PR #83 head 34823acd510783309789c292f60d30360197fc43:
- Hub CI run 50408666840 completed SUCCESS: Node 22.14.0, Node 24, Node 26, type checks, native SQLite smoke tests, unit tests, builds, and npm-audit-moderate-plus.
- Real Hub↔Backend integration run 50408666854 completed SUCCESS. The immutable Backend candidate 2b61bf9175fad2bb43a9e2be680affc3e33bd2bc was checked out and verified, built, and exercised through the real HTTP integration including response-loss/restart. Log confirms 1 test passed, not skipped.
- The integration checkout had a transient SSL timeout on its first fetch; the configured retry succeeded and all remaining steps passed.
- PR #83 remains Draft/open/unmerged. This closes the previously pending exact-pair CI gate for this candidate SHA only; caller inventory and stress/failure-injection gates remain.

### Registry historical reservation proof — consumer remains disconnected

At Chat-gpt PR #706 head 1a5cd53eb6c68e8861ae6a81287f9becdd8e427d:
- TenantDirectory now exposes `getRegistryAdmissionReservation`; the adapter exposes `registryAdmissionStore.getHistoricalReservationProof` and tenant-scopes the call.
- The exact-head `tenant-registry.js` consumer still invokes `directory.getRegistryOperationReceipt` only. It does not call `getRegistryAdmissionReservation` or `getHistoricalReservationProof`.
- The Directory reservation proof is useful immutable reservation/linkage evidence, but it is not a signed terminal ACK and does not replace the missing signed Ledger Terminal Receipt or independent external-effect attestation.
- A consumer regression test was added to the PR #706 branch at commit 89b32848a93564d0618b9b42e8929568716e0bc4. It requires terminal resolution to remain held when the historical reservation proof is unavailable. No workflow runs or combined status were returned for that exact test commit; status is NOT RUN/UNKNOWN, not RED and not PASS.

Next safe action: obtain exact-head CI execution for the test-only commit, confirm the expected RED result, then implement the narrow consumer read/validation and add valid, missing, malformed, cross-tenant, and linkage-substitution tests. Even after that repair, Registry terminalization remains blocked until the independently signed Ledger Terminal Receipt, Directory terminal ACK, and valid evidence-policy outcome are implemented. Never treat a historical reservation proof alone as terminal evidence.

No merge, deployment, Main/Production mutation, migration, secret operation, or live data change was performed.
## 2026-12-19 addendum — Registry historical reservation proof consumer TDD

### RED evidence

- Chat-gpt PR #706 test-only commit `89b32848a93564d0618b9b42e8929568716e0bc4` added a test requiring Registry not to release its Scope Lock when a terminal Directory operation receipt is present but the historical reservation proof reader is unavailable.
- Cloud Engineering Connector CI run `50413323266` failed at exactly that assertion: `resolvePermitAdmission` returned `resolved:true` instead of holding. Test totals: 484 passed, 1 failed across 47 files. Dependency audit/setup completed successfully; this is a real behavioral RED, not setup noise.

### Candidate repair

- Chat-gpt PR #706 head `dbbf6b15436fb00171d13cebf8da3c72c51d5561` now retains the Directory Durable Object stub and calls `getRegistryAdmissionReservation({ admissionId: ledgerReceipt.admissionId, tenantId })` after the existing Ledger receipt and Directory terminal/ACK predicates pass.
- Missing reader/lookup failure returns fail-closed `DIRECTORY_RESERVATION_PROOF_UNAVAILABLE` with `operatorHold:true`.
- Returned proof is bound to Ledger admission ID; tenant, project, task, environment, operation, outbox, attempt; Registry operation digest; acceptance/linkage/reservation SHA-256 digests; reservation assertion JTI/key ID; and positive reservation timestamp. Mismatch returns `DIRECTORY_RESERVATION_PROOF_INVALID` and preserves the active Scope Lock.
- The candidate tests include missing proof, valid proof for the successful resolution path, and a substituted Registry operation digest. No terminal ACK, Ledger signature, or evidence quorum predicate was relaxed.

### Exact-head verification status

- Candidate head `dbbf6b15436fb00171d13cebf8da3c72c51d5561` Cloud Engineering Connector CI run `50413610503`: IN PROGRESS at `Run tests` when last inspected.
- Gitleaks Allowlist Integrity run `50413610540`: SUCCESS.
- Full History Secret Scan run `50413610675`: IN PROGRESS.
- Therefore the consumer repair is **NOT YET VERIFIED**. Do not claim GREEN until full Cloud Engineering Connector CI and secret scan finish on the exact head.

### Scope and remaining hard blockers

The historical reservation proof confirms immutable admission provenance. It is not a terminal ACK, not a signed Ledger Terminal Receipt, and not an independent observation of external effects. Registry terminalization remains fail-closed until C-03, C-04, and C-06 are separately resolved with real signed receipts, independent evidence lineage, and policy-bound outcome disposition. No Scope Lock release is authorized by this candidate alone.

No Main/Production change, merge, deployment, migration, secret operation, or live data mutation was performed.
### Hub operation ID conflict regression — latest candidate head

Hub PR #83 advanced to `d8408cb250e9f1476484b511534317df989e8ec9` with an additional real Backend integration assertion: reusing one operation ID with a changed request payload must return HTTP 409. The exact-head Hub CI run `50413525309` passed on Node 22.14.0, Node 24 and Node 26 with type checks, SQLite smoke tests, unit tests, builds and dependency audit. Exact-pair real HTTP integration run `50413525322` also passed; the workflow verified the immutable Backend pin and reports one real integration test passed (not skipped). PR #83 remains Draft/unmerged and still requires caller inventory, bounded concurrency/failure injection, and parent-first lineage review.
### Registry reservation proof consumer — exact-head runtime GREEN

After the initial candidate exposed an undefined validator constant (`SHA256`), the validator was replaced with explicit anchored digest/identifier regexes. The corrected exact head is `7c20d79a8c7e2a3de3c1a195709bcd2ac6c30e95`.

- Cloud Engineering Connector CI run `50413843075`: SUCCESS; 47 files / 486 tests passed; Platform Admission Signer 10/10; Platform Admission Scheduler 10/10; npm audit found 0 vulnerabilities; JavaScript syntax and Wrangler configuration checks passed.
- The two new consumer regressions passed: missing historical proof retains the lock; a substituted Registry operation digest is rejected. The existing successful resolution test passed with a valid historical proof.
- Gitleaks Allowlist Integrity run `50413843144`: SUCCESS.
- Full History Secret Scan run `50413843015`: still IN PROGRESS at merge-resolution scan when last checked. The candidate is runtime-test GREEN, but final security scan is PENDING.
- Post-deploy staging smoke: SKIPPED; no deployment.

The candidate remains Draft/unmerged. C-05's disconnected historical reservation proof reader is now consumed and validated in the candidate, subject to final secret-scan completion. This only verifies admission provenance and does not close terminal ACK, independent Terminal Attestation, or signed Ledger Terminal Receipt gaps.
### Full-history baseline findings — exact historical exceptions added

At Chat-gpt PR #706 predecessor head `7c20d79a8c7e2a3de3c1a195709bcd2ac6c30e95`, Full History Secret Scan run `50413843015` reached complete commit/ref coverage (10,357 commits; 242 two-parent merge resolutions covered, 241 eligible, zero unsupported/unscanned) but failed its baseline scan on four historical `generic-api-key` findings.

Read-only triage of all four exact coordinates established:
- `docs/security/2026-12-18-worker-access-oidc-integration-execution-ledger.md:155` at commit `1614dc26851bcf39385309d4883f990a44d75fcd` contains a 40-character Git commit identifier. GitHub `fetch_commit` verified it is a real commit titled `feat(identity): route Worker Actor OAuth and preserve service principal`.
- Three occurrences at line 315 of `security/tests/test_full_history_scan_orchestration.py` in commits `a0eacc025682d4f5dc174a8f1344e3bb67974d23`, `8d00c96d0817be5aa6437be9cf10cc05c7314575`, and `fb79e2eb4ca471356b41a4e605149bc906b7d47f` contain the public Gitleaks `generic-api-key` regex SHA-256 fingerprint `749502...dbf7fa` in a test assertion. This is the same public detector fingerprint independently reproduced in the earlier exact-rule self-match triage; it is not a service credential.

Four allowlists were added in Chat-gpt PR #706 current head `e65ecf5560aa79889631bde30cc711e2bcab49c1`, each constrained to exactly one commit, file path, full-line expression, and `generic-api-key` rule. The validator's expected inventory is now 49 total allowlists / 32 exact historical line exceptions. No global rule disablement, path-wide exception, or commit-range suppression was added.

Exact-head Gitleaks Allowlist Integrity run `50414828152`: SUCCESS, including policy validation. Exact-head Cloud Engineering Connector CI run `50414828179` and Full History Secret Scan run `50414828112` were still running at the last check. Therefore the exact historical exceptions are policy-validated, but a clean full-history scan is not yet established.

## 2026-12-19 rolling integration update

- The canonical Backend service is `Activi-AI/The-Brain`, not the historical `Master_Brain` contract/runtime repository. Personal fork PR #6 (`2b61bf9175fad2bb43a9e2be680affc3e33bd2bc`) contains the transactional tombstone replay guard and exact-head CI passed on Node 22/24.
- Hub PR #83 (`d8408cb250e9f1476484b511534317df989e8ec9`) includes PR #82 ancestry (13 commits ahead / 0 behind) and adds optional caller-stable `operationId`. Exact-head Hub CI `50413525309` and real Hub↔Backend integration `50413525322` passed against the immutable Backend PR #6 pin. AutoMemory's two direct save paths are not yet migrated to caller IDs; do not claim every caller uses the new contract.
- Chat-gpt PR #706 now consumes historical Directory reservation proof in the TenantRegistry resolver. The new cross-tenant replay test is on head `efec25f4e024fb963d9cefd9fe95d34c42a8f25b`; Gitleaks allowlist integrity passed (`50415178968`), while Connector CI (`50415179131`) and Full History Secret Scan (`50415179087`) remain in progress. Staging smoke is skipped.
- All candidates remain Draft/unmerged. No Main/Production change, deployment, migration, secret mutation, or live-data operation was performed.


## 2026-12-19 AutoMemory producer idempotency follow-up

- A producer-level gap remained after `brain_save` gained optional caller-stable `operationId`: `brain_observe` and AutoMemory did not forward it to the Backend.
- Hub PR #84 now validates optional `operationId` at the MCP schema boundary and forwards it through `brainObserve` → `processInteraction` / `saveDirectly` → `BrainClient.save`.
- Regression coverage verifies schema rejection, JSON-schema parity, handler forwarding, and the actual Backend `Idempotency-Key` header on both AutoMemory and direct-save paths.
- Exact head `4c8bffac365df2bf573b536eb17584bcfb14fd09`: Hub CI `50416400957` PASS (288 passed, 1 skipped; Node 22.14.0 / 24 / 26 + npm audit); real Hub↔Backend integration `50416400876` PASS against Backend PR #6 pin `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc`.
- Limitation: local AutoMemory content-hash deduplication is unchanged and still controls duplicate observation suppression. `operationId` is a backend retry identity, not an override of local deduplication.
- PR #84 remains Draft/open and stacked on PR #83. No merge, deploy, migration, or Production mutation occurred.


## 2026-12-19 — Backend identity and AutoMemory tenant-boundary audit

### Verified candidate corrections

1. Chat-gpt PR #751 persists and validates the Directory reservation proof in the TenantRegistry permit-resolution receipt. Exact-head Connector CI `50516949785` and full-history secret scan `50516949805` passed. Staging smoke was skipped.
2. The-Brain PR #10 adds a read-only authenticated identity endpoint and a tenant-scoped operation-receipt resolver. Its latest README-updated head `4b9aee416cefe3505122ba9d995dc1a6221435d7` passed Backend CI `50519567199` and The-Brain CI `50519567344`.
3. Hub PR #87 consumes the authenticated Backend scope before production AutoMemory touches SQLite Dedup. The file is atomically bound to one org/project/service identity. A different scope is rejected; non-empty legacy stores with no verifiable identity are not silently adopted.
4. Hub PR #87's exact-head real Backend integration `50519719049` passed. It exercised the authenticated identity route, forged identity-header resistance, real SQLite identity binding, response-loss/restart receipt reconciliation and tombstone rejection.

### Remaining blockers and uncertainty

- Hub PR #87 full CI run `50519718980` is PENDING with no job records yet; the integration PASS does not substitute for unit/type/build/audit CI.
- The protected Hub API contract still lacks the two new endpoints. The exact approval phrase `ÄNDERUNG ERLAUBT: ...` has not been supplied; no protected contract file was modified.
- A non-empty legacy Dedup database without a stored authenticated identity is deliberately blocked. A separately reviewed, evidence-backed migration procedure is still needed before such a database can be used by the new production code.
- Mixed-version Hub processes sharing one SQLite file are not accepted; every writer must enforce the same identity-binding contract.
- The Backend endpoint exposes the configured service scope only. It does not create per-user identity, multi-tenant membership authorization, or production topology evidence.
- None of these candidate PRs is merged or deployed. Staging/Production state remains unchanged and deployment topology remains UNKNOWN.

**Disposition:** improved candidate-level integrity; not Production-ready. Preserve Draft status until the Hub exact-head full CI and protected API-contract approval gate are resolved.


### Latest Hub operator-path hardening — 2026-12-19

- Hub PR #87 latest exact head: `ccd10ed9db121e517d30d4dfcf21521765961ef2`.
- Added a fail-closed production guard to the operator-only Dedup CLI: while the CLI cannot fetch and bind the authenticated Backend identity, it refuses production list/audit/resolve operations. This prevents a local maintenance command from bypassing the new tenant-scope boundary.
- Regression test added for the production refusal path.
- Exact-head real Hub↔Backend integration run `50520022898`: PASS against Backend code pin `d4c20be7fa9410ff08071f09d9e2856301e4bead`.
- Exact-head full Hub CI run `50520022949`: PENDING, no job records returned. The full unit/type/build/audit result remains UNKNOWN.
- PR #87 remains Draft/open/unmerged. The protected Hub API contract approval phrase has not been supplied; no protected contract file was modified.


## 2026-12-22 hostile revalidation — integration candidate status

- Master_Brain PR #52 remains Draft/open at `fa56d9b42c95e121ad1cef5597b21f358b7f308c`. Unit tests and all public source pins pass. The private Security Engine preflight still fails at repository read with HTTP 404 using `CROSS_REPO_READ_TOKEN`; the exact private commit and fixture had previously been independently verified through connected GitHub access. This isolates the blocker to Actions credential effectiveness/authorization, not evidence that the pinned fixture is absent. Do not bypass this gate or claim full conformance.
- MCP Hub PR #93 remains Draft/open at `e7c16cc036de5e9034f5bae0280135fe0474b47c`; Hub CI `51031208003` and exact-pair integration `51031208267` pass.
- Chat-gpt PR #749 remains the base dependency for PR #755. Its exact-head Gitleaks and full-history checks pass. PR #755 exact-head Cloud Agent CI and Full History Secret Scan also pass; it must not be accepted independently of its base chain.
- Security Engine PR #38 exact-head Python and pin-validator CI pass. Its consumer contract remains candidate-level; no live Worker URL, auth secret provisioning, durable namespace, or external replay call has been verified.
- Chat-gpt PR #706 advanced to `7056dd9e89dfe9ecaede3a01445f0951bd360676` on base `1ef7988f0866fea30a052002975aaa01251db4dc`; Connector CI, Gitleaks Allowlist Integrity, and Full History Secret Scan all pass on that exact head. Earlier exact-head evidence must not be substituted for this head.

### Disposition

Candidate-level source and CI integrity has improved, but end-to-end system integration remains **NOT PROVEN**. The private cross-repository gate is BLOCKED; Replay Registry live operation, anti-replay/anti-rollback, production topology, durable Task-linked Artifact persistence, and full Task → Artifact → Ledger → Scheduler → Executor → Dashboard acceptance remain UNKNOWN unless separately evidenced. No Main/default branch, Production, secret, deployment, or merge was changed by this audit.

## 2026-12-22 Replay Registry Staging and cross-repository refresh

### Verified deployment and source identity
- An isolated Cloudflare Staging Worker is active: `master-brain-cloud-agent-replay-staging`, endpoint `https://master-brain-cloud-agent-replay-staging.mohammadrezayaghoobi123.workers.dev/internal/replay-registry/consume`.
- Deployment `8366458e-db1f-40ce-adc8-18f6c8901c47`; active version `118a5312-8d64-4b77-b194-4dbb2002193a`; `REPLAY_REGISTRY` Durable Object binding to `ReplayRegistry`; Staging migration tag `v1`.
- Cloudflare module bytes were independently read back and matched Git blob IDs at deployed source commit `c69f6451a763a9c39d2d782c602b14499b4ae94b`: `src/core.js` = `1705374d055c061eca58509ad3021e2f692005b5`, `src/replay-registry.js` = `e1bb17400a2816144cc1db6d1b3e0005aeb4d721`, and `src/replay-registry-staging.js` = `b4cac30bdd01f3f894ea1be4f830e0bd1ca825d3`.
- This proves byte identity for the deployed Staging modules, not secret availability or successful authenticated consumption. No secret value was read. No authenticated live POST or replay/concurrency matrix has been executed.

### Exact candidate heads and CI
- Chat-gpt PR #755 HEAD `2548daf3adacb4a3954c12e57fea2e2bf72dd26b`: Cloud Agent CI `51068025044` PASS; Full History Secret Scan `51068025113` PASS; SonarQube Quality Gate PASS with 0 new issues and 0.0% duplication on new code. The shared consume-handler refactor is candidate-only and is not deployed; live Staging remains on the byte-verified `c69f6451` modules.
- Security Engine PR #38 HEAD `f5063745f264d6533b78dc2dd919a8a4851cfc3d`: Python Unit Tests `51060677820` and Pin Validator Unit Tests `51060677874` PASS on Python 3.11 and 3.13. The workflow pins the Staging endpoint, but no live authenticated POST is verified.
- Master_Brain PR #52 HEAD `20bf79ddb88cdf80ed41420f6355f546fcddea63`: focused conformance unit and public-source-pin gate PASS in run `51067394968`; private cross-repository job FAIL CLOSED because Actions receives HTTP 404 when reading the private Security Engine repository with `CROSS_REPO_READ_TOKEN`. This is an authorization blocker, not a public source-pin failure.
- MCP Hub PR #93 HEAD `e7c16cc036de5e9034f5bae0280135fe0474b47c`: Hub CI `51031208003` and exact-pair integration `51031208267` PASS.

### Disposition
- PRs #52, #755, #38, and #93 remain Draft/open/unmerged.
- Keep `anti_replay_status=NOT_IMPLEMENTED`. Staging secret provisioning, HTTP 201 `CONSUMED`, live replay/conflict/concurrency/failure behavior, backup/restore, anti-rollback, receipt recovery, key custody, and Production deployment remain UNKNOWN.
- No Main/default branch or Production mutation, merge, secret change, or live-data operation was performed.

 
## 2026-12-23 authoritative Replay Registry Staging and conformance refresh

This addendum supersedes the 2026-12-22 Staging deployment/version and source-provenance statements above.

### Live Staging deployment and exact source identity
- Read-only Cloudflare API observation at 2026-12-23 18:05 UTC: Worker `master-brain-cloud-agent-replay-staging`, active deployment `69106c40-5497-4408-8171-63f0fb512a67`, active version `24c0cda9-3b28-46a7-8466-ccd7926c9b03` at 100% traffic.
- The active version reports the `REPLAY_REGISTRY` Durable Object binding to class `ReplayRegistry`, migration tag `v1`, namespace `05beeb56b0694524b93b9827c1d8e61a`.
- Cloudflare's read-back of deployed module bytes was hashed using Git blob SHA-1 framing and matched all three files at Chat-gpt PR #755 HEAD `2548daf3adacb4a3954c12e57fea2e2bf72dd26b`:
  - `cloud-agent/src/core.js`: `1705374d055c061eca58509ad3021e2f692005b5`
  - `cloud-agent/src/replay-registry.js`: `5d5c4db5dda8508e242edc3e84dd30db054a2da6`
  - `cloud-agent/src/replay-registry-staging.js`: `0299e9eb2d90190b77fe5fac640fe6fa6085ebea`
- The PR #52 manifest and public source profile now pin that exact deployed candidate commit. The workflow's public and full-gate checkouts and the regression test's expected immutable SHA were updated together. Required markers were moved to the files that actually own the shared authentication/consume boundary.

### Exact-head PR #52 evidence
- Exact current PR #52 head for this evidence: `173485409d2317436d7a16a1318bd3aace8d904b`.
- Cross-Repository Conformance Gate run `51404061156`: unit suite **PASS (33/33)**; public-source-pin gate **PASS**; private conformance job **FAIL-CLOSED** at the credential authentication preflight.
- The private job reports `CROSS_REPO_READ_TOKEN could not authenticate to GitHub API`. Private source checkout and the downstream full verifier were skipped. This is not a private-source conformance result.
- Runtime Build and Contract CI `51404061192`: **PASS**. Quality Gate `51404061147`: **PASS**. PR Quality Checks `51404061179`: **PASS**. Organization Policy `51404061161`: **PASS**.

### Remaining operational blocker and safety boundary
- A read-only Cloudflare secret-binding inventory returned an empty list for the Staging Worker. No secret values were read. The pinned handler returns HTTP 503 when `REPLAY_REGISTRY_AUTH_TOKEN` is absent or invalid; therefore authenticated Staging consumption is not currently usable.
- No authenticated POST was issued. No `CONSUMED` receipt, live replay/conflict/concurrency/timeout matrix, backup/restore, anti-rollback, signed receipt, or recovery proof is established.
- `anti_replay_status=NOT_IMPLEMENTED` remains the correct status. This deployment is Staging only; Production remains untouched.
- No secret was created or changed, no merge occurred, and no Main/default-branch or Production mutation was performed.
