# Task–Artifact Lifecycle: Architecture Proposal

**Status:** Proposal only — not an approved API or data contract  
**Revision:** 0.1.0  
**Prepared:** 2026-12-23  
**Target:** Master Brain cross-repository integration  
**Change boundary:** Documentation only. This proposal does not authorize API-path, database-schema, authentication, key-custody, deployment, or Production changes.

## 1. Purpose

Define a verifiable lifecycle linking an admitted Task to the exact output bytes, their integrity digest, the evidence supporting completion, and the audit record. The objective is to prevent a Task from being reported complete when its output is missing, mutable, untraceable, or owned by a different tenant.

This document is a design boundary for later implementation. It does not declare that any currently deployed component already satisfies these requirements.

## 2. Current evidence and explicit gaps

The following observations were made against the repository and connected Cloudflare account on 2026-12-23:

- The Backend `infra/init.sql` defines legacy `memory` and separate `brain_entries` tables, with separate idempotency receipt tables. It does not define a Task-linked Artifact persistence model.
- The inspected Cloudflare account lists Workers and Durable Objects, but the R2 bucket listing is unavailable because R2 is not enabled. No R2-backed Artifact store is established by that evidence.
- The inspected Backend authentication middleware validates a shared bearer API token. That alone does not establish an end-user identity, tenant membership, or delegated authorization context.
- The repository's `capabilities.yml` currently lists two capabilities, neither of which declares the Task-to-Artifact lifecycle.
- `PROJECT_STATE.md` is still a template and is not a usable cross-repository ownership register.

These are evidence limits, not proof that no other storage or identity system exists elsewhere. Any uninspected repository or account remains **UNKNOWN**.

## 3. Proposed responsibility boundaries

The following ownership model is recommended. It must be reconciled with existing repository owners before implementation.

| Concern | Proposed authority | Must not be treated as |
|---|---|---|
| Task admission and Task identity | Task Admission service | An Artifact storage service |
| Task execution and output production | Executor | Authority to self-certify durable persistence |
| Artifact bytes and immutable versions | Dedicated Artifact persistence boundary | A mutable temporary workspace |
| Digest computation and verification | Trusted Artifact boundary | A client-supplied digest accepted without recomputation |
| Evidence and verification outcomes | Evidence/Verification service | A substitute for the Artifact bytes |
| Append-only lifecycle events | Ledger | The canonical byte store or mutable Task state |
| User/tenant authorization | A verified identity and policy boundary | A shared service API token |

A service may host more than one logical responsibility initially, but the interfaces and authorization checks must remain separable and testable.

## 4. Logical lifecycle

The proposed lifecycle is:

1. **ADMITTED** — Task Admission creates a globally unique Task identity and binds it to a verified tenant/project scope.
2. **CLAIMED** — Scheduler/Executor obtains an authorized claim with a bounded lease and idempotent claim identity.
3. **PRODUCED** — Executor produces output in a non-authoritative temporary location. This state is not completion.
4. **PERSISTED** — Artifact boundary stores the bytes and creates an immutable version/manifest. A successful response must identify the persisted version.
5. **VERIFIED** — A trusted verifier independently reads the persisted bytes and recomputes the digest. A client assertion alone is insufficient.
6. **EVIDENCED** — Evidence records the verification result, verifier identity/version, and the exact Artifact version/digest examined.
7. **LEDGERED** — Ledger records the state transition and references the immutable Task, Artifact, and Evidence identities.
8. **COMPLETED** — Task Admission may mark the Task complete only after required Artifact persistence, independent verification, and Ledger evidence are durably acknowledged.

Failure at any required step leaves the Task non-complete. A retry resumes from durable receipts; it must not silently create a second logical Artifact or a second terminal Task result.

## 5. Proposed logical envelope (not a database schema)

The following names describe concepts only. They are not approved field names, API properties, SQL columns, or migration instructions.

### Task reference
- Task identity
- Tenant and project scope
- Admission/claim identity
- Expected output class or contract identifier
- Current lifecycle state

### Artifact manifest
- Artifact identity and immutable version identity
- Parent Task identity
- Tenant/project scope copied from the admitted Task, never trusted from an unverified Executor payload
- Media type and byte length
- Storage locator (opaque to clients)
- Digest algorithm and digest value
- Creation time and producer identity
- Retention/deletion policy reference

