# Phase 01 — Root-Cause Analysis

## RCA-01 — Cross-repository conformance gate cannot establish the declared source set

**Severity:** High  
**Affected:** Master_Brain, Chat-gpt, Master-Brain-MCP-Hub, master-brain-security-engine.

### First violated invariant

For every manifest source tuple `(repository, commit, checkout_dir)`, the workflow must checkout that exact repository commit into the declared directory before the offline verifier runs.

### Root cause

The original workflow hard-coded older Chat-gpt, Hub, Backend-contract, and Security Engine commits, and only checked out one snapshot per repository. The manifest declares eight source snapshots, including multiple different commits from the same repository for witness and TBFW fixtures. Three TBFW checkouts were absent. The existing verifier correctly rejects a checkout whose commit, repository origin, path, or file blob differs from the manifest.

A test was added first. On exact candidate `7dad39c968d111bbb41a2ab4e86435c490230401`, the conformance unit workflow failed (run `49772959840`), demonstrating the mismatch. The workflow was then aligned to the eight manifest entries. On final candidate `d8a823a852fd66ba23a1e9203ec1256aab55b44e`, all 23 conformance unit tests passed.

### Independent blocker

The conformance job then failed before any private checkout because `CROSS_REPO_READ_TOKEN` was missing/empty (run `49773842736`). This is not a verifier defect and cannot be fixed by weakening the preflight or bypassing private repository authorization.

### Counterexample / residual risk

A future manifest update could add a new source without adding its checkout. The new unit test now rejects that drift. A malicious or stale commit could still contain a semantically incompatible implementation even if its blob pins match; source conformance and runtime tests remain separate gates.

### Acceptance

- Unit test exact-head PASS: 23 tests, 0 failures, 0 skips.
- Workflow exact source set: eight checkouts are declared in the candidate.
- Cross-repository verifier: NOT RUN because credential preflight failed.
- Full conformance: NOT ACCEPTED.

## RCA-02 — Registry terminalization proof chain is incomplete

**Severity:** Critical  
**Affected:** Chat-gpt TenantDirectory, OrchestratorLedger, TenantRegistry.

### First violated invariant

TenantRegistry must not release the active Scope Lock until it has an immutable Ledger Terminal Receipt and a Directory terminal ACK receipt/event that binds the exact Ledger receipt digest and operation scope.

### Root cause

The inspected Ledger response is reconstructed from mutable Task state, Admission Receipt, and Completion Review evidence; no dedicated signed immutable Terminal Receipt is persisted. The inspected Directory operation receipt hardcodes `terminal:false` and `sourceLedgerReceiptDigest:null`. TenantRegistry requires terminal=true, operation COMPLETED, Outbox ACKNOWLEDGED, and event revision >= 2. The producer cannot satisfy the consumer contract.

PR #706 adds a tenant-scoped historical reservation proof reader and adapter. It validates stored reservation linkage and historical assertion provenance, but the TenantRegistry resolver does not call the new adapter method. Reservation proof is not a terminal ACK and cannot substitute for one.

### Counterexample

A valid historical reservation assertion proves a Registry admission reservation existed. It does not prove the Task's external effect completed, that an independent verifier observed it, or that the Directory acknowledged the exact Ledger Terminal Receipt. Treating reservation proof as terminal proof would conflate admission and outcome evidence.

### Smallest safe correction

Do not change lock-release predicates. Define and implement, in order: independent evidence source/policy contract; Ledger-owned append-only signed Terminal Receipt and event; Directory terminal inbox/ACK receipt binding that digest and exact tenant/project/task/operation/admission/claim/reservation generations; TenantRegistry consumer validation and atomic resolution. Add RED-first replay, scope substitution, conflicting attestation, ACK loss, reclaim/expiry, and partial-transaction rollback tests.

## RCA-03 — Artifact verification has no authoritative receipt producer

**Severity:** High  
**Affected:** Chat-gpt OrchestratorLedger and any Executor/Artifact producer.

### First violated invariant

A digest supplied by an Executor is not proof that the referenced artifact is immutable, correctly scoped, or independently verified.

### Root cause

No Ledger-owned Artifact Verifier API or immutable verifier receipt store was found. The Ledger transition path explicitly rejects `VERIFYING` with `ARTIFACT_VERIFICATION_UNAVAILABLE`.

### Counterexample

A valid SHA-256 string may identify bytes that were replaced after hashing, stored under a foreign tenant, or never retrieved by a verifier. Digest syntax alone does not bind immutable storage identity or verifier provenance.

### Smallest safe correction

Keep the fail-closed gate. Define the artifact reference, immutable storage identity, content digest, task/tenant/project binding, verifier identity/key version, verification result and receipt before enabling VERIFYING. Test missing, foreign-tenant, replaced, corrupt, unavailable-verifier, invalid-receipt and wrong-task cases.

## RCA-04 — Current MBREG1 parity evidence is stale relative to PR #701

**Severity:** High  
**Affected:** master-brain-security-engine, Chat-gpt.

### Root cause

Security Engine PR #30 parity workflow pins Chat-gpt at `976a7d913fcb6e23c51113f633013203a793c9fe`, while current Chat-gpt PR #701 head is `5435c7ea2fd9f614b8c40a533e6af0488e413917`. The newer PR #701 exact-head npm audit, allowlist-integrity and full-history scan runs fail. Successful parity at the older immutable snapshot cannot be reused for the new head.

### Counterexample

Even if the verifier module appears unchanged, package lock, fixture, import graph, or surrounding workflow may have changed. Only a fresh run against the exact selected candidate SHA proves that candidate.

### Disposition

Do not repin PR #30 to a failing candidate. Resolve the npm audit, Gitleaks allowlist fingerprint and six baseline findings first, then rerun parity on the exact final Chat-gpt SHA.

## RCA-05 — API version numbers occupy different namespaces

**Severity:** Low; documentation distinction resolved.

Backend service package version 1.0.0 and Hub package version 1.1.0 are distinct from the Hub↔Backend API contract version 1.2.0. Both API contract documents identify 1.2.0. The evidence does not justify changing package versions to 1.2.0.
