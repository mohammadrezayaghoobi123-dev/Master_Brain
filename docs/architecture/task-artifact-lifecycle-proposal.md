# Task–Artifact Lifecycle: Architecture Proposal

**Status:** Proposal only — gap-closure supplement to the approved cross-repository reference architecture; not an approved API or data contract  
**Revision:** 0.1.0  
**Prepared:** 2026-12-23  
**Target:** Master Brain cross-repository integration  
**Change boundary:** Documentation only. This proposal does not authorize API-path, database-schema, authentication, key-custody, deployment, or Production changes.

## 1. Purpose

Define a verifiable lifecycle linking an admitted Task to the exact output bytes, their integrity digest, the evidence supporting completion, and the audit record. The objective is to prevent a Task from being reported complete when its output is missing, mutable, untraceable, or owned by a different tenant.

This document is a design boundary for later implementation. It does not declare that any currently deployed component already satisfies these requirements.

## 2. Existing architecture alignment and current evidence

The proposal must extend, not replace, the existing approved architecture. The following evidence was inspected on 2026-12-23:

- `Chat-gpt/docs/architecture/REFERENCE_ARCHITECTURE_MULTI_TENANT_V1.md` (blob `e371cb028133760efcc06f5895c4035a15882295`) is marked approved for implementation planning. It already defines separate bounded contexts: Orchestration owns Task/workflow/lease/fencing/idempotency/Outbox; Artifact & Release owns immutable artifacts, attestations, release manifests and promotion records; Observability & Audit owns append-only security/governance evidence. It also explicitly separates Brain Store from Orchestrator Ledger.
- `Chat-gpt/cloud-engineering-connector/orchestrator-core.js` (blob `6fff43bf231273e4cf03d2ad87baf5437ddc9c77`) defines the existing Task states and completion gate. `COMPLETED` already requires passing acceptance criteria and an independent reviewer bound to the exact Task commit SHA. This proposal must not invent a parallel Task state machine.
- `Chat-gpt/cloud-engineering-connector/orchestrator-ledger.js` (blob `35662c3f39440e5bf3bcde0e7066100b5babc25d`) implements source-level Task, tenant/project scope, leases and Outbox receipts, but the inspected file contains no Artifact reference or Artifact persistence boundary.
- `Chat-gpt/cloud-engineering-connector/worker.js` (blob `8911b4fc7df279ecbea7689506e0f814b2414dff`) has tenant-context and project-policy logic for its GitHub change path; the inspected production entry path does not call `createTask`, `claimTask`, or Ledger reconciliation.
- `Master_Brain/infra/init.sql` defines separate legacy `memory` and canonical `brain_entries` stores with their own idempotency receipts. It does not define Task-linked Artifact persistence.
- The connected Cloudflare account exposes Workers and four Durable Object namespaces, but no Orchestrator Ledger namespace was found in the returned inventory. R2 is not enabled in the inspected account, so no R2-backed Artifact Store is established.
- `Master_Brain/infra/src/auth.js` validates a shared bearer service token. That alone does not establish end-user identity, tenant membership, or delegated authorization context.
- `Master_Brain/capabilities.yml` currently lists two capabilities, neither of which declares a complete Task-to-Artifact lifecycle. `PROJECT_STATE.md` remains a template rather than a cross-repository ownership register.

These observations establish a **design-to-runtime gap**, not that the approved architecture is wrong. The inventory and source inspection are bounded to the named repositories and connected Cloudflare account; anything outside them remains **UNKNOWN**.

## 3. Ownership boundaries inherited from the reference architecture

The ownership model below follows `REFERENCE_ARCHITECTURE_MULTI_TENANT_V1.md`; this proposal does not create a second authority:

| Concern | Canonical bounded context | Boundary for this proposal |
|---|---|---|
| Task/workflow/lease/fencing/idempotency/Outbox state | Orchestration / Orchestrator Ledger | Owns Task state and transition authority; does not become an Artifact or knowledge store |
| Immutable build/test/release outputs, attestations and release manifests | Artifact & Release / Artifact Store | Owns immutable bytes and Artifact versions; provider implementation remains unverified |
| Structured project knowledge | Brain Store | Remains separate from Task/Lease/Artifact state |
| Append-only security/governance evidence | Observability & Audit / Audit Store | Owns audit evidence, not mutable Task state or Artifact bytes |
| Principal, tenant membership and project authorization | Identity & Membership / Policy & Governance | Derives trusted scope; caller-supplied tenant/project values are selectors only |
| Execution and output production | Agent Runtime / Executor | Produces candidate output; cannot self-certify durable persistence or independent acceptance |

A component may initially host more than one logical responsibility, but the interfaces and authorization checks must remain separable and testable. Do not duplicate the Orchestrator Ledger inside the Brain Backend or move orchestration state into Brain Store.

## 4. Lifecycle integration — reuse the existing Task state machine

The existing Task state names and transition graph in `orchestrator-core.js` are authoritative for this integration. Do not add a parallel `ADMITTED`/`CLAIMED`/`PERSISTED` state machine or rename existing states. Map the Artifact lifecycle to the existing states as follows:

1. **RECEIVED / VALIDATING / READY** — Orchestration validates the Task contract, identity context, tenant/project scope and acceptance criteria.
2. **SCHEDULED / RUNNING** — Existing Scheduler/Executor lease and fencing rules govern execution. Executor output remains a candidate, not a completion claim.
3. **VERIFYING** — Artifact Store persists an immutable version; a trusted verifier reads that exact version back and recomputes its digest. Evidence identifies the exact Artifact version and digest.
4. **REVIEW_PENDING** — Independent review consumes the persisted Artifact, verification evidence and existing acceptance criteria. The reviewer remains independent of the Executor and bound to the exact Task commit SHA as required by the existing completion gate.
5. **COMPLETED** — The existing Ledger transition may complete only when current independent approval requirements pass and the Artifact/evidence references required by the Task's acceptance contract are durable and resolvable.
6. **BLOCKED / FAILED / DISPUTED / QUARANTINED / RETRY_WAIT / CANCELLED** — Preserve existing transition semantics. Missing or contradictory Artifact evidence must not be silently converted into a successful outcome.

**Observed implementation gap:** the current `orchestrator-core.js` completion validator enforces passing acceptance criteria and independent approval bound to the exact Task commit SHA, but the inspected Task/Ledger source has no Artifact reference or Artifact persistence check. This proposal recommends adding Artifact verification as a required acceptance-evidence dimension for Tasks that produce durable artifacts. The exact evidence shape and compatibility strategy remain unresolved and require approval before changing the Task contract or `orchestrator-core.js`.

The Ledger implementation is source-level evidence only. The inspected Worker entry path and live Cloudflare inventory do not establish that the Ledger is currently activated as a deployed runtime authority.
## 5. Proposed logical envelope (not a database schema)

The following names describe concepts only. They are not approved field names, API properties, SQL columns, or migration instructions. They must be mapped onto the existing Task contract, Artifact & Release context, and Audit context without duplicating their authority.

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

## 6. Required cross-context invariants

1. **Tenant binding:** Every Task, Artifact, Evidence record, and Ledger event must resolve to the same server-derived authorized tenant/project scope. Follow the existing Identity & Membership and Policy & Governance model; a mismatch fails closed.
2. **Immutable Artifact version:** Once a version is persisted, its bytes and manifest identity cannot be overwritten in place. A changed output creates a new version.
3. **Independent digest:** The trusted persistence/verifier boundary computes the digest from bytes it reads. A producer-provided digest is only a claim to compare.
4. **No false completion:** Preserve the existing independent-review and exact-commit completion gate. For artifact-producing Tasks, the Task cannot enter COMPLETED while its required Artifact is absent, unreadable, digest-mismatched, unverified, or not durably referenced by the required evidence.
5. **Idempotent retry:** Repeating the same logical write with the same idempotency identity and same canonical request returns the original result. Reusing the identity with different content returns a conflict and creates no second write.
6. **No exactly-once assumption:** Cross-service delivery is treated as retryable/at-least-once. Durable idempotency and reconciliation provide effectively-once logical outcomes; no distributed exactly-once claim is made.
7. **Causal traceability:** Every completed artifact-producing Task has a resolvable chain from the canonical Orchestrator Ledger Task through immutable Artifact version, verification evidence, and append-only Audit/Ledger event references.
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

- The implementation follows the existing approved bounded-context ownership: Orchestrator Ledger for Task state, Artifact Store for immutable outputs, Brain Store for knowledge, and Audit Store for append-only evidence.
- API and data-contract changes have explicit compatibility and migration plans.
- Identity/tenant positive and negative tests pass against the actual configured identity boundary.
- Persistence read-back and digest verification pass against the selected real staging provider.
- All required idempotency, concurrency, crash/retry, and reconciliation tests pass.
- No artifact-producing Task reaches COMPLETED without the existing independent-review gate and a fully resolvable Orchestrator Ledger Task → Artifact Store version → verification evidence → Audit/Ledger reference chain.
- CI, secret scanning, dependency audit, and targeted integration tests pass on the exact candidate SHA.
- Staging smoke evidence is recorded separately from unit/CI evidence.
- Production remains untouched until a separate release decision is supported by evidence.

---
**Decision:** This proposal defines a reviewable target boundary only. It does not change frozen API/data contracts, database schemas, authentication, Cloudflare settings, deployed Workers, or Production.


## 13. Evidence refresh — 2026-12-24 (read-only runtime and source inspection)

This refresh supersedes the Cloudflare/provider observations in Sections 2 and 11 where they conflict. It does not approve a provider, API contract, database schema, deployment, or Production change.

### 13.1 Exact source-level boundary

The following default-branch files were fetched directly on 2026-12-24:

