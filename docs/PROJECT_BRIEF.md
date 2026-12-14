# PROJECT_BRIEF: Master_Brain

> Governance root and Brain API runtime for the Activi-AI organization.

## 1. Project Overview

| Field | Value |
|---|---|
| **Name** | Master_Brain |
| **Owner** | Denis Selmanovic (as currently recorded; ownership confirmation is outside this source audit) |
| **Status** | active |
| **Criticality** | CRITICAL |

## 2. Purpose

Master_Brain contains both governance assets and the Brain API runtime:
- Organization policies, templates, CI enforcement and project documentation.
- Capability definitions and test requirements.
- Brain HTTP API in `infra/`, backed by PostgreSQL.
- Runtime Docker Compose configuration, database initialization/migrations and runtime tests.

The API runtime is source-implemented in this repository. This brief does not assert that a staging or production deployment is live.

## 3. Architecture

### Repository structure

```
Master_Brain/
├── docs/                 # Architecture, project, audit and contract documentation
├── ops/                  # Policies and runbooks
├── scripts/ci/           # Governance/CI enforcement scripts
├── capabilities.yml      # Declared capabilities and test requirements
├── .github/workflows/    # Governance and runtime CI
└── infra/
    ├── src/              # Express Brain API and auth middleware
    ├── migrations/       # Additive PostgreSQL migrations
    ├── test/             # Unit and PostgreSQL integration tests
    ├── init.sql          # Fresh database initialization
    ├── docker-compose.yml
    ├── Dockerfile
    └── package.json      # brain-api runtime package
```

### Implemented runtime stack (source-level)

- **Runtime:** Node.js, JavaScript, Express.
- **Database:** PostgreSQL 16 in CI; SQL migrations and parameterized queries.
- **Persistence:** canonical `brain_entries` plus separate legacy `memory` storage.
- **Authentication:** static Bearer token from `API_TOKEN`, fail-closed at startup.
- **Operational middleware:** rate limiting, configurable CORS, Pino request logging, JSON validation and graceful shutdown.
- **Packaging:** Dockerfile and Docker Compose under `infra/`.
- **CI:** GitHub Actions; runtime workflow provisions disposable PostgreSQL, runs integration tests, audits production dependencies, validates Compose, builds the image and smoke-tests the container.
- **Governance scripts:** Python 3.x and GitHub Actions.

### MCP consumer

`Master-Brain-MCP-Hub` is a separate MCP client/edge. It calls this repository's Brain API using `BRAIN_API_URL` and a Bearer credential (`BRAIN_API_KEY`, matching runtime `API_TOKEN`). Auto-Memory is explicit: the caller must invoke `brain_observe`; it is not passive transcript capture.

## 4. Capabilities

See `capabilities.yml`. At the currently inspected revision it declares `policy_enforcement` and `template_provision` only. The implemented Brain API runtime is not yet registered there; do not infer that its capability metadata or required test tags have been approved merely because runtime code and CI exist.

## 5. HTTP Endpoints

The source implements two distinct API surfaces:

| Endpoint | Method | Auth | Purpose |
|---|---|---|---|
| `/health` | GET | None | Runtime/database readiness |
| `/api/brain/health` | GET | None | Canonical Brain API/database readiness |
| `/api/brain/entries` | POST | Bearer | Create canonical BrainEntry |
| `/api/brain/recent` | GET | Bearer | Recent canonical entries |
| `/api/brain/search` | GET | Bearer | Keyword/hybrid search; semantic returns 501 until implemented |
| `/api/brain/stats` | GET | Bearer | Canonical entry statistics |
| `/api/brain/entries/:id` | DELETE | Bearer | Delete canonical entry by UUID |
| `/memory/*` | GET/POST/DELETE | Per route | Legacy Memory API; separate schema and compatibility surface |

Canonical BrainEntry records and legacy memory records are stored separately. No automatic cross-surface synchronization, unified deduplication, or migration is implied.

## 6. Dependencies and Interfaces

### Internal repository interface
- `Master-Brain-MCP-Hub` consumes the Brain API over HTTP.
- The API uses PostgreSQL as its persistence layer.
- GitHub Actions validates governance and runtime changes.

### Runtime dependencies
- Node.js and npm.
- PostgreSQL.
- Docker Engine / Docker Compose for the documented container workflow.
- GitHub Actions for CI.

## 7. Deployment and Operational Status

| Environment | URL | Evidence status |
|---|---|---|
| Local/container | Configured through `infra/docker-compose.yml` | Documented; not independently run in this audit |
| CI | Disposable PostgreSQL + built container | Runtime CI workflow exists; exact PR runs are tracked separately |
| Staging | Not recorded here | UNKNOWN |
| Production | Not recorded here | UNKNOWN |

A successful CI container smoke test is not evidence of a live production deployment. Before any production-readiness claim, identify the deployed URL/environment/owner and prove deployed image digest ↔ immutable source SHA; verify secrets, TLS/proxy topology, backup/restore, monitoring, migration state and rollback.

## 8. Known Limitations

- Semantic retrieval is not implemented; semantic search returns `501 SEMANTIC_SEARCH_UNAVAILABLE`.
- Runtime authentication is a static shared API token; per-user identity, scoped authorization and token rotation workflows are not established by this brief.
- Hub Auto-Memory requires explicit invocation.
- The canonical and legacy data surfaces remain separate.
- Runtime source/CI existence does not establish a deployed service or production approval.

## 9. Contact

- **Owner:** Denis Selmanovic (as currently recorded)
- **Email:** denis@activi.io
