# Phase 01 — Atomic Change Plan

## Completed candidate-level correction

### A. Conformance checkout/manifest consistency

- Repository: `Master_Brain`
- Branch: `feat/cross-repository-conformance-gate-20261215-main`
- Original base: `489d086d38f46165084c7c6b5bf918be83f9fa0a`
- Final candidate SHA: `d8a823a852fd66ba23a1e9203ec1256aab55b44e`
- Changed files:
  - `tests/ci/test_cross_repository_conformance.py`
  - `.github/workflows/cross-repository-conformance.yml`
- Invariant: workflow checkouts exactly equal the manifest's repository/commit/directory source set.
- Regression: added a test that parses pinned checkout steps and compares the complete set with the manifest.
- RED evidence: exact-head run `49772959840` failed the new unit test against the original drifted workflow.
- GREEN evidence: exact-head run `49773842736`, unit job passed 23 tests; conformance job was blocked at private read-access preflight.
- Other exact-head checks: Runtime Build and Contract CI `49773842785` PASS; Quality Gate `49773842693` PASS; PR Quality Checks `49773842959` PASS; org-policy-enforce `49773842862` PASS.
- Not merged. No runtime source, schema, migration, Main, Production or secret was changed.

### Rollback

Do not rewrite the branch. If the candidate is rejected, use a normal revert commit on this isolated branch or close the Draft PR. Do not merge the revert to Main without separate authorization.

## Required owner action

Configure `CROSS_REPO_READ_TOKEN` as a fine-grained, read-only GitHub Actions secret with access to the private Security Engine repository and Contents: Read. Do not provide the token value in chat, logs, or commits. Then rerun the conformance workflow against the exact final candidate SHA. Do not bypass the preflight.

## Critical runtime work — not yet safe to implement

### Registry terminalization sequence

1. Freeze exact parent and candidate SHAs for PR #683, #693, #706.
2. Define immutable Ledger Terminal Receipt identity, canonical payload/digest, issuer, key version, signature, tenant/project/task/admission/claim/reservation/lease generations and terminal outcome.
3. Define independent Terminal Attestation source policy, provenance, freshness, trust-domain quorum, contradiction behavior and typed UNKNOWN/DISPUTED outcomes.
4. Persist the Ledger Terminal Receipt and event append-only in the Ledger transaction; bind Registry outbox delivery.
5. Add Directory terminal inbox and immutable ACK receipt/event binding the exact Ledger receipt digest and all operation scope fields.
6. Wire TenantRegistry to consume the terminal ACK and validate it before inserting the Resolution Event/Receipt and deleting only the exact active Scope Lock row in the existing local transaction.
7. Add RED-first tests for ACK loss/retry, duplicate delivery, replay, claim reclaim/expiry, cross-tenant/project/task substitution, stale generations, conflicting attestations, invalid signatures, missing evidence and transaction rollback.
8. Keep all PRs Draft and do not release Scope Lock until end-to-end tests pass.

### Artifact verification sequence

1. Identify artifact storage authority and immutable object identity.
2. Define signed verifier receipt binding Task, tenant, project, artifact reference, content digest, storage identity, verifier identity/key version and result.
3. Persist verifier receipt append-only and bind it to Ledger transitions.
4. Add negative tests for missing, foreign-tenant, replaced, corrupted and wrong-task artifacts and unavailable verifier.
5. Keep `ARTIFACT_VERIFICATION_UNAVAILABLE` fail-closed until exact-head evidence passes.

### MBREG1 current-candidate parity

1. Resolve PR #701 npm audit failure.
2. Reconcile the Gitleaks generic-api-key allowlist fingerprint with the exact pinned rule source; do not broaden or disable the rule.
3. Triage six full-history baseline findings without printing their values.
4. Rerun PR #701 secret scans and CI at its new exact SHA.
5. Update Security Engine parity pin only after the selected Chat-gpt candidate is clean; rerun both Python matrix jobs.

## Explicit non-actions

No merge, deploy, publish, migration, force-push, history rewrite, secret mutation, production database action, or Main modification is authorized by this plan.


### Brain API write-lifecycle atomicity — Hub PR #79 / The-Brain PR #2

**Status: contract and test plan only; runtime implementation is not authorized by this audit record.** Exact source evidence and the open replay-after-soft-delete defect are recorded in `PHASE_01_FINAL_AUDIT.md` and `CROSS_REPOSITORY_CONTRACT_MATRIX.md`.

#### Required semantic separation

