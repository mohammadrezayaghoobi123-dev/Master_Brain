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


## 14. ADR-001 — Artifact provider candidate and atomic write protocol (2026-12-24)

**Status:** PROPOSED — preferred candidate identified; provider activation and final approval are NOT authorized.  
**Decision scope:** Staging Artifact blob storage only. This ADR does not select a Task database, alter Task authority, approve production retention, or change any API/data contract.

### 14.1 Decision drivers

The provider must support: private object storage; server-side authenticated access; create-only writes under concurrency; strong read-after-write verification; explicit retention/deletion controls; auditable metadata; bounded/free-tier cost; Worker integration; and a migration path that does not bind the Ledger to provider-specific identifiers.

### 14.2 Candidate comparison from current published evidence

| Candidate | Published limits/capabilities relevant to this project | Assessment |
|---|---|---|
| Cloudflare R2 Standard | 10 GB-month free storage, 1M Class A and 10M Class B operations monthly, no egress fees. Strong consistency. Atomic conditional writes with `If-None-Match: *`. Bucket-lock rules can prevent overwrite/delete for a configured period or indefinitely. | **Preferred candidate for staging**, conditional on enabling R2 in the inspected account, selecting retention, and passing provider-backed tests. |
| Supabase Storage Free | 1 GB file storage and 5 GB egress on Free; Free projects pause after one week of inactivity. | Useful for prototypes, but smaller storage and egress limits plus project pausing make it a weaker default for durable Artifact storage. |
| Other S3-compatible provider | No connected account, pricing, identity, region, retention, or restore evidence was available in this audit. | UNKNOWN; retain as an adapter-compatible alternative, not a selected provider. |

Published references checked on 2026-12-24:
- R2 pricing and free allocation: https://developers.cloudflare.com/r2/pricing/
- R2 consistency model: https://developers.cloudflare.com/r2/reference/consistency/
- R2 conditional writes and ambiguous-write reconciliation: https://developers.cloudflare.com/r2/api/s3/conditional-operations/
- R2 bucket locks: https://developers.cloudflare.com/r2/buckets/bucket-locks/
- Supabase pricing: https://supabase.com/pricing
- Supabase Storage pricing: https://supabase.com/docs/guides/storage/pricing

R2 Standard is currently documented at $0.015/GB-month for existing pay-as-you-go accounts, with a published change to $0.0185/GB-month for new subscriptions on or after 2027-01-01. The free allocation remains 10 GB-month, 1M Class A, 10M Class B, and zero egress. Cost beyond the free allocation is not assumed to be zero. The billing owner must approve any paid usage before activation.

**Proposed decision:** use Cloudflare R2 Standard as the first staging provider behind a provider-neutral ArtifactStore adapter. This is a technical preference, not permission to enable R2, create buckets, attach billing, or configure a Worker. If R2 cannot be enabled within the approved cost and account constraints, keep the adapter contract and re-run this ADR against an explicitly connected alternative; do not silently substitute a provider.

### 14.3 Non-negotiable ownership boundaries

- Orchestrator Ledger remains the sole authority for Task identity, state, lease, tenant/project scope, and Task-to-Artifact references.
- Artifact Store owns immutable bytes and the provider-side object identity/version.
- Artifact manifest records immutable content facts and provider locator/version; it does not own Task state.
- Audit Store owns append-only evidence of intent, write, read-back, digest verification, authorization decision, and reconciliation.
- Tenant and project scope must be derived from authenticated server-side identity. A caller-supplied tenant/project field or object-key prefix is never authorization.
- The bucket remains private. No public object access; no durable public URLs. Any download capability must be authenticated and short-lived, and must re-check Task/Artifact scope.
- Provider-specific ETag is not treated as SHA-256. The application computes SHA-256 over bytes and independently recomputes it after read-back.

### 14.4 Proposed Artifact manifest (logical shape only; not a schema migration)

