# Root CI Workflow Failure — 2026-12-02

## Finding

The `test` job in the previous `.github/workflows/ci.yml` used `hashFiles('package.json')` in the job-level `if` expression. GitHub Actions does not expose `hashFiles` in `jobs.<job_id>.if`; therefore the job-level condition is not a supported context/function combination. The latest `main` CI run (`46882173253`, commit `a2ac64f2b6d602059f7a3b2c9f31c7a4e6bc8104`) completed with failure while reporting zero jobs, consistent with workflow-evaluation failure rather than a runtime test failure.

## Repair

- Remove the unsupported job-level `hashFiles` expression.
- Detect whether a root `package.json` exists in a regular step after checkout.
- Run root Node.js setup, install, lint, and test steps only when that file exists.
- Run standard-library Python workflow guardrail tests on every CI invocation.
- Make the core aggregate gate run with `always()` and explicitly require every applicable core job result.
- Make the Production Gate run after failed dependencies and explicitly fail unless the core gate, production checklist, and user guide all succeed.

## Safety and non-goals

- This change does not change `PRODUCTION_CHECKLIST.md`, mark any readiness item complete, weaken production requirements, or bypass the Production Gate.
- The checklist currently has 120 open items and zero completed items; the production gate is expected to remain blocked until evidence is supplied.
- No API contract, database schema, authentication behavior, runtime handler, secret, deployment, or data migration is changed.
- The new test suite checks the workflow guardrails themselves; exact-head GitHub Actions results are required before merging.

## Falsification criteria

The repair is rejected if the exact-head PR run still has a workflow-evaluation failure, if the Python guardrail tests do not run/pass, if the core aggregate gate can report success when a required job fails or is unexpectedly skipped, or if the Production Gate can pass while any readiness dependency is not successful.

## Status

PROVISIONAL until the exact-head CI and security runs complete. Production readiness remains NOT APPROVED.

## Checklist accounting correction

The first execution of the legacy shell gate counted 141 raw `[ ]` text occurrences. A line-aware Markdown parser applied to the exact checklist blob `49d7482eff005e567d6cb83afe0bf63e4c7c4991` identifies 120 actual Markdown task items outside fenced examples, with 0 complete and 120 open. The raw grep count is therefore not a valid task count. The PR replaces it with a parser that rejects malformed markers and unclosed fences instead of silently treating ambiguous documents as complete.

Exact-head tests include a repository fixture asserting 120 real open tasks and negative cases for malformed markers, empty task descriptions, and unclosed code fences.