- A logical operation has a caller-stable `operationId`; the identifier is generated once for that logical save and reused for every retry, including after client/process restart.
- The request fingerprint is a canonical digest of the complete validated request and its immutable scope. It is not itself the operation identity.
- Same scope + same `operationId` + same fingerprint returns the exact persisted operation result.
- Same scope + same `operationId` + different fingerprint returns a stable conflict; it must never silently overwrite or create a second result.
- A distinct intentional save, even with byte-for-byte identical content, uses a new `operationId` and creates a new entry.
- A deleted entry remains deleted. An old operation replay must not restore it or report it as an active successful save. The operation receipt should remain immutable; replay of a tombstoned result must return a stable typed outcome (recommended: `IDEMPOTENCY_RESULT_TOMBSTONED`) with the original entry reference, not a success-shaped active BrainEntry. A new logical save uses a new operation ID.
- Operation receipt retention/expiry is a separate product and storage policy. No implicit expiry, pruning, or deletion of idempotency history is allowed as part of this fix.

#### Cross-repository implementation sequence (one compatible candidate pair)

1. **Freeze contracts:** record exact Backend and Hub base/head SHAs; define header/schema name, allowed ID syntax/length, operation scope, canonical fingerprint version, typed replay/tombstone errors, and retention policy. Reject ambiguous or missing operation identity for durable retry semantics.
2. **Backend first:** validate operation identity; atomically persist entry + immutable operation receipt; on replay verify scope and fingerprint; detect whether the referenced entry is tombstoned; return typed tombstone outcome without restoring it. Keep legacy optional-header behavior only if an explicit compatibility matrix and migration window justify it.
3. **Backend RED tests:** same ID/same payload replay; same ID/different payload conflict; different IDs/same payload create distinct entries; replay after soft-delete returns tombstone outcome; transaction rollback leaves neither orphan entry nor receipt; concurrent same-ID requests create exactly one entry; process restart preserves the outcome.
4. **Hub client:** accept and forward the stable operation ID without deriving it from content. Never mint a fresh ID for an automatic retry. If the caller omits it, fail validation unless a durable caller-side operation journal can guarantee reuse across restart.
5. **MCP surface:** expose the operation ID in both Zod schema and published JSON schema; validate before any network call; pass it unchanged through handler/client. Document that the caller must reuse it for retries and generate a new one for a new intentional save.
6. **Hub RED tests:** schema parity (Zod and JSON schema); unchanged propagation; retry preserves ID; same content with different IDs creates distinct entries; timeout/response-loss retry reuses ID; typed tombstone outcome is not rendered as success.
7. **Exact-pair integration:** pin the Hub candidate to the exact Backend candidate SHA; run the complete matrix on both Node 22 and 24; verify concurrent writes, restart, auth scope, soft-delete, tombstone replay, duplicate logical content, conflict, response loss and DB rollback.
8. **Compatibility/release gate:** inspect all known MCP callers for ability to persist and reuse operation IDs; version the contract if needed; no merge/deploy/migration until all callers and exact-pair checks are proven. Keep old candidate branches immutable until the replacement pair is verified.

#### Mandatory failure-injection matrix

| Scenario | Required result | Forbidden result |
|---|---|---|
| First operation ID + payload | One entry + one immutable receipt | Receipt without entry or entry without receipt |
| Same ID + same payload, sequential/concurrent | One entry; exact replay result | Second entry or duplicate side effect |
| Same ID + different payload/scope | Stable conflict | Overwrite, cross-scope replay or silent acceptance |
| Different IDs + identical payload | Two intentional entries | Content-derived accidental deduplication |
| Response lost after commit; retry same ID | Original result | New entry |
| Client restart; retry same ID | Original result | New ID silently minted |
| Delete entry; replay old ID | Stable tombstone outcome; entry remains deleted | Success-shaped return of inactive entry or implicit restore |
| Delete entry; new ID + same payload | New active entry | Reuse of old receipt |
| Failure between entry and receipt writes | Full transaction rollback | Partial durable state |
| Concurrent delete/replay | Serializable, deterministic outcome | Active-success response for tombstoned entry |

#### Rollback and non-regression

- Implement only on isolated feature branches; no force-push or history rewrite of PR #79/#2.
- Preserve old operation receipts and deleted-row audit history.
- Roll back by reverting the isolated candidate commit; do not delete receipts or restore tombstoned rows to simulate rollback.
- Keep the currently verified PR #79 / Backend PR #2 snapshots immutable as evidence; the replacement Hub and Backend candidate pair must be tested together before superseding them.
- No production migration, deployment, Main update, or live data mutation is part of this plan.


### Brain API tombstone replay guard — candidate implementation completed