Required immutable fields:
- `artifact_id`, `tenant_id`, `project_id`, `task_id`, `artifact_version`
- opaque `provider`, `bucket_namespace`, `object_key`, and provider `object_version`/generation where available
- `content_sha256`, `size_bytes`, `media_type`, `created_at`
- `write_id` (stable UUID for one upload intent), `idempotency_key`, and authenticated `producer_identity_ref`
- `retention_policy_id`, `verification_status`, and immutable verification-evidence reference

The manifest is append-only. A changed byte sequence is a new Artifact version and new object identity, never an overwrite of an accepted Artifact. The object key is opaque and generated by the service; it must not embed raw user identifiers or be treated as an access-control mechanism.

### 14.5 Atomic write and reconciliation protocol

Object storage and the Ledger cannot participate in one shared ACID transaction. Use an explicit recoverable saga; never pretend the cross-system operation is atomic.

1. **Reserve intent:** In one Ledger transaction, authorize the Task scope from server-derived identity and reserve a unique `artifact_id`, `write_id`, and idempotency key. Persist an Outbox event before returning an upload instruction.
2. **Upload create-only:** Write to a never-before-used opaque key using conditional create (`If-None-Match: *`) and attach `write_id` as custom metadata. For multipart writes, the condition MUST be present on `CompleteMultipartUpload`, not only on multipart initiation.
3. **Resolve duplicate/retry:** Reuse the same key and `write_id` for retries of the same intent. A conflicting `write_id` is a hard conflict and is quarantined. Never overwrite an existing key.
4. **Read back:** After a successful write, fetch the exact object version, verify byte length, and recompute SHA-256 from returned bytes. Do not trust the upload response, ETag, or client-supplied digest as read-back proof.
5. **Commit evidence:** Persist the verified manifest reference and read-back receipt to the Ledger/Audit path using idempotent events. Only after the Ledger has durably accepted the verification receipt may the Task completion validator consider the Artifact requirement satisfied.
6. **Complete Task:** Preserve the existing acceptance-criteria and independent-review requirements. For Artifact-producing Tasks, `COMPLETED` additionally requires a resolvable Task → immutable Artifact version → read-back SHA-256 receipt → Audit/Ledger reference chain.
7. **Recover:** A reconciler consumes durable Outbox work and resolves pending intents. It must not infer failure from a timeout, connection reset, or a single `404` while a write may still be in flight.

**Critical negative-read rule:** R2's own conditional-operation guidance states that an ambiguous write may still commit after a timeout; a `HeadObject 404` during that period does not prove that the write failed. Retry with the same `If-None-Match: *` and same `write_id`; if the retry returns `412`, inspect metadata. If the matching `write_id` is present, the original intent is confirmed. If metadata conflicts, quarantine. If the object is absent while the original request may still be pending, keep the intent `UNKNOWN/PENDING_RECONCILIATION`; do not release the key, delete evidence, issue a new intent, or mark the Artifact failed. This preserves the proof-by-contradiction rule.

### 14.6 Retention and deletion safety

- Evaluate bucket-lock policy before creating production-like data. A lock may be irreversible or operationally expensive to change; do not enable indefinite retention by default.
- Staging retention must be explicitly short, documented, and non-production. Production retention, legal hold, residency, and deletion policy require a separate decision.
- No deletion/GC is allowed while an upload intent is pending, ambiguous, unverified, referenced by a Task, or required by an Audit record.
- Any eventual deletion must be a separate audited workflow that proves no active Task, replay, legal hold, or recovery dependency references the object.
- R2 durability claims do not replace backup/restore drills or availability planning. The provider's published durability and consistency statements are vendor claims, not project verification.

### 14.7 Required staging tests before calling this integration real

