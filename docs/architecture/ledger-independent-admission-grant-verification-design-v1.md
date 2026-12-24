# Independent TenantDirectory Grant Verification at the Ledger Boundary — Design v1

**Status:** USER APPROVED DESIGN — IMPLEMENTATION IN PROGRESS  
**Date:** 2026-12-24  
**Target:** Chat-gpt Orchestrator Runtime → OrchestratorLedger  
**Parent design:** Master_Brain PR #65, Task Admission One-Time Consumption and Evidence  
**Implementation baseline:** Chat-gpt PR #782 head `58512fda17c91e0b8d9bd7cb6c1841d7fdacfa96`  
**Change boundary:** isolated feature branch and Draft PR only; no merge, Main, Production, key/secret provisioning, binding mutation, migration deployment or live service change.

## 1. Decision and invariant

The user approved Option 1: TenantDirectory remains the Admission Grant issuer, and the Ledger independently verifies the original Ed25519-signed Grant before it accepts a tenant/project Task.

**Required invariant:** a Task Admission receipt may be committed only when the Ledger has independently verified the original TenantDirectory signature and has matched the verified claims to the exact Task, tenant, project, principal, idempotency digest, input hash and signed Runtime capability. The Ledger must not treat an Orchestrator-signed summary of TenantDirectory claims as proof of the TenantDirectory signature.

This is an additional trust-boundary check, not a replacement for existing Runtime controls:
- Runtime continues to verify the Grant and perform the current TenantDirectory policy/membership recheck.
- The Ledger independently verifies the Grant signature and claim bindings using its own trusted TenantDirectory public-key set.
- The Ledger continues to consume the Orchestrator capability JTI and the Admission Grant JTI as separate replay domains in the same Task-creation transaction.

## 2. Source-grounded current state

The following source findings are pinned to Chat-gpt PR #782 head `58512fda17c91e0b8d9bd7cb6c1841d7fdacfa96`:

| Source | Current behavior | Consequence |
|---|---|---|
| `orchestrator-admission.js` | Implements canonical `ad1.<kid>.<payload>.<signature>` Ed25519 Grant creation, claim decoding and `verifyTaskAdmissionGrant(publicKeySet, token, expected)`. Claims identify issuer `tenant-directory` and audience `orchestrator-ledger`. | Reusable cryptographic verifier already exists; implementation should reuse it rather than create a second parser. |
| `orchestrator-worker-identity.js` | Validates the exact bounded `admissionEvidence` shape inside the signed Orchestrator v4 `createTask` assertion. | The Runtime assertion protects evidence integrity in transit, but its signature is not the TenantDirectory signature. |
| `orchestrator-ledger.js` | `createTask` verifies the Orchestrator assertion, requires `admissionEvidence`, compares the evidence with the normalized Task and idempotency inputs, and atomically persists the Task, Schema v15 Admission receipt and audit event. It does not currently call `verifyTaskAdmissionGrant` on the original TenantDirectory token. | Ledger currently relies on Runtime-signed claims for the TenantDirectory portion of the trust chain. |
| `orchestrator-runtime/worker.js` (PR #781/782 ancestry) | Runtime verifies the original Grant, rechecks TenantDirectory, then strips the raw Grant/principal before Ledger dispatch and carries bounded evidence in the signed Orchestrator capability. | The original TenantDirectory signature is not independently available to Ledger. |

These are source-level findings. They do not prove a deployed Runtime, live binding configuration, key custody or public ingress path.

## 3. Proposed request flow

1. **Caller → Runtime:** caller presents the original Admission Grant and Task request.
2. **Runtime verification:** Runtime performs its existing Ed25519 verification, exact claim-to-request binding, expiry checks and current TenantDirectory membership/policy recheck. Failure remains fail-closed.
3. **Runtime capability:** Runtime creates the existing bounded `admissionEvidence` and signs it into the Orchestrator v4 `createTask` assertion. The evidence includes the SHA-256 digest of the exact original Grant bytes and the Grant `kid`/JTI.
4. **Runtime → Ledger:** Runtime sends:
   - normalized Task, idempotency key and input hash;
   - signed Orchestrator assertion;
   - the original TenantDirectory Grant as a transient, non-persisted argument.
5. **Ledger pre-transaction verification:** Ledger verifies the Orchestrator assertion and independently invokes the existing `verifyTaskAdmissionGrant` verifier using a Ledger-owned trusted TenantDirectory public-key set. It builds expected claims from the normalized request and verified capability scope, not from caller-controlled duplicate fields.
6. **Cross-check:** Ledger recomputes SHA-256 over the exact Grant bytes and requires equality with the `grantSha256` in the signed evidence. It also requires exact equality for issuer, key ID, JTI, admission ID, principal, tenant, project, Task ID, Task digest, idempotency-key digest, input hash, membership/policy versions, policy decision and issuance/expiry claims. No evidence field may override the cryptographically verified Grant claims.
7. **Atomic commit:** after all asynchronous cryptographic checks complete, Ledger enters its existing synchronous SQL transaction. It rechecks expiry against the Ledger transaction clock, performs issuer-scoped Admission JTI replay checks, consumes the Orchestrator capability JTI, and commits Task + immutable Admission receipt + initial audit event together. Existing rollback and exact-retry semantics remain.
8. **Response:** success is returned only after transaction commit. Invalid, missing, expired, unknown-key, digest-mismatched or claim-mismatched Grant returns a bounded denial and writes no Task/receipt/audit success record.

### 3.1 Why the raw Grant is transiently forwarded

The original token is necessary for independent signature verification. It must not be stored in SQLite, receipt JSON, audit details, logs, traces, error messages, metrics labels or outbox payloads. The durable receipt continues to store only bounded verified claims, hashes and provenance. The Runtime-signed evidence binds the exact token digest; the Ledger independently recomputes that digest before trusting the token.

The transport argument must be size-bounded by the existing Grant maximum, treated as sensitive bearer material, excluded from diagnostic serialization, and passed only over the private Runtime-to-Ledger boundary. If the private RPC layer cannot guarantee these handling rules, implementation must stop and propose a safer transport rather than silently persist or log the token.

## 4. Ledger-owned trust configuration and key rotation

- Ledger must receive a read-only Ed25519 public-key set for the TenantDirectory issuer, separate from the Orchestrator assertion key set.
- The exact environment/binding name and provisioning route must be confirmed from the full Wrangler/runtime contract before implementation. This design does not authorize creating or changing any secret, binding or key.
- Private signing keys remain exclusively in the TenantDirectory issuer boundary. Ledger receives public verification material only.
- Key IDs are explicit. Unknown `kid`, malformed JWK, duplicate key IDs, unsupported key type/curve/use, or absent key configuration fail closed.
- During rotation, the old public key remains available for verification for at least the maximum accepted Grant lifetime plus clock-skew allowance and operational retry window. New Grants use only the active signing key.
- Retiring a public key while unexpired Grants may still be presented is prohibited unless a documented emergency revocation is approved and the resulting denial behavior is accepted.
- No fallback to Orchestrator-signed evidence-only verification is permitted when the Ledger key set is missing or invalid.

## 5. Claim-binding contract

Ledger must compare the verified Grant claims to independently computed values:

| Claim family | Required binding |
|---|---|
| Issuer / audience / version | Exact supported issuer `tenant-directory`, audience `orchestrator-ledger`, and supported Grant version. |
| Key / replay identity | Verified `kid` and JTI; receipt uniqueness remains issuer-scoped. |
| Principal and scope | Principal, tenant, project and Task IDs must match the request and signed Runtime evidence. |
| Task identity | Canonical Task digest recomputed by Ledger must match the Grant and evidence. |
| Idempotency | Digest of the exact idempotency key and input hash must match the Grant and evidence. |
| Authorization snapshot | Membership ID/version, policy scope epoch, policy rule version/resource digest, policy decision ID and admission ID must match. |
| Time | Issue/expiry claims must be valid at Ledger transaction time; Grant lifetime and skew remain bounded by the verifier contract. |
| Token identity | SHA-256 of exact token bytes must match signed `grantSha256`; no re-encoding or normalization of token bytes is allowed. |

The Ledger must not trust a `ledgerVerified` boolean supplied by Runtime. Any durable verification provenance marker must be generated by Ledger after successful signature verification.

## 6. Atomicity, replay and failure semantics

- Ed25519 verification and canonical claim parsing occur before `transactionSync`; no asynchronous crypto or network operation may occur inside the synchronous transaction.
- The transaction rechecks the effective Ledger clock and Grant expiry before writes.
- Admission JTI and Orchestrator capability JTI remain separate identifiers and are consumed atomically with the Task and initial audit record.
- Same JTI + same Grant digest + same immutable bindings + matching Task/receipt returns the original result without duplicate writes.
- Same JTI with a different token digest or any changed claim is rejected.
- A receipt/Task mismatch is an integrity failure; no automatic deletion, repair or silent reauthorization.
- A valid Grant paired with an invalid/missing Orchestrator assertion is rejected.
- A valid Orchestrator assertion paired with an invalid/missing/forged TenantDirectory Grant is rejected.
- Missing Ledger public-key configuration, unknown key ID, invalid signature, malformed canonical payload, expired Grant, scope mismatch or digest mismatch fails closed before Task creation.
- SQL failures after verification roll back Task, receipt, audit and both JTI consumptions as one transaction, preserving the existing PR #782 atomicity contract.
- Exact retries after a lost response remain supported only when the same original Grant and all immutable bindings match.

## 7. Threat model and residual risk

### Addressed by this change
- A compromised or over-privileged Orchestrator cannot invent TenantDirectory membership/policy claims and have the Ledger accept them solely because the Orchestrator signed the evidence.
- A forged evidence object cannot substitute for the original TenantDirectory signature.
- Token substitution between Task, tenant, project, principal, idempotency key or input hash is rejected.
- An attacker cannot downgrade to evidence-only admission when Ledger verification keys are missing.

### Not solved by this change
- **Runtime compromise:** a compromised Runtime may still exercise a genuine, unexpired Grant it can access. Short bounded lifetimes, exact binding, JTI consumption and key custody remain necessary.
- **Cross-DO revocation race:** TenantDirectory's current-policy recheck and Ledger commit remain separate Durable Object operations. A policy/membership change can occur between them. The Grant's signed version/epoch and short expiry bound but do not eliminate this window.
- **Key compromise:** compromise of TenantDirectory signing private keys can mint Grants; this design does not solve issuer compromise.
- **Ingress and deployment:** public MCP Worker → Runtime → Ledger and Scheduler → Runtime → Ledger live wiring remain unproven.
- **Grant issuance path:** the inspected TenantDirectory class exposes current-policy authorization but no Task Admission Grant issuance method. This scoped change assumes the caller already presents an original TenantDirectory-signed Grant; a real issuance and delivery path remains a separate integration task and must be proven before claiming end-to-end TenantDirectory admission.
- **Scheduler policy:** this design strengthens the existing `createTask` Admission path; it does not independently decide whether every tenant/project Task created directly by Scheduler, outside the currently specified flow, must require a TenantDirectory Grant. That policy must be explicitly resolved before broadening enforcement.
- **Production enforcement:** source and CI evidence do not establish live deployment or runtime key provisioning.

## 8. Adversarial acceptance matrix

The implementation candidate must prove, using real Ledger Durable Object SQLite transactions where applicable:

1. Valid TenantDirectory-signed Grant + valid Orchestrator assertion creates one Task, one receipt and one audit event.
2. Structurally valid but unsigned/forged Grant is rejected even when the Orchestrator assertion contains internally consistent evidence.
3. Grant signed by an unknown key ID is rejected.
4. Invalid Ed25519 signature, malformed canonical payload, wrong issuer or wrong audience is rejected.
5. Missing/invalid Ledger public-key configuration fails closed; no evidence-only fallback.
6. Grant digest mismatch between raw token and signed evidence is rejected.
7. Every scope/digest mutation (principal, tenant, project, Task ID/digest, idempotency digest, input hash, membership/policy claims, admission ID) is rejected.
8. Expiry at transaction time is rejected with no partial writes.
9. Same Admission JTI under concurrent requests yields exactly one create and exact replay only for identical Grant/bindings.
10. Fresh Orchestrator assertion JTI does not reset or bypass Admission JTI consumption.
11. Valid Grant + invalid Orchestrator assertion is rejected.
12. Valid Orchestrator assertion + forged/missing Grant is rejected.
13. Injected failures after receipt, Task and audit writes roll back all writes and both replay consumptions.
14. Simulated lost response followed by exact retry returns the original Task and receipt.
15. Token bytes do not appear in persisted receipt, audit, logs, traces, outbox, or error payloads.
16. Non-`createTask` operations cannot carry or consume Admission Grants.
17. Key rotation accepts the documented overlap and rejects a retired key after the approved cutoff.
18. Legacy Task rows remain explicitly unverified; no historical Admission proof is fabricated.
19. Existing PR #782 schema-v15 integrity guards and all current tests continue to pass.
20. Cross-tenant lookup and replay attempts disclose no receipt/task information across scopes.

Tests must include explicit negative assertions against the current vulnerable behavior: a structurally valid evidence object signed only by Orchestrator must not be sufficient.

## 9. Implementation sequence after design approval

1. Re-inspect complete Runtime → Ledger call path, function signatures, key loading, Wrangler bindings, all Grant verifier callers and exact PR #782 head.
2. Add a failing test proving that a forged/unsigned TenantDirectory Grant is rejected despite a valid Orchestrator assertion.
3. Add a bounded transient Grant argument to the private Runtime → Ledger call and ensure it is excluded from all serialization/logging.
4. Reuse `verifyTaskAdmissionGrant` in Ledger with a distinct Ledger-owned public-key set; derive expected claims from the normalized Task and verified capability.
5. Cross-check exact token digest and every Grant/evidence/Task binding before transaction entry.
6. Preserve and, where needed, strengthen the existing transaction tests for dual-JTI atomicity, receipt/Task/audit rollback, concurrency, retries and schema integrity.
7. Run focused tests, full connector CI, syntax/Wrangler checks, npm audit and full-history secret scanning at the exact candidate SHA.
8. Perform an independent hostile review for downgrade, replay, key rotation, raw-token leakage, cross-tenant information disclosure and transaction races.
9. Update the Master_Brain integration registry with exact source SHA and CI evidence; keep runtime deployment and live E2E explicitly UNKNOWN until separately authorized and proven.

No implementation begins until this design is approved. After approval, create a task-by-task implementation plan and execute only on an isolated feature branch with a Draft PR.

## 10. Explicit approval gates and prohibited actions

This document requests approval of the design, not approval of deployment.

Separate explicit approval remains required before:
- adding or changing Cloudflare secrets, public-key bindings or environment variables;
- provisioning, rotating or revoking signing keys;
- modifying live Durable Object bindings, namespaces, databases or migrations;
- sending authenticated state-changing requests to live services;
- merging, releasing or deploying any PR;
- changing Main or Production.

**Current classification:** `OPTION_1_APPROVED / DESIGN_APPROVED / IMPLEMENTATION_IN_PROGRESS_ON_DRAFT_BRANCH / LEDGER_SIGNATURE_VERIFICATION_CANDIDATE_UNVERIFIED / NO_MAIN_OR_PRODUCTION_CHANGE / NO_SECRET_OR_BINDING_CHANGE / NO_DEPLOYMENT`.