**Candidate-only status: implemented and exact-pair verified; not merged or deployed.**

- Backend PR #6 head: `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc`, stacked on Backend PR #2 SHA `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828`.
- Hub PR #82 head: `197afd74f36d1236b74bf555375f8ab8629cae7c`, based on Hub PR #79 SHA `40b1bf692c1a5a08a417a620e4ac0e1693530988` and pinned to the exact Backend PR #6 SHA.
- RED: Backend run `50407463796` failed on Node 22 and Node 24 at the new tombstone replay assertion, confirming the defect before the fix.
- GREEN: Backend run `50407641968` passed Node 22 and Node 24, including 34/34 tests on Node 22 and zero npm audit vulnerabilities on both runtimes.
- Exact-pair GREEN: Hub integration run `50407862533` passed with 1 real HTTP integration test executed; Hub CI run `50407862542` passed Node 22.14, Node 24, Node 26 and npm-audit-moderate-plus.
- Runtime guard is inside the immediate SQLite transaction and rejects replay of a tombstoned stored result with HTTP 409 `IDEMPOTENCY_RESULT_TOMBSTONED`; a missing referenced row returns `IDEMPOTENCY_RESULT_UNAVAILABLE`. No tombstone restoration or receipt deletion.

#### Still required — operation identity

- Add caller-supplied stable `operationId` as distinct from the canonical request fingerprint.
- Expose and validate it in the MCP Zod schema and published JSON schema; pass unchanged through handler and BrainClient.
- Backend must scope the operation receipt, reject same ID/different fingerprint, replay same ID/same fingerprint, and permit a new ID for intentional identical content.
- Preserve compatibility for existing clients explicitly; no silent semantic flip from content dedup to request-scoped idempotency.
- Add RED-first tests for schema parity, propagation, retries after response loss and process restart, duplicate identical content with distinct IDs, same-ID conflict, and concurrent requests.
- Pin the exact Backend candidate in Hub integration and require Node 22/24 plus real HTTP exact-pair CI before acceptance.

The tombstone replay issue is closed only for these candidate SHAs. The operation-identity/product-semantics gap remains OPEN.


#### Caller-supplied operation identity — additive candidate implemented

**Candidate-only status: exact-pair CI verified; not merged/deployed.**

- Hub PR #83 current head `d8408cb250e9f1476484b511534317df989e8ec9` builds on the tombstone guard and pins Backend PR #6 SHA `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc`.
- Optional `operationId` is validated and passed unchanged from MCP `brain_save` schema → handler → `BrainClient.save` → Backend `Idempotency-Key`.
- Existing callers omitting the field retain the content-derived legacy key; no silent global semantic change.
- Same operation ID + same request replays; distinct IDs + identical payload create distinct entries; same ID + different request is rejected by existing Backend conflict handling.
- The integration test verifies stable ID reuse across simulated response loss and Backend restart.
- Exact-head Hub CI run `50413525309` SUCCESS on Node 22.14, 24, 26, type checks, SQLite smoke, unit tests, builds and dependency audit; exact-pair integration run `50413525322` SUCCESS with one real HTTP integration test executed (not skipped), including Backend restart and same-operation-ID/different-payload HTTP 409 conflict.

#### Remaining acceptance gates

1. Review and reconcile the stacked candidate lineage PR #2 → PR #6 in Backend and PR #79 → PR #82 → PR #83 in Hub; do not merge a downstream candidate before its parent chain is deliberately reconciled.
2. Audit every known MCP caller for operation ID generation and durable reuse. Callers that omit the ID still have legacy content deduplication; callers that pass it must persist it across retry and restart.
3. Add an end-to-end negative test for same operation ID + different payload through MCP schema/handler and exact Backend integration, not only raw Backend idempotency tests.
4. Add bounded concurrent stress/failure injection for simultaneous delete/replay and duplicate operation ID submissions; verify transaction linearization and no partial entry/receipt state.
5. Keep the Hub/Backend candidate pair immutable and rerun exact-head CI if either SHA changes.
6. Keep all PRs Draft until the lineage, caller inventory, failure matrix, and cross-repository evidence are reviewed. No production rollout is authorized by these candidate checks.

#### Operation ID caller inventory — current Hub candidate

The Hub source audit identified two additional direct BrainClient.save call paths in src/middleware/auto-memory.ts:

