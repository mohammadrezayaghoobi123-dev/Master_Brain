# Memory Domain Reconciliation — Evidence-First Design

**Status:** DESIGN ONLY — no migration or runtime change is authorized by this document  
**Date:** 2026-12-19  
**Base:** `489d086d38f46165084c7b6c5bf918be83f9fa0a`  
**Scope:** reconcile the legacy `memory` API/store with canonical `brain_entries` without data loss or an unsafe cutover.

## 1. Executive finding

The Master_Brain Backend exposes two distinct PostgreSQL persistence domains. In addition, the inspected project repositories contain a third, separate SQLite-backed memory service in `The-Brain`:

- Legacy API: `/memory/*`, table `memory`, idempotency table `memory_idempotency`.
- Canonical API: `/api/brain/*`, table `brain_entries`, idempotency table `brain_entry_idempotency`.

They are not one store. The current schema and routes do not implement cross-domain replication, shared identity, deduplication, unified reads, deletion propagation, or reconciliation. The MCP Hub's `BrainClient` uses only the canonical `/api/brain/*` API; it does not bridge legacy rows.

This is a material integration boundary, not a cosmetic naming difference.

## 2. Evidence observed on the inspected default-branch snapshot

Inspected files and immutable blob identifiers:

| File | Blob SHA |
|---|---|
| `infra/src/index.js` | `98e2dbcd320a5280904988041971eac77b6a6a5e` |
| `infra/init.sql` | `8aeb9cc9ff6828e42633b4afbfe73cbe3434be85` |
| `src/brain/client.ts` (MCP Hub) | `847199aa1f0c623749227e5ecb1c4b2132e5d6f2` |
| `src/types/index.ts` (MCP Hub) | `dcd83a4526a37f081abe235dacd2ec8076f92338` |

### 2.1 Storage and identity mismatch

- Legacy `memory.id` is `SERIAL` (integer); canonical `brain_entries.id` is UUID.
- Legacy rows contain `type`, `content`, `tags`, `refs`, `created_at`, `updated_at`.
- Canonical rows contain `type`, `content`, optional `summary`, `tags`, JSONB `source`, JSONB `metadata`, and `created_at`. There is no canonical `updated_at` field.
- Canonical responses expose UUID `id` and ISO timestamp; legacy responses expose the integer id and database row fields.
- Never cast or reuse a legacy integer as a canonical UUID. Preserve the source identity as a typed provenance tuple, e.g. `{system:"legacy-memory", id:"123"}`, in a dedicated mapping record or immutable metadata.

### 2.2 Contract mismatch

- Legacy accepts types: `policy`, `decision`, `learning`, `code`, `error`, `fix`, `note`, `task`.
- Canonical accepts: `decision`, `fix`, `learning`, `pattern`, `preference`, `config`, `error`, `context`, `conversation`.
- There is no safe one-to-one mapping for `policy`, `code`, `note`, or `task` in the canonical enum. Any mapping must be explicitly approved and semantically justified; do not silently relabel them.
- Legacy content allows up to 50,000 characters; canonical content allows at most 10,000. Oversized records must be quarantined or explicitly transformed with a lossless, reviewable strategy. Truncation is forbidden.
- Legacy tags allow zero through 20 strings, each up to 255 characters; canonical requires 1–10 non-empty tags. Empty or excess tags require explicit deterministic remediation or quarantine.
- Legacy `refs` is an array of strings. Canonical has no `refs` field; it can only be preserved in metadata or a separate relation without changing meaning.
- Legacy has no structured `source` object. Canonical requires `source.tool` from a fixed allowlist. Migration provenance must not be misrepresented as original authorship.
- Legacy `updated_at` has no direct canonical column. It must be preserved separately if it has semantic value.

### 2.3 Idempotency mismatch

- Both APIs have separate receipt tables and separate key namespaces.
- Legacy request hash is SHA-256 over ordinary `JSON.stringify({type, content, tags, refs})`.
- Canonical request hash is SHA-256 over a versioned prefix plus canonicalized JSON request content.
- A legacy idempotency key cannot be copied into the canonical receipt table as proof that the canonical write already happened. Existing legacy receipts must remain intact during any migration.
- Content-based deduplication is unsafe: two intentionally separate memories may have identical content. The migration identity must be the legacy source tuple, not a content hash.
- Legacy append without an `Idempotency-Key` is non-idempotent. Canonical POST also permits omission of the optional key. A migration worker must always supply a deterministic, namespaced key.

### 2.4 Migration history and executable isolation proof

The Backend's actual migration files are:

- `infra/migrations/001_idempotency.sql` — creates the legacy `memory_idempotency` table.
- `infra/migrations/002_brain_entries_contract.sql` — creates canonical `brain_entries` and `brain_entry_idempotency`, and explicitly leaves legacy rows/routes unchanged.

The Backend integration test `infra/test/runtime.integration.test.js` contains an explicit regression test named “legacy Memory and canonical Brain use independent idempotency namespaces and isolated stores”. It deliberately uses the same key in both APIs and proves:
- both APIs independently create one row and one receipt;
- replay and conflicting-payload behavior are independently enforced;
- legacy recent results do not contain canonical rows, and canonical recent results do not contain legacy rows.

This is direct executable evidence of the isolation boundary, stronger than inferring it from table names alone.

The inspected MCP Hub caller surface is also canonical-only:
- `src/tools/save.ts` → `BrainClient.save()`;
- `src/tools/observe.ts` → Auto-Memory → `BrainClient.save()`;
- `src/tools/recent.ts`, `src/tools/search.ts`, and `src/tools/stats.ts` → canonical BrainClient read methods.
No legacy `/memory/*` caller was found in the inspected MCP Hub tree. This is a bounded repository inspection, not proof that no other external caller exists.

The inspected Backend exposes no legacy `DELETE /memory/...` route. The canonical BrainEntry API does expose `DELETE /api/brain/entries/:id`. This asymmetry must be included in any future deletion/retention policy; it is not evidence that no out-of-band database writer or deletion process exists.


- Both APIs have separate receipt tables and separate key namespaces.
- Legacy request hash is SHA-256 over ordinary `JSON.stringify({type, content, tags, refs})`.
- Canonical request hash is SHA-256 over a versioned prefix plus canonicalized JSON request content.
- A legacy idempotency key cannot be copied into the canonical receipt table as proof that the canonical write already happened. Existing legacy receipts must remain intact during any migration.
- Content-based deduplication is unsafe: two intentionally separate memories may have identical content. The migration identity must be the legacy source tuple, not a content hash.
- Legacy append without an `Idempotency-Key` is non-idempotent. Canonical POST also permits omission of the optional key. A migration worker must always supply a deterministic, namespaced key.

### 2.5 Third memory island discovered: `The-Brain`

A broader repository-tree inspection found that `mohammadrezayaghoobi123-dev/The-Brain` is not merely a README placeholder. Its inspected `main` contains an HTTP server, MCP stdio server, tool implementations, and a SQLite schema.

Evidence from the inspected `The-Brain` snapshot:

| File | Blob SHA |
|---|---|
| `src/db.ts` | `ed7d374a235efc9eb7a70c7ad6563badafeb569d` |
| `src/tools.ts` | `848efc2ca030ec71fb03750c6787e034c53e8fba` |
| `src/context.ts` | `1e9d693ef2910a4ab34f1547de3a7f97382a1505` |
| `src/http.ts` | `960d0df83a9493d5242abd66b94fc1db61764647` |
| `package.json` | `37d166de82cde19ff876d2a1a2eeba29ffef6aa1` |

Observed characteristics:

- Uses `better-sqlite3` and a local SQLite database path (`SQLITE_PATH`, default `./data/brain.sqlite`).
- Stores memory in `memories` with TEXT UUID, `orgId`, `projectId`, `userId`, `type`, `content`, JSON-encoded tags, and `createdAt`.
- Exposes `POST /api/memory/store`, `POST /api/memory/search`, `GET /api/memory/recent`, and `GET /api/memory/stats`.
- Provides separate MCP tools `memory_store`, `memory_search`, `memory_recent`, and `memory_stats`.
- Its types are open strings and do not match either the legacy Backend enum or canonical BrainEntry enum.
- The storage is tenant/project/user scoped, unlike the global legacy Postgres `memory` table and the canonical `brain_entries` table inspected above. Any reconciliation must preserve these ownership boundaries; flattening rows into a global table would be a cross-tenant data leak.

**Security blocker (code-level, deployment status unknown):** `src/http.ts` installs no authentication middleware on the memory routes. `src/context.ts` derives `orgId`, `userId`, `role`, and `projectId` directly from caller-controlled headers and defaults missing values to `org-001`, `user-admin-001`, `admin`, and `proj-001`. The current implementation therefore does not establish a trusted tenant/user/role identity at the HTTP boundary. If this service is reachable by untrusted clients, callers may be able to assert another tenant or admin role. This is a source-level finding, not evidence that the service is deployed or internet-exposed. It must be treated as a security blocker before integration or exposure.