| Repository path | Blob SHA | Observation |
|---|---|---|
| `Chat-gpt/cloud-engineering-connector/orchestrator-ledger.js` | `35662c3f39440e5bf3bcde0e7066100b5babc25d` | Implements Task, tenant/project scope, leases, and Outbox; no Artifact persistence/reference boundary was found in the inspected file. |
| `Chat-gpt/cloud-engineering-connector/orchestrator-core.js` | `6fff43bf231273e4cf03d2ad87baf5437ddc9c77` | `COMPLETED` requires non-empty passing acceptance criteria and an independent reviewer bound to the exact Task commit SHA; no Artifact verification is part of this completion validator. |
| `Chat-gpt/cloud-engineering-connector/worker.js` | `8911b4fc7df279ecbea7689506e0f814b2414dff` | The inspected Worker entry path contains no `createTask`, `claimTask`, or Ledger reconciliation call. Its existing GitHub change path is not evidence of an activated Task runtime. |
| `Chat-gpt/docs/architecture/REFERENCE_ARCHITECTURE_MULTI_TENANT_V1.md` | `e371cb028133760efcc06f5895c4035a15882295` | Retains the distinct bounded contexts: Orchestrator Ledger owns Task state; Artifact Store owns immutable outputs; Audit Store owns append-only evidence. |

The source pins above are the exact revisions inspected, not a claim that the default branch is the deployed runtime. The architecture must not be “fixed” by moving Task state into Brain Store or by treating a Worker binding as proof of a functioning Artifact Store.

### 13.2 Current Cloudflare account observations

A read-only inventory of the single Cloudflare account visible to the connected session on 2026-12-24 returned four Worker scripts:

- `chat-gpt111`
- `chat-gpt111-staging`
- `master-brain-cloud-agent`
- `master-brain-cloud-agent-replay-staging`

The Replay Registry staging Worker settings expose a `REPLAY_REGISTRY` Durable Object namespace binding only. The Worker secrets-list endpoint returned an empty list. No R2 binding or Artifact Store binding was present in that Worker settings response.

The account-level R2 bucket-list endpoint returned HTTP 403 / Cloudflare error `10042`, with the response asking that R2 be enabled through the Cloudflare Dashboard. Therefore, R2 is **not enabled for the inspected account at this verification time**. This does not prove that no Artifact Store exists in any other account, provider, or repository; those remain UNKNOWN.

The four-Worker inventory is bounded to the connected account and the API's returned list. It is not a global inventory of every Cloudflare account or external storage provider.

### 13.3 PR and CI freshness relevant to this proposal

- Master_Brain PR #62 remains OPEN / Draft / Unmerged at head `bbcfe1bf8a1a9a7bea1dfc08f4edcc41e7ab52b2`. Its four exact-head workflows (`51347916754`, `51347916003`, `51347915916`, `51347915957`) completed successfully. These validate the documentation branch's configured gates, not Artifact runtime behavior.
- Hub PR #96 is now OPEN / Draft / Unmerged at head `0928c5005e5422b5b899cc4898c95fdde2655a91`; its exact-head CI run `51447579488` completed successfully. This is a different head from the earlier integration pin `d033342c45cee0178f34970418cfcbf4c1eb0a84`.
- Hub PR #97 remains OPEN / Draft / Unmerged at head `cfa1f41e7a8dc6910904bd3a3da72e2d2aafb248`; its exact-head CI run `51443923831` completed successfully. The separate isolated Hub–Backend integration run `51445771201` tested that Hub #97 head against Backend schema-v7 candidate `80d29754c0e44e5f0a1703d7f280de2b15603015`; it does not exercise the Task–Artifact lifecycle.
- Backend PR #12 remains OPEN / Draft / Unmerged at head `c7f1228c32015e8b0194279d7ea47d7ceb30fdf8`; exact-head CI runs `51443685655` and `51443685707` completed successfully. The schema-v7 candidate remains a separate branch, not merged or deployed.

### 13.4 Root-cause conclusion and implementation stop conditions

The current blocker is not merely “R2 is disabled.” There are three independent missing links:

1. **Runtime activation gap:** the inspected Worker entry path does not admit/claim Tasks through the Orchestrator Ledger.
2. **Artifact authority gap:** the Ledger and Task completion validator do not persist or require an immutable Artifact reference plus trusted read-back/digest evidence.
3. **Provider/identity gap:** no enabled Artifact provider, verified tenant identity issuer, or provider-backed authorization/read-back path has been established by the current evidence.

These gaps are conjunctive. Enabling a storage product alone would not connect the runtime; adding an Artifact field alone would not establish immutable storage; a successful CI run would not establish tenant isolation or live persistence.

Accordingly, implementation remains **UNKNOWN / NOT READY**. Before any code or contract change, the following must be separately resolved and evidenced:

- select an Artifact provider under an explicit cost, durability, size, retention, residency, and recovery decision;
- establish the authoritative Task admission/claim runtime and its authenticated service identity;
- define the Artifact Store API and manifest compatibility plan without duplicating Task authority;
- define the tenant/project authorization issuer and server-derived scope;
- specify independent read-back/digest verification and the audit/ledger reconciliation protocol;
- produce provider-backed staging tests for cross-tenant denial, idempotent retry, conflicting content, lost response, restart, and restore.

No API/data contract, SQL schema, Worker binding, secret, R2 subscription, deployment, merge, or Production resource was changed by this evidence refresh.
