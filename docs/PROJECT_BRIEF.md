# Project Brief: Master_Brain

> As-built repository snapshot: 2026-12-02. This describes observable source and CI evidence; it does not grant product-scope, API, data-model, authentication, or production-release approval.

## 1. Project Overview

| Field | Value |
|---|---|
| Name | Master_Brain |
| Owner | Existing repository metadata record; current authority not independently verified |
| Status | Active repository; production readiness not approved |
| Criticality | Critical, as recorded in repository metadata |

## 2. Purpose

The repository contains organization-wide policies, templates, CI/CD enforcement, capability and test-plan definitions, and an executable persistent-memory API under `infra/`. The current source therefore implements both governance tooling and a runtime service. Older documentation describing this repository as policy-only and as having no runtime service is not an accurate description of the current source tree.

This is an as-built statement only. It does not resolve who has authority to approve product scope or alter the frozen API, database, authentication, or core data-model contracts.

## 3. Repository Responsibilities

- Governance and policy: `ops/`, `policies/`, `kb/`, and repository policy documents.
- CI and release controls: `.github/workflows/`, `scripts/ci/`, and quality-gate scripts.
- Runtime service: `infra/src/`, a Node.js/Express API backed by PostgreSQL.
- Runtime operations: `infra/Dockerfile`, `infra/docker-compose.yml`, `infra/init.sql`, and `infra/.env.example`.
- User setup: `guides/QUICK_START.md` documents local API setup; it explicitly does not describe a browser dashboard or login UI.

## 4. Runtime Architecture

The observed container build uses Node.js 26 on Alpine. The runtime package pins Express 4.22.3, express-rate-limit 8.7.5, pg 8.23.1, Pino 10.4.0, and swagger-ui-express 5.0.1. PostgreSQL 16 is the database image in the supplied Compose configuration.

The API uses a PostgreSQL connection pool with bounded connection and statement settings. JSON request bodies are limited to 1 MB. Rate limiting is applied to both the legacy Memory and canonical Brain route families. CORS is deny-by-default unless origins are configured.

## 5. Observed HTTP Surface

| Method | Path | Authentication | Purpose |
|---|---|---|---|
| GET | `/health` | None | Database-aware service health |
| GET | `/api/brain/health` | None | Canonical Brain API health |
| GET | `/api-docs` | None | Swagger UI |
| POST | `/api/brain/entries` | Bearer token | Create canonical BrainEntry |
| GET | `/api/brain/recent` | Bearer token | Read recent canonical entries |
| GET | `/api/brain/search` | Bearer token | Search canonical entries |
| GET | `/api/brain/stats` | Bearer token | Canonical storage statistics |
| DELETE | `/api/brain/entries/:id` | Bearer token | Delete canonical entry |
| POST | `/memory/append` | Bearer token | Append legacy Memory record |
| GET | `/memory/recent` | Bearer token | Read recent legacy Memory records |
| GET | `/memory/search` | Bearer token | Search legacy Memory records |
| GET | `/memory/stats` | Bearer token | Legacy Memory statistics |

On current `main` at `a2ac64f2b6d602059f7a3b2c9f31c7a4e6bc8104`, `Idempotency-Key` is an optional extension for canonical BrainEntry POST: when supplied, receiver-side replay protection is applied; when omitted, the documented create request is accepted without that replay receipt. The governance PR branch was compared with current main immediately before this documentation refresh: **41 commits ahead / 0 behind**. Its `infra/src/index.js` blob is byte-identical to current main, including the optional-header behavior. The earlier branch-divergence warning is stale and no longer applies. Keep the PR Draft until fresh exact-head CI and all release/authority gates are satisfied.

## 6. Persistence Boundaries

The schema keeps the legacy Memory surface and canonical BrainEntry surface separate:

- `memory` and `memory_idempotency` store legacy Memory records and their replay receipts.
- `brain_entries` and `brain_entry_idempotency` store canonical BrainEntry records and their replay receipts.

These are separate tables and idempotency namespaces. No unified-store migration, cross-surface synchronization, or reconciliation of existing rows is established by the current evidence.

## 7. Authentication and Security Boundaries

Protected routes use a single shared Bearer token supplied through `API_TOKEN`. Startup fails when that configuration is missing, empty, or padded with surrounding whitespace. The comparison uses a timing-safe byte comparison. The current mechanism does not establish per-user identity, token expiry, role-scoped access, or key rotation.

The runtime redacts authorization, cookie, API-key, and idempotency-key headers from structured request logs. Production CORS origins, reverse-proxy client identity, live secret configuration, DNS/TLS, monitoring, external backup, restore, and disaster-recovery behavior have not been independently verified.

## 8. Deployment State

The supplied Compose file starts PostgreSQL 16 and the API locally. The API port is published on loopback at `127.0.0.1:8080`; the Quick Start guide describes this local setup. No live Staging or Production deployment, production database, production URL, or production traffic topology is evidenced here.

## 9. Contract and Authority Boundary

`CONTRACTS/api_contract.md` and `CONTRACTS/data_contract.md` still contain generic template sections and placeholders. `PROJECT_STATE.md` is being reconciled with observed source in this candidate branch.

The repository's freeze rule remains in force for API paths and names, database tables and fields, authentication, and core data models. This documentation repair does not modify those contracts or authorize a runtime/API/schema/auth redesign. Resolve the ownership and scope discrepancy through the repository's required authority process before any such change.

## 10. Verification and Release Status

- The main checklist source contains 120 actual Markdown tasks; current main has 0 completed and 120 open.
- The fail-closed production-readiness job correctly remains blocked while those tasks lack evidence. No checklist items are checked or waived by this documentation change.
- Quality Gate run `46874291185` passed on main commit `a2ac64f2b6d602059f7a3b2c9f31c7a4e6bc8104`.
- The latest inspected root CI run on that main SHA, `46892192576`, failed, but GitHub returned no job records; the cause remains UNKNOWN and is not described as a successful CI result.
- Runtime Build and Contract CI run `46892196352` passed on the exact current main SHA `a2ac64f2b6d602059f7a3b2c9f31c7a4e6bc8104`: **34 tests passed / 0 skipped**, PostgreSQL 16 integration/migrations, dependency audit with 0 vulnerabilities, Compose runtime-setting mapping assertions, Docker build, and container health smoke. This proves only the disposable CI environment, not a live deployment.
- On the pre-refresh governance PR candidate `3634cb6af1ddc554fd4f651d94dc0f0a3beaab36`, Runtime CI `46916580226`, Quality Gate `46916580274`, and PR Quality `46916580344` passed; the root Production Checklist and organization Production Readiness gates correctly failed on 120 open items. The docs-only refresh triggers new exact-head runs.

**Release decision: NOT APPROVED for Production.** Keep the governance PR Draft until fresh exact-head CI is complete, project-scope authority and frozen-contract consistency are resolved, and the 120-item evidence gate is satisfied.
