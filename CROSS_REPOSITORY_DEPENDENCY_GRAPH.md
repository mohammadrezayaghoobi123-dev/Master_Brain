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

1. Chat-gpt PR #706 now wires `getRegistryAdmissionReservation({ admissionId, tenantId })` into TenantRegistry resolution after the independent Ledger terminal receipt and Directory terminal-ACK checks. This is admission-provenance corroboration only; it does not replace the signed Ledger Terminal Receipt, Directory terminal ACK, or independent effect attestation. Latest cross-tenant replay regression is on head `efec25f4e024fb963d9cefd9fe95d34c42a8f25b`; exact-head Connector CI and full-history scan are still pending.
2. Ledger does not yet issue a separately persisted, signed immutable Terminal Receipt bound to independent Terminal Attestation.
3. TenantDirectory does not yet emit a terminal ACK receipt/event binding the Ledger Terminal Receipt digest.
4. Artifact verification has no established Ledger-owned verifier API/receipt store.
5. Dashboard runtime identity, read-model source, and freshness contract were not established by the inspected sources.
6. Cross-service restart/recovery across Ledger, Directory, Registry, and the external effect system remains unproven.

## Interpretation

This is a dependency graph, not an assertion that all edges are operationally integrated. A source pin or shared fixture proves source identity/content; it does not prove service-to-service execution.


## 2026-12-19 addendum — canonical Backend source correction

The previously drawn `Master_Brain → Hub` Brain API edge is historical and must not be interpreted as the selected canonical Backend after the 2026-12-18/19 decision.

Current selected candidate edge:

```text
Activi-AI/The-Brain (canonical Backend service/source)
  └── personal fork PR #1 (HTTP service-principal boundary)
        └── personal fork PR #2 (Brain API v1.2 + durable idempotency)
              └── Master-Brain-MCP-Hub PR #79 (exact-pair integration)
```

Exact candidate evidence:
- Backend PR #2 SHA `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828`, CI run `50372938710` SUCCESS.
- Hub PR #79 SHA `40b1bf692c1a5a08a417a620e4ac0e1693530988`, integration run `50398135552` SUCCESS against that exact Backend SHA; Hub CI run `50398135594` SUCCESS.

This establishes a real Hub-client-to-Backend candidate integration in isolated CI, including concurrent idempotency and response-loss replay after Backend restart as recorded by the workflow/PR evidence. It does not establish organization-branch merge, production deployment, live credential provisioning, per-user Actor identity, multi-tenant federation, or semantic/hybrid search.

Hub PR #81 is a parallel, stale-base candidate: its base SHA is `53b7b727d0f789f949b6c0f0600f80d2c53ee948`, whereas current Hub PR #79 head is `40b1bf692c1a5a08a417a620e4ac0e1693530988`. The exact compare reports divergence (8 commits unique to PR #81; 12 commits unique to PR #79). Keep the two candidate branches distinct until an explicit rebase/cherry-pick reconciliation is performed and exact-head CI is rerun.

The old `Master_Brain/infra` PostgreSQL runtime is an alternate/historical implementation. It must not be dual-written or treated as a second canonical Brain store.
\n\n## 2026-12-19 candidate-chain update\n\n```text\nActivi-AI/The-Brain (canonical Backend)\n  └── personal fork PR #1 → PR #2 → PR #6 (tombstone replay guard)\n        └── Master-Brain-MCP-Hub PR #82 (tombstone integration)\n              └── PR #83 (caller-stable operationId; retains PR #82 ancestry)\n\nChat-gpt PR #706\n  └── TenantRegistry consumes tenant-scoped historical Directory reservation proof\n```\n\nHub PR #83 head `d8408cb250e9f1476484b511534317df989e8ec9` compares to PR #82 head `197afd74f36d1236b74bf555375f8ab8629cae7c` as 13 commits ahead / 0 behind. Its real Hub↔Backend integration run `50413525322` and Hub CI run `50413525309` passed against the immutable Backend PR #6 SHA `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc`. Candidate-only; all PRs remain unmerged.\n

## 2026-12-19 AutoMemory operation-identity edge

```text
brain_observe (MCP schema + handler)
  → AutoMemoryMiddleware.processInteraction(operationId?)
  → BrainClient.save(entry, operationId?)
  → canonical The-Brain Idempotency-Key
```

Hub PR #84 (`4c8bffac365df2bf573b536eb17584bcfb14fd09`) supplies this edge as a separate stacked candidate on PR #83. The ID is forwarded only when AutoMemory actually dispatches a save. The local content-hash deduplication policy remains unchanged; `operationId` is not a force-save switch. PR #84 remains Draft and unmerged.