The package script `test` currently prints `No tests yet` and exits successfully. A green `npm test` would therefore not constitute behavioral verification for this service.

No evidence was found in the inspected MCP Hub tree that it calls `The-Brain`. Its status as active, deprecated, experimental, or data-bearing in any environment remains UNKNOWN. Do not merge this store into the Postgres migration scope until its runtime usage, data ownership, and security boundary are independently established.

### 2.6 Deployment and integration status: UNKNOWN, with repository-level evidence limits

The complete accessible repository inventory for the inspected GitHub account returned eight repositories: `Chat-gpt`, `Master-Brain-MCP-Hub`, `Master_Brain`, `gitleaks-controller-lab`, `master-brain-security-engine`, `The-Brain`, `openclaw`, and `verbose-funicular`. OpenClaw was intentionally excluded from this project audit. The private `verbose-funicular` repository's listed default branch could not be resolved to a Git tree in this inspection; its contents remain uninspected.

Repository-level evidence for `The-Brain`:

- Its README describes a local MCP STDIO server for Claude Desktop and Claude Code, and a separate HTTP API for dashboard/API use.
- Its README also describes an OpenAI Function Calling/Codex path that executes tools against the HTTP API, but the inspected repository tree does not contain the referenced `openai-tools.json` file. That integration instruction is therefore incomplete in the current snapshot.
- Its package scripts expose `start` (HTTP) and `start:stdio` (local MCP STDIO); there are no tracked Docker, Compose, Kubernetes, Wrangler, Render, Railway, or GitHub Actions deployment manifests in the inspected `The-Brain` tree.
- The HTTP source calls `app.listen(PORT)` without an explicit host, so the actual bind address is not restricted to loopback by code, despite README's example URL using `127.0.0.1`.
- `.env.example` advertises `JWT_SECRET` and `ALLOW_ORIGINS`, but the inspected HTTP/context source does not consume either variable; CORS is enabled with default `cors()`.
- The local MCP STDIO process hardcodes a default admin context and directly opens its own SQLite database. This may be an intentional single-user local mode, but it is not evidence of trusted multi-tenant identity or a secure shared service.
- The package `test` command is a successful no-op (`echo "No tests yet" && exit 0`); a green status from this script cannot validate authorization, tenant isolation, or data integrity.

No tracked deployment manifest was found in the `The-Brain` repository snapshot, and no integration caller was established in the inspected MCP Hub or Master_Brain configuration files. This is not proof the service is not running elsewhere: untracked local configs, external hosts, manually launched processes, private repositories not listed by this account, and out-of-band callers remain outside this evidence boundary.

**Disposition:** `The-Brain` is a repository-confirmed local/HTTP/MCP implementation, but its deployed status, actual users, data volume, network exposure, and external consumers remain UNKNOWN. It must not be treated as an active production memory authority, or silently merged into the canonical store, until runtime ownership and data inventory are verified.

### 2.7 Security remediation branch — isolated in fork, upstream still blocked

A focused security repair was implemented in the account-owned fork `mohammadrezayaghoobi123-dev/The-Brain`, branch `security/http-auth-tenant-boundary-20261219`, Draft PR #8:

- PR: https://github.com/mohammadrezayaghoobi123-dev/The-Brain/pull/8
- Current head inspected: `89ce50df92490fe20b8281ed57b0a2791410ab1e`
- The HTTP API now requires signed HS256 bearer tokens, validates issuer/audience/expiry/issued-at and a bounded lifetime, resolves user/org/role from SQLite, and enforces same-organization project ownership.
- HTTP binds to loopback only; non-loopback host configuration fails closed.
- CORS is restricted to exact allowlisted origins without credentials.
- The previous no-op test script is replaced with TypeScript build + Node test execution; CI covers Node 22 and 24.

Verification boundary at the time of this document update:
- Local Windows checkout: TypeScript build and six auth/tenant-boundary tests passed, including HTTP middleware rejection of forged identity headers and cross-organization project claims. Dependency install was performed with native install scripts disabled, so the native SQLite binding was not built locally.
- GitHub Actions for the exact head `9186bc2...`: Node 22 job passed; Node 24 job was still in progress. Do not mark the matrix green until the latter concludes successfully.
- These tests establish JWT policy and tenant-context behavior, not end-to-end HTTP runtime or production readiness.

**Repository authority issue:** GitHub metadata confirms `mohammadrezayaghoobi123-dev/The-Brain` is a fork of `Activi-AI/The-Brain`; both default branches were at the same base commit `a7717602ed448d9e121f271434df0a1c1fa087bb` when inspected. The upstream organization repository is read-only to the connected GitHub integration (`pull: true`, `push: false`). An attempt to open an upstream PR from the fork was rejected with HTTP 403 `Resource not accessible by integration`. Therefore PR #8 currently targets only the user's fork's `main`; the upstream `Activi-AI/The-Brain` remains unchanged and still has the vulnerable HTTP trust boundary described in §2.5.

**Disposition:** the security repair is a verified fork proposal, not an upstream fix. Do not treat The-Brain as an approved Master Brain integration component until the upstream owner accepts an upstream PR or the canonical repository authority is resolved, and the remaining STDIO/token-issuer gaps are addressed.

### 2.8 STDIO trust-boundary repair — CI correction in progress

The fork security branch now also removes The-Brain's hard-coded default admin identity from its MCP STDIO process:

- STDIO is disabled unless `BRAIN_STDIO_ENABLED=true`.
- Startup requires explicit `BRAIN_STDIO_USER_ID` and `BRAIN_STDIO_PROJECT_ID`.
- User role and organization are loaded from SQLite; environment role/org values are ignored.
- Startup rejects unknown users and projects outside the selected user's organization.
- The process closes SQLite on startup refusal and normal stdin closure.
- Four dedicated tests cover opt-in, required identifiers, unknown/cross-organization identities, and database-derived authority.

Evidence:
- Implementation commits: `26d140d9bb1ac633a5b1ec833197671d78e5c1c0` (resolver), `c041ae70143931ba80bd0ae6be5acaa1b5d3357c` (STDIO wiring), `8aae1132c6b591965f958468fa0a5eca13ad987c` (tests), `71f215a850db6d21f7143997cef6976832bf5caa` (typing correction).
- CI on intermediate head `b2922f2...` exposed a TypeScript compile error: Node's `ProcessEnv` weak type did not structurally overlap with the explicit STDIO environment interface. The call site was corrected to pass the three named environment fields only.
- Latest head at this update: `99832da9350151de654ac4d32af2c5a5cac827fb`. CI run `50468262850` was queued. The test suite now additionally spawns the actual STDIO process in two scenarios: startup refusal without opt-in (exit 1, no protocol output) and successful MCP initialize handshake with explicit database-backed identity. Do not mark the branch verified until exact-head CI passes Node 22 and 24.
- The paired Windows device became offline, so the latest STDIO patch has not been independently built/tested locally.

This is still a fork-only proposal. Upstream `Activi-AI/The-Brain` remains unchanged and is not authorized for integration. The STDIO process remains a trusted local single-user boundary, not a remote authenticated transport.

### 2.9 Shared role-based authorization across HTTP and STDIO

A further authorization gap was identified after adding database-derived roles: the `admin`, `user`, and `viewer` roles were loaded but not consistently enforced by the shared tool layer. The fork security branch now applies the same authorization checks to both transports because HTTP and STDIO call the same `createTools` functions:

- `viewer`: read-only; memory writes and audit-log writes return 403.
- `user`: may write memory and audit events, but cannot create projects.
- `admin`: may create projects.
- Read operations remain available to all three roles within their authenticated project/organization scope.

Implementation:
- `requireWrite` rejects viewer mutation.
- `requireAdmin` is enforced by `project_create`.
- Checks are in shared tool functions, not duplicated in transport handlers, preventing HTTP/STDIO policy drift.
- A real-SQLite integration test covers the viewer/user/admin permission matrix.

Current evidence:
- Authorization implementation commit: `cfac74e07731fdc4216c25f0a54ec2e8f8a28000`.
- Test commit: `bc039af2a317e45f273501b837b38dbd56090892`.
- Latest fork head: `bc039af2a317e45f273501b837b38dbd56090892`; CI run `50468367682` is queued/in progress. The previous head's CI passed 14 tests on Node 22, but this latest RBAC addition is not verified until exact-head Node 22 and 24 both pass.

### 2.10 Unknown-role fail-closed behavior

The previous database schema stores role as unrestricted text. This means a value such as `superadmin` could otherwise receive generic write privileges because it was not `viewer`, even though no such role is defined. The security branch now constrains the request-context schema and both HTTP/STDIO identity resolvers to exactly `admin`, `user`, or `viewer`. Unknown persisted roles are rejected rather than promoted.

