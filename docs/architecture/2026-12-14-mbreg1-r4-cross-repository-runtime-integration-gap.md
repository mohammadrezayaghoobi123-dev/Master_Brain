# MBREG1 R4 — Cross-Repository Runtime Integration Gap

**Date:** 2026-12-14  
**Scope:** Read-only integration audit of the accessible Master Brain repositories and current default-branch runtime entrypoints.  
**Status:** Integration point identified; no runtime wiring performed.

## 1. Observed runtime topology

### Master_Brain backend

- Runtime entrypoint: `infra/src/index.js` on `Master_Brain/main`.
- Express API with Bearer-token authentication from `API_TOKEN`, PostgreSQL persistence, BrainEntry endpoints, and idempotency handling.
- No import, binding, route, or call to MBREG1, registry snapshot verification, Root rotation, or Security Engine.
- This is the Brain data API, not the current Security Gate runtime.

### Master-Brain-MCP-Hub

- Runtime entrypoint: `src/index.ts`; HTTP boundary: `src/brain/client.ts`.
- MCP tools call the Brain backend over HTTP and validate BrainEntry responses.
- No Root key, Trust Bundle, Witness, registry snapshot, or R4 verifier dependency.
- Keep this layer a thin client; do not duplicate Root-key custody or security-gate verification here.

### Chat-gpt Cloud Engineering Connector

- Default-branch Worker entrypoint: `cloud-engineering-connector/worker.js`.
- Its current imports are TenantContext and TenantDirectory adapters. The write path `createChangePr` resolves tenant membership and calls `authorizeProjectAction` before the first GitHub API request.
- The main Worker has no import/reference to the R4 snapshot verifier or Security Engine.
- Default-branch `cloud-engineering-connector/wrangler.toml` currently binds KnowledgeStore, OrchestratorLedger, and TenantDirectory; Staging additionally binds WriteControl. It does not declare a SecurityGateLedger or Witness-history provider binding.
- Candidate future enforcement point: after `authorizeProjectAction` returns and before the first GitHub API request in `createChangePr`. This preserves existing tenant/project authorization and adds a separate cryptographic trust check; it does not replace authorization.

### Security Engine

- Repository: `master-brain-security-engine`.
- Its default `main` tree currently contains only README.md. The R1–R4 Python implementation exists in isolated Draft PR branches #20, #22, #23, #24, #25 and #26, not in the default-branch runtime.
- The JavaScript R4 verifier and snapshot adapter exist in stacked Draft PRs #698/#699 on Chat-gpt branches, but are not imported by the default-branch Worker.

## 2. Important semantic boundary

The MBREG1 snapshot verifier authenticates registry snapshots and selects a Root signing key. It does **not** itself decide whether a principal may create a pull request.

The current `authorizeProjectAction` decision remains the authorization authority for tenant/project/action scope. A future Security Gate integration must bind the exact authorization decision and resource digest to the verified security state. It must not treat a valid Root signature as permission to perform an action.

## 3. Required integration contract

Before any GitHub write:

1. Resolve the service principal, tenant membership, project policy, and `project.create_pr` authorization using the existing TenantDirectory path.
2. Freeze the exact authorized resource tuple (repository, base branch, title, changed-path/content digests, tenant, project, principal, action, authorization decision ID, policy version).
3. Verify the signed security-policy/registry state using the rotation-aware Schema v2 verifier. The signed `root_key_id` is only a selector; the key must come from the validator-issued Trust Bundle and a freshly reconstructed, branded activation state.
4. Require the current Witness head, full-history proof, latest rotation event, revision fence, and Trust Bundle digest to be current and consistent.
5. Persist/consume a durable, idempotent authorization receipt bound to the exact resource tuple and snapshot digest before the first GitHub API write.
6. Fail closed if policy evidence, Root selection, Witness freshness, receipt persistence, or provider availability is unknown or inconsistent.
7. Preserve TenantDirectory authorization as an independent required control. A valid snapshot is necessary but not sufficient.

## 4. Blocking evidence gaps

- No deployed/independently administered Witness provider has been identified or qualified.
- No provider-backed history completeness, current-head freshness, restore/PITR, or independent failure-domain evidence exists.
- No SecurityGateLedger/Witness binding is present in the inspected default-branch Wrangler configuration.
- No runtime contract currently binds the TenantDirectory authorization decision to an MBREG1 snapshot digest and a durable write receipt.
- No end-to-end Worker test demonstrates that invalid, stale, downgraded, or unavailable R4 evidence prevents GitHub API calls.
- The R4 registry snapshot is not yet a signed project-action policy snapshot. The policy decision and the registry trust chain must remain separate, explicitly bound artifacts.

## 5. Safe next implementation boundary

The next runtime change should be a separate, test-first integration PR at the Cloud Engineering Connector write boundary. It must:
- add an injected, trusted Security Gate interface;
- prove the call order is TenantDirectory authorization → R4 policy/trust verification → durable idempotent receipt → GitHub API;
- prove all negative cases make zero GitHub API calls;
- keep read-only tools available;
- require a real provider adapter before any environment can enable writes under the new gate.

Do not add a fake Witness binding, reuse the OrchestratorLedger as an independent Witness without proof, or deploy a fail-open compatibility path. No merge or deployment follows from this audit.
