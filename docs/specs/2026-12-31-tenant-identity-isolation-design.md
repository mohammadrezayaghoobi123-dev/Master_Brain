# Tenant Identity and Data Isolation Design

**Status:** Proposed design for review; implementation remains gated on review of this document.
**Repository:** `mohammadrezayaghoobi123-dev/Master_Brain`
**Design base:** Draft PR #78 head `9f161ef1344c2b8ac32922844881cef60f98d664`
**Parent branch:** `fix/pr73-tombstones-on-pr72-20261231`
**Target:** Real organization/project isolation across the Master Brain platform.

## 1. Observed baseline

The inspected source at the design base has these properties:

- `infra/src/auth.js` authenticates one static `API_TOKEN`.
- `GET /api/brain/identity` returns `BRAIN_API_ORG_ID` and `BRAIN_API_PROJECT_ID` from deployment environment; it does not verify a signed tenant assertion.
- The canonical tables `brain_entries`, `brain_entry_idempotency`, and `brain_operation_registry` have global keys and no organization/project columns.
- The legacy tables `memory` and `memory_idempotency` are also unscoped.
- BrainEntry and legacy Memory routes issue queries against those tables; some use `pool.query` outside an explicit transaction.
- Runtime CI currently uses the same PostgreSQL role for schema setup and application access. That role must not remain the application role after RLS is introduced.
- The Brain API contract and data contract are version 1.3.0 in this candidate.

These facts mean that the current Backend is single-tenant per deployment. Existing passing cross-repository conformance tests do not prove shared-process multi-tenant isolation.

## 2. Architecture decision

Implement multi-tenancy in two gated stages, in this order:

1. **Tenant-scoped persistence first.** Add organization/project scope to every user-data table and enforce it through transaction-local database context and PostgreSQL Row-Level Security. During this stage, the existing deployment identity remains the only permitted scope, so the service remains single-tenant per deployment. The legacy mode derives this scope only from the existing `BRAIN_API_ORG_ID` and `BRAIN_API_PROJECT_ID` settings; both must be present and valid at startup.
2. **Signed request identity second.** After the database isolation gate passes, accept short-lived Ed25519-signed service assertions issued by TenantDirectory. Each request receives an immutable server-derived TenantContext. Multi-tenant mode must never fall back to the static API token.

This ordering prevents a new authentication mode from exposing globally shared tables before database isolation exists. No multi-tenant capability may be advertised or enabled until both stages and their adversarial acceptance tests pass.

## 3. Security invariants

1. Organization and project identity come only from a trusted deployment configuration in stage 1, and only from a verified TenantDirectory assertion in stage 2.
2. Caller-supplied headers, query parameters, and request-body fields such as `orgId`, `projectId`, `X-Org-ID`, or `X-Project-ID` never select or override scope.
3. Every read, write, delete, search, aggregate, receipt lookup, and terminalization is scoped by both `org_id` and `project_id`.
4. Missing or malformed scope fails closed before any tenant-data query.
5. Idempotency and operation-fence identity is the tuple `(org_id, project_id, key)`; the same key may exist independently in different scopes.
6. Receipt tombstones and terminalization fences are isolated by the same tuple and cannot be observed or mutated across scopes.
7. Transaction-local scope is cleared automatically on commit/rollback; pooled connections must never carry a prior request's scope into a later request.
8. Application database credentials are non-superuser, non-BYPASSRLS, and do not own tenant tables. A separate migration/owner role performs DDL.
9. No migration, production configuration change, or deployment is part of this work.

## 4. Stage 1 — scoped persistence under the existing deployment identity

### Tables in scope

All five data tables must be scoped; leaving the legacy API unscoped would invalidate the isolation claim:

- `memory`
- `memory_idempotency`
- `brain_entries`
- `brain_entry_idempotency`
- `brain_operation_registry`

Add non-null `org_id` and `project_id` columns. Preserve existing public record IDs where possible. Change idempotency and operation-registry uniqueness to composite scope keys:

- `memory_idempotency`: primary key `(org_id, project_id, idempotency_key)`
- `brain_entry_idempotency`: primary key `(org_id, project_id, idempotency_key)`
- `brain_operation_registry`: primary key `(org_id, project_id, operation_id)`

Keep record IDs stable for API compatibility, but every record lookup and mutation must include both scope columns. Add scope-leading indexes for the list/search paths used by each API.

### Transaction context

Introduce one transaction helper that:

1. Acquires a client from the pool.
2. Begins a transaction.
3. Sets `app.tenant_org_id` and `app.tenant_project_id` with parameterized `set_config(..., true)` calls (transaction-local).
4. Runs the complete route operation through that client.
5. Commits on success; rolls back on every error; always releases the client.

All queries touching the five tenant tables must use this helper. Health checks that only execute `SELECT 1` may remain outside it. No tenant-table query may use `pool.query` directly.

### Row-Level Security

Enable and force RLS on all five tables. Policies must apply both `USING` and `WITH CHECK` predicates against the transaction-local organization and project settings. A missing setting must match no rows and must reject inserts.

RLS is a second enforcement layer against missed application filters. It does not protect against a PostgreSQL superuser, a BYPASSRLS role, arbitrary SQL execution through an injection flaw, or a fully compromised application process that can deliberately set another scope. Parameterized queries, restricted SQL construction, and the non-owner/non-BYPASSRLS application role are therefore mandatory; RLS is not represented as protection against a privileged database or application compromise.

