# Task Admission and Lease Fencing — Internal Hostile Review

**Review date:** 2026-12-03  
**Repository:** `mohammadrezayaghoobi123-dev/Master_Brain`  
**Reviewed candidate:** `2c9b95a6ec2ad6af97acbe68315bb9e97603db46`  
**Review type:** Internal source-and-test review; not independent external assurance  
**Outcome:** `NOT ESTABLISHED / NOT AUTHORIZED`

## Scope and method

Inspected the candidate Runtime entry point, authentication middleware, PostgreSQL initialization schema, Runtime integration tests, auth tests, API contract and data contract. The review searched for Task Admission, lease ownership/generation, tenant identity enforcement, executor binding, result receipts, and stale-generation rejection.

This is a bounded repository-source review. It does not establish deployed behavior, external service configuration, or absence of uninspected behavior outside the reviewed repository/revision.

## Observed evidence

| Boundary | Evidence | Finding |
|---|---|---|
| Runtime routes | `infra/src/index.js` | Routes cover health, BrainEntry create/recent/search/stats/delete, and legacy Memory append/recent/search/stats. No Task Admission, lease, executor, or result-receipt route is present. |
| Authentication | `infra/src/auth.js`; `infra/src/index.js` | One environment-configured static Bearer token is validated with constant-time comparison. It authenticates a shared workload credential; it does not derive an end-user principal or tenant. |
| Caller-supplied identity | `infra/src/index.js` BrainEntry source validation | `source.user_id` is an optional string in request data. It is not derived from the authenticated principal and is not an authorization boundary. |
| Persistence | `infra/init.sql` | Tables are `memory`, `memory_idempotency`, `brain_entries`, and `brain_entry_idempotency`. No task, lease, tenant directory, executor ownership, or task result receipt table is defined. |
| Tenant isolation | `infra/init.sql`; Runtime queries in `infra/src/index.js` | The reviewed schema has no tenant key or row-level tenant policy. Queries operate on shared tables without tenant predicates. Multi-tenant isolation is NOT ESTABLISHED. |
| Idempotency | `infra/src/index.js`; `infra/test/runtime.integration.test.js` | Atomic idempotency is implemented for the two existing append APIs when a key is supplied. This is not a task lifecycle, lease fence, or exactly-once external side-effect guarantee. |
| Behavioral tests | `infra/test/runtime.integration.test.js`; `infra/test/auth.test.js` | Tests cover current API contracts, auth, persistence, replay, validation and rate limits. No behavioral tests prove task admission races, lease expiry, generation fencing, stale executor rejection, tenant mismatch, or result-receipt recovery. |

## Hostile acceptance cases still missing

The following must be implemented and observed against the owning runtime before an OpenClaw executor is authorized:

1. Concurrent admission of the same logical task cannot create multiple active admissions or over-reserve capacity.
2. Lease acquisition is atomic and binds immutable task ID, lease ID, generation, owner, and expiry.
3. A receiver rejects result writes from a stale generation even if the old executor is still running after lease expiry.
4. Only the authenticated server-derived principal may act for its tenant; request-body `user_id` or tenant claims cannot elevate authority.
5. Result state and durable receipt commit atomically; ambiguous client disconnects reconcile by receipt instead of blind retry.
6. Cancellation, timeout, lease expiry, retry, and recovery have bounded and race-tested transitions.
7. Cross-tenant reads, writes, task IDs, lease IDs, and replay keys are rejected at the persistence boundary.
8. Duplicate and conflicting idempotency keys have deterministic, tested outcomes.

## Explicit non-authorizations

- No new API endpoint, database table/column, auth mode, identity provider, tenant model, or migration is approved by this review.
- No Ledger, TenantDirectory, signer, or privileged OpenClaw binding is established.
- OpenClaw must not receive Backend, Ledger, signer, or tenant-wide credentials.
- No Staging or Production mutation is authorized.

## Decision

**Task Admission: UNKNOWN / NOT AUTHORIZED.**  
**Receiver-side Lease Generation Fencing: UNKNOWN / NOT AUTHORIZED.**  
**Tenant identity and isolation: NOT ESTABLISHED.**  
**OpenClaw privileged executor binding: NOT AUTHORIZED.**