- Implementation commits: `fc85c6f8276d9b9c84ae04533e18a751f743c12a`, `eb6b34a825f9d964e3bbd86f16832e9510bab07c`, `6a95c211543d4dda65b4f7a04a674dfa7183f2c6`.
- Integration regression test: `e9616cceb585923efa74d60959f711ccdeccfe83`.
- README role matrix commit: `64f69613f9337131d89eca7dfbc4c320893bb556`.
- Latest fork head: `64f69613f9337131d89eca7dfbc4c320893bb556`; CI run `50468479538` is queued for Node 22/24. Do not mark the latest branch verified until both jobs pass.

## 3. Non-negotiable invariants

1. **No source deletion:** legacy rows and legacy idempotency receipts remain untouched throughout backfill and verification.
2. **No lossy transform:** no truncation, silent enum coercion, dropped refs/tags, invented source attribution, or timestamp substitution.
3. **Stable provenance:** each migrated canonical record maps to exactly one legacy source identity; retries resolve to the same canonical record.
4. **No content deduplication:** equality of content is not identity.
5. **Idempotent replay:** rerunning a batch or restarting after interruption cannot create a second canonical record for the same legacy source row.
6. **Conflict visibility:** changed source rows, mapping collisions, unsupported types, malformed records, and partial writes are explicit conflict/quarantine states, never silently skipped.
7. **Read consistency:** no unified-read or cutover claim until completeness and equivalence checks are demonstrated.
8. **Rollback safety:** rollback means disabling the new reader/writer path while retaining both stores and all migration evidence; never delete canonical copies as a routine rollback.
9. **No production mutation:** this design authorizes no live migration, schema change, deployment, dual-write, or read cutover.

## 4. Proposed target architecture — pending decision

Preferred direction for evaluation: `brain_entries` as the future canonical write/read contract, with a durable source-mapping ledger for imported legacy rows. This is a proposal, not an approved source-of-truth decision.

A mapping ledger should minimally record:

- source system and source primary key (composite unique key);
- source row fingerprint/version observed at import;
- canonical BrainEntry UUID;
- migration algorithm/version;
- status: `pending | migrated | quarantined | conflict`;
- attempt count and timestamps;
- last safe error code (no secrets or raw credentials).

The mapping ledger must enforce uniqueness on (source system, source id) and canonical target UUID. Do not overload user-facing tags or content to implement identity.

### 4.1 Deterministic import request

Use a namespaced key derived from the immutable source identity, such as:

`legacy-memory-import-v1:<legacy-id>`

The key is only a retry token. A separate mapping ledger remains the authoritative source-to-target identity record. Before replay, compare the source fingerprint; if the source row changed since the prior import, stop and mark conflict rather than silently overwrite or create a second record.

### 4.2 Transform policy — unresolved by design

No automatic mapping is authorized for unsupported types, missing source attribution, tag cardinality violations, oversized content, or legacy `updated_at` semantics. Each requires one of:
- a formally approved, documented semantic mapping;
- a reversible representation that preserves the original fields;
- quarantine pending a policy decision.

Do not infer that `policy` means `decision`, `code` means `pattern`, or `task` means `context`.

## 5. Migration phases and gates

### Phase 0 — inventory (read-only)
- Obtain authoritative schema and migration history for every deployed environment.
- Enumerate all legacy and canonical read/write callers across Backend, MCP Hub, and other connected repos.
- Determine whether legacy rows are updated or deleted by any caller; inspect all triggers, jobs, backups, retention rules, and access controls.
- Establish record counts, null/invalid distributions, type distributions, maximum content length, tag/ref distributions, timestamp ranges, and duplicate-content statistics without exposing content in logs.
- Gate: inventory is complete and independently reproducible. Unknown callers or environments block migration.

### Phase 1 — contract and mapping specification
- Approve canonical ownership and source attribution semantics.
- Specify every legacy type mapping, tag policy, refs representation, timestamp preservation, oversized-row handling, and conflict policy.
- Define whether legacy updates/deletes are possible and how they propagate.
- Gate: every field has a lossless mapping or an explicit quarantine rule.

### Phase 2 — isolated implementation
- Add mapping ledger and resumable backfill worker only in an isolated branch and disposable PostgreSQL test environment.
- Do not change production schema or existing API behavior.
- Process bounded batches with checkpointing and deterministic idempotency keys.
- Gate: tests below pass against disposable PostgreSQL and exact commit CI.

### Phase 3 — shadow verification
- Backfill a non-production snapshot.
- Compare source/target counts, per-record provenance coverage, field-preservation digests, timestamp preservation, and quarantine totals.
- Exercise interrupted/restarted batches and concurrent source writes.
- Gate: zero unexplained omissions, duplicates, or digest mismatches.

### Phase 4 — controlled read transition
- Only after explicit authorization: enable shadow reads, compare results, then consider a reversible read cutover.
- Keep legacy writes and source data available until a separately approved retirement plan.
- Gate: operational rollback tested and all clients migrated.

## 6. Required hostile test matrix

| Case | Required result |
|---|---|
| Same legacy row imported twice | One canonical row and one mapping |
| Worker crashes after canonical POST but before mapping commit | Retry resolves to the same canonical row; no duplicate |
| Two workers import same source row concurrently | Unique mapping / idempotency prevents duplicate |
| Same content in two different legacy rows | Two distinct canonical records |
| Same legacy ID from a different source system | No identity collision |
| Unsupported legacy type | Quarantine; no invented enum |
| Content length 10,001–50,000 | Quarantine or approved lossless representation; never truncate |
| Zero tags or more than 10 tags | Explicit policy/quarantine; no silent drop |
| Legacy refs present | Exact preservation in approved representation |
| Legacy updated_at differs from created_at | Both timestamps preserved or row quarantined |
| Source row changes after import | Conflict; no silent overwrite |
| Malformed/null legacy fields | Quarantine with safe error code |
| Unicode, combining marks, emoji | Exact content preservation; no implicit normalization |
| Batch interruption at every write boundary | Safe resume; no duplicates or lost mapping |
| Database serialization/deadlock retry | Bounded retry and deterministic outcome |
| Rollback after partial backfill | Existing legacy reads/writes remain intact |
| Read shadow mismatch | No cutover; discrepancy report identifies source IDs |

## 7. Immediate blockers / unknowns

- The inspected snapshot does not establish which schema migrations are actually applied in each deployed environment; `infra/init.sql` alone is not deployment evidence.
- The complete caller inventory across all repositories and environments is not yet established; the separate SQLite-backed `The-Brain` service is a third storage island whose live usage and data ownership remain UNKNOWN. Its HTTP hardening exists only in fork PR #8; upstream `Activi-AI/The-Brain` remains unmodified because this GitHub connection has read-only upstream permissions. The account's private `verbose-funicular` tree could not be inspected, and out-of-band deployments/callers remain outside repository evidence.
- No canonical representation for legacy `refs`, `updated_at`, unsupported types, or oversized content is approved.
- No source-mapping ledger or resumable backfill worker is evidenced in the inspected files.
- No production row counts, data-quality profile, backup/restore test, or rollback drill is evidenced here.
- The canonical `source.tool` field cannot truthfully identify the original producer for historical legacy rows without additional provenance.

## 8. Acceptance criteria before any production proposal

- [ ] All callers and deployed schemas inventoried.
- [ ] Every legacy field has a lossless mapping or explicit quarantine rule.
- [ ] Source identity mapping is unique and immutable.
- [ ] Backfill is resumable and idempotent under concurrency and crash recovery.
- [ ] No content-based deduplication.
- [ ] Source/target reconciliation report has zero unexplained differences.
- [ ] Update/delete semantics and concurrent-write strategy are tested.
- [ ] Backup restore and rollback are rehearsed.
- [ ] Security review confirms least privilege, safe logs, and no secret-bearing evidence.
- [ ] A separate explicit authorization exists for any production migration or cutover.

## 9. Decision record

**Current disposition:** `DISPUTED / NOT READY FOR MIGRATION`.

The two stores are demonstrably separate. The proposed canonical direction is plausible but not yet approved. The safe next action is to complete the read-only caller/schema inventory and obtain explicit field-mapping decisions before writing migration code.


### 2.11 Latest fork security branch delta — default-admin removal and SQLite integrity enforcement

A subsequent hostile review of the The-Brain fork security branch identified two additional root-level defects in its SQLite initialization:

1. SQLite foreign-key declarations existed in the schema, but SQLite enforcement was not enabled on the application connection. Without PRAGMA foreign_keys=ON, orphan references could be written despite declared constraints.
2. openDb() automatically seeded a predictable organization, project, and admin user whenever the organizations table was empty. This made database initialization implicitly provision a privileged identity and coupled schema creation to an unsafe bootstrap assumption.

The fork branch now:
- enables foreign_keys=ON before schema migration on every opened application connection;
- removes all automatic organization/user/project/admin seeding from openDb();
- moves required test identities into explicit disposable test fixtures;
- adds regression coverage proving a fresh database contains zero organizations, users, projects, and administrators;
- adds regression coverage proving orphan memory and audit inserts fail at SQLite's constraint layer;
- updates README and MCP setup instructions to state that the schema initializer creates no identities and that STDIO requires already-provisioned user/project records.

