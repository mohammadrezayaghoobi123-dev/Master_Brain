# Phase 01 — Security and Failure Findings

## Executed evidence

| Scenario / control | Evidence | Result |
|---|---|---|
| Workflow pin/manifest drift | Master_Brain PR #52 test-first exact SHA `7dad39c968d111bbb41a2ab4e86435c490230401`, run `49772959840` | Executed RED: new conformance test failed against mismatched/incomplete workflow checkouts. |
| Corrected conformance unit suite | Master_Brain PR #52 exact SHA `d8a823a852fd66ba23a1e9203ec1256aab55b44e`, run `49773842736` | 23 tests passed, 0 failed, 0 skipped. |
| Private repository read | Same run `49773842736` | Explicit credential preflight failed because `CROSS_REPO_READ_TOKEN` was missing/empty. All private checkouts and conformance verification were skipped. |
| Backend API/runtime integration | Hub PR #76 exact SHA `3bfbaff21089b09aa425736c17c3e37ad5b5610d`, run `49664210273` | Passed against immutable Backend Main snapshot; disposable PostgreSQL integration and Backend process restart test passed; P1 integration release gate passed. |
| Backend runtime contract tests | Backend PR #21 exact SHA `1e693fca2824b90e64d470b5190321a45710c058`, run `49669708438` | 43 Node tests, 0 skipped; runtime build, auth, PostgreSQL integration, dependency audit and container smoke passed. |
| Registry historical reservation adapter | Chat-gpt PR #706 exact SHA `d2475e6d2bc2573cf324f2d2c43f273bd490ea07`, run `49670713213` | Cloud Engineering Connector CI passed: Node test output 333/333; Vitest output 475/475 plus two focused 10/10 suites. Staging smoke was SKIPPED. Full-history secret scan run `49670713281` passed. |
| Parent Cloud Connector baseline | Chat-gpt PR #683 exact SHA `8440c484f0e7f3ed599561228c6209e50be4477d` | CI `49663726906`, full-history scan `49663726819`, allowlist integrity `49663726936` all passed on that exact SHA. |
| Security Engine Python–JavaScript parity | Security Engine PR #30 exact SHA `890af421d10d6ea9a3e3f466c2e3919caf1a9438`, run `49771641957` | Both Python 3.11.18 and 3.13.17 matrix jobs passed. The workflow's Chat-gpt pin is older than current PR #701. |
| Security Engine unit CI | Same PR #30, run `49771641992` | Python 3.11.18 and 3.13.17 jobs passed. |

## Executed failures / unresolved security signals

- Chat-gpt PR #701 exact SHA `5435c7ea2fd9f614b8c40a533e6af0488e413917`:
  - Cloud Engineering Connector CI run `49673587962`: npm audit failed; tests were skipped after the audit step failed.
  - Gitleaks Allowlist Integrity run `49673588025`: five assertions failed around the static generic-api-key rule fingerprint at the pinned rule source line; ten tests were skipped because the pinned Gitleaks binary was unavailable in that test context.
  - Full History Secret Scan run `49673587940`: six baseline findings reported. Their values were not exposed in this audit and are not classified as false positives or confirmed live secrets without triage.
- Master_Brain PR #52 exact SHA `d8a823a852fd66ba23a1e9203ec1256aab55b44e`: cross-repository conformance did not execute because the private read credential preflight failed.
- Legacy `.github/workflows/ci.yml` run `49773835785` on the same candidate failed without retrievable job records. Its failure is OPAQUE / unresolved, not PASS.

## Static adversarial analysis — not executed as attack tests

| Attack | Expected defense | Audit result |
|---|---|---|
| Cross-tenant historical reservation read | Adapter rejects tenant mismatch before invoking the Durable Object stub; Directory verifies named-object tenant scope | Adapter negative test exists and PR #706 CI passed. No external penetration test performed. |
| Reservation replay after mutable Outbox lease changes | Append-only reservation row and historical assertion validation must not rely on current LEASED state | Directory historical reader validates stored reservation and linked claim/acceptance evidence. End-to-end TenantRegistry consumer does not yet use the reader. |
| Claim replay / stale worker completion | Durable claim intent, generation fencing, assertion JTI consumption, scoped Lease checks | Static source shows controls and existing tests; full distributed failure injection not performed in this phase. |
| Terminal state without independent evidence | Ledger must reject terminal success absent required attestation | Registry-bound terminal transitions are fail-closed; dedicated immutable signed terminal receipt is still absent. |
| Invalid artifact digest / mutable artifact replacement | Independent verifier binds digest to immutable storage identity and Task scope | No authoritative verifier API/receipt store found; VERIFYING transition is rejected. |
| Dashboard stale read shown as current | Read model must expose source revision/freshness and stale status | Dashboard runtime/read model not identified; UNKNOWN. |
| Process restart after successful Backend write | Idempotency receipt must replay same response | Hub/Backend disposable integration explicitly tested Backend process restart and passed. Cross-service Ledger/Directory/Registry recovery remains unproven. |

## Residual risk

No real Production attack, live service test, database migration, or deployed configuration inspection was performed. A green isolated test suite is not a substitute for cross-repository runtime conformance.
