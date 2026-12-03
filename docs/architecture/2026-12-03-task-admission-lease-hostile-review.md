# Task Admission and Lease Fencing — Internal Hostile Review

**Review date:** 2026-12-03  
**Repository:** `mohammadrezayaghoobi123-dev/Master_Brain`  
**Reviewed candidate:** `d417f3538633315a1a4387368d3c97bd4f2d9024`  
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