Evidence:
- Implementation commit removing implicit admin provisioning: 5d423396a37c5c6b200ba2a0b7b8aa1883cbd92c.
- SQLite foreign-key enforcement commit: 2930034dd2a9b1e2be158c605d01a7ba59b9ec72.
- Explicit fixture / empty-database regression tests: 48dfdf34e2b01c2a207ee70c1bb05fb16048e252, 992bd9255d2e4f550590a2a1563f9f9b35011222, edec84f5033e8dae97353395aff1369f975f8ae6, 712cbcaadc6d2cb2f416d20668c29c7793107fd5.
- Documentation correction: 60f1f26fe1015348008cfee932a6ddc093e9bb65.
- Exact fork PR #8 head at this update: 60f1f26fe1015348008cfee932a6ddc093e9bb65; CI run 50506016871 was queued for Node 22 and 24. Do not mark this exact head verified until both jobs pass.
- This remains fork-only evidence. Upstream Activi-AI/The-Brain is unchanged.

Important boundary: enabling foreign keys enforces that referenced org/user/project rows exist, but the current schema still does not enforce that a memory's orgId equals both its referenced user's and project's orgId at the relational constraint layer. The application context and query filters provide part of that boundary; a composite-key / project-membership design remains a separate unresolved task. No per-project membership model, identity issuer, key custody/rotation, upstream acceptance, or production deployment is claimed.


### 2.12 Tenant ownership guards at the SQLite persistence boundary

The follow-up review identified a remaining integrity gap after foreign-key enforcement: ordinary FKs only prove that org, user, and project rows exist. They do not prove that the memory/audit row's orgId is the same organization that owns its referenced user and project. The fork security branch now adds idempotent SQLite triggers for INSERT and ownership-changing UPDATE on both memories and audit. Each trigger rejects a row unless the referenced user and project both belong to NEW.orgId. Regression tests attempt mismatched-but-existing user/project references and an ownership-changing update, and require SQLite to abort the write.

Evidence:
- Trigger implementation commit: d7a30585700cf607b59f5fb5bf389811ad4bbe97.
- Cross-tenant regression test commit: 965ea3b3beb0ed05900949002d315346e9e062f8.
- README contract update: 8ba892b66b3c71c70c5daf218844661644d1a032.
- At this design update, the current The-Brain PR #8 head was 8ba892b66b3c71c70c5daf218844661644d1a032; exact-head CI had not yet appeared in the workflow-run listing. Verification is pending; no pass is claimed.

This closes the relational org-consistency gap for new memory/audit writes and ownership updates on this fork branch. It does not create per-project membership semantics: any user in an organization can still operate in any project in that organization under the current policy. Existing malformed historical rows are not rewritten or deleted by these triggers. Upstream remains unchanged.


### 2.13 Atomic and repeatable SQLite schema initialization

The fork now executes the SQLite schema/index/trigger initialization inside one better-sqlite3 transaction. This prevents a failed schema setup from leaving a partially applied set of integrity guards. A regression test reopens an existing database, verifies provisioned rows survive, confirms FK enforcement remains active, and confirms all four tenant-guard triggers are present after repeat initialization.

- Atomic migration implementation commit: 887aa76184b70770b82e053c79bb51243a6b5c88.
- Repeat-initialization regression test commit: d52ef6b2fbb694f56eb90b73e910040e4224a811.
- Current The-Brain PR #8 head: d52ef6b2fbb694f56eb90b73e910040e4224a811; CI run 50506204360 queued/in progress for Node 22 and 24 at this update. No exact-head pass is claimed.
- This is additive schema initialization on the fork; no production DB was migrated or mutated.


### 2.14 Exact-head CI verification completed

The latest The-Brain fork PR #8 head, d52ef6b2fbb694f56eb90b73e910040e4224a811, completed CI run 50506204360 successfully on both Node 22 and Node 24. Both matrix jobs completed dependency installation and the combined TypeScript build + Node test command successfully. This exact head includes the real HTTP app integration suite, no-default-admin initialization, SQLite foreign-key enforcement, cross-tenant memory/audit triggers, explicit test fixtures, and atomic/repeatable schema initialization.

This is fork CI evidence only. It does not prove upstream acceptance, trusted JWT issuer/key custody, per-project membership, deployed runtime health, existing-database anomaly remediation, or production readiness. No merge or deployment occurred.


### 2.15 Cross-repository identity bridge audit — no compatible end-user issuer proven

A read-only inspection of the current Chat-gpt default branch found an existing identity/policy subsystem, but it does not yet provide a compatible end-user JWT issuer for The-Brain:

- Master_Brain Backend HTTP authentication uses a configured static Bearer API_TOKEN, not OIDC/JWT identity.
- Chat-gpt cloud-engineering-connector/worker.js authenticates MCP requests by constant-time comparison against MCP_AUTH_TOKEN and constructs the fixed service principal service:shared-mcp-bearer. It is not an end-user identity.
- For the privileged create_change_pr operation, that worker then resolves active tenant membership and exact project policy through the TenantDirectory adapter before making the first GitHub API request. This is a meaningful service-principal authorization boundary, but it is not an issuer for per-user The-Brain access tokens.
- Chat-gpt identity/oauth-provider.js constructs OAuth 2.1 provider metadata and token handling, but its default authorization handler explicitly returns HTTP 503 for /authorize because interactive sign-in is not configured. The inspected worker.js does not import or call createOAuthProvider; index.js exports the worker and selected services but not an integrated OAuth issuer route.
- The-Brain fork HTTP API currently validates HS256 tokens against a locally configured shared secret and requires issuer/audience claims. No inspected repo provides a demonstrated compatible signing path and operational key custody for that contract.

Evidence blobs on inspected main snapshots:
- Chat-gpt worker.js: 8911b4fc7df279ecbea7689506e0f814b2414dff.
- Chat-gpt identity/oauth-provider.js: a05ae52df029e3d4e6644a4c21e1470086248ec7.
- Chat-gpt identity/tenant-context.js: e37f6db402505f028f367f15294b72d4ccc876f9.
- Chat-gpt identity/tenant-directory-adapter.js: a0efff296235b6b52ab6fcd568f1f0858744b84b.
- Master_Brain infra/src/auth.js: c0ebe53e86a45e0479a37bc375878becb7d1d6d9.

**Decision:** do not wire The-Brain JWT validation to MCP_AUTH_TOKEN, do not treat the shared service principal as a human identity, and do not invent a token issuer or copy secrets across services. A trusted OIDC authorization flow, issuer/key lifecycle, principal mapping, and revocation semantics must be implemented and independently verified before cross-service end-user authentication is claimed.


### 2.16 Per-project authorization gap confirmed on the The-Brain fork

Exact source snapshot reviewed: The-Brain fork PR #8 head `d52ef6b2fbb694f56eb90b73e910040e4224a811`. Exact-head workflow run `50506206757` completed successfully on Node 22 and Node 24, including dependency installation and the TypeScript build + test step.

The source review of `src/auth.ts`, `src/db.ts`, `src/tools.ts`, and `test/http-app.integration.test.mjs` confirms:

- Authentication checks that the requested project exists and belongs to the authenticated user's organization.
- No `project_memberships` table or equivalent membership lookup exists.
- The HTTP integration fixture authenticates a regular user against a same-organization project without a membership record; access succeeds.
- Project creation inserts the project but does not record creator membership.

**Security interpretation:** organization ownership is enforced, but project-level least privilege is not. A user in an organization can access any project in that organization when a valid token names that project. This is not a cross-organization tenant escape; it is a missing authorization dimension.

**Required next atomic change (not implemented by this design update):** add explicit project membership with fail-closed lookup, trusted provisioning and revocation, project-creation membership semantics, and hostile tests for unassigned same-organization users, revoked users, membership changes, and concurrent revocation. Do not infer membership from JWT claims or automatically enroll all organization users. Existing rows must not receive implicit memberships without an approved backfill policy.

This remains fork-only CI evidence. Upstream acceptance, a trusted JWT issuer/key lifecycle, deployment, and production readiness remain unproven.


### 2.17 Updated The-Brain fork security status — per-project membership and revocation enforcement

This section supersedes the earlier missing-membership finding in §2.16 for the **account-owned fork branch only**. It does not change the upstream repository or authorize integration.

Current fork PR: https://github.com/mohammadrezayaghoobi123-dev/The-Brain/pull/8  
Current branch: `security/http-auth-tenant-boundary-20261219`  
Current PR head at this update: `abab7cb672df6d5f6537906bbd0d8fe586bfc049`.

