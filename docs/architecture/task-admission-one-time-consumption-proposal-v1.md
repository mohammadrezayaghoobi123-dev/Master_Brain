# Task Admission One-Time Consumption and Evidence — Engineering Proposal v1

**Status:** APPROVED FOR ISOLATED IMPLEMENTATION — SOURCE CANDIDATE IN CHAT-GPT PR #782 — NOT DEPLOYED  
**Date:** 2026-12-24  
**Target boundary:** Private Orchestrator Runtime → OrchestratorLedger  
**Related implementation candidates:** Chat-gpt PR #781 (private Runtime prerequisite) and PR #782 (this implementation)  
**Reviewed source head:** `3595c820a6969ccc5f30251548821309724883b7`

## 1. Decision summary

The current source verifies a signed Task Admission grant and rechecks the current TenantDirectory decision before calling the Ledger. However, the grant's `jti` is not carried into the Ledger's signed Orchestrator capability and is not consumed in the Ledger transaction. The Ledger consumes the Orchestrator capability JTI, which is currently derived from the caller assertion JTI; that is a different replay domain.

The Task Admission grant is cryptographically bound to the principal, tenant, project, Task ID, canonical Task digest, idempotency-key digest, input hash, membership version, policy scope epoch, policy rule version, policy decision ID, admission ID, and expiry. Consequently, the current gap does **not** establish that the same grant can authorize a different Task. The existing Task idempotency checks also prevent a second Task from being created under the same scoped idempotency key. The proven gap is narrower but material: the same Admission grant can be presented repeatedly with fresh caller assertions, and the Ledger has no durable, transactionally linked record proving which Admission grant and policy decision authorized the Task.

**Proposed invariant:** for a successful Task creation, exactly one immutable Admission receipt, one-time Admission JTI consumption, the Task row, and its initial Ledger audit evidence must commit or roll back together inside the same OrchestratorLedger transaction.

This proposal does not claim atomicity with TenantDirectory. Its current-policy recheck remains a separate Durable Object call and therefore retains a narrow revocation race between the recheck and Ledger commit.

## 2. Source evidence and current behavior

All observations below are pinned to PR #781 head `3595c820a6969ccc5f30251548821309724883b7`; they are source-level findings, not deployed-runtime evidence.

| Source | Blob SHA | Relevant behavior |
|---|---|---|
| `cloud-engineering-connector/orchestrator-runtime/worker.js` | `d43c961f2fd1da35d519f47fac15f7fb1bf93ba2` | `validateTaskAdmission` verifies the grant and rechecks TenantDirectory. `ledgerInputFor(createTask)` removes `admissionGrant` and `principalId`. `buildCapability` currently binds Task scope but not Admission JTI/evidence. |
| `cloud-engineering-connector/orchestrator-admission.js` | `24d04d590a551fb23ceff966be25327ea5b2a0da` | Signed grant claims include `jti`, `admissionId`, Task/idempotency digests and membership/policy versions. |
| `cloud-engineering-connector/orchestrator-ledger.js` | `d32d478b34e76c207298c56adcf712d702db2cc9` | `createTask` consumes the Orchestrator worker assertion inside `transactionSync`, checks idempotency, then inserts the Task. No Admission-grant receipt/JTI is persisted in that transaction. |

### 2.1 Existing protections that must be preserved

- The grant signature, issuer, audience, claim shape, lifetime and canonical Task binding are verified by the Runtime.
- Current TenantDirectory authorization is rechecked for the fixed `task.create` action, including principal, tenant, project, resource digest, membership ID/version, policy scope epoch, rule version and decision ID.
- Missing TenantDirectory binding or operational failure fails closed.
- The Ledger consumes the Runtime's Orchestrator assertion JTI transactionally.
- Task creation is scoped by tenant/project idempotency and rejects a different Task ID or input hash under the same scoped idempotency key.
- Runtime caller assertions and Runtime-to-Ledger capabilities remain separate trust boundaries.

### 2.2 Exact missing link

