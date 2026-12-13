# DECISIONS: Master_Brain

## DEC-001: Monorepo for documentation

**Date:** 2026-01-15  
**Status:** Accepted

Master_Brain is maintained as a single repository.

## DEC-002: No secrets in repository

**Date:** 2026-01-15  
**Status:** Accepted

Secret patterns are excluded from repository content and credentials must remain outside source control.

## DEC-003: Separate Root Governance and Brain API Runtime release units

**Date:** 2026-12-13  
**Status:** Accepted

### Decision

Keep the current physical repository layout, but define two logically and operationally separate release units:

1. Root Governance at repository root.
2. Brain API Runtime under `infra/`.

Root Governance owns policy, architecture, capability declarations, repository standards, and Governance CI. It is not an HTTP application service.

The `infra/` unit owns the Brain API process, its PostgreSQL persistence and migrations, Runtime tests, package version, and container build. It has an independent Runtime release and deployment approval boundary.

### Consequences

- Governance and Runtime changes must be independently reviewable and traceable.
- Root CI and Runtime CI are distinct evidence streams.
- Runtime package/service version, API contract version, database schema version, writer protocol version, and capability-set version must be tracked separately.
- The current shared-token authentication and lack of established Tenant/Project isolation remain explicit limitations; this decision does not implement authorization.
- The MCP Hub remains a separate integration client and does not become the Brain database or Tenant identity authority.
- Cross-service operations do not share one ACID transaction and require durable receipts and reconciliation.

### Explicitly excluded

- Moving `infra/` to a new repository.
- Runtime/API/schema/migration changes.
- Tenant authorization implementation.
- Merge, deployment, or Production changes.

See `docs/PROJECT_BRIEF.md` and `docs/ARCHITECTURE.md`.