The fork now contains:
- Explicit SQLite `project_memberships` rows with active/revoked state, foreign keys, consistency checks, active lookup index, and database triggers that reject cross-organization membership ownership.
- Fail-closed project membership checks for HTTP and STDIO; project creation and creator membership are atomic.
- Admin-only membership grant/revoke operations shared by HTTP and STDIO. Membership mutation and its audit event are one SQLite transaction; the last active project administrator cannot be revoked.
- No implicit membership backfill for existing users. Populated deployments require a trusted, reviewed provisioning/backfill procedure.
- STDIO now re-resolves user, role, organization, project, and active membership from SQLite before every `tools/call`. A long-running process cannot continue using a stale membership after revocation.

Verification:
- Code-bearing head `64d0826dbdeb3f4d560a4042ae918794ed7213a4` passed both Node 22 and Node 24 CI matrices (runs `50512348571` and `50512346816`). The Node 22 log records 26 tests, 26 passed, 0 failed, including a spawned-process integration test that revokes membership while STDIO remains running and proves the next write is rejected.
- Current head `abab7cb672df6d5f6537906bbd0d8fe586bfc049` contains a documentation correction describing per-call revalidation. Its exact-head CI runs `50512538549` (pull_request) and `50512536376` (push) were queued/in progress when this section was authored; no current-head pass is claimed until both Node versions complete.

Remaining blockers are unchanged in principle:
- The fork is not upstream `Activi-AI/The-Brain`; upstream remains unmodified and connected GitHub access is read-only.
- No trusted OIDC/JWT issuer, signing-key custody/rotation/JWKS, or complete revocation strategy has been proven across Master Brain repositories.
- Existing populated installations still need a reviewed membership provisioning/backfill process.
- No deployment, live migration, data mutation, or production-readiness evidence exists.

**Integration disposition:** the fork's repository-level authorization gaps identified in §2.5 and §2.16 have been materially repaired and CI-tested at the code-bearing head, but The-Brain remains `NOT APPROVED FOR INTEGRATION` until upstream authority, trusted identity issuance, provisioning, deployment inventory, and cross-repository contract tests are resolved.


### 2.18 Exact-current-head verification correction — The-Brain fork PR #8

The current The-Brain fork PR #8 head `abab7cb672df6d5f6537906bbd0d8fe586bfc049` has now completed its exact-head CI successfully:

- Pull-request workflow run `50512538549`: Node 22 and Node 24 both passed.
- Push workflow run `50512536376`: Node 22 and Node 24 both passed.
- Both Node 22 and Node 24 test logs include `long-lived STDIO process revalidates membership after revocation`.
- Each matrix log reports 26 tests, 26 passed, 0 failed.

This supersedes the pending-CI status recorded in §2.17. The verification is still limited to the fork repository's TypeScript build and test suite. It does not establish upstream acceptance, trusted cross-repository JWT issuance/key custody, populated-database provisioning, deployed runtime state, or Production readiness. The fork PR remains Draft/open/unmerged; no live migration or deployment occurred.


### 2.19 Live role-downgrade verification added to STDIO revocation test

The The-Brain fork PR #8 advanced to code-test head `f79b09d3c1cd853456b55321d5202ec62532a564`. Its spawned-process integration test now exercises both live authorization changes without restarting STDIO:

1. A configured database-backed admin successfully writes one memory.
2. An external SQLite connection downgrades that user's role from `admin` to `user`.
3. The next `project_member_grant` tool call is denied with `Admin required`; no project or membership mutation occurs.
4. An external SQLite connection revokes the user's project membership.
5. The next `memory_store` call is denied because active project membership is absent; the memory count remains unchanged.

Exact-current-head pull_request workflow run `50512927441` passed Node 22 and Node 24. Both logs contain the expanded spawned-process test and report 26 tests, 26 passed, 0 failed. Push run `50512925666` had Node 22 passed and Node 24 still in progress at the time of this document update.

This verifies role downgrade and membership revocation take effect for an already-running STDIO process on the next tool call. It does not establish trusted identity issuance, upstream acceptance, database provisioning/backfill, or production readiness. The fork PR remains unmerged and un-deployed.


## 10. Cross-repository integration readiness snapshot — 2026-12-19

This is an evidence-bounded snapshot of the active PR workstreams. “CI green” means the listed PR head passed its own configured checks; it does not mean the complete multi-repository system has passed an end-to-end integration test.

| Workstream | Exact head / base | Evidence | Current disposition |
|---|---|---|---|
| Master_Brain Backend contract PR #59 | Head `61a368c57b98c6771f5e7534e98eeee711de6c7e`; base main `489d086d38f46165084c7b6c5bf918be83f9fa0a` | PR Quality Checks, Quality Gate, Org Policy, and Runtime Build/Contract CI runs `50416351234`, `50416351064`, `50416351198`, `50416351335` all passed. Docs-only contract alignment; no runtime/schema change. | Open Draft; not merged. |
| Master_Brain memory reconciliation PR #60 | Head `2fcae8d95973c83f4d12255afff4a91bc04490f0`; base main `489d086d38f46165084c7b6c5bf918be83f9fa0a` | Exact-head PR Quality Checks `50513139636`, Quality Gate `50513139294`, Runtime Build/Contract CI `50513139325`, and Org Policy `50513139369` passed. Runtime job reports 34 tests, 34 passed, 0 failed. Docs-only design/evidence update. | Open Draft; migration explicitly not ready. |
| MCP Hub integration PR #85 | Head `cd8d29d773c4eb64d89bb97be05505c2b1187b28`; base MCP Hub main `07c0a5c392a50fbd1b4adde93be033f406e76243` | Hub CI `50416445127` and real Hub-to-Backend integration `50416445123` passed. The integration job ran a real Hub client against a disposable PostgreSQL 16.16 Backend process and passed one integration test. It pins Backend main SHA `489d086d38f46165084c7b6c5bf918be83f9fa0a`. | Open Draft; proves compatibility with Backend main snapshot only, not a simultaneous multi-PR stack. |
| Chat-gpt validation/idempotency PR #746 | Head `2549e91e2ca7bdc53fcfe9475d0f7e9a2da8541b`; base is unmerged PR #730 head `7bff1189a01b38b8b5a56b2881d8d261f3f1db9a` | Cloud Engineering Connector CI `50454216825` and Full History Secret Scan `50454216838` passed. Staging post-deploy smoke was skipped. Adds durable validation-receipt idempotency storage and blocks generic worker transition to READY without receipt consumption. | Open Draft; stacked on unmerged PR #730; no staging/runtime deployment proof. |
| Security Engine PR #36 | Head `e282e706411643f56f7a2f19bfbc1bdbf7df42ec`; base main `1a4efaf72683c1b3309030e663d79cf22d50a1e8` | README-only bootstrap clarification; no CI workflow run found for the inspected head. No scanner runtime, immutable target intake, signing, evidence verifier, or cross-repo acceptance suite demonstrated. | Open Draft; not an operational Security Engine. |
| The-Brain fork security PR #8 | Head `f79b09d3c1cd853456b55321d5202ec62532a564`; fork main base `a7717602ed448d9e121f271434df0a1c1fa087bb` | PR CI `50512927441` and push CI `50512925666` passed Node 22 and 24. Both logs report 26/26 tests passing, including spawned-process live role downgrade and membership revocation. | Open Draft; fork-only. Upstream `Activi-AI/The-Brain` remains unchanged and is not approved for integration. |

### 10.1 Cross-workstream facts that block a “fully integrated” claim

1. **No shared end-user identity issuer is proven.** Backend currently uses a static API token; the Chat-gpt MCP worker uses a shared service principal; its OAuth authorization route is not configured for interactive sign-in; The-Brain validates locally configured HS256 JWTs. Do not equate these identities or copy service secrets between systems.
2. **The Hub integration is not a PR-stack integration.** Its CI pins Backend main SHA `489d086...`, not a dynamically composed stack of Backend PR #59 and MCP Hub PR #85. PR #59 is docs-only, but the distinction still matters for evidence.
3. **Chat-gpt PR #746 is stacked.** Its base is PR #730's head, which is still unmerged. A green PR #746 run does not mean the entire Chat-gpt branch is ready for production.
4. **Security Engine is not operationally present.** PR #36 only clarifies bootstrap documentation. A README and a green unrelated repository CI cannot substitute for scanner, signer, evidence-verification, and independent gate runtime proof.
5. **The-Brain remains fork-only.** Its security improvements have code and CI evidence in the user's fork, but upstream is unchanged. Trusted identity issuance and populated-database membership provisioning are still external blockers.
6. **No complete end-to-end test spans all repositories.** There is no single CI run that composes Backend, MCP Hub, Chat-gpt, Security Engine, The-Brain, and all their exact PR heads against a shared identity/artifact contract.
7. **Repository inventory is incomplete at the operational boundary.** The private `verbose-funicular` tree could not be resolved in the earlier inspection; out-of-band deployments, external consumers, and untracked configuration remain unknown.

### 10.2 Integration disposition

**System status: PARTIALLY VERIFIED / NOT END-TO-END INTEGRATED / NOT PRODUCTION-READY.**