The Runtime's `ledgerInputFor` deliberately strips the raw Admission token and principal from the Ledger input. That is appropriate for keeping raw bearer material out of persistence, but the verified claims are not replaced with a signed, bounded Admission evidence object. The Ledger therefore sees only its Orchestrator capability and ordinary Task/idempotency input. It cannot atomically consume the original Admission JTI or persist the original policy decision as Task-creation evidence.

## 3. Threat and failure model

The design must address:

1. **Grant replay:** the same signed Admission JTI is presented again with a fresh caller assertion JTI.
2. **Concurrent replay:** two Runtime requests carrying the same Admission grant reach the Ledger concurrently.
3. **Cross-binding substitution:** a JTI is replayed with a different tenant, project, Task ID, Task digest, idempotency digest, input hash or principal.
4. **Partial commit:** receipt insertion succeeds but Task insertion/audit fails, or Task insertion succeeds but receipt/audit fails.
5. **Retry after lost response:** the first transaction commits but the Runtime caller times out before receiving the result.
6. **Clock and expiry edge cases:** a grant expires between Runtime verification and Ledger transaction entry.
7. **Key rotation:** a grant signed by a still-valid previous key is retried during the accepted verification window.
8. **Legacy rows:** Tasks created before this change have no Admission receipt and must not be retroactively represented as verified.
9. **Policy race:** membership/policy changes after TenantDirectory recheck but before Ledger commit.
10. **Storage corruption or inconsistent state:** a receipt exists without its Task, or a Task claims a receipt that is missing or mismatched.

Out of scope for this proposal: proving the public MCP Worker → Runtime path, provisioning signing keys, deploying Workers, enabling R2, or making TenantDirectory and Ledger one atomic transaction.

## 4. Proposed internal capability contract v4 extension

The Runtime must mint a narrowly typed `admissionEvidence` object only after both cryptographic grant verification and successful current TenantDirectory recheck. The v4 signed capability for `createTask` must bind the entire object; the caller must never be allowed to submit or override it.

Required fields (exact names and serialization remain subject to contract review):

- Grant identity: `issuer`, `keyId`, `jti`, `admissionId`, `grantSha256`.
- Subject and scope: `principalId`, `tenantId`, `projectId`, `taskId`.
- Task binding: `taskDigest`, `idempotencyKeyDigest`, `inputHash`.
- Authorization snapshot: `membershipId`, `membershipVersion`, `policyScopeEpoch`, `policyRuleVersion`, `policyRuleResourceDigest`, `policyDecisionId`.
- Current recheck evidence: `recheckedAt`, `recheckDecisionId`, and the exact rechecked principal/scope/version fields needed to compare against the signed grant.

Rules:

1. No raw Admission token, private key, bearer secret or unbounded request object enters the Ledger.
2. The Runtime must recompute `grantSha256` from the exact verified token bytes.
3. The Runtime must derive every field from verified claims or the actual TenantDirectory response; never from caller-supplied duplicate fields.
4. The v4 capability signature must cover the canonical representation of the full Admission evidence object.
5. The Ledger must reject missing, extra, malformed, expired or internally inconsistent evidence for `createTask`.
6. The Ledger must compare every Admission scope/digest field against the Task and idempotency values it is about to persist.
7. Non-`createTask` capability shapes and operations must not gain Admission fields implicitly.

The capability version bump and any compatibility window require explicit contract approval. Do not silently accept v3 and v4 with ambiguous semantics for `createTask`.

## 5. Proposed Ledger transaction and durable receipt

Within the existing `transactionSync` boundary for `createTask`, the Ledger should:

1. Verify the Orchestrator capability and its operation/scope.
2. Validate the v4 Admission evidence and compare all bindings against the normalized Task, idempotency key and input hash.
3. Advance the Ledger clock and enforce grant expiry at transaction time using the verified `issuedAt`/`expiresAt` bounds.
4. Look up the Admission receipt by the issuer-scoped unique key `(issuer, jti)`.
5. If the receipt exists, allow only an exact retry: same grant digest, admission ID, principal, scope, Task digest, idempotency digest and input hash, and a matching Task row. Return the original idempotent result without creating a second Task or second receipt. Any mismatch fails closed.
6. If no receipt exists, evaluate the existing Task/idempotency conflict rules before consuming the grant.
7. In the same transaction, insert the immutable Admission receipt, insert the Task, update claim-candidate state, and append the initial Admission audit evidence. Any failure must roll back all of these writes.
8. Return success only after the transaction commits.

### 5.1 Receipt record — logical model

A proposed append-only logical record:

- `receipt_id` — stable unique receipt identifier.
- `issuer`, `key_id`, `admission_jti` — issuer-scoped one-time grant identity.
- `grant_sha256`, `admission_id`.
- `principal_id`, `tenant_id`, `project_id`, `task_id`.
- `task_digest`, `idempotency_key_digest`, `input_hash`.
- `membership_id`, `membership_version`, `policy_scope_epoch`, `policy_rule_version`, `policy_rule_resource_digest`, `policy_decision_id`.
- `rechecked_at`, `recheck_decision_id`.
- `issued_at`, `expires_at`, `consumed_at`.
- `outcome` — initially only `CREATED`; exact retry reads the original receipt rather than writing another outcome row.
- `evidence_sha256` — SHA-256 of the full canonical evidence JSON, including the first accepted `recheckedAt` timestamp.
- `replay_fingerprint_sha256` — SHA-256 of the immutable grant/authorization fields excluding only `recheckedAt`, because every retry performs a fresh current-policy recheck.

The physical table name, indexes, constraints, schema version and append-only trigger names must be selected only after the full migration chain and existing audit conventions are reviewed. Do not assume this logical model is an approved SQL schema.

### 5.2 Replay semantics

| Condition | Required result |
|---|---|
| First valid JTI, no conflicting Task | Receipt + Task + audit commit once; return created. |
| Same JTI, same grant digest and immutable authorization bindings, Task and receipt both match; a fresh `recheckedAt` is expected and does not change the replay fingerprint | Return idempotent replay of the original result; no duplicate writes. |
| Same JTI but different digest, principal, scope, Task or idempotency binding | Reject; no Task mutation. |
| Same JTI receipt exists but Task is absent or mismatched | Integrity failure; fail closed and raise a reconciliation/security signal. |
| No receipt but a conflicting Task/idempotency row exists | Reject conflict; do not consume the Admission JTI. |
| Same Task request but a different Admission JTI | Do not silently call it a replay. Require an explicit, separately specified reauthorization policy; default is fail closed. |
| Expired or invalid grant | Reject before any receipt or Task write. |

The same-grant retry must work even when the retry has a fresh Runtime caller assertion JTI. The Runtime assertion JTI protects the Runtime-to-Ledger call; the Admission JTI protects the authorization grant. These identifiers must never be conflated.

## 6. Atomicity and recovery requirements

- Receipt, Task, initial audit event and any Task-creation outbox event (if the existing implementation owns one) must share one Ledger transaction.
- No network call, TenantDirectory RPC, cryptographic network dependency or asynchronous operation may occur inside the synchronous SQL transaction.
- All signature verification and Directory recheck happen before entering the Ledger transaction; the verified evidence is carried by the signed capability.
- A thrown SQL error at each write boundary must roll back every write in the transaction.
- After a lost response, retry with the same Admission grant must return the original result only if the receipt and Task match exactly.
- The Ledger must not infer that a transaction failed merely because the Runtime caller timed out.
- Reconciliation must classify impossible receipt/Task pairs as integrity incidents, not silently repair or delete them.
- No receipt pruning/TTL is proposed. Retention and legal/audit requirements must be decided before any cleanup mechanism.

## 7. Adversarial acceptance matrix

The implementation must add deterministic tests proving all of the following:

