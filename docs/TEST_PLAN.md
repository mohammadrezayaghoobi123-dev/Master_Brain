# TEST_PLAN: Master_Brain

> Testplan für alle Capabilities dieses Repositories.

## Übersicht

| Capability | Mode | Tests | Status |
|------------|------|-------|--------|
| policy_enforcement | N/A | unit, integration | Defined |
| template_provision | N/A | unit | Defined |
| brain_api_runtime | HTTP | unit, http, readback, integration | Defined |

---

## Capabilities

### policy_enforcement

**Beschreibung:** Enforces organizational policies via CI checks

**Mode:** N/A (kein Runtime-Service)

**Required Tests:**
- `unit:` Tests

**Test-Definitionen:**

| Test ID | Kategorie | Beschreibung | Command |
|---------|-----------|--------------|---------|
| unit:check_structure | unit | Prüft check_structure.py Logik | `python -m pytest tests/test_check_structure.py` |
| unit:check_project_brief | unit | Prüft check_project_brief.py Logik | `python -m pytest tests/test_check_project_brief.py` |
| unit:check_capabilities | unit | Prüft check_capabilities.py Logik | `python -m pytest tests/test_check_capabilities.py` |
| integration:full_ci_pipeline | integration | Prüft gesamte CI Pipeline | GitHub Actions Workflow Run |

---

### template_provision

**Beschreibung:** Provides templates for new repositories

**Mode:** N/A (kein Runtime-Service)

**Required Tests:**
- `unit:` Tests

**Test-Definitionen:**

| Test ID | Kategorie | Beschreibung | Command |
|---------|-----------|--------------|---------|
| unit:template_valid_markdown | unit | Templates sind valides Markdown | `python scripts/ci/validate_markdown.py ops/templates/` |
| unit:template_no_todos | unit | Templates haben keine TODO-Marker | `grep -r "TODO" ops/templates/ && exit 1 || exit 0` |

---

### brain_api_runtime

**Beschreibung:** Canonical BrainEntry HTTP API backed by PostgreSQL. The legacy `/memory/*` API and canonical `/api/brain/*` API use separate tables and idempotency namespaces.

**Mode:** HTTP

**Side effects:** true — creates and deletes durable BrainEntry rows.

**Criticality:** BRAIN

**Consumer:** API clients and `Master-Brain-MCP-Hub`.

**Required Tests:**
- `unit:` — fail-closed API token configuration/authentication.
- `http:` — canonical BrainEntry HTTP contract.
- `readback:` — prove persisted row and idempotency receipt by PostgreSQL readback.
- `integration:` — disposable PostgreSQL runtime contract and pinned Hub↔Backend compatibility.

**Test-Definitionen:**

| Test ID | Kategorie | Beschreibung | Command / Evidence |
|---------|-----------|--------------|--------------------|
| unit:api_token_fail_closed | unit | Runtime refuses missing/empty API_TOKEN and rejects invalid Bearer credentials before database access | `node --test infra/test/auth.test.js` |
| http:canonical_brain_entry_contract | http | Exercises POST /api/brain/entries, health, recent, search, stats, DELETE, optional Idempotency-Key compatibility and HTTP status/error behavior | `RUN_DB_INTEGRATION_TESTS=1 npm test --prefix infra` |
| readback:brain_entry_persisted | readback | Reads canonical BrainEntry and idempotency receipt counts from PostgreSQL; verifies replay and conflict do not create extra rows | `infra/test/runtime.integration.test.js` under Runtime Build and Contract CI |
| integration:postgresql_brain_api_contract | integration | Runs runtime/auth/contract tests against disposable PostgreSQL 16 after applying migrations 001 and 002 | Runtime Build and Contract CI; exact main-base run `49293543032` succeeded |
| integration:hub_backend_compatibility | integration | Runs the real Hub BrainClient against an immutable Backend commit and disposable PostgreSQL; covers replay, conflict, response-loss/restart, reads, delete and CORS | Hub PR #77 run `49295439179` succeeded on the current exact pair: Hub main `07c0a5c392a50fbd1b4adde93be033f406e76243` with Backend main `489d086d38f46165084c7b6c5bf918be83f9fa0a`; the workflow verified the Backend SHA, provisioned PostgreSQL 16, ran the real Hub client integration and Backend process restart |

**Status:** Source implementation, PostgreSQL runtime CI and current exact Hub-main↔Backend-main integration are verified in isolated CI. Live deployment identity, production conformance, backup/restore and operational recovery remain UNKNOWN. The Hub's separate npm audit blocker (cross-spawn 7.1.0) is tracked in PR #78 and is not hidden by the passing integration test.

---

## Test-Kategorien Referenz

| Präfix | Bedeutung | Wann Pflicht |
|--------|-----------|--------------|
| `unit:` | Unit Tests | Immer |
| `http:` | HTTP/REST API Tests | mode=HTTP oder mode=BOTH |
| `mcp:` | MCP Protocol Tests | mode=MCP oder mode=BOTH |
| `readback:` | Verification nach Side Effect | side_effect=true |
| `integration:` | Integration Tests | criticality in {HIGH, CRITICAL, MONEY, SECURITY, COMPLIANCE, BRAIN} |
| `e2e:` | End-to-End Journey Tests | consumer includes UI |

---

## Ausführung

### Alle Unit Tests

```bash
python -m pytest tests/ -v
```

### Einzelne Checks

```bash
# Struktur
python scripts/ci/check_structure.py

# Brief
python scripts/ci/check_project_brief.py

# Capabilities
python scripts/ci/check_capabilities.py

# Testplan
python scripts/ci/check_test_plan.py
```

### CI Pipeline (lokal simulieren)

```bash
# Alle Checks nacheinander
python scripts/ci/check_structure.py && \
python scripts/ci/check_project_brief.py && \
python scripts/ci/check_capabilities.py && \
python scripts/ci/check_test_plan.py && \
echo "✅ All checks passed"
```