The current PRs contain meaningful local improvements, but the evidence does not justify merging the stack, declaring a unified memory authority, claiming a shared security identity, or claiming Production readiness. Keep all PRs isolated until the cross-repo identity contract, artifact/evidence store, Security Engine runtime, upstream The-Brain authority, and exact-head stack integration tests are established. No merge, deployment, production migration, or main-branch mutation is authorized by this snapshot.


### 10.3 Exact-current-head verification correction — PR #60 matrix commit

The current PR #60 head is `de864a03f49bc8ee00e6f79f6c26c2cc12cb1e3a`. The §10 table's PR #60 row records the immediately preceding fully verified evidence snapshot `2fcae8d95973c83f4d12255afff4a91bc04490f0`; the matrix-only commit advanced the documentation head.

Exact-current-head checks for `de864a03f49bc8ee00e6f79f6c26c2cc12cb1e3a` all passed:
- PR Quality Checks: `50513355249`
- Quality Gate: `50513355384`
- Runtime Build and Contract CI: `50513355271` — 34 tests, 34 passed, 0 failed.
- Org Policy: `50513355251`

This confirms the documentation/matrix change passes the repository's configured checks. It does not change the system-level disposition in §10.2: no full end-to-end integration, shared identity issuer, or Production readiness is established.


## 11. Cross-repository identity and authorization contract — evidence-led design

### 11.1 Current implementation facts (inspected source, not deployment assumptions)

| Component | Observed authentication boundary | What it proves | What it does not prove |
|---|---|---|---|
| Master_Brain Backend | `infra/src/auth.js` accepts one configured static `API_TOKEN` as a Bearer value and compares it in constant time. | A caller possessing the configured shared token can pass the Backend middleware. | No end-user subject, tenant, project, role, issuer, audience, per-user revocation, or user-level audit identity is established by this middleware. |
| MCP Hub | `src/brain/client.ts` adds `Authorization: Bearer <apiKey>` only when `BrainClientConfig.apiKey` is present. | The Hub can present the Backend's service credential when configured. | The client type makes the credential optional; source inspection alone does not establish that the deployed environment supplies it. It is not an end-user identity propagation mechanism. |
| Chat-gpt OAuth provider | `cloud-engineering-connector/identity/oauth-provider.js` exposes OAuth metadata, protected-resource metadata, and the MCP bearer boundary. Its default `/authorize` handler explicitly returns HTTP 503 with “Interactive sign-in is not configured yet.” | OAuth protocol discovery and protected-resource token enforcement are implemented; absent OAuth KV storage fails closed. | No working interactive identity proof, account linking, user consent, trusted issuer-to-user mapping, or production token issuance is established. Metadata advertising an authorization endpoint is not proof the endpoint can authorize a user. |
| Chat-gpt tenant context | `identity/tenant-context.js` accepts OIDC claims only from a server-side trusted authenticator adapter, then resolves tenant membership and project authorization through authoritative stores. | A useful trust-boundary abstraction exists for a future OIDC integration. | It does not create an identity provider; it depends on an authenticator and membership/policy stores being correctly wired. |
| The-Brain fork | `src/auth.ts` verifies locally configured HS256 tokens, then derives user/org/role/project/membership from SQLite. | The fork can authenticate tokens from a party possessing the configured shared secret and enforce local project membership. | It does not establish a common issuer with Chat-gpt or Backend. A shared HS256 secret across services would increase compromise blast radius and is not an acceptable federation design. |

### 11.2 Decision: do not pretend that a shared identity provider already exists

**Disposition: NOT ESTABLISHED / BLOCKING FOR CROSS-REPOSITORY END-USER SSO.**

No code in this workstream should:
- copy `API_TOKEN`, `MCP_AUTH_TOKEN`, or The-Brain's HS256 secret between repositories;
- treat an OAuth metadata document or an advertised `/authorize` URL as a functioning login service;
- trust caller-supplied `user_id`, `orgId`, `role`, `project_id`, or tenant headers as authorization;
- accept a JWT merely because its signature is valid under a locally shared secret;
- map email addresses directly to immutable principal IDs;
- silently convert an existing service principal into a human principal.

Keep existing service-to-service authentication isolated and explicitly labelled as a service identity until a real issuer is provisioned. Do not remove the Backend static-token boundary before a tested replacement exists.

### 11.3 Canonical identity contract to implement after issuer provisioning

The future issuer must be a real, operator-controlled OAuth 2.1 / OpenID Connect authorization server. The following is the minimum inter-service contract; it is not a claim that the issuer exists today.

**Issuer and token contract**
1. One canonical HTTPS issuer identifier, with discovery metadata and a functioning authorization-code flow using PKCE S256. The authorization endpoint must perform actual authentication and consent; an always-503 placeholder is not acceptable.
2. Audience/resource-bound access tokens. A token minted for the MCP resource must not be accepted by the Backend API or The-Brain unless explicitly issued for that audience.
3. Prefer asymmetric signing with a published, versioned JWKS and bounded key rotation. Do not distribute a symmetric signing secret to every resource server. The concrete signing algorithm must be selected and tested against the chosen issuer/library; consumers must pin an explicit allowlist and reject algorithm/key-type confusion.
4. Validate issuer, audience, signature, key ID, expiry, issued-at, not-before, token type, and maximum lifetime. Reject malformed or ambiguous claims. Define revocation/introspection behavior and bounded cache staleness before enabling long-lived sessions.
5. The stable principal key is the pair `(issuer, subject)`; email is profile data only. Service principals have a separate type and namespace from human principals.
6. Tokens may carry requested tenant/project selectors, but selectors are not proof of authorization. Every resource server resolves active tenant membership, project membership, role, and current policy from its authoritative store. No role or membership claim from a caller can override current store state.
7. Scope checks are action-specific and least-privilege. The issuer authenticates a principal; each resource server remains responsible for authorization to its own resource.
8. Audit records retain the stable principal reference, actor type, client ID, tenant/project context, authorization decision, and correlation ID without storing bearer tokens or raw credentials.

**Consumer adapter contract**
- Backend: retain the existing service-token path for explicitly configured machine-to-machine clients during migration; add a separate OIDC verifier and user-principal context only after issuer discovery/JWKS and membership authority are available. Never infer an end-user identity from the static token.
- MCP Hub: distinguish its Backend service credential from the initiating user. If delegated user context is later supported, use a resource-specific token or token exchange with explicit audience and scopes; never forward a bearer token indiscriminately.
- Chat-gpt: replace the 503 authorization placeholder only when the upstream identity provider, login callback, account-linking policy, consent, CSRF/state/nonce validation, and durable identity mapping are implemented and tested. Keep the current fail-closed behavior until then.
- The-Brain: replace or isolate the local HS256 trust domain only after a real issuer and verifier adapter exist. Continue deriving role, org, project, and membership from SQLite. Keep the local secret independent; no cross-service secret sharing.
- Security Engine: consume a narrowly scoped service identity for machine operations and independently verify signed evidence; it must not become an implicit identity issuer or inherit authorization from a caller's assertion.

### 11.4 Atomic rollout sequence and hard gates

| Phase | Change | Required evidence | Stop condition |
|---|---|---|---|
| I0 — issuer inventory | Identify and approve the actual issuer, operator, domain, account recovery, key custody, and environments. | Issuer ownership and operational controls documented; discovery endpoint and JWKS/introspection behavior independently checked. | No issuer or unclear key custody: stop. |
| I1 — contract conformance | Add shared positive/negative conformance vectors for issuer, audience, signature, time claims, key rotation, revocation, and token type. | Same vectors pass in every consumer adapter; wrong audience and wrong issuer are rejected. | Any consumer accepts a token another rejects: stop. |
| I2 — principal mapping | Establish immutable `(iss, sub)` mapping and explicit human/service principal separation. | Duplicate email, changed email, deleted user, cross-tenant collision, and account-linking tests. | Email-based implicit account merge: stop. |
| I3 — authorization parity | Connect each service to authoritative tenant/project membership and role lookup. | Cross-tenant, unassigned project, revoked membership, downgraded role, stale cache, and race tests. | Caller-controlled role or stale membership permits access: stop. |
| I4 — shadow verification | Verify new identity in parallel without granting new access; compare decisions with current policy. | Redacted decision parity report, no token/secret leakage, bounded failure metrics. | Any unexplained allow/deny divergence: stop. |
| I5 — controlled cutover | Enable one consumer at a time behind an explicit rollback switch. | Staging end-to-end test, rollback rehearsal, audit completeness, incident/recovery runbook. | No production cutover until all prior gates are evidenced and separately authorized. |

### 11.5 Required cross-repository conformance tests