1. First valid grant creates exactly one Task, one receipt and one Admission audit event.
2. Two concurrent requests with the same JTI produce one create and one exact replay, never two Tasks or receipts.
3. Same JTI with altered Task digest is rejected.
4. Same JTI with altered tenant or project is rejected.
5. Same JTI with altered principal is rejected.
6. Same JTI with altered idempotency digest or input hash is rejected.
7. Same JTI with altered grant digest or admission ID is rejected.
8. Same JTI with a fresh caller assertion JTI is still recognized as an Admission replay.
9. A new Admission JTI for an already-created Task does not silently bypass the explicit replay policy.
10. An idempotency conflict does not consume the Admission JTI.
11. Expiry at transaction time rejects without partial writes.
12. Injected failure after receipt insert rolls back receipt, Task and audit.
13. Injected failure after Task insert rolls back Task, receipt and audit.
14. Injected failure during audit append rolls back all earlier writes.
15. A committed transaction followed by a simulated lost response returns the same result on exact retry.
16. Receipt exists / Task missing and Task exists / receipt missing are both detected and fail closed.
17. Legacy Tasks without receipts remain explicitly `LEGACY_UNVERIFIED` / `UNKNOWN`, not retroactively marked admitted.
18. Issuer/key rotation does not allow cross-issuer JTI collision or downgrade.
19. Tenant/project isolation prevents receipt lookup or replay across tenants.
20. Audit chain verification recomputes the receipt evidence digest and rejects tampering.

Concurrency tests must exercise the real Durable Object SQLite transaction boundary, not only mocked method calls. Failure-injection tests must prove rollback by querying persisted rows after the exception.

## 8. Required source and integration follow-up

Before implementation:

- Re-read the complete capability signer/verifier contract and every call site.
- Inventory all existing schema migrations and table/trigger naming conventions.
- Confirm the exact Task creation transaction, audit append helper and any Task-created Outbox semantics.
- Confirm how the Runtime obtains the TenantDirectory decision and whether it returns a stable, auditable recheck result.
- Decide whether the receipt is the authoritative admission evidence or whether it must also be referenced from the Task row and audit hash chain.
- Define legacy Task classification and migration behavior without fabricating historical authorization evidence.
- Add a negative proof that non-Task operations cannot inject or consume Admission evidence.
- Re-run exact-head CI, migration backup/restore checks, concurrency tests, rollback tests, security scans and source-to-contract consistency checks.

## 9. Explicitly unresolved boundaries

- **Cross-DO revocation race:** TenantDirectory recheck and Ledger commit are not atomic. This proposal narrows and records the decision window but does not eliminate the race.
- **Public ingress wiring:** no end-to-end public MCP Worker → private Runtime → Ledger path is proven by this source review.
- **Trusted grant issuer:** the production issuer/provisioning path remains unproven.
- **Live deployment and keys:** this source review is not evidence of deployed Runtime bindings or provisioned keys.
- **Artifact lifecycle:** Task-to-Artifact durable persistence/read-back remains a separate unresolved boundary.

## 10. Authorization and change boundary

The user explicitly approved implementation of the Capability v4 createTask evidence extension and atomic Ledger receipt/Task/audit transaction, limited to an isolated branch and Draft PR. That approval does **not** authorize:

- PR merge or release;
- deployment or live Worker/Runtime/Durable Object changes;
- production keys/secrets provisioning or rotation;
- R2 activation, bucket creation, billing or production data changes;
- Main/Production modifications outside the isolated candidate branch.

The implementation candidate is Chat-gpt PR #782, stacked on PR #781. The branch is source-only and remains Draft/Open/Unmerged. Live enforcement is **UNKNOWN / NOT DEPLOYED**.

## 11. Implementation evidence — Chat-gpt PR #782

**Implementation branch:** `feat/admission-jti-atomic-ledger-v4-20261224`  
**Exact candidate head:** `58512fda17c91e0b8d9bd7cb6c1841d7fdacfa96`  
**PR:** https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/782  
**Base:** PR #781 head `3595c820a6969ccc5f30251548821309724883b7`  
**State:** OPEN / DRAFT / UNMERGED / NOT DEPLOYED

