# Master_Brain Repository Quick Start

## Repository purpose

Master_Brain is an organization-level repository for policies, templates, governance documentation, capability definitions, and CI enforcement scripts. It is not a user-facing application or a deployed runtime service. There is no login page, dashboard, hosted API, or product UI to configure in this repository.

The repository boundary and deployment status are defined in [PROJECT_BRIEF](../docs/PROJECT_BRIEF.md). Deployment is not applicable to this governance repository.

## Before making a change

1. Read [PROJECT_BRIEF.md](../docs/PROJECT_BRIEF.md) and [PROJECT_STATE.md](../PROJECT_STATE.md).
2. Review [ops/POLICY.md](../ops/POLICY.md) and the relevant contract in `CONTRACTS/`.
3. Check whether the proposed change touches a frozen API, database, authentication, or core data-model decision. Do not change a frozen contract without the explicit authorization required by `PROJECT_STATE.md`.
4. Trace the change to its capability and test-plan entries before implementation.
5. Keep evidence, assumptions, unresolved questions, and release blockers distinct. Do not mark an unverified requirement complete.

## Local validation

Use Python 3.11, matching the repository CI runtime. From the repository root, run the applicable checks:

```bash
python -m unittest discover -s tests -v
python scripts/ci/check_structure.py
python scripts/ci/check_project_brief.py
python scripts/ci/check_capabilities.py
python scripts/ci/check_test_plan.py
python scripts/ci/scan_secrets.py --root .
python scripts/quality_gate.py --ci
python scripts/ci/check_production_checklist.py --file PRODUCTION_CHECKLIST.md
```

The capability and test-plan checks require PyYAML. Install it in an isolated development environment when it is not already available.

A failing production checklist is a release blocker, not a documentation-only warning. Resolve each applicable item with evidence; do not bulk-check items or change the gate to obtain a green result.

## Pull request workflow

- Keep changes narrowly scoped and use a dedicated branch.
- Include the exact validation commands, results, and commit SHA in the pull request.
- Request review from an authorized reviewer who is independent of the change author.
- Resolve review threads and rerun checks after the final code change.
- Do not merge while required checks, policy decisions, security remediation, or review approvals remain outstanding.

## Documentation scope

This quick start describes repository contribution and validation only. It intentionally contains no application screenshots, sample login instructions, fabricated support contacts, or deployment steps because those product surfaces are not part of the repository's declared scope.