1. A token signed by the configured issuer but with the wrong audience is rejected by every consumer.
2. A token from a different issuer, unknown key ID, disallowed algorithm, malformed key, expired token, future `nbf`, future `iat`, or excessive lifetime is rejected.
3. Rotation accepts the old key only during the explicitly bounded overlap and rejects it after retirement; rollback to an older keyset revision is rejected.
4. Revocation and membership changes take effect within the documented maximum cache interval; tests include a long-running process and concurrent role/membership mutation.
5. The same human subject cannot cross organizations by changing tenant/project selectors or identity headers.
6. A service principal cannot invoke human-only actions, and a human token cannot silently impersonate a service principal.
7. No raw bearer token, signing secret, refresh token, or authorization code appears in logs, audit rows, test artifacts, or error responses.
8. The complete composed test uses exact pinned commits of Backend, MCP Hub, Chat-gpt, The-Brain, and Security Engine adapters; a repository-local green CI is not a substitute.

### 11.6 Current status and safe next action

**Identity federation remains UNKNOWN / NOT IMPLEMENTED / NOT READY FOR CUTOVER.** The current fail-closed Chat-gpt authorization placeholder and The-Brain's local HS256 verifier are safer than a fabricated common issuer. The next code change must wait for an actual issuer and its operational ownership; otherwise the implementation would manufacture a trust root without custody, recovery, or independent verification.

Until then, the safe work is contract conformance tests and adapter isolation. No production secret changes, user migration, token exchange, key rotation, merge, or deployment is authorized by this design.


## 12. New adapter-boundary verification — 2026-12-19

This section records two narrowly scoped tests added after the identity-federation design. They improve the proof boundary without claiming that an issuer or end-user federation exists.

### 12.1 Backend static service-token boundary — PR #61

- Repository: `mohammadrezayaghoobi123-dev/Master_Brain`
- PR: `https://github.com/mohammadrezayaghoobi123-dev/Master_Brain/pull/61`
- Exact head: `6ff0bdb035a39fffbab13d7246bf6213c3af8de1`
- New file: `infra/test/auth-boundary.test.js`
- Exact-head Runtime Build and Contract CI: `50517203171` — success.
- Exact-head Org Policy: `50517203219` — all jobs and gate passed.
- Exact-head Quality Gate: `50517203177` — passed.
- Exact-head PR Quality Checks: `50517203200` — passed.
- Runtime CI reported 38 tests, 38 passed, 0 failed. It also passed disposable PostgreSQL integration, production dependency audit, Docker Compose validation, production container build, and container smoke test.

The tests freeze the existing Backend middleware as a static service-token boundary. They prove missing/malformed credentials fail closed and caller-provided identity/tenant/project/role headers do not create `req.user`, `req.auth`, `req.principal`, or `req.tenant` context. This is deliberately test-only: no OIDC implementation, user identity, schema, runtime behavior, or secret configuration was added.

### 12.2 MCP Hub cross-origin redirect credential isolation — PR #85

- Repository: `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub`
- PR: `https://github.com/mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub/pull/85`
- Exact head: `518e755ab8c633cab697a24bebb212b99164fcfb`
- New regression: `tests/brain-client-redirects.test.ts`
- Exact-head Hub CI run `50517401239`: Node 22.14, 24, and 26 all passed native SQLite smoke tests, unit tests, and build; npm moderate-plus audit passed. Node 24 reported 260 passed, 1 skipped.
- Exact-head real Hub-to-Backend integration run `50517401260`: passed. It checked out immutable Backend main `489d086d38f46165084c7b6c5bf918be83f9fa0a`, initialized isolated PostgreSQL, and passed the real Hub client integration including concurrent idempotent replay, payload conflict, post-commit response loss, process restart durability, reads, auth rejection, and delete.

The new real-socket test proves the configured Backend service Bearer credential reaches the intended first hop but is not forwarded by Fetch to a different origin after a read-only GET redirect. Existing behavior remains: GET may follow redirects; writes do not. This protects the service credential in transit but does not replace correct Backend URL pinning, and it is not user SSO.

### 12.3 Updated evidence interpretation

These tests close two specific adapter-boundary proof gaps:
1. Backend's static token is not an implicit end-user identity or a carrier for caller-controlled role/tenant headers.
2. Hub's configured Backend service credential is not forwarded to a cross-origin redirect target by the tested Fetch runtime.

They do **not** close the central federation blocker. There is still no configured and operationally owned OIDC issuer, no shared `(iss, sub)` principal registry, no cross-service delegated-user authorization, and no composed end-to-end test spanning all active PR heads. Hub's real integration remains pinned to Backend `main`, not a composed PR stack. System disposition remains **PARTIALLY VERIFIED / NOT END-TO-END INTEGRATED / NOT PRODUCTION-READY**.


## 13. Chat-gpt OAuth fail-closed regression and dependency advisory — 2026-12-19

### 13.1 OAuth authorization endpoint regression — PR #756

- PR: `https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/756`
- Exact head: `3f5df7dc4e786a7f5969ef7b836b5124c1dba2d4`
- Base: PR #757 security branch `security/semver-redos-patch-20261219`, exact base SHA `1cd1bb8ce18fe75bd61f775ddeeff38aa3e89358`.
- Exact-head Connector CI run `50518133597`: passed. npm audit reports 0 vulnerabilities; Node and Vitest suites passed; syntax/Wrangler checks and production/staging dry-runs passed.
- New test pins `GET /authorize` to HTTP 503, `Cache-Control: no-store`, no redirect, and no resource-handler invocation until interactive identity is configured.
- Full History Secret Scan run `50518133536` was still running when this record was written. An earlier attempt on the unpatched main base failed before tests because the base dependency audit found the semver advisory; that attempt is superseded by this stacked exact-head CI result. No deployment occurred.

This is a fail-closed regression test only. The OAuth provider still has no configured interactive identity provider; no login or token issuance was implemented.

### 13.2 semver ReDoS dependency remediation — PR #757

- PR: `https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/757`
- Exact head: `1cd1bb8ce18fe75bd61f775ddeeff38aa3e89358`
- Changes: npm override and lockfile pin from vulnerable `semver 7.8.5` to patched `7.8.6`; no application code changed.
- Connector CI run `50517913462`: passed; npm audit reports zero vulnerabilities, 220 Node tests and 191 Vitest tests passed, syntax/config checks and both Wrangler dry-runs passed.
- Full History Secret Scan run `50517913474`: failed because the reachable Git history contains 17 `generic-api-key` baseline findings across older commits and paths. These are historical scanner findings, not introduced by the semver patch; they are **not yet adjudicated as false positives or confirmed secrets**. Do not blanket-allowlist them. Each finding requires identity-bound review; confirmed credentials require revocation/rotation, while false positives require narrowly scoped, exact-evidence allowlisting.

### 13.3 Current cross-repository implications

1. The OAuth authorization endpoint is now explicitly protected by a regression test that prevents accidental conversion of a 503 placeholder into an unverified login flow.
2. The semver audit blocker is patched on PR #757, and PR #756 is stacked on that patch so its CI can execute with zero known npm advisories.
3. Chat-gpt full-history secret hygiene remains a separate security blocker. The 17 historical findings must be triaged before the secret-scan gate can be treated as clean.
4. Neither PR establishes the missing operational OIDC issuer, common principal registry, delegated-user authorization, or full composed integration across all project repositories.

Disposition remains **PARTIALLY VERIFIED / NOT END-TO-END INTEGRATED / NOT PRODUCTION-READY**.


## 14. Chat-gpt full-history secret scan remediation — 2026-12-19

### 14.1 Exact historical finding adjudication

Chat-gpt PR #758 (`security/gitleaks-exact-baseline-exceptions-20261219`) pins the 17 generic-api-key findings emitted by the full-history scan to exact commit, path, and complete source-line identities. Source inspection classified the values as public Git object/commit metadata, SHA-256 rule fingerprints, schema identifiers, or synthetic test/idempotency fixtures. No credential value is copied into this design record.

One remaining finding at `95910c4e8fce4906359eda2593573464c79f88ea:cloud-engineering-connector/identity/tenant-directory-signer-assertion.js:222` was verified against source context: `claimKeys` is a local array-name selector for strict claim-schema validation, not secret material. It is now covered by one additional exact historical exception.

### 14.2 Exact-head evidence

- PR #758 head: `c47656cc99e6cd99f9b2eaaae1302dae73a49cbf`.
- Gitleaks Allowlist Integrity run `50526773210`: success.
- Full History Secret Scan run `50526773204`: success; PR diff and all-ref scans reported no leaks.
- Merge-resolution scan: 248 merges observed, 247 eligible, 0 unsupported, 0 unscanned.
- The orchestrator explicitly reports `NECESSITY_NOT_RUN: UNKNOWN`: the independent full-coordinate oracle and reviewed legacy allowlist-necessity matrix are not implemented. Therefore this is a clean scan under exact current policy, not proof that every historical exception is necessary.

### 14.3 Security PR stack

