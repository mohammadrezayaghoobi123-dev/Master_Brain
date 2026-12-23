# System Integration Registry v1 — Draft

**Status:** PROPOSED / INCOMPLETE  
**Authority:** This document is an evidence index, not runtime authority, deployment approval, or a replacement for repository-owned contracts.  
**Baseline:** Created from the repository's current `main` documentation and the explicitly recorded cross-repository evidence available on 2026-12-24.

## 1. Purpose

Establish one auditable index of system components, their bounded responsibilities, source repositories, immutable evidence pins, interface contracts, verification state, and unresolved dependencies.

The registry MUST NOT infer that two repositories are integrated merely because both have passing independent CI. Integration requires an exact producer/consumer pair, an executable contract test, and evidence bound to both immutable source revisions.

## 2. Classification vocabulary

- `VERIFIED_SOURCE`: source artifact and immutable revision were directly inspected.
- `VERIFIED_CI`: CI passed for the exact stated revision.
- `VERIFIED_INTEGRATION_CI`: an executable cross-component test passed against the exact stated revisions.
- `OBSERVED_DEPLOYMENT`: live provider reports a deployment/version; this alone does not prove runtime behavior or source equivalence.
- `BLOCKED`: a known prerequisite prevents the intended path.
- `UNKNOWN`: evidence is absent, stale, ambiguous, or insufficient.
- `PROPOSED`: design only; not an approved runtime contract.

Never promote `UNKNOWN` to pass. Never infer live readiness from source or CI alone.

## 3. Initial component inventory

| Component | Repository | Bounded responsibility | Evidence / pin | Current classification |
|---|---|---|---|---|
| Governance and policy root | `mohammadrezayaghoobi123-dev/Master_Brain` | Policies, templates, CI enforcement, standards and architecture index; not a deployable runtime service | Main files: `README.md` blob `188329ca0f41dc4ea2ffdaa562234f64de91130a`; `docs/PROJECT_BRIEF.md` blob `5bad09e333f9ff47b447fba166159b805a7590b3`; `capabilities.yml` blob `b851cda8ae4a7f67a8021e4a811803352476ca28` | `VERIFIED_SOURCE`; capability inventory incomplete |
| MCP Hub | `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` | MCP-facing orchestration/client and UNKNOWN reconciliation boundary | PR #96 head `d033342c45cee0178f34970418cfcbf4c1eb0a84` | `VERIFIED_INTEGRATION_CI` with Backend PR #12 for the specific terminalization path |
| Brain Backend | `mohammadrezayaghoobi123-dev/The-Brain` | Brain receipt storage/resolution and operation terminalization API | PR #12 head `8710e723f46204cffce197eecf4c5f61b836d41d` | `VERIFIED_CI`; live deployment UNKNOWN |
| Cloud engineering connector | `mohammadrezayaghoobi123-dev/Chat-gpt` | Cloud control-plane connector and Worker-facing tools; exact runtime composition must be mapped per deployment | Repository contains Dashboard, Ledger, TenantDirectory, Scheduler and Executor areas; exact current source pins require a separate inventory | `UNKNOWN` at system-composition level |
| Security Engine | `mohammadrezayaghoobi123-dev/master-brain-security-engine` | Security / witness / TBFW authority candidate | Private-source conformance gate in Master_Brain PR #52 has historically failed closed at credential/read preflight; latest exact source pin must be refreshed | `BLOCKED` for full cross-repository conformance; runtime integration UNKNOWN |
| Replay Registry Staging Worker | Cloudflare Worker `master-brain-cloud-agent-replay-staging` | Replay Registry staging surface | Deployment `69106c40-5497-4408-8171-63f0fb512a67`; Version `24c0cda9-3b28-46a7-8466-ccd7926c9b03`; annotation references Chat-gpt PR #755 head `2548daf3adacb4a3954c12e57fea2e2bf72dd26b` | `OBSERVED_DEPLOYMENT`; authenticated path BLOCKED because `REPLAY_REGISTRY_AUTH_TOKEN` binding was absent in read-only settings inventory |
| Task / Artifact lifecycle | Cross-context; see Master_Brain PR #62 | Task ownership, immutable Artifact references, evidence and audit linkage | PR #62 proposes invariants; explicitly records Ledger runtime path not yet calling Task operations and no enabled R2 Artifact provider in inspected settings | `PROPOSED` / runtime integration UNKNOWN |

This inventory is deliberately partial. A row is not a declaration that the component is production-ready or that it is the sole authority for its domain.

## 4. Capability record requirements

Every capability record MUST include:

1. Stable `capability_id` and semantic version.
2. Exactly one accountable source repository and owner team/person (owner identity itself must be verified).
3. Runtime class: `governance`, `worker`, `api`, `mcp`, `library`, `database`, or `test_only`.
4. Immutable source commit and relevant file blob IDs.
5. Provider/environment and deployment/version IDs, if deployed.
6. Producer and consumer identities, exact interface/contract version, auth principal class, tenant/project scope.
7. Side-effect classification and idempotency/reconciliation semantics.
8. Unit, contract, integration, readback and E2E evidence references as applicable.
9. Operational state from the controlled vocabulary above.
10. Explicit unknowns, rollback procedure, data-retention implications, and last verification timestamp.

A capability MUST NOT be marked `VERIFIED_INTEGRATION_CI` without a test that starts or reaches both sides and asserts the contract at the boundary.

## 5. Cross-repository invariants

- **Single authority per fact:** each durable fact has one declared writer/authority. Replicas and projections must be identified as such.
- **No implicit identity translation:** service credentials are not end-user identities. Tenant/project context must be derived and authorized at the owning boundary.
- **Immutable evidence:** every verification record binds exact source commits, contract version, workflow run, and result.
- **No false completion:** Task completion requires the approved Artifact/evidence gate; a successful enqueue or local write is not completion.
- **Fail closed on ambiguity:** timeouts, missing receipts, unavailable witnesses, and mismatched operation IDs remain UNKNOWN or blocked until proof-backed reconciliation.
- **No unsafe cleanup:** retention/GC cannot remove fences, receipts, audit evidence, or version floors without a separately verified safe protocol.
- **Deployment provenance:** source commit, Worker version, deployment ID, bindings, migrations and secrets inventory are separate evidence dimensions.
- **No cross-environment inference:** Staging evidence does not establish Production readiness; one Cloudflare account does not establish other accounts.

## 6. Current architecture contradictions to reconcile

1. The repository README describes Governance and Runtime folders, while `docs/PROJECT_BRIEF.md` describes this repository as a governance/policy root with no runtime endpoints or internal dependencies. The registry therefore classifies this repository as governance until a runtime entrypoint and ownership boundary are evidenced.
2. `capabilities.yml` currently declares only `policy_enforcement` and `template_provision`. It does not enumerate the broader multi-repository system. Do not add runtime capabilities to this file until each has the required immutable source, owner, contract and test evidence.
3. Cloudflare source configuration previously declared application Durable Object bindings that were absent from the inspected live Worker settings. Source configuration and deployed bindings must be reconciled per Worker and environment.
4. The Task/Artifact proposal records that the inspected Worker entry path does not call Ledger Task operations and that an enabled R2 Artifact provider was not observed. A binding declaration alone is insufficient.
5. The Security Engine private-source conformance gate has a credential/read-access precondition. Do not weaken the gate or infer source conformance from unit tests.

## 7. Required next evidence gates

| Gate | Required proof | Until satisfied |
|---|---|---|
| G1 — Repository census | Complete list of repositories, owners, default branches, active PR chains and exact source pins | Inventory remains INCOMPLETE |
| G2 — Contract map | Every producer/consumer pair, contract version, auth principal and tenant scope | Interface integration UNKNOWN |
| G3 — Runtime binding parity | For each Worker: source commit, deployed version/deployment, bindings, migrations, secret names (never values) | Deployment readiness UNKNOWN |
| G4 — Task-to-Artifact | Durable Task reference, immutable Artifact version, independently recomputed digest, audit linkage and readback | No end-to-end completion claim |
| G5 — Security Engine | Private source checkout and executable provider-backed conformance, with independent witness/key custody evidence | TBFW runtime NOT READY |
| G6 — Recovery | Backup/restore, anti-rollback, fence retention, replay and disaster-recovery drills | Production readiness NOT PROVEN |

## 8. Change control

This registry is documentation-only. It does not authorize:
- changing `main` or Production;
- merging any PR;
- deploying Workers or services;
- creating or rotating secrets;
- selecting a canonical memory store or migrating data;
- enabling R2 or changing Durable Object bindings;
- deleting or expiring fences, receipts, audit rows, or version floors.

Any later implementation must be a separate atomic PR with explicit scope, red-team tests, exact-head CI, and rollback evidence.

## 9. Acceptance criteria for this proposal

- The document is reviewed against every source row and every exact pin.
- Every unverified or stale pin is explicitly replaced or retained as UNKNOWN.
- A machine-readable schema and validator are added only after the row model is accepted.
- The registry is not treated as authoritative until required branch protection and update ownership are established.