### Statistics

All counts and grouped statistics must be tenant-scoped. The current `pg_total_relation_size('brain_entries')` reports the whole shared table and is not safe to expose as a tenant statistic. Until tenant-attributable storage accounting exists, the API must not return the global relation size in multi-tenant mode; update the contract explicitly rather than silently relabeling a global value.

## 5. Stage 2 — TenantDirectory signed identity

Use a standard compact JWT/JWS implementation based on the maintained `jose` library; do not hand-roll signature parsing or verification.

Required protected header:
- `alg = EdDSA` only
- `typ = JWT`
- non-empty `kid` selecting a trusted Ed25519 public key

Required claims:
- `iss`: exact configured TenantDirectory issuer
- `aud`: exact Brain API audience
- `sub`: stable service principal identifier
- `org_id` and `project_id`: validated scope identifiers
- `role = service`
- `iat`, `nbf`, `exp`: bounded time claims
- `jti`: unique token identifier for audit correlation

Enforce a maximum token lifetime of five minutes and a maximum clock skew of thirty seconds. The backend stores only public JWKS material; private signing keys remain exclusively with TenantDirectory. Accept overlapping active `kid` values during rotation, then retire old keys after the maximum token lifetime. Unknown, removed, or revoked key IDs fail closed.

A valid bearer assertion may be reused during its short validity window; `jti` is audit correlation, not a one-time replay guarantee. Preventing token replay beyond the bearer-token model would require an additional proof-of-possession or nonce protocol and is not claimed here.

### Authentication modes

- `legacy_single_tenant`: existing `API_TOKEN` plus one configured deployment scope. This mode preserves compatibility and makes no multi-tenant claim.
- `multi_tenant_signed`: accepts only verified TenantDirectory assertions. Static-token fallback is forbidden. Startup must fail if issuer, audience, trusted JWKS, or the required database isolation version is absent.

The signed mode must remain unavailable until stage 1 is deployed and verified. The identity endpoint must report the verified server-derived scope and identity version without returning tokens or key material.

## 6. Migration and rollback

Use an additive, versioned migration after migration 004. Backfill existing rows only to one explicitly supplied legacy organization/project identity, using the same validated `BRAIN_API_ORG_ID` and `BRAIN_API_PROJECT_ID` values that the stage-1 runtime will use. The migration must stop before changing schema if either identity value is missing, invalid, or inconsistent with an existing scoped row.

Migration execution must use the owner/migrator connection; runtime requests use the restricted application connection. CI must provision and verify both roles separately. The app role must not own tables and must have neither SUPERUSER nor BYPASSRLS.

The migration must be transactional where PostgreSQL permits it, validate that no row remains unscoped before enabling RLS, and record the schema version. Do not provide a destructive down migration that drops tenant scope. The supported application rollback from stage 2 is to the stage-1 single-tenant release, retaining RLS and transaction-local scope. The pre-stage-1 application release is not compatible with enforced RLS; reverting that far would require a separately approved maintenance procedure that explicitly returns the deployment to one fixed tenant before changing the RLS enforcement state. No multi-tenant mode may remain active during such a rollback. A production cutover would require a separately approved backup, dry-run, maintenance, and rollback plan.

## 7. Required adversarial acceptance tests

- Missing scope denies every tenant-table read and write.
- Spoofed organization/project headers and body fields cannot change the verified scope.
- Organization A cannot read, search, count, update, or delete organization B records, even with a known record UUID.
- Project A cannot access another project in the same organization.
- The same idempotency key can be used independently in two scopes; replay and payload conflict are isolated per scope.
- Resolve, terminalization, tombstones, and late-write rejection are isolated per scope.
- Concurrent create/terminalize operations serialize within one scope without affecting another.
- Reused pooled connections do not retain transaction-local scope.
- RLS rejects missing and mismatched context when invoked through the restricted app role.
- The app role cannot bypass RLS; migration DDL succeeds only through the owner role.
- Migration backfills an existing single-tenant dataset to the explicit legacy scope; missing mapping aborts without partial schema change.
- Existing API payloads and stable record IDs remain compatible in legacy single-tenant mode.
- Signed-token tests cover invalid signature, wrong algorithm, wrong issuer/audience, unknown or revoked `kid`, expired/not-yet-valid token, excessive lifetime, malformed claims, and spoofed scope headers.

## 8. Atomic implementation sequence

1. Add failing migration and RLS tests against a populated isolated PostgreSQL fixture.
2. Implement additive scoped schema and explicit legacy backfill.
3. Add the restricted runtime database role and CI role-separation checks.
4. Add the transaction-local TenantContext helper.
5. Convert every legacy Memory and BrainEntry query to scoped transactions and composite keys.
6. Add cross-scope and connection-pool isolation tests.
7. Add the Ed25519/JWKS verifier behind the multi-tenant activation gate.
8. Update API/data contracts and Hub/The-Brain conformance fixtures.
9. Run exact-head CI, migration/rollback tests, and independent adversarial review before any enablement decision.

Each behavior follows a red-green-refactor cycle. No implementation is accepted solely because lint, build, or a general CI workflow is green.

## 9. Explicit non-goals

- No production migration, deployment, merge, or Main/default branch change.
- No claim of exactly-once execution.
- No shared-database schema unification across all platform repositories.
- No implementation of the TenantDirectory signing service in this Backend repository.
- No claim that the platform is multi-tenant until both stages and all acceptance gates are verified.