### Verification evidence
- Evidence identity
- Exact Artifact version and digest examined
- Verifier identity and verifier software/version
- Outcome: `SUPPORTED`, `REJECTED`, `DISPUTED`, or `UNKNOWN`
- Verification time and bounded evidence references

### Ledger event
- Event identity and monotonic/causally ordered position
- Task, Artifact, and Evidence references
- Prior and resulting lifecycle states
- Actor/service identity
- Idempotency identity
- Event timestamp and integrity protection metadata

No implementation may add or migrate these fields into frozen contracts until the relevant contract owner and compatibility plan are established.

## 6. Required invariants

1. **Tenant binding:** Every Task, Artifact, Evidence record, and Ledger event must resolve to the same authorized tenant/project scope. A mismatch fails closed.
2. **Immutable Artifact version:** Once a version is persisted, its bytes and manifest identity cannot be overwritten in place. A changed output creates a new version.
3. **Independent digest:** The trusted persistence/verifier boundary computes the digest from bytes it reads. A producer-provided digest is only a claim to compare.
4. **No false completion:** A Task cannot enter COMPLETED while its required Artifact is absent, unreadable, digest-mismatched, unverified, or unledgered.
5. **Idempotent retry:** Repeating the same logical write with the same idempotency identity and same canonical request returns the original result. Reusing the identity with different content returns a conflict and creates no second write.
6. **No exactly-once assumption:** Cross-service delivery is treated as retryable/at-least-once. Durable idempotency and reconciliation provide effectively-once logical outcomes; no distributed exactly-once claim is made.
7. **Causal traceability:** Every terminal Task has a resolvable chain from Task admission through Artifact version, verification evidence, and Ledger event.
8. **Fail-closed authorization:** A service credential authenticates a service, not an end user. User/tenant authorization requires a separately verified subject and policy decision.
9. **Read-after-write proof:** A successful persistence response is not enough; the system must read the stored version back and verify byte length and digest.
10. **Unknown remains unknown:** Missing evidence, unavailable storage, or failed verification cannot be coerced into PASS or REJECTED.

## 7. Failure and recovery semantics

| Failure | Required safe outcome | Recovery condition |
|---|---|---|
| Executor crashes before persistence | Task remains non-complete | Lease expiry/reclaim under existing claim rules |
| Storage write succeeds but response is lost | No duplicate logical Artifact | Retry resolves to the same durable receipt/version |
| Same idempotency identity, different bytes | Conflict; preserve original | New logical write requires a new identity |
| Read-back digest differs | Quarantine/reject candidate; do not complete Task | Reproduce and independently verify a new version |
| Evidence service unavailable | Task remains non-complete | Retry evidence creation idempotently |
| Ledger acknowledgement unavailable | Task remains non-complete | Reconcile durable Artifact/Evidence against Ledger |
| Tenant/project mismatch | Deny; emit security evidence | Correct authorization context; never rewrite ownership silently |
| Storage provider unavailable | No false persistence acknowledgement | Retry only after provider health and idempotency state are checked |
| Retention/deletion requested | Tombstone/retention workflow; preserve audit continuity | Apply approved policy and verify physical deletion separately |

A reconciliation worker should compare durable Task, Artifact, Evidence, and Ledger references. It may repair missing derived indexes or retry idempotent writes, but it must not invent missing evidence, alter ownership, or mark a Task complete by inference.

## 8. Security and integrity requirements

- Use an explicit authenticated service identity for each service-to-service call.
- Carry tenant/project scope from a trusted admission record; do not accept it as authoritative from an Executor request body.
- Authorize every read, write, read-back, and deletion against the same scope.
- Keep storage locators private; clients receive opaque Artifact references.
- Apply encryption in transit and at rest; key ownership, rotation, recovery, and separation of duties must be specified before production use.
- Use a cryptographic digest. SHA-256 is a reasonable implementation candidate, but the algorithm and versioning policy require explicit contract approval.
- Consider a signed manifest or equivalent tamper-evident proof where the threat model requires independent authenticity, not merely byte-integrity.
- Do not place bearer tokens, private keys, signed URLs, or raw sensitive payloads in the Ledger.
- Define size limits, allowed media types, malware/content scanning, retention, legal hold, and secure deletion before enabling untrusted uploads.

