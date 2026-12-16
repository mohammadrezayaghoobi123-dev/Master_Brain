# Phase 01 — Exact-Head CI Evidence

Only results tied to the exact SHA shown are listed as evidence. UNKNOWN and SKIPPED are not PASS.

| Repository / PR | Exact candidate SHA | Workflow / run ID | Result | Test / job evidence |
|---|---|---|---|---|
| Master_Brain PR #52 | `d8a823a852fd66ba23a1e9203ec1256aab55b44e` | Cross-Repository Conformance Gate `49773842736` | PARTIAL / BLOCKED | Unit job PASS: 23 tests, 0 failures, 0 skipped. Conformance job FAIL at private-read preflight; downstream source checkout and verifier steps SKIPPED. |
| Master_Brain PR #52 | same | Runtime Build and Contract CI `49773842785` | PASS | Runtime/auth/PostgreSQL contract job passed; production container build and smoke passed. |
| Master_Brain PR #52 | same | Quality Gate `49773842693` | PASS | Quality gate and secret scan steps passed. |
| Master_Brain PR #52 | same | PR Quality Checks `49773842959` | PASS | Quality-gates job passed. |
| Master_Brain PR #52 | same | org-policy-enforce `49773842862` | PASS | brief, structure, capabilities, testplan and gate jobs passed. |
| Master_Brain PR #52 | same | legacy `.github/workflows/ci.yml` `49773835785` | FAIL / OPAQUE | No job records returned; cause unresolved. |
| Master_Brain PR #21 | `1e693fca2824b90e64d470b5190321a45710c058` | Runtime Build and Contract CI `49669708438` | PASS | 43 tests, 0 skipped; PostgreSQL integration, dependency audit, container build/smoke passed. |
| Master_Brain PR #21 | same | Quality Gate `49669708435`; PR Quality Checks `49669708496`; org-policy-enforce `49669708386` | PASS | All exact-head workflows passed. |
| MCP Hub PR #76 | `3bfbaff21089b09aa425736c17c3e37ad5b5610d` | Master Brain MCP Hub CI `49664210273` | PASS | Eight jobs passed. Typecheck, lint, unit tests, build, Backend integration, process-restart recovery, EAI_AGAIN classification, npm audit and P1 release gate passed. Node 22/26 benchmark steps were SKIPPED; Node 24 benchmark passed. |
| Chat-gpt PR #706 | `d2475e6d2bc2573cf324f2d2c43f273bd490ea07` | Cloud Engineering Connector CI `49670713213` | PASS | 333 Node tests and 475 Vitest tests passed; two focused suites reported 10/10 each. |
| Chat-gpt PR #706 | same | Full History Secret Scan `49670713281` | PASS | Exact-head full-history scan passed. |
| Chat-gpt PR #706 | same | post-deploy-staging-smoke | SKIPPED | No staging deployment or smoke was performed. |
| Chat-gpt PR #683 | `8440c484f0e7f3ed599561228c6209e50be4477d` | Cloud Connector CI `49663726906`; Full History Secret Scan `49663726819`; Gitleaks Allowlist Integrity `49663726936` | PASS | All three exact-head checks passed on PR #683 SHA only. |
| Chat-gpt PR #701 | `5435c7ea2fd9f614b8c40a533e6af0488e413917` | Cloud Connector CI `49673587962`; Gitleaks Allowlist Integrity `49673588025`; Full History Secret Scan `49673587940` | FAIL | npm audit failed; allowlist fingerprint assertions failed; full-history scan reported six baseline findings. |
| Security Engine PR #30 | `890af421d10d6ea9a3e3f466c2e3919caf1a9438` | MBREG1 Cross-Language Parity `49771641957`; Security Engine CI `49771641992` | PASS | Python 3.11.18 and 3.13.17 matrix jobs passed. Parity workflow pins older Chat-gpt SHA `976a7d913fcb6e23c51113f633013203a793c9fe`, not current PR #701. |
| Security Engine PR #29 | `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef` | Security Engine CI `49652173873` | PASS | Exact-head Security Engine CI passed. |

## Exact-head invalidation rules

- Any later commit invalidates the previous SHA's checks for that candidate.
- PR #683 CI is not evidence for PR #706.
- Security Engine PR #30 parity is not evidence for the current Chat-gpt PR #701 head.
- A skipped staging smoke, skipped benchmark, or skipped private checkout is not a successful check.
- Master_Brain PR #52 conformance verifier did not run at the final candidate because credential preflight failed.
