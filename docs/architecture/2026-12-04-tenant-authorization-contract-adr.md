# Tenant Authorization Contract — Architecture Decision Record

**Status:** PROPOSED — TenantDirectory reference accepted; identity and implementation decisions remain  
**Date:** 2026-12-04  
**Scope:** Master Brain Backend, MCP Hub, Dashboard, Ledger, and future generic executor boundary  
**Change class:** Documentation only; no runtime, schema, credential, or deployment changes

## 1. Context and source-pinned findings

The current Backend candidate uses a shared service token as workload authentication. It does not establish an end-user principal or authoritative tenant/project membership. Caller-supplied `source.user_id` is metadata and must not be interpreted as an authorization claim.

The current BrainEntry persistence contract does not establish tenant/project ownership or database-enforced tenant isolation. The MCP Hub's successful authenticated transport and idempotency tests do not prove tenant authorization.

Consequently, multi-tenant authorization is **NOT ESTABLISHED**. This is a release blocker for cross-tenant operation, not evidence that an exploit has been demonstrated.

## 2. Security invariants

The following are proposed non-negotiable invariants. Design constraint accepted by the user on 2026-12-13: TenantDirectory is the canonical reference for tenant membership and policy authorization. This acceptance does not make TenantDirectory production truth, an independent identity authority, or an implemented runtime control.

1. **Authenticated principal provenance:** A principal is created only by a trusted authentication boundary. Client-supplied user IDs, tenant IDs, project IDs, headers, metadata, or tool arguments are untrusted selectors, never proof of authority.
2. **Explicit tenant membership:** Every operation resolves the authenticated principal's active membership and requested project scope from an authoritative server-side directory.
3. **Deny by default:** Missing, ambiguous, expired, revoked, or unavailable identity/membership data denies access. No fallback to a global/shared tenant.
4. **Receiver-side enforcement:** Backend validates the effective principal, tenant, project, operation, and authorization context even when requests originate from the Hub or another trusted workload.
5. **Tenant-scoped persistence:** Every tenant-owned row, unique constraint, idempotency receipt, task, lease, result, audit record, and query is scoped to the authoritative tenant and, where applicable, project.
6. **No confused deputy:** The Hub may forward authenticated caller context only as a verifiable assertion from an approved identity provider or trusted gateway. A shared service token alone cannot authorize arbitrary tenant selection.
7. **Fencing at the receiver:** Lease generation, owner, task, tenant, project, and expiry are checked atomically by the component accepting execution results. Client-side checks are insufficient.
8. **Auditable decisions:** Authorization denials and grants record stable decision identifiers and non-secret provenance, without logging bearer tokens or sensitive payloads.

## 3. Proposed request trust chain

```text
End User / Client
  -> Trusted Identity Provider (authentication)
  -> Hub (tool routing; no tenant authority inferred from caller metadata)
  -> Backend Authorization Boundary
       -> validate trusted identity assertion
       -> resolve principal
       -> resolve active tenant/project membership
       -> authorize action and resource
       -> execute tenant-scoped transaction
       -> emit audit/receipt
  -> Result returned only within the authorized scope
```

The Backend remains the final authorization enforcement point. The Hub is a workload client and policy-preserving router, not the source of truth for tenant membership. TenantDirectory is the canonical membership/policy reference, while Backend must independently validate a signed, audience-limited authorization assertion and enforce the resulting tenant/project scope. Any future executor must be separately admitted, scoped, leased, and fenced; it must not receive a general-purpose Backend or signer credential.

## 4. Decisions that require owner approval

These are intentionally unresolved; this ADR does not silently choose an identity provider or tenancy model.