- processInteraction calls brain.save without an explicit operation ID. It first claims a local contentHash(request + separator + response) in its own dedup store and moves the claim to durable UNKNOWN quarantine before dispatch. This is an intentional content-dedup/quarantine workflow; keep its legacy fallback unless its logical-operation and retry contract is separately redesigned.
- saveDirectly also calls brain.save without an explicit operation ID. It therefore retains legacy content-derived deduplication. If this direct helper must support distinct identical-content saves, add an optional operation ID parameter and tests rather than changing its default behavior.

The MCP brain_save path is the first caller surface with explicit optional operation identity. Do not claim every Hub caller has migrated. The caller inventory must include agent hooks, external MCP clients, and any direct helper users before making operation IDs mandatory.
#### Candidate ancestry check — 2026-12-19

GitHub compare confirms the candidate chains are linear and contain no behind commits at the recorded snapshots:
- Hub PR #83 head 34823acd510783309789c292f60d30360197fc43 is 15 commits ahead and 0 behind Hub PR #79 head 40b1bf692c1a5a08a417a620e4ac0e1693530988.
- Backend PR #6 head 2b61bf9175fad2bb43a9e2be680affc3e33bd2bc is 4 commits ahead and 0 behind Backend PR #2 head 21f3797dcd5f780c85cbcdd96fac5d67ac5f5828.
- Hub PR #83 is based on the PR #82 candidate lineage, which itself contains PR #79; Backend PR #6 is stacked directly on PR #2.

This establishes candidate ancestry only. It does not authorize merge. Required merge order remains parent-first: Backend PR #2 → PR #6; Hub PR #79 → PR #82 → PR #83, after each parent is accepted and exact-head downstream checks are rerun.
#### Registry historical reservation proof consumer — test staged, execution pending

- Chat-gpt PR #706 head `1a5cd53eb6c68e8861ae6a81287f9becdd8e427d` adds the TenantDirectory historical reservation proof API and tenant-scoped adapter.
- Exact-head consumer audit shows `tenant-registry.js` still calls only `getRegistryOperationReceipt`; the new proof API is not consumed.
- Test-only commit `89b32848a93564d0618b9b42e8929568716e0bc4` adds a regression requiring Registry to hold its Scope Lock when a terminal Directory receipt is presented but the historical reservation proof is unavailable.
- No workflow run or combined status is available for that commit. The test is NOT RUN; do not label it RED until the exact assertion fails in CI.
- After RED, implement only the narrow historical proof lookup and strict binding to the Ledger admission ID, Tenant, Project, Task, Operation, Outbox, Attempt and Registry digest. Do not weaken the separate signed terminal ACK / signed Ledger receipt / evidence quorum requirements.

**Hard architectural boundary:** the reservation proof is historical admission provenance, not evidence that execution effects are terminal. Even after C-05 is closed, C-03, C-04 and C-06 remain blockers; no Registry Scope Lock release can be broadened until signed Ledger Terminal Receipt, independently sourced Terminal Attestation, and Directory Terminal ACK are verified.
#### Registry historical reservation proof — consumer wired in candidate; CI pending

- Chat-gpt PR #706 test-only SHA `89b32848a93564d0618b9b42e8929568716e0bc4` produced exact RED in Cloud Engineering Connector CI run `50413323266`: 484 tests passed and the new test failed because Registry resolved despite no historical reservation proof.
- Candidate head `7c20d79a8c7e2a3de3c1a195709bcd2ac6c30e95` now consumes `TenantDirectory.getRegistryAdmissionReservation` after the existing Ledger receipt and Directory terminal/ACK checks. It verifies the historical proof is bound to the exact admission, tenant, project, task, environment, operation, outbox, attempt, operation digest, reservation digests, key identifiers and reservation time.
- Missing proof returns `DIRECTORY_RESERVATION_PROOF_UNAVAILABLE`; invalid/substituted proof returns `DIRECTORY_RESERVATION_PROOF_INVALID`; both retain the active Scope Lock.
- Tests now include unavailable proof, valid proof on the existing success path, and substituted Registry operation digest.
- Exact-head Cloud Engineering Connector CI run `50413843075` SUCCESS: 47 files / 486 tests, Signer 10/10, Scheduler 10/10, npm audit 0 vulnerabilities, syntax/Wrangler checks passed. Gitleaks Allowlist Integrity run `50413843144` SUCCESS. Full History Secret Scan run `50413843015` remains IN PROGRESS at merge-resolution scan. Runtime tests are GREEN; final security scan remains pending.

**Boundary:** historical reservation proof is immutable admission provenance, not terminal evidence. It does not close C-03/C-04/C-06 and cannot independently authorize Scope Lock release. The signed Ledger Terminal Receipt, independent Terminal Attestation, and signed Directory terminal ACK remain mandatory.