The next implementation step requires an explicit owner-approved identity/tenant and persistence contract. Until that decision exists, preserve the current frozen API and DB contracts and keep this work at design/evidence level.

## Exact-head source verification addendum

**Re-verified candidate:** `2c9b95a6ec2ad6af97acbe68315bb9e97603db46`  
**Method:** Direct inspection of the exact candidate's source, schema, and tests; no runtime or database mutation.

| Artifact | Blob SHA | Directly observed fact |
|---|---|---|
| `infra/src/auth.js` | `c0ebe53e86a45e0479a37bc375878becb7d1d6d9` | `createAuthMiddleware` accepts one configured `API_TOKEN`, compares the Bearer token, and calls `next()`; it does not construct a principal, tenant context, role, or scoped authorization object. |
| `infra/src/index.js` | `d3cb6c62398e2998b2566454b4be8880dbbe5573` | The BrainEntry create route accepts optional request-body `source.user_id`; create, recent, search, stats, and delete queries contain no tenant predicate or principal-derived scope. The only write receipt is `brain_entry_idempotency`, keyed by the caller-supplied idempotency key. |
| `infra/init.sql` | `8aeb9cc9ff6828e42633b4afbfe73cbe3434be85` | The canonical BrainEntry table has no `tenant_id`, owner/principal foreign key, RLS policy, task table, lease table, or result-receipt table. |
| `infra/migrations/002_brain_entries_contract.sql` | `dc71907fbc5ceb18b025489339eb225f25b37032` | The additive migration reproduces the same shared BrainEntry and idempotency schema; it does not add tenant or execution authority. |
| `infra/test/auth.test.js` | `75dedc45da46a6037b41b3b8861a190ec650f45e` | Auth tests establish missing/wrong Bearer rejection and token redaction. They do not establish user identity, tenant isolation, role checks, or scoped authorization. |
| `infra/test/runtime.integration.test.js` | `73b8d66e9b011e754af327c1a1a967d2804fa3b7` | The BrainEntry integration test establishes same-key concurrent replay and payload-conflict behavior for one shared API token. It does not test tenant boundaries, task admission, lease generation, stale executors, or result receipt recovery. |

### Hostile interpretation

- **Workload authentication is not user authentication.** Constant-time comparison protects the shared secret comparison but does not create per-user identity or tenant authorization.
- **Caller metadata is not authority.** A body field named `source.user_id` is data supplied by the caller; treating it as an authorization principal would be a privilege-escalation defect.
- **Global idempotency is not tenant-safe idempotency.** The current primary key is global to the table and has no tenant namespace. A future multi-tenant contract must define server-derived scope and cross-tenant collision behavior before enabling tenants.
- **Existing append replay proof is narrow.** It proves atomic persistence/replay for the current BrainEntry append contract when a key is supplied; it does not prove Task lifecycle semantics or exactly-once effects outside PostgreSQL.
- **No safe implementation patch is inferred from this review.** Adding tenant IDs, principal derivation, RLS, task/lease tables, or new routes would change persistence and authorization contracts. These remain blocked pending an explicit owner-approved contract; no source, schema, or migration changes were made.

### Updated disposition

| Capability | Disposition |
|---|---|
| Shared service-token authentication | `PROVISIONALLY_SUPPORTED` for workload authentication only |
| End-user principal derivation | `NOT ESTABLISHED` |
| Tenant authorization and isolation | `NOT ESTABLISHED` |
| Tenant-scoped idempotency | `NOT ESTABLISHED` |
| Task Admission and atomic capacity control | `UNKNOWN / NOT AUTHORIZED` |
| Receiver-side lease-generation fencing | `UNKNOWN / NOT AUTHORIZED` |
| Stale executor/result rejection | `UNKNOWN / NOT AUTHORIZED` |
| OpenClaw privileged execution | `NOT AUTHORIZED` |

This addendum strengthens the source-level evidence only. It is not a deployment, penetration test, database isolation test, or external assurance report.
