# Master_Brain

Master_Brain is the governance and control-plane repository for the Master Brain project. It defines organization-wide policy, architecture, capability declarations, repository standards, CI guardrails, and operational documentation.

The repository also contains a separately managed Brain API Runtime release unit under `infra/`. Its presence does not make the root Governance unit a network service.

## Repository boundaries

### Root Governance unit

- `docs/` — architecture, decisions, contracts, risk records, and project documentation
- `ops/` — organization-wide policies and operational runbooks
- `ops/POLICY.md` and `ops/policy/` — organization-wide policies and access rules
- `scripts/ci/` and `.github/workflows/` — repository governance and CI enforcement
- `capabilities.yml` — declared project capabilities and their evidence requirements

The Root Governance unit does not expose an application HTTP API and does not own Brain API runtime data.

### Brain API Runtime release unit

- `infra/src/` — Brain API application
- `infra/migrations/` and `infra/init.sql` — PostgreSQL schema initialization and migrations
- `infra/test/` — runtime and database contract tests
- `infra/Dockerfile` and `infra/docker-compose.yml` — runtime packaging and local service topology
- `infra/package.json` — runtime package identity and scripts

The Runtime unit has its own package version, build/test lifecycle, database schema lifecycle, and deployment boundary. Runtime deployment is not implied by a Governance change or by a passing CI run.

## Source-of-truth documents

- `docs/PROJECT_BRIEF.md`
- `docs/ARCHITECTURE.md`
- `docs/DECISIONS.md`
- `infra/README.md` — Brain API Runtime operations and current API behavior
- `capabilities.yml`

## Working rules

1. Review `ops/POLICY.md` and the relevant architecture decisions before changing behavior.
2. Keep Governance changes and Runtime changes independently reviewable and releasable.
3. Treat `infra/` as a Runtime release unit, not as the Governance service.
4. Do not infer tenant identity or authorization from caller-supplied metadata.
5. Do not claim cross-service atomicity, tenant isolation, external witnessing, or Production readiness without exact-head evidence.
6. Runtime schema changes require additive migration design, compatibility analysis, backup/rollback planning, and PostgreSQL integration tests.
7. No Main merge or Production deployment is authorized merely by opening or passing a pull request.

## CI boundaries

- Root CI validates Governance repository structure, policy artifacts, contracts, and repository guardrails.
- Runtime CI validates the `infra/` application, PostgreSQL integration, dependency audit, Compose configuration, and container build/smoke behavior.
- These checks are distinct evidence streams. Passing one does not substitute for the other.
