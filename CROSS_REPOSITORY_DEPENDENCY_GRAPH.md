# Phase 01 — Cross-Repository Dependency Graph

## Evidence-backed graph

```text
Master_Brain (Backend API + conformance manifest)
  ├── Brain API v1.2.0
  │     └── consumed by Master-Brain-MCP-Hub BrainClient
  ├── immutable source manifest
  │     ├── Chat-gpt witness fixture + TBFW fixture
  │     ├── master-brain-security-engine witness fixture + TBFW fixture
  │     ├── Master-Brain-MCP-Hub contract/client/types
  │     └── Master_Brain Backend contract/runtime + TBFW fixture
  └── Cross-Repository Conformance Gate
        └── requires private Security Engine read access

Chat-gpt (Cloud Engineering Connector)
  ├── Platform Admission Scheduler
  │     ├── OrchestratorLedger claim preparation
  │     ├── TenantDirectory Registry claim/reservation
  │     └── Platform Admission Signer / Directory Signer
  ├── OrchestratorLedger
  │     ├── Task + immutable Admission Receipt + Outbox
  │     ├── worker Claim / Lease fencing
  │     └── completion-review and terminal receipt read model
  ├── TenantDirectory
  │     ├── identity / policy / signed assertions
  │     ├── Registry acceptance, claim and reservation history
  │     └── historical reservation proof reader (PR #706)
  └── TenantRegistry
        └── consumes Ledger and Directory evidence before Scope Lock release

master-brain-security-engine
  └── Python witness verifier / protocol parity test plane
        └── PR #30 parity workflow pins a Chat-gpt verifier snapshot
```

## Confirmed runtime relationship

**Master-Brain-MCP-Hub → Master_Brain Backend**

- Hub PR #76 pins its own candidate source at `3bfbaff21089b09aa425736c17c3e37ad5b5610d`.
- Hub contract and Backend contract both identify API contract version `1.2.0`.
- Hub exact-head CI run `49664210273` includes a real Hub/Backend integration job. It verifies an immutable Backend Main snapshot, executes the integration against disposable PostgreSQL, and tests recovery after Backend process restart.
- This is strong candidate-level evidence for the Hub/Backend API relationship, not proof of a deployed environment.

## Confirmed internal control-plane relationship in Chat-gpt

The Platform Admission Scheduler source calls Ledger `prepareRegistryClaimForAdmission` before it calls Ledger `createTask`. The Registry claim path persists a prepared claim intent, obtains a Directory claim, validates the Directory claim/reservation context, and commits the Ledger claim as `CLAIMED`. The subsequent Ledger `createTask` transaction persists Task, Admission Receipt, claim candidate, and `task.admitted` Outbox event together.

The Ledger worker-claim and task-transition paths require an existing scoped Admission Receipt. This establishes a source-level order for the inspected path; it does not by itself prove every deployed scheduler invocation or every failure/recovery interleaving.

## Security Engine relationship

The conformance manifest pins Security Engine fixture snapshots. Security Engine PR #30 also runs Python–JavaScript witness parity against a pinned Chat-gpt source snapshot. The current PR #30 workflow pins Chat-gpt commit `976a7d913fcb6e23c51113f633013203a793c9fe`, whereas the current Chat-gpt PR #701 head is `5435c7ea2fd9f614b8c40a533e6af0488e413917`. Therefore the successful PR #30 parity run is not evidence for the current PR #701 head.

Security Engine Main README states bootstrap-only status. No independent deployed trusted-scanner service, target Check Run publisher, or production trust boundary was verified.

## Missing or unproven edges

1. TenantRegistry does not yet consume the new `getHistoricalReservationProof` adapter method added on PR #706. Its resolver still calls `getRegistryOperationReceipt`.
2. Ledger does not yet issue a separately persisted, signed immutable Terminal Receipt bound to independent Terminal Attestation.
3. TenantDirectory does not yet emit a terminal ACK receipt/event binding the Ledger Terminal Receipt digest.
4. Artifact verification has no established Ledger-owned verifier API/receipt store.
5. Dashboard runtime identity, read-model source, and freshness contract were not established by the inspected sources.
6. Cross-service restart/recovery across Ledger, Directory, Registry, and the external effect system remains unproven.

## Interpretation

This is a dependency graph, not an assertion that all edges are operationally integrated. A source pin or shared fixture proves source identity/content; it does not prove service-to-service execution.