| Decision | Options to evaluate | Required evidence |
|---|---|---|
| Principal issuer | Existing trusted IdP; dedicated identity service; signed internal assertion from an approved gateway | Issuer ownership, key rotation, audience, expiry, revocation, replay controls |
| Tenant directory | TenantDirectory is the accepted canonical reference for membership/policy authorization; operational authority and Backend enforcement remain unqualified | Provisioning, suspension, membership history, recovery, signed decision provenance, consistency and revocation semantics |
| Project authorization | Role-based; capability-based; hybrid | Permission matrix and least-privilege tests |
| Database isolation | RLS with transaction-local principal context; explicit tenant predicates plus defense-in-depth RLS | Connection-pool safety, bypass analysis, negative tests |
| Service-to-service auth | Short-lived workload identity; signed audience-bound assertion | Key custody, rotation, audience binding, replay protection |
| Idempotency scope | Tenant + project + operation + key | Cross-tenant collision and replay isolation tests |
| Audit retention | Existing governed audit store or dedicated append-only ledger | Retention, integrity, access, deletion/legal requirements |

No production identity provider, database policy, role names, or token format is approved by this proposal.

## 5. Required data model properties

Before a migration is proposed, the implementation design must specify:

- A stable internal principal identifier distinct from mutable email/usernames.
- Tenant and project identifiers with authoritative membership relations.
- Tenant ownership on every tenant-scoped resource.
- Composite uniqueness and foreign-key constraints that prevent cross-tenant references.
- Idempotency receipt keys scoped by tenant and operation; request hashes bound to the complete effective scope.
- Task and lease records carrying tenant, project, task, generation, owner, and expiry.
- Result receipts bound to the exact admitted task and lease generation.
- A migration/backfill plan that classifies legacy rows without guessing tenant ownership.

Legacy rows with unknown ownership must remain quarantined or inaccessible until reconciled by an authorized process. They must not be assigned to a default tenant.

## 6. Required hostile test matrix

Tests must prove both allowed and denied behavior:

1. Principal A cannot read, mutate, enumerate, or infer Tenant B resources.
2. A valid service token with no principal assertion cannot access tenant data.
3. Caller-supplied `source.user_id`, tenant, or project metadata cannot override authenticated identity or membership.
4. Suspended/revoked membership fails closed, including under stale caches and retries.
5. Cross-tenant idempotency-key reuse cannot replay another tenant's receipt or reveal its response.
6. Cross-tenant and cross-project foreign-key references are rejected.
7. Connection-pool reuse cannot leak transaction-local tenant context.
8. Missing or malformed identity assertion, wrong issuer/audience, expired assertion, and replayed assertion are rejected.
9. A stale executor, wrong lease generation, wrong owner, wrong task, wrong project, or expired lease cannot commit a result.
10. Concurrent membership revocation and write operations have a documented, receiver-linearized outcome. Because TenantDirectory and Ledger are separate Durable Objects, they cannot share one ACID transaction. Do not claim cross-object serializability. The Ledger commit that installs the revocation fence is the linearization point for Ledger-owned completion writes. A write committed before that fence is ordered before revocation; a write attempted after that fence must reject the old authorization epoch.
11. Every negative test asserts no partial write, receipt, task, lease, or side effect remains.
12. Audit records contain decision provenance but no bearer token or secret.

## 7A. Cross-Durable-Object revocation protocol

The TenantDirectory is the grant-intent and membership authority. The Ledger is the commit authority for completion-review state. They are separate Durable Objects; no design may imply a distributed ACID transaction between them.

Use a durable, signed, idempotent transition protocol:

1. **Prepare intent:** TenantDirectory records `REVOCATION_PENDING`, blocks issuance of new assertions for the affected membership, and persists one immutable transition ID with the previous and next membership versions and authorization epochs.
2. **Authorize transition:** A dedicated, domain-separated transition signer signs the canonical transition envelope. The envelope binds tenant, project scope where applicable, principal, membership ID, action, previous/next versions, previous/next authorization epochs, transition ID, issued-at, and signer key ID. Reviewer assertion keys must not be reused as transition keys.
3. **Fence at Ledger:** Ledger verifies the transition signature, signer key status, exact scope, monotonic previous/next epoch, and transition-ID payload digest. In one Ledger transaction it advances the authorization epoch, fences affected review leases, and writes an immutable transition receipt/deduplication record.
4. **Finalize directory:** Only after Ledger confirms the fence receipt does TenantDirectory mark the membership revoked and record the receipt reference.
5. **Recover:** Retries reuse the same transition ID and canonical payload. Same ID plus same digest returns the same receipt; same ID plus different digest is rejected. A reconciler resumes pending transitions after process or response loss.