1. Concurrent create-only writes to one key: exactly one winner while the object exists; all losing writes reconcile to the same `write_id` or explicit conflict.
2. Timeout-after-commit and timeout-before-commit: no false negative and no duplicate Artifact.
3. `412` plus matching/mismatching/missing metadata: positive resolution, quarantine, or retained UNKNOWN as appropriate.
4. Read-after-write from the service path: byte-for-byte read-back and SHA-256 equality.
5. Cross-tenant and cross-project read/write attempts: denied even when the caller guesses an object key.
6. Worker restart between Ledger reservation, upload, read-back, and evidence commit: Outbox reconciliation converges without duplicate state.
7. Retention/lock behavior, attempted overwrite/delete, restore drill, and Audit provenance.
8. Task completion is rejected if the Artifact is absent, unverified, wrong-scope, digest-mismatched, or missing its Audit/Ledger receipt.

### 14.8 Go/no-go gates

**GO for a disposable staging proof only when** the account owner enables R2 (or approves a documented alternative), a private bucket and least-privilege service credential are provisioned, the retention policy is explicitly selected, and the authenticated Worker path is wired to the Ledger.

**NO-GO** for production, contract/schema mutation, deployment, or declaring integration complete until all tests in 14.7 pass on an exact commit and the recovery/retention evidence is attached.

**Current decision result:** R2 = PREFERRED CANDIDATE / NOT ENABLED / NOT PROVISIONED. Artifact runtime = NOT IMPLEMENTED / NOT VERIFIED. No resource, secret, billing setting, API/data contract, schema, Worker, Main, or Production change was made by this ADR.


## 15. Runtime activation and identity bridge — exact source audit (2026-12-24)

This section refines Section 13's Worker/identity diagnosis. The earlier statement that the inspected Worker path did not call Task create/claim or Ledger reconciliation remains true; however, the broader system has more scaffolding than that statement alone captured.

### 15.1 Entrypoint and Durable Object wiring

Exact source pins fetched from `mohammadrezayaghoobi123-dev/Chat-gpt` default branch:

| File | Blob SHA | Verified fact |
|---|---|---|
| `cloud-engineering-connector/wrangler.toml` | `29017471a2589d8dfae43318df1dc39418c57d9a` | `main = "index.js"`; both default and Staging config declare `ORCHESTRATOR_LEDGER` and `TENANT_DIRECTORY` Durable Object bindings and SQLite exports. |
| `cloud-engineering-connector/index.js` | `4685b218fad92f8fe5b913c7e710a1067458d3b5` | Exports `OrchestratorLedger` and `TenantDirectory` classes, then exports the default Worker imported from `worker.js`. |
| `cloud-engineering-connector/worker.js` | `8911b4fc7df279ecbea7689506e0f814b2414dff` | The default MCP Worker handles read-only project tools and `create_change_pr`; it does not reference `env.ORCHESTRATOR_LEDGER`, `createTask`, `claimTask`, or Task reconciliation. |
| `cloud-engineering-connector/orchestrator-ledger.js` | `35662c3f39440e5bf3bcde0e7066100b5babc25d` | The Durable Object implements `createTask`, `claimTask`, `transitionTask`, and Outbox operations. Each write path validates scoped, signed worker assertions. |
| `cloud-engineering-connector/orchestrator-admission.js` | `7fb085205b1d6ed39208e855b94e800ab7d74670` | Defines canonical Task normalization/digest and Ed25519 Task Admission grant creation/verification, bound to tenant, project, task digest, membership version, policy decision, and policy scope epoch. |
| `cloud-engineering-connector/orchestrator-worker-identity.js` | `fc3adc086a0ae596a1df0c2c651ffe6a604b6743` | Defines short-lived HMAC worker assertion verification and minting helpers for agent and scheduled principals. |
| `cloud-engineering-connector/identity/tenant-context.js` | `e37f6db402505f028f367f15294b72d4ccc876f9` | Authenticates a principal through a trusted server-side authenticator, resolves active Tenant membership from the authoritative membership store, and validates project policy decisions. |
| `cloud-engineering-connector/identity/tenant-directory.js` | `2551e635a9189702dd5dfadabef62e783ee15571` | Implements TenantDirectory membership/policy state and append-only directory audit events. |

