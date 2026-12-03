# Project Brief: Master_Brain

> As-built repository snapshot: 2026-12-03 (PR #2; verified pre-refresh HEAD `1d0e2916`, followed by this evidence-only documentation update). This describes observable source and CI evidence; it does not grant product-scope, API, data-model, authentication, or production-release approval.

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

On current `main` at `489d086d38f46165084c7b6c5bf918be83f9fa0a`, `Idempotency-Key` is an optional extension for canonical BrainEntry POST: when supplied, receiver-side replay protection is applied; when omitted, the documented create request is accepted without that replay receipt. The pre-refresh PR HEAD `1d0e2916d18b6249622a5ec389a3ac2a12b9480a` compared with current main as **75 commits ahead / 0 behind**. Runtime-test changes last occurred at `3483aa539e7c1b2c760066dd39c845ce6171b365`; the current evidence-only documentation commit is its descendant and changes no Runtime policy or current-main code. Keep the PR Draft until release/authority gates are satisfied and the internal hostile-verification record is complete.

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

- Current Backend `main` is `489d086d38f46165084c7b6c5bf918be83f9fa0a`; it was not modified. Pre-refresh PR HEAD `1d0e2916d18b6249622a5ec389a3ac2a12b9480a` compared 75 commits ahead / 0 behind. This evidence-only documentation commit is a child of that HEAD.
- Runtime Build and Contract CI run `47102896533` passed on the exact pre-refresh PR HEAD: **41 tests passed / 0 failed / 0 skipped**, PostgreSQL 16 integration, dependency audit with 0 vulnerabilities, Compose validation, production container build, and container health smoke. The child documentation update does not change Runtime source or test behavior.
- Organization Policy run `47102896447` passed the non-release checks, including **46 Python guardrail tests**; production readiness and the aggregate gate correctly failed because the checklist remains **0 complete / 120 open**.
- Quality Gate run `47102896464` and PR Quality Checks run `47102896451` passed on the same pre-refresh HEAD.
- Root CI run `47102896445` passed the core CI Gate but failed the mandatory checklist and Production Gate on **0 complete / 120 open**. Its root Node Setup, Install, Lint, and Test steps were skipped because no root `package.json` exists. The Runtime package also has no lint script, so this is not evidence that a linter ran; REL-092 and REL-097 remain OPEN.
- Legacy `/memory/search` tests prove q-only substring matching, exact tag matching, conjunctive q-and-tag filtering, prefix rejection, and empty results for non-matching q/tag queries. The integration test process uses a bounded `RATE_LIMIT_MAX=1000`; `auth.test.js` independently tests rate limiting with limit 1 on both route families. No Runtime rate-limit default changed.
- REL-012 remains PARTIAL pending the remaining route/input matrices. REL-016 remains OPEN pending authorized nested metadata bounds. No independent human review is required under the current workflow directive. Internal hostile verification remains PARTIAL; branch protection remains UNKNOWN because the connected permission endpoint returned HTTP 403. The source checklist remains **0/120** and no checkbox has been checked or waived.

**Release decision: NOT APPROVED for Production.** Keep PR #2 Draft/Open until readiness evidence is complete, authority decisions are recorded, internal hostile verification is documented, and real deployment controls are verified.