### 11.1 Implemented source behavior

- Existing Orchestrator capability format v4 was already current. Its strict claim shape is extended only for `createTask` with a bounded `admissionEvidence` object; non-Task v4 operations retain their prior claim shape.
- Runtime derives the evidence only from the verified signed Admission grant and the current TenantDirectory decision. It hashes the exact grant bytes and does not forward the raw token or caller principal to Ledger.
- The current policy recheck now includes the selected rule's `policyRuleResourceDigest`. TenantDirectory returns the selected resource digest, and the provider-neutral context preserves it when supplied.
- Ledger independently recomputes the Task and idempotency digests, validates the evidence against the Task/scope/input, and enforces grant expiry at transaction time for first consumption.
- Schema v15 adds `orchestrator_task_admission_receipts`, unique on `(issuer, admission_jti)` and `task_id`, linked by foreign keys to the Task and initial audit event.
- Receipt UPDATE/DELETE is blocked by SQL triggers. Startup validates the v15 table columns, scope index, and immutable trigger definitions.
- Task row, receipt, audit-chain event, and Orchestrator caller-assertion JTI consumption commit or roll back together inside one Ledger `transactionSync`.
- Exact retries with the same grant and a fresh current-policy recheck return the original Task. The first accepted `recheckedAt` remains in the immutable receipt and audit event; a separate replay fingerprint excludes only this volatile timestamp. The full evidence digest still covers the full canonical evidence JSON.
- Different JTI against an existing Task, same JTI with altered grant/evidence, cross-tenant reuse, and legacy Task without a receipt fail closed.
- Audit-head contention is retried outside the synchronous transaction; SQL failure-injection tests prove rollback after audit append and after receipt insertion.

### 11.2 Verification at the exact candidate head

- Cloud Engineering Connector CI run `51470969937`: **PASS** — 32 test files, 247 tests; npm audit found zero vulnerabilities; JavaScript syntax and Wrangler dry-run checks passed.
- Gitleaks Allowlist Integrity run `51470969928`: **PASS**.
- Full History Secret Scan run `51470969922`: **PASS** — 11,572 reachable commits; 263 merge commits; 11,309 non-merge commits; 83 empty non-merge commits; 11,192 Gitleaks-eligible commits scanned; zero binary-only unclassified commits.
- Two historical generic-api-key detections were classified as non-credential false positives and bound by exact commit/path/line allowlists only; no global rule or broad regex was weakened.
- Allowlist necessity proof remains **UNKNOWN / NOT RUN** because the independent full-coordinate oracle and reviewed 16-scan legacy allowlist matrix are not implemented. No necessity PASS is claimed.
- Staging post-deploy smoke: **SKIPPED**. No deployment or live Runtime invocation is evidenced.

### 11.3 Remaining system boundaries

- TenantDirectory recheck and Ledger commit remain separate Durable Object operations; the narrow cross-DO revocation race remains.
- Public MCP Worker → private Runtime → Ledger and Scheduler → Runtime → Ledger invocation paths remain unproven.
- Trusted Admission issuer provisioning, production key custody, and deployed Runtime bindings remain unknown.
- Agent execution identity and independent Owner proof remain separate unresolved boundaries.
- Task-to-Artifact durable persistence/read-back remains unresolved; R2 was not enabled or provisioned.
- The implementation is source-candidate evidence, not proof of deployed enforcement.

**Current classification:** `SIGNED_ADMISSION_EVIDENCE_IN_V4_CREATE_TASK_ONLY / LEDGER_SCHEMA_V15 / ISSUER_SCOPED_JTI_CONSUMPTION_ATOMIC_WITH_TASK_AND_AUDIT / 247_TESTS_PASS / FULL_HISTORY_SCAN_PASS / ALLOWLIST_NECESSITY_UNKNOWN / DRAFT_PR782 / NOT_DEPLOYED / CROSS_DO_REVOCATION_RACE_REMAINS / PUBLIC_INGRESS_WIRING_UNKNOWN`.