### 15.2 Corrected identity finding

The project does **not** lack all identity machinery. It has a real TenantDirectory and a verified tenant-context/policy module. The present MCP Worker, however, authenticates the incoming bearer as the single shared service principal `service:shared-mcp-bearer`. Its existing `create_change_pr` path resolves active membership and authorizes the specific action `project.create_pr`. This is not equivalent to a distinct authenticated agent identity or authorization for Task operations.

The Ledger's independent write boundary is stronger and different:
- `createTask` requires a signed assertion for subject `orchestrator-scheduler`, role `system`, operation `createTask`.
- `claimTask` requires a signed assertion for the named worker, role `agent`, operation `claimTask`, and exact tenant/project/task scope.
- `transitionTask` requires a signed assertion for the same worker, role `agent`, operation `transitionTask`, plus a valid lease generation and matching assignment.
- The Ledger consumes assertion JTIs to prevent replay and enforces a short assertion lifetime.

The helper modules contain the cryptographic grant/assertion logic, but the inspected default Worker does not import or call `createTaskAdmissionGrant`, `verifyTaskAdmissionGrant`, `createAgentWorkerAssertion`, or `createScheduledWorkerAssertion`; the Ledger imports the worker-assertion verifier, not the Task Admission grant verifier. No end-to-end route was found connecting the MCP principal + TenantDirectory decision to these scoped Ledger assertions. A declared Durable Object binding/export is not proof that the Worker invokes it.

### 15.3 Revised root-cause statement

The runtime gap is now stated precisely:

1. **Binding/export exists in source configuration:** `ORCHESTRATOR_LEDGER` and `TENANT_DIRECTORY` are declared in Wrangler config and the Durable Object classes are exported.
2. **Ledger business operations exist:** Task creation, claim, transition, lease, and Outbox logic are implemented behind signed assertions.
3. **Admission and assertion primitives exist:** Task Admission grants and worker assertions have standalone cryptographic implementations.
4. **Missing integration seam:** the deployed Worker entry path has not been shown to invoke the Ledger, verify/use a Task Admission grant, derive a Task-specific authorization decision, mint the exact scoped worker assertion, or reconcile the Task/Artifact Outbox. The current MCP shared-bearer identity is not itself a Ledger agent capability.

Therefore the correct status is **COMPONENTS PRESENT / END-TO-END TASK RUNTIME WIRING NOT PROVEN** — not “Ledger absent” and not “identity system absent.”

### 15.4 Next implementation boundary (design only)

Before coding a runtime adapter, define a dedicated server-side command path with these invariants:

- authenticate the caller using the configured trusted authenticator; do not infer a human/agent identity from the shared MCP bearer;
- resolve active membership and authorize the exact Task action (`task.create`, `task.claim`, `task.transition`, `artifact.write`, `artifact.read`) against TenantDirectory, binding policy decision, membership version, resource digest, and policy scope epoch;
- for admission, create and verify the existing Ed25519 Task Admission grant only through the trusted TenantDirectory authority; the Ledger must verify the grant before create, not merely receive untrusted claims;
- mint short-lived worker assertions only after the relevant authorization/lease decision; bind subject, operation, tenant, project, and task; keep signing keys inside the trusted Worker secret boundary;
- call the Durable Object through the declared `ORCHESTRATOR_LEDGER` binding and pass no client-supplied actor role, assertion, lease generation, or tenant scope as trusted facts;
- use the existing Outbox for durable asynchronous work and a separate idempotent reconciler for recovery;
- never let the Artifact provider write path change Task state directly.

No Worker route, identity claim, grant, key, secret, Durable Object schema, API/data contract, deployed binding, or production resource was changed by this audit.


## 15.5 Candidate Runtime policy revalidation — PR #781 source update (2026-12-24)

The private Orchestrator Runtime candidate now includes a point-of-admission Tenant Directory recheck. This narrows the earlier Directory-to-Ledger integration gap, but does not establish a deployed or end-to-end Task runtime.

