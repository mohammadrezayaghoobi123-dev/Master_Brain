# Master Brain Architecture — Repository Boundary

## 1. Architectural Decision

The `Master_Brain` repository contains two logically separate release units:

1. **Root Governance** — policy, architecture, capability declarations, repository controls, and CI governance. It is not an application HTTP service.
2. **Brain API Runtime** — the deployable service in `infra/`, with its own package, PostgreSQL schema lifecycle, tests, and container packaging.

The Runtime remains physically in this repository for now. Physical repository extraction is deferred until ownership, contracts, release controls, and operational dependencies are stable.

## 2. Context

```text
                  Master Brain system
                          |
              +-----------+-----------+
              |                       |
      Root Governance          Domain services
              |                       |
      Policies / contracts      +-----+------------------+
      Capability registry       |                        |
      CI / release guardrails   |                        |
                                v                        v
                       Brain API Runtime         Orchestration system
                         infra/                  Ledger / Scheduler /
                                |                 TenantDirectory
                                v
                           PostgreSQL
                                ^
                                |
                         MCP Hub client
                    (separate repository)
```

This diagram shows ownership and integration context, not a distributed transaction or a complete deployed topology.

## 3. Release Unit A — Root Governance

### Owns
- Organization-wide policy and governance decisions.
- Architecture and cross-repository contract standards.
- Capability declarations and evidence requirements.
- Repository CI, quality gates, and policy enforcement.
- Operational standards and runbooks.

### Does not own
- Brain API HTTP request handling.
- Brain API PostgreSQL records.
- Task, Claim, Lease, Fencing, Scheduler, or Executor state.
- Independent Trust signing keys.

### Release evidence
- Immutable Git commit SHA.
- Applicable root CI checks.
- Policy/structure validation.
- Explicit PR review and authorization.

A successful Governance CI run is not a Runtime deployment or a Production approval.

## 4. Release Unit B — Brain API Runtime (`infra/`)

### Owns
- The Node.js/Express Brain API process.
- Legacy Memory and canonical BrainEntry API behavior.
- Runtime-local PostgreSQL tables and migrations.
- Runtime input validation, authentication middleware, and persistence transactions.
- Runtime tests, container packaging, and health behavior.

### Does not own
- TenantDirectory identity or authorization authority.
- Orchestrator Task, Lease, Claim, or execution state.
- MCP Hub tool registration or model/tool policy.
- Artifact custody outside its own Brain records.
- Independent Witness or Verifier authority.

### Runtime release evidence
- Runtime source commit SHA.
- `infra/package.json` service version.
- API contract compatibility evidence.
- Database migration/schema version and tested upgrade path.
- Runtime unit and disposable-PostgreSQL integration tests.
- Dependency audit, Compose validation, container build, and smoke test.
- Separate deployment authorization and post-deployment evidence.

The current Runtime CI performs build and smoke validation; it does not by itself establish that a Production deployment occurred.

## 5. Cross-Repository Authority Boundaries

| Domain | Authoritative owner | Integration rule |
|---|---|---|
| Governance policy | Root Governance | Domain services consume versioned policy/contract outputs |
| Tenant and Project identity | TenantDirectory | Runtime must verify trusted signed scope assertions before scoped access |
| Task lifecycle | Orchestrator Ledger | Brain API must not create or own Task/Lease state |
| Brain knowledge records | Brain API Runtime | Hub is a client/integration layer, not the database authority |
| MCP tools and adapters | MCP Hub | Tool availability does not confer Tenant or Task authority |
| Artifact content | Artifact Service (planned) | Consumers use immutable references and verified digests |
| Independent checkpoint witnessing | External Independent Trust (planned) | Writer cannot control Witness private keys or rewrite signed checkpoints |

The Artifact Service and External Independent Trust entries are target architecture, not claims of current implementation.

## 6. Current Security and Compatibility Constraints

### 6.1 Authentication and Tenant isolation

The current Brain API uses a shared Bearer API token. The inspected BrainEntry schema does not contain Tenant/Project ownership columns. Caller-supplied `source.user_id` is metadata and cannot establish an authenticated principal.

Consequently, Tenant isolation is **NOT ESTABLISHED** in the current Runtime baseline. Do not expose it as a multi-Tenant authorization boundary until a signed, audience-bound assertion, scoped storage/query enforcement, and hostile cross-Tenant tests are implemented and verified.

### 6.2 Idempotency

Content deduplication and logical request idempotency are separate concerns. A stable operation identifier must survive retries; the receiver binds the idempotency key to a canonical request hash and durable response receipt. Reuse of the same key with a different payload must conflict. A content hash alone is not an operation identity.

### 6.3 Version dimensions

Service package version, API contract version, database schema version, writer protocol version, and capability-set version are independent dimensions. Compatibility must be negotiated or checked explicitly; a package version alone is insufficient.

The current Main baselines show Backend package version `1.0.0` and Hub data-contract version `1.1.0`. This requires source-to-contract alignment review; it is not, by itself, proof of incompatibility.

### 6.4 Distributed effects

Each service owns its local ACID transaction. Cross-service operations require durable intent, Outbox/Inbox, idempotency, immutable receipts, and reconciliation. No cross-service ACID or absolute exactly-once guarantee is assumed.

## 7. CI and Release Separation

| Evidence stream | Validates | Does not prove |
|---|---|---|
| Root Governance CI | Structure, policy artifacts, contracts, repository guardrails | Runtime deployment or data correctness |
| Brain API Runtime CI | Runtime tests, PostgreSQL integration, dependency audit, Compose, container build/smoke | Tenant isolation unless explicitly tested; Production deployment |
| Hub CI/integration | Hub behavior against a pinned Backend candidate | Whole-system Task/Identity/Artifact/Trust integration |
| Production verification | Exact deployed build, migration state, live health and rollback evidence | Must be separately collected; cannot be inferred from candidate CI |

## 8. Change and Rollback Rules

1. Governance-only changes must not silently alter Runtime behavior.
2. Runtime changes must be independently reviewable and tested against disposable PostgreSQL.
3. Schema changes use additive/expand-contract migration design and an explicit rollback/recovery plan.
4. Hub integration tests pin an immutable Backend candidate SHA.
5. A cross-repository contract change must identify producer, consumers, compatibility window, and failure semantics.
6. No merge, live migration, secret rotation, or Production deployment follows automatically from this architecture decision.

## 9. Deferred Decisions

- Tenant assertion issuer, signing-key custody, rotation, and revocation semantics.
- Tenant/Project database isolation strategy and migration of legacy unscoped records.
- Canonical API contract version and compatibility negotiation.
- Artifact Service persistence, retention, and immutable storage policy.
- External Witness protocol, key custody, checkpoint cadence, and verifier independence.
- Whether the Runtime should eventually move to a dedicated repository.

These decisions require evidence and explicit approval before implementation.