## 9. Minimum verification matrix

Implementation must provide automated tests for at least:

- Valid admitted Task → persist → read-back → digest verify → Evidence → Ledger → completion.
- Missing Artifact, unreadable Artifact, wrong byte length, and digest mismatch.
- Cross-tenant read, write, read-back, and delete attempts.
- Spoofed tenant/project fields supplied by Executor.
- Duplicate same-content request and same-key/different-content request.
- Concurrent retries racing to persist the same logical Artifact.
- Storage commit followed by dropped response, then process restart and retry.
- Evidence write succeeds but response is dropped.
- Ledger write succeeds but response is dropped.
- Out-of-order or duplicated lifecycle events.
- Artifact version mutation attempt.
- Reconciliation of orphaned Artifact/Evidence without false completion.
- Retention expiry, legal hold, tombstone, and deletion verification.
- Provider outage and recovery without loss of idempotency receipts.

Each test must assert both the response and durable state. A green unit test alone does not prove a live provider, identity policy, or production storage configuration.

## 10. Rollout and rollback strategy

1. Inventory all producers and consumers before selecting an authoritative Artifact boundary.
2. Implement the contract behind a feature flag or isolated staging path; do not redirect existing production writes.
3. Run shadow verification against representative non-sensitive artifacts and compare digests/read-back outcomes.
4. Enable writes for a bounded staging tenant/project with explicit quotas and observability.
5. Run failure-injection and recovery tests, including dropped responses and restarts.
6. Reconcile all references before expanding traffic.
7. Rollback by stopping new writes and preserving existing immutable objects and receipts. Never delete or rewrite persisted artifacts as a rollback shortcut.

No Production rollout is authorized by this proposal.

## 11. Unresolved decisions — must be closed before implementation

| Decision | Why it blocks implementation | Evidence required to close |
|---|---|---|
| Canonical Task Admission repository/service | Prevents competing Task identities | Repository ownership map and live request path |
| Canonical Artifact persistence provider | R2 is not enabled in the inspected account; alternatives are unverified | Provider/account inventory, durability and access tests |
| Canonical tenant identity issuer and audience | Shared API token does not establish user/tenant identity | Issuer/JWKS/key custody and positive/negative authorization tests |
| Artifact retention and deletion policy | Affects legal, audit, cost, and recovery guarantees | Explicit policy owner and lifecycle rules |
| Maximum size and allowed media classes | Affects storage, scanning, cost, and abuse controls | Workload measurements and security review |
| Digest/signature standard and key custody | Affects interoperability and authenticity | Threat model, algorithm/version policy, recovery tests |
| Ledger authority and ordering semantics | Prevents divergent terminal histories | Current Ledger implementation and consistency model |
| Migration/compatibility policy | Prevents breaking existing Executor and API contracts | Consumer inventory, version negotiation, rollback rehearsal |

Until these decisions are evidenced, the implementation state is **UNKNOWN / NOT READY**, not PASS.

## 12. Acceptance gate for a later implementation PR

A later implementation may be considered for review only when all of the following are true:

- The responsibility map names exactly one authority for Task admission, Artifact persistence, Evidence verification, and Ledger history.
- API and data-contract changes have explicit compatibility and migration plans.
- Identity/tenant positive and negative tests pass against the actual configured identity boundary.
- Persistence read-back and digest verification pass against the selected real staging provider.
- All required idempotency, concurrency, crash/retry, and reconciliation tests pass.
- No Task reaches COMPLETED without a fully resolvable Task → Artifact → Evidence → Ledger chain.
- CI, secret scanning, dependency audit, and targeted integration tests pass on the exact candidate SHA.
- Staging smoke evidence is recorded separately from unit/CI evidence.
- Production remains untouched until a separate release decision is supported by evidence.

---
**Decision:** This proposal defines a reviewable target boundary only. It does not change frozen API/data contracts, database schemas, authentication, Cloudflare settings, deployed Workers, or Production.
