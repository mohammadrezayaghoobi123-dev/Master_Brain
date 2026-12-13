# PROJECT_BRIEF: Master_Brain

> Master_Brain is the governance repository for the Master Brain system and hosts a separately managed Brain API Runtime release unit under `infra/`.

## 1. Projekt-Übersicht / Project Overview

| Field | Value |
|---|---|
| **Name** | Master_Brain |
| **Owner** | Denis Selmanovic |
| **Status** | active |
| **Criticality** | CRITICAL |
| **Repository role** | Governance repository with an embedded, independently managed Runtime release unit |

## 2. Zweck / Purpose

The repository provides two distinct release units with explicit ownership boundaries.

### 2.1 Root Governance unit

The root of this repository owns:
- Organization-wide policies, architecture decisions, and templates.
- Repository standards and capability declarations.
- CI/CD governance and enforcement scripts.
- Documentation, risk records, and verification requirements.
- Cross-repository contract governance.

The Root Governance unit does not expose an application HTTP API and does not own Brain API runtime records.

### 2.2 Brain API Runtime release unit

The `infra/` directory contains a deployable Node.js Brain API Runtime with:
- Express HTTP application under `infra/src/`.
- PostgreSQL persistence and schema initialization.
- Additive SQL migrations under `infra/migrations/`.
- Runtime and PostgreSQL integration tests under `infra/test/`.
- Docker packaging and local Compose topology.
- An independent Node package identity in `infra/package.json`.

The Runtime unit is independently versioned, tested, built, and subject to its own deployment approval. Its physical location inside this repository does not merge its operational lifecycle with Root Governance.

## 3. Architecture and Ownership

| Component | Owns | Does not own |
|---|---|---|
| Root Governance | Policies, architecture decisions, capability declarations, repository guardrails | HTTP runtime, Brain records, Task state |
| Brain API Runtime (`infra/`) | Legacy Memory and canonical BrainEntry persistence, Runtime API behavior, its PostgreSQL schema | Tenant identity authority, Task/Lease lifecycle, Scheduler state, independent Witness keys |
| Master-Brain-MCP-Hub | MCP tools and integration client behavior in its own repository | Backend authorization authority or Brain database ownership |
| TenantDirectory (separate orchestration system) | Tenant/project identity and authorization authority, subject to its implemented contract | Brain API database ownership |
| Orchestrator Ledger (separate orchestration system) | Task state, admission, execution lifecycle and related receipts | Brain knowledge records |

The table describes intended ownership boundaries. It does not assert that every cross-repository integration or authorization path is already implemented or verified.

## 4. Runtime API and Current Security Boundary

The current Runtime exposes legacy `/memory/*` routes and canonical `/api/brain/*` routes. Their persistence surfaces are separate; see `infra/README.md` and the API/data contracts for the exact current behavior.

Current source inspection establishes a shared Bearer API token at the Runtime boundary. It does not establish a verified end-user or Tenant principal. The current BrainEntry schema does not establish Tenant/Project row isolation. Caller-supplied fields such as `source.user_id` are metadata, not authorization evidence.

Therefore:
- Tenant isolation is **NOT ESTABLISHED** by the current shared-token design.
- The Runtime must not infer Tenant or Project scope from caller metadata.
- A future Tenant-aware contract requires a signed, audience-bound assertion verified by the Backend, explicit scoped persistence/query semantics, and hostile cross-Tenant tests.
- No migration or runtime authorization change is part of this repository-boundary decision.

## 5. Release Units and Versioning

| Release unit | Identity/evidence | Release boundary |
|---|---|---|
| Root Governance | Git commit SHA, root CI and policy evidence | Reviewed Governance PR; no application deployment |
| Brain API Runtime | `infra/package.json` service version, source/build SHA, migration state, API compatibility evidence, Runtime CI | Independently reviewed Runtime release and separately authorized deployment |

Required version dimensions for future contract governance:
- `service_version`
- `api_contract_version`
- `db_schema_version`
- `writer_protocol_version`
- `capability_set_version`

These are separate compatibility dimensions. They must not be inferred from one package version. Their complete runtime publication and negotiation are not established by this decision.

The currently observed Backend package version is `1.0.0`; the Hub data contract in its current Main baseline declares `1.1.0`. This is a version-alignment question, not proof of wire incompatibility or compatibility. It requires an explicit source-to-contract comparison before changing either version.

## 6. CI and Deployment

- Root CI validates repository structure, Governance documents, policy artifacts, and applicable release guardrails.
- Runtime CI operates on `infra/`, provisions disposable PostgreSQL for integration tests, runs Runtime tests, audits production dependencies, validates Compose configuration, builds the container, and performs a container health smoke test.
- CI build/smoke evidence is not a Production deployment.
- A Governance PR does not implicitly release the Runtime.
- A Runtime PR does not implicitly change Governance policy.
- Main merge, live migration, credential change, and Production deployment require their own explicit authorization and evidence.

## 7. Transaction and Recovery Boundaries

The Brain API may provide atomicity inside its own PostgreSQL transaction. The repository boundary does not create a distributed ACID transaction across Backend, MCP Hub, TenantDirectory, Orchestrator Ledger, Artifact Service, or Independent Trust.

Cross-service effects must use durable operation identifiers, idempotent receivers, persisted receipts, and explicit reconciliation. Timeouts alone do not prove failure or success. No global exactly-once guarantee is claimed.

## 8. Non-Goals of This Decision

This decision does not:
- Move `infra/` to a new repository.
- Change Runtime source code, API behavior, database schema, or migrations.
- Implement Tenant authorization or multi-Tenant isolation.
- Implement Artifact Service, Witness, or Verifier.
- Resolve the Hub/Backend API contract version alignment.
- Authorize merge, deployment, or Production operations.

## 9. Acceptance Criteria for This Boundary

- Root Governance and Brain API Runtime have separately documented ownership.
- Their CI and release evidence are distinguishable.
- Runtime data and service behavior are not attributed to the Governance unit.
- The current shared-token and missing Tenant-scope limitations remain explicit.
- No cross-service transaction or Production-readiness claim is made without evidence.

## 10. Contact

- **Owner:** Denis Selmanovic
- **Email:** denis@activi.io