**Failure semantics:**
- If TenantDirectory is unavailable before intent is durable, no revocation is claimed.
- If Ledger is unavailable after intent, membership remains pending and new assertion issuance remains blocked; old Ledger authorization remains effective until the fence commits. Report `REVOCATION_PENDING`, not `REVOKED`.
- If Ledger commits the fence but the response is lost, retry returns the same immutable receipt.
- If TenantDirectory is unavailable after the Ledger fence, the Ledger fence remains authoritative for completion writes; directory finalization is retried.
- A completion submission committed before the Ledger fence is ordered before revocation. A submission after the fence using the old epoch is denied.
- Stale, skipped, out-of-order, cross-tenant, cross-project, cross-principal, or altered-payload transitions are rejected.

**Key lifecycle:** Key activation, suspension, rotation, and revocation require an equivalent versioned transition/fencing protocol. Key states and semantics must distinguish active signing, verification of historical receipts, and fully revoked keys. No environment-only mutable key list may be the sole durable revocation authority.

**Required fault injection:** crash after intent; Ledger timeout before commit; Ledger commit with lost response; directory outage after fence; duplicate identical transition; duplicate ID with altered payload; stale/skipped epoch; cross-scope transition; old assertion before/after fence race; stale review lease generation; signer key rotation and historical receipt verification.

## 8. Rollout and rollback gates

Implementation must be split into independently reviewable atomic changes:

1. Contract and threat model approval.
2. Identity and tenant-directory adapter with no production traffic.
3. Authorization middleware and receiver-side enforcement with negative tests.
4. Tenant-scoped schema migration and verified backfill in disposable environments.
5. Dual-read/observe-only validation only if it cannot grant access or leak cross-tenant data.
6. Staging acceptance with synthetic tenants and cross-tenant adversarial tests.
7. Explicit rollback rehearsal, including schema compatibility and data recovery.
8. Production authorization only after a separate approval and complete evidence package.

No step in this document authorizes a live migration, credential issuance, Worker binding change, deployment, or Production operation.

## 9. Evidence labels and release disposition

- `PROVISIONALLY_SUPPORTED`: shared-token workload authentication exists.
- `NOT ESTABLISHED`: end-user principal provenance and tenant membership enforcement.
- `NOT ESTABLISHED`: tenant isolation across reads, writes, idempotency receipts, tasks, leases, and results.
- `BLOCKED`: multi-tenant release until the invariants and hostile tests above are implemented and independently reproducible.
- `UNKNOWN`: exact human/workload identity issuer, production trust configuration, TenantDirectory operational authority, and revocation/key lifecycle remain unqualified. TenantDirectory as the canonical membership/policy reference is accepted at design level only.

Unknown evidence is neither a pass nor a failure. No claim of production readiness follows from successful transport, replay, or unit tests outside the stated scope.

## 10. Exit criteria

The cross-object revocation protocol above is a proposed consistency contract, not implemented behavior. It can move to runtime implementation only after the owner selects the identity issuer, project permission model, database isolation strategy, and transition-signing key custody/rotation owner. TenantDirectory remains the accepted canonical membership/policy reference, but its production authority, trust configuration, and independent identity role are not established. Before any live use, implement and independently reproduce the fault-injection matrix. The first implementation slice must be isolated and fail closed; no membership may be reported fully revoked until the Ledger fence receipt exists.

---
**Safety boundary:** This is a documentation-only proposal. It intentionally does not modify runtime behavior or Production state.