**Exact candidate source pins** in mohammadrezayaghoobi123-dev/Chat-gpt:

| File | Blob SHA | Candidate behavior |
|---|---|---|
| cloud-engineering-connector/orchestrator-runtime/worker.js | 3f96ae0ddaeb56ea8f8923b0030aa77060004024 | Verifies the signed Task Admission grant, then calls the tenant-scoped TenantDirectory.authorizeProjectAction for fixed action task.create using the canonical Task digest and grant membership version. It requires the live decision to match principal, tenant, project, action, resource digest, membership ID/version, policy scope epoch, policy rule version, and policy decision ID before minting the Orchestrator Ledger assertion. |
| cloud-engineering-connector/orchestrator-runtime/wrangler.toml | d43c961f2fd1da35d519f47fac15f7fb1bf93ba2 | Adds a private Runtime cross-script TENANT_DIRECTORY Durable Object binding to the existing Staging script chat-gpt111-staging; this is source configuration only, not a deployed binding. |
| cloud-engineering-connector/cloudflare-test/orchestrator-runtime-worker.test.js | 163612fb27c764376f51e3e5e1aec9768b3eb09a | Covers current-policy denial before Ledger mutation and the valid Task Admission path. |

**Verification at candidate HEAD** 3595c820a6969ccc5f30251548821309724883b7:
- Cloud Engineering Connector CI: run 51461919091 — success.
- Gitleaks Allowlist Integrity: run 51461919241 — success.
- Full History Secret Scan: run 51461919521 — success; 11,530 reachable commits, all 263 Merge revisions covered, 11,150 Gitleaks-scanned commits, zero unclassified binary-only commits, zero findings.
- SonarCloud Quality Gate — success after consolidating the duplicated Task Admission test fixture.
- Staging post-deploy smoke — skipped; no deployment was performed.

**Important trust and consistency limits:**

1. task.create is a new fixed policy action at this Runtime boundary. TenantDirectory remains default-deny; the action must be provisioned through its authorized policy process before a real Task create can succeed. The CI fixture uses a deterministic test Directory response; it is not evidence that a live TenantDirectory policy has been provisioned.
2. Directory revalidation occurs immediately before the Ledger call, but TenantDirectory and OrchestratorLedger are separate Durable Objects. There is no cross-DO atomic transaction. A policy or membership mutation after the Directory decision but before the Ledger commit remains a narrow, uneliminated race. Do not describe this as strict immediate revocation.
3. The Task Admission grant JTI is still not separately consumed atomically with first Task insertion, and the admission decision receipt is not yet persisted as Ledger evidence. The existing Task idempotency barrier prevents duplicate Task creation but is not equivalent to one-time grant consumption.
4. The default MCP Worker still has no verified call path into this private Runtime. No Scheduler-to-Runtime-to-Ledger end-to-end invocation has been demonstrated. Agent identity provider and Owner proof provider remain unavailable and fail closed.
5. The Runtime binding is candidate source configuration only. No Worker deployment, secret provisioning, key rotation, Durable Object migration, Main change, Production change, or live invocation was performed.

**Revised status:** SIGNED_TASK_ADMISSION_VERIFICATION_PRESENT / CURRENT_DIRECTORY_POLICY_RECHECK_PRESENT_IN_PRIVATE_RUNTIME_CANDIDATE / CROSS_DO_ATOMICITY_NOT_PROVIDED / ADMISSION_JTI_ATOMIC_CONSUMPTION_NOT_IMPLEMENTED / PUBLIC_WORKER_TO_RUNTIME_PATH_NOT_PROVEN / STAGING_NOT_DEPLOYED.

This section supersedes only the earlier statement in Section 15.4 that a Runtime-side current-policy recheck had not yet been implemented. It does not supersede the end-to-end wiring, replay-consumption, deployment, or artifact lifecycle gaps.
