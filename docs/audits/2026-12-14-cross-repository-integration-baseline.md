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
| `Master_Brain` | `main` | `README.md` blob `188329ca0f41dc4ea2ffdaa562234f64de91130a`; `docs/PROJECT_BRIEF.md` blob `5bad09e333f9ff47b447fba166159b805a7590b3`; `capabilities.yml` blob `b851cda8ae4a7f67a8021e4a811803352476ca28` | Governance, policy enforcement, templates; explicitly no runtime service |
| `Master-Brain-MCP-Hub` | `main` | `README.md` blob `ff87cd81242b0fb04db7fbee13b24c60721118ec`; `CONTRACTS/api_contract.md` blob `dc6013c1bd578cfd9a93aaac0c9664792c590377`; `CONTRACTS/data_contract.md` blob `5e7ba695ee2c7d2d17fe294626342569109bdbfc`; `src/brain/client.ts` blob `847199aa1f0c623749227e5ecb1c4b2132e5d6f2`; `src/index.ts` blob `eeac622af9bb6bdb154fcc2ff4a78796376e1027`; `package.json` blob `e70ca2473cd703f90957bf5ae9450d3540380226` | MCP protocol edge and HTTP client to an external Brain Backend |
| `master-brain-security-engine` | `main` | `README.md` blob `09e0a249a780ed7d53c47b128063734b048523ff` | Intended isolated trusted execution plane; README states bootstrap-only |
| `Chat-gpt` | PR #683 head `69021f3644aa2b1a2b8d60ab0bbc871c90904046` | `docs/architecture/2026-12-10-platform-admission-registry-ledger-integration-contract.md` blob `4065b6c38398f232e3c6c3e306e44eb45efaf494`; PR #683 source/test file inventory | Platform Admission, Scheduler, TenantDirectory, Ledger and Registry integration candidate |
| `Chat-gpt` | PR #693 head `e3cd2bdfd154ab4b7bf8441e4ab5c6fae4ec61a0` | Three documentation-only files in Registry terminalization evidence-quorum work | Design/audit candidate; no runtime terminalization implementation in this PR |

This is a bounded baseline, not a complete inventory of every repository, deployment, environment, secret, or live service. No secrets were read.

## 2. Verified architecture facts

### 2.1 Governance root is not the Brain runtime

`Master_Brain/docs/PROJECT_BRIEF.md` explicitly states that the repository has no runtime service and is not deployable. Its `capabilities.yml` currently declares only:
- `policy_enforcement`
- `template_provision`

It does not declare the MCP Hub, Brain HTTP API/backend, durable memory storage, embedding/search service, Security Engine, Scheduler, Ledger, or Registry as capabilities. The README also lists `capabilities.yml` and `docs/PROJECT_BRIEF.md` as required governance documents.

**Consequence:** The phrase “central Brain backend” must not be interpreted as an implemented service inside this repository. A separate backend repository/deployment and its owner, source ref, API contract, data store, and operational authority remain to be identified with evidence.

### 2.2 MCP Hub is a client/edge, not the memory backend

The MCP Hub README and source describe an MCP stdio server that calls a separate HTTP Brain API through `BRAIN_API_URL`. Protected routes require `BRAIN_API_KEY`, documented as matching backend `API_TOKEN`. Auto-Memory is explicit: a caller must invoke `brain_observe`; stdio MCP does not passively observe the whole conversation. The local SQLite hash store is a deduplication store, not the Brain database.

The Hub package declares version `1.1.0`; its HTTP contract is separately versioned `1.1.0`. These version labels do not establish compatibility with an unidentified backend release.

**Consequence:** Backend repository/deployment identity, release version, durable storage, backup/restore, migrations, auth implementation, and API compatibility are unresolved until backend evidence is supplied.

### 2.3 Trusted Security Engine is not operationally implemented

Its README defines a strong intended trust boundary: target PR content is untrusted; do not execute it; evidence must bind immutable repository/PR/base/head/policy/scanner/run identity; incomplete evidence is UNKNOWN. But the same README says scanner code, workflow dispatch, Sigstore signing, and target-object intake are not yet implemented.

**Consequence:** This repository cannot currently be counted as an independent, functioning security verifier or evidence issuer. It must remain UNKNOWN for operational capability until code, isolation, provenance, signing, and adversarial tests are independently verified.

### 2.4 Chat-gpt integration is a separate candidate chain

The inspected Chat-gpt architecture contract establishes distinct authorities for TenantRegistry, TenantDirectory, Platform Scheduler, Platform Admission Signer, OrchestratorLedger, and queue transport. It explicitly rejects treating matching tenant/task identifiers as proof of linkage and rejects distributed ACID assumptions.

PR #683 is still Draft/open/unmerged. Its exact-head CI and secret-scan runs recorded in the repository were successful on `69021f3644aa2b1a2b8d60ab0bbc871c90904046`, but the SonarQube comment reports 6.1% duplication against a 3% limit. No passing current-head Sonar evidence is established.

PR #693 is still Draft/open/unmerged at `e3cd2bdfd154ab4b7bf8441e4ab5c6fae4ec61a0`. Its Full History Secret Scan run `49292564988` completed successfully on that exact SHA. No combined status or other pull_request workflow run was returned for that SHA. Therefore Typecheck, tests, Build, npm audit and SonarQube remain UNKNOWN / not evidenced, even though the full-history secret scan is green.

## 3. Cross-repository integration gaps

| ID | Gap | Current disposition | Required proof before PASS |
|---|---|---|---|
| MB-INT-001 | Brain HTTP backend repository/deployment not identified in inspected governance repo | UNKNOWN / blocking | Exact repo, owner, immutable ref, deployment identity, API implementation and data-store ownership |
| MB-INT-002 | Governance capability registry omits the operational components | Confirmed documentation gap | Approved capability inventory with owner, provider repo/ref, contract, consumers, side effects, criticality and test IDs |
| MB-INT-003 | MCP Hub ↔ backend compatibility cannot be established from Hub-side contract alone | UNKNOWN / blocking | Backend contract and implementation diff against Hub contract; auth, error, idempotency, schema and version compatibility tests |
| MB-INT-004 | Auto-Memory is caller-triggered, not ambient | Confirmed limitation | Explicit, tested producer integration at approved hooks/call sites; no claim of passive capture |
| MB-INT-005 | Security Engine remains bootstrap-only | Confirmed blocker | Isolated workflow, immutable intake, scanner digest, signed evidence, key custody/rotation/revocation, independent tests |
| MB-INT-006 | Chat-gpt Registry terminalization remains design/audit stage | Confirmed blocker | Durable Ledger terminal receipt, Directory ACK, Registry resolution receipt and Ledger confirmation with exact-scope replay tests |
| MB-INT-007 | PR #683 quality gate is not green | Confirmed blocker | Exact Sonar issue/block locations, minimal refactor, tests, and passing Quality Gate on new exact head |
| MB-INT-008 | PR #693 latest full-history scan is incomplete at last observation | UNKNOWN / blocking | Completed run conclusion and fresh exact-head CI after any new commit |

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

### Gate A — Identify the missing Brain Backend
- Locate the actual backend repository and deployment without guessing.
- Record exact source ref, service identity, data store, migrations, API auth and release.
- Compare the backend implementation against Hub API Contract 1.1.0.
- Stop if the backend cannot be located or its authority is ambiguous.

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

**Overall integration status:** `BLOCKED — CROSS-REPOSITORY BACKEND IDENTITY AND TRUSTED EVIDENCE GAPS`.