To make downstream CI consume the same reviewed baseline without duplicating or weakening it, the branches were rebased into a dependency chain:
1. PR #758 — exact historical Gitleaks exceptions; base `main`.
2. PR #757 — semver 7.8.6 dependency remediation; base PR #758 branch; exact head `66cab0feaf61a7635c79c05ed5f1fc1e36d97b97`. Connector CI run `50527046843` passed; Gitleaks Allowlist Integrity run `50527046836` passed; Full History scan `50527046896` was pending at record time.
3. PR #756 — OAuth `/authorize` fail-closed regression test; base PR #757 branch; exact head `c74cc81fedbe28d6284a7da4ecc39a27ad7a4d05`. Connector CI `50527087865` and Full History scan `50527087765` were pending at record time.

No PR was merged and no deployment or production mutation occurred.


### 14.4 Downstream stack exact-head verification

After the rebase, both downstream PRs now pass their full-history scans against the same Gitleaks baseline:
- PR #757 head `66cab0feaf61a7635c79c05ed5f1fc1e36d97b97`: Connector CI `50527046843` passed (220 Node tests, 191 Vitest tests, Wrangler dry-runs); Full History Secret Scan `50527046896` passed with no leaks.
- PR #756 head `c74cc81fedbe28d6284a7da4ecc39a27ad7a4d05`: Connector CI `50527087865` passed (221 Node tests, 191 Vitest tests, zero npm audit vulnerabilities, Wrangler dry-runs); Full History Secret Scan `50527087765` passed with no leaks.
- PR #756's diff against PR #757 is verified to contain exactly one file: the OAuth fail-closed regression test.
- For both scans, merge-resolution coverage was 248 observed / 247 eligible / 0 unsupported / 0 unscanned. Both retain `NECESSITY_NOT_RUN: UNKNOWN`.

These results validate the stacked CI composition of the Gitleaks baseline, semver patch, and OAuth regression test in Chat-gpt. They do not prove the entire Master Brain multi-repository system is composed or deployed.


## 15. Chat-gpt stacked PR dependency reconciliation — 2026-12-19

### 15.1 Canonical branch chain

The active Tenant Registry → Directory → Scheduler → Validation → Ledger work is not a flat set of independent PRs. Its dependency chain is:

`#611 → #612 → #618 → #683 → #705 → #725 → #730 → #746`

PR #753 is a parallel Registry-reservation integration branch based on PR #683.

### 15.2 Base pointers refreshed

- PR #612 base now points to current PR #611 head `c953b6ba5b47048927cd7dc8eb5112607bca5fcb`; GitHub reports mergeable/clean.
- PR #683 base now points to current PR #618 head `810df4e24c08ab56c71a985c0a4973a34862d9a4`; GitHub reports mergeable/clean. Exact-head checks on PR #683 head `47003b7cbfa206534baffe95cb0910a2c99d5e97` were previously successful: Connector CI, Gitleaks Allowlist Integrity, and Full History Secret Scan.
- PR #705 base now points to current PR #683 head `47003b7cbfa206534baffe95cb0910a2c99d5e97`; GitHub reports mergeable/unstable. Its previous full-history scan on head `1729d16f6370aab5667eef9b63cc3b7ab9beb69d` failed on four historical findings. The updated merge ref has not yet been rerun against the newer PR #758 baseline.
- PR #725 remains based on PR #705 head `1729d16f6370aab5667eef9b63cc3b7ab9beb69d`; PR #730 remains based on PR #725 head `811de78ddf2869bc4dd1a245b7cde49fc2286363`; PR #746 remains based on PR #730 head `7bff1189a01b38b8b5a56b2881d8d261f3f1db9a`.
- PR #746 exact head `2549e91e2ca7bdc53fcfe9475d0f7e9a2da8541b` had successful Connector CI and Full History Secret Scan. Its scan reported no leaks and merge-resolution coverage 242 observed / 241 eligible / 0 unsupported / 0 unscanned; necessity proof remains unknown.

### 15.3 Parallel Registry reservation branch remains blocked

PR #753 base was refreshed to current PR #683 head `47003b7cbfa206534baffe95cb0910a2c99d5e97`, but GitHub still reports `mergeable_state=dirty`. Its head parent is `4403359141d345fbd28e1e7531816861af30770d`; the current base contains eight commits not in that parent. Conflicting surfaces include TenantDirectory implementation/tests, lockfile/dependency state, and Gitleaks policy/validator files. Earlier PR #753 CI and Gitleaks results are from the old base and do not validate the current merge ref. A three-way rebase and conflict resolution are required before revalidation.

### 15.4 Integration disposition

Base pointers for PRs #612, #683, and #705 are synchronized; PR #753 is still conflict-blocked. All these PRs remain open and draft. The chain is not merged, deployed, or proven end-to-end. PR #758 → #757 → #756 is a separate verified security stack and has not yet been composed into the older Tenant Registry/Directory chain. The next safe integration step is a deliberate three-way reconciliation of PR #753 and a fresh exact-head scan/test pass for PR #705; do not merge any parent stack merely because its individual PR checks are green.


## 15.5 PR #753 conflict reconciliation and exact-head evidence

PR #753 was reconciled with current PR #683 head `47003b7cbfa206534baffe95cb0910a2c99d5e97` using merge commit `b5df59f0f53a6e037ec15f0fc813528c7c87e62a` (two parents: prior PR #753 head and current PR #683 head). The merge tree preserves:
- PR #683's Lease-renewal timestamp fix and patched semver 7.8.6;
- PR #683's current Gitleaks baseline and validator, rather than replaying obsolete duplicate exception edits from the older PR #753 branch;
- PR #753's historical reservation assertion verifier, historical/live reservation readers, tenant-scoped adapter methods, and regression tests.

The resulting PR #753 diff is reduced to four functional files. GitHub reports mergeable=true; PR remains open/draft/unmerged.

Exact-head CI at `b5df59f0...`:
- Connector CI `50538411333`: success; Node 328/328, Vitest 477/477, two additional Cloudflare groups 10/10 each, npm audit and Wrangler/syntax checks passed.
- Full History Secret Scan `50538411357`: success; 249 merge resolutions covered, 248 eligible, 0 unsupported, 0 unscanned; no leaks in PR diff or fetched refs.
- `NECESSITY_NOT_RUN: UNKNOWN` remains explicit. Staging post-deploy smoke was skipped; no deployment occurred.

This proves the isolated Registry reservation feature branch composes with the current Scheduler/Directory parent at CI level. It does not prove that the Ledger consumes this new historical reservation reader, nor that the full Task Admission → Registry → Directory → Ledger → Scheduler flow is end-to-end complete.


## 16. Ledger terminal receipt still does not consume historical Registry proof

A source-level cross-check of Chat-gpt PR #746 head `2549e91e2ca7bdc53fcfe9475d0f7e9a2da8541b` against reconciled PR #753 head `b5df59f0f53a6e037ec15f0fc813528c7c87e62a` found a remaining integration seam:

- PR #753 now exposes TenantDirectory `getHistoricalRegistryAdmissionReservation` and `getRegistryAdmissionReservation`, including tenant-scoped adapter methods. Its exact-head CI and full-history scan pass.
- PR #746 Ledger `createTask` persists `registry_linkage_digest` in the Task Admission Receipt and `task.admitted` event, and rejects digest substitution/removal on idempotent replay.
- However, PR #746 `getTerminalTaskReceipt` currently builds receiptVersion 2 from Task/Admission/CompletionReview fields only; its canonical payload omits `registryLinkageDigest` and does not query TenantDirectory's historical reservation reader.
- PR #746 `tenant-registry.js::resolvePermitAdmission` validates that Task terminal receipt and separately validates the Directory Registry operation terminal receipt/ACK, but it does not prove that the exact Task Admission Receipt is linked to the exact Registry operation/outbox/claim generation.

**Disposition:** Registry admission creation and digest propagation are implemented, but Registry-linked terminalization is not yet fully bound. This is a real cross-domain proof gap, not a documentation-only concern.

**Next atomic implementation slice (not yet implemented):**
1. In Ledger `getTerminalTaskReceipt`, for a Registry-linked Task, load the TenantDirectory historical reservation by exact `admissionId + tenantId`; require `found && valid`, exact tenant/project/task scope, and equality between the recomputed historical `registryLinkageDigest` and the immutable Ledger Admission Receipt digest.
2. Include the verified linkage digest in the Ledger terminal receipt canonical payload and digest. A Registry-rooted Task with missing linkage or unavailable/mismatched Directory proof must fail closed; ordinary non-Registry Task receipts retain their existing contract.
3. Update TenantRegistry `resolvePermitAdmission` to require and digest-bind the Registry linkage field for Registry-rooted admissions before accepting the Directory ACK and releasing the Scope Lock.
4. Add hostile integration tests for missing proof, wrong admission ID, cross-tenant/project/task mismatch, altered digest, revoked key, verify-only historical key, and valid terminal replay after the claim lease expires.
5. Run exact-head Connector CI and Full History Secret Scan. No Merge/Deploy or Production changes.

This work must be implemented as a new stacked feature branch after a focused red-green test cycle; do not silently broaden PR #753 or rewrite the existing PR #746 branch. The current PR #746 and PR #753 remain Draft/Open/Unmerged.
