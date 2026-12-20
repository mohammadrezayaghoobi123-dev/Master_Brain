# Cross-repository Registry Terminalization Trust-Boundary Audit

**Audit date:** 2026-12-20  
**Disposition:** PARTIALLY VERIFIED / TERMINALIZATION BLOCKED / PRODUCTION NOT READY  
**Scope:** Read-only source, PR, and CI evidence reconciliation across Master_Brain and Chat-gpt. This audit does not implement terminalization or authorize merge/deploy.

## 1. Executive finding

The historical Registry admission-proof path is now isolated from Task terminalization. A later branch experiment briefly introduced a Ledger-owned terminal signer and partial Directory ACK implementation. That experiment violated the independent-authority boundary and was rolled back from the active tree without deleting its commits.

The active Chat-gpt base candidate has passing exact-head CI and full-history secret scanning, but it does **not** establish an independent Terminal Attestor, operational Artifact Verifier, durable terminal receipt, Directory ACK, or end-to-end Task→Directory→Registry completion. Production readiness remains blocked.

## 2. Chat-gpt exact source and verification pins

### PR #760 — historical Registry admission proof

- PR: [Chat-gpt PR #760](https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/760)
- Active head: `afbeb0f05aa9331dbe5128318ace85ce8b358561`
- Base: PR #746 branch head `2549e91e2ca7bdc53fcfe9475d0f7e9a2da8541b`
- Active contract:
  - `getTerminalTaskReceipt` remains Task receipt v2.
  - `getHistoricalRegistryAdmissionProof` is a distinct read-only historical admission-proof path.
  - TenantRegistry requires receipt v3 with the complete historical Registry proof for permit-admission resolution.
  - Historical admission provenance is not terminalization authorization.

Exact-head CI run `50607025788`: **SUCCESS**.
- 49 test files / 509 tests passed.
- Two additional Vitest suites passed 10/10 each.
- npm audit reported 0 vulnerabilities.
- JavaScript syntax checks and Wrangler dry-run checks passed.
- Staging post-deploy smoke was skipped.

Exact-head Full History Secret Scan run `50607025829`: **SUCCESS**.
- 10,526 commits scanned; no leaks found.
- Merge-resolution scan: 253 covered / 252 eligible / 0 unsupported / 0 unscanned.
- Full-history baseline passed.
- Allowlist necessity remains **UNKNOWN / NOT_RUN**; this is not an allowlist-necessity approval.

### Rejected terminal-receipt experiment and rollback

Superseded PR #760 head `b1c25131d5c1c7ad0ef3917a07943a93cd19cd86` included:
- `identity/orchestrator-registry-terminal-receipt.js` with `iss=orchestrator-ledger`;
- a Ledger-owned private signing-key binding and terminal-receipt issuance API;
- TenantRegistry verification of that Ledger-owned assertion;
- a partial TenantDirectory schema-v19 terminal-ACK receipt path.

This is self-attestation: the Ledger signs its own terminal conclusion. It is not an independent Terminal Attestor. The superseded head's CI run `50606567916` failed 43/513 tests, including Directory migration/trigger integrity failures.

Rollback commit `afbeb0f05aa9331dbe5128318ace85ce8b358561` restored the historical-proof-only active tree and corrected a test fixture that had recomputed and overwritten a tampered digest. The experiment's commits remain reachable in Git history; no history was deleted.

Active-tree read-back at `afbeb0f...` confirms:
- no Ledger terminal signer helper/import/API/table;
- no TenantDirectory terminal-ACK table/trigger/migration;
- no TenantRegistry terminal-assertion verifier;
- historical admission proof remains a separate API.

## 3. PR #763 — protocol design only

- PR: [Chat-gpt PR #763](https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/763)
- Current head at audit time: `ae91e42681558907415e369b59e4081ebf8a6424`
- Base: PR #760 active head `afbeb0f05aa9331dbe5128318ace85ce8b358561`
- Branch-ref comparison: one added documentation file, no runtime changes.
- The design specifies:
  - a separately administered Terminal Attestor, with independent key custody;
  - a separately operated Artifact Verifier and review evidence;
  - atomic Ledger terminal commit and one-time JTI consumption;
  - Directory ACK, reserved Outbox transition, and append-only Scope Lock release marker;
  - TenantRegistry resolution only after matching durable evidence;
  - an idempotent cross-Durable-Object saga, not global ACID.
- The Scope Lock marker is bound to the existing composite key `(tenant_id, operation_type, scheduler_namespace)` plus `operation_id`, `environment`, and `accepted_at`; the current Scope Lock table has no synthetic `lock_id`.
- The Task transition is constrained to `REVIEW_PENDING -> COMPLETED`. The current `orchestrator-core.js` source allows that edge and requires a separately authenticated reviewer.
- TTL 120 seconds and 5-second clock skew are proposed values only. They require approval in the independent Attestor's versioned policy and an accepted Decision Register before implementation.
- No runtime terminalization, ACK, or release-marker code is implemented by PR #763.

The latest exact-head Full History Secret Scan for PR #763 at `ae91e426...` was still in progress at the time of this audit (run `50607562718`). No exact-head result is claimed here.

## 4. Missing canonical security design and Decision Register

The Security Engine README points to `Master_Brain/docs/specs/2026-12-09-trusted-security-gate-a-b-design.md`. That exact path was not found in the inspected `Master_Brain/main` tree or the inspected security branches.

Related MBREG1 documents exist, but their PRs remain Draft/unmerged:
- Master_Brain PR #42 — Trust Bundle authority-isolation ADR; conditionally prefers separate TBA/TBFW administration but selects no provider and proves no operational independence.
- PR #31 — provider-neutral witness transaction/recovery state machine; provider, account, topology, recovery authority, key custody and SLO remain non-decisions.
- PR #41 — Trust Bundle R1 contract and 36 declarative vectors, SPECIFIED_NOT_EXECUTED.
- PR #43 — TBFW contract and 20 declarative vectors, SPECIFIED_NOT_EXECUTED.
- PR #47 — TLA+ formal model. Exact-head TLC run `49545009012` passed five bounded safety configurations, three conditional-liveness properties, and a root-activation reachability probe. Exact-head Root CI `49562183014` and repository CI `49562183060` passed. However, the PR explicitly leaves independent reference oracle, Python/JavaScript differential conformance, provider CAS/durability/restore qualification, and real administrative/key independence NOT EXECUTED.
- PR #53 — follow-on recovery-invariant correction, Draft/unmerged.

The current `Master_Brain/main` `docs/DECISIONS.md` blob `bf1771fb23aa62eb61159ec79dad22d8aa7f064b` contains only DEC-001 (documentation monorepo) and DEC-002 (no secrets in repo). It contains no accepted MBREG1 decision approving TBA/TBFW separation, provider/admin independence, witness operations, key custody, recovery authority, or Production activation.

## 5. Security Engine and artifact evidence

- `master-brain-security-engine` main is bootstrap-only README documentation in the inspected snapshot; no operational scanner, immutable target-object intake, Sigstore signer, workflow-dispatch attestor, or artifact-verification service was established.
- Security Engine PR #36 is documentation-only and remains Draft/unmerged.
- `gitleaks-controller-lab` is a bounded workflow-dispatch/reconciliation experiment. It does not prove App Check creation, publisher authenticity, independent Terminal Attestor operation, or end-to-end security-gate readiness.
- The historical Master_Brain production-readiness audit dated 2026-12-01 is NOT APPROVED and is not evidence of current live services.

## 6. Gate status

| Gate | Status | Evidence / blocker |
|---|---|---|
| Historical Registry admission proof | VERIFIED at source/CI level | PR #760 exact-head CI and secret scan passed |
| Ledger independent terminal attestation | BLOCKED / NOT ESTABLISHED | No independent Terminal Attestor; Ledger self-signing experiment rejected |
| Artifact verification authority | UNKNOWN / NOT ESTABLISHED | No operational verifier receipt/store established |
| Atomic Ledger terminal receipt | NOT IMPLEMENTED | Design only in PR #763 |
| TenantDirectory ACK and lock release marker | NOT IMPLEMENTED | Design only; current lock row is immutable |
| TenantRegistry terminal resolution | FAIL-CLOSED / NOT ENABLED | Requires terminal Ledger receipt plus matching Directory ACK |
| Cross-repository end-to-end conformance | BLOCKED | No full Task→Artifact→Ledger→Directory→Registry execution evidence |
| Production readiness | NOT READY | Multiple authority, operational, and exact-head gates remain open |

## 7. Required next sequence

1. Recover or formally replace the missing canonical A/B security-gate design; do not silently invent policy.
2. Record an accepted security Decision Register covering authority separation, provider/admin independence, key custody, recovery authority, TTL/skew, and emergency procedures.
3. Establish and independently verify the Terminal Attestor and Artifact Verifier before implementing terminalization.
4. Implement Ledger terminal commit, Directory ACK/release marker, and Registry resolution as separate atomic local transactions with an idempotent cross-DO saga.
5. Execute hostile replay, substitution, concurrency, crash, lost-response, migration, rollback, and recovery tests on exact source SHAs.
6. Run cross-repository conformance and operational readiness gates. No Production readiness claim until all gates pass.

## 8. Safety boundary

This audit is documentation-only. No Main/Production changes, runtime mutations, key/secret provisioning, database migrations, merge, or deployment were performed. Green CI on an isolated candidate does not imply full-system integration or Production readiness.
