# MBREG1 Independent Witness — Checkpoint 31

Date: 2026-12-15

## 1. Python remote CAS probe: HTTPError stream cleanup

Hostile review found that caught `urllib.error.HTTPError` instances were classified/returned without closing the underlying response stream.

Failure-first evidence:
- Added regression coverage for HTTP 404 (handled) and HTTP 302 (rejected redirect), asserting the underlying response stream is closed.
- Red run `49645883479`, Python 3.11.18 job `152905108580`: **FAIL as expected**, exactly two response-stream-closure assertions failed.

Implementation:
- Security Engine PR #29 candidate `1b41fe87fed8dc5341140f4c8c7cc38de72db945`.
- The HTTPError handler now closes `exc` in a `finally` block, including the redirect-rejection path.
- Green run `49645992492`: **PASS** on Python 3.11.18 and 3.13.17; 345 tests on each runtime, 5 skipped.
- Exact-candidate Gitar: **PASS**.

## 2. JavaScript HTTP CAS: rejected response body cleanup

Cross-language hostile review found the analogous resource-lifecycle gap in the JavaScript HTTP CAS client: rejected 3xx, 428, 429, and 5xx responses could leave their unread bodies uncancelled.

Failure-first evidence:
- Added a test for HTTP 302, 428, and 503 that verifies the unread response body is cancelled.
- Red run `49647028770`, test job `152909191965`: **FAIL as expected** on the HTTP 302 cancellation assertion.

Implementation:
- Chat-gpt PR #701 candidate `976a7d913fcb6e23c51113f633013203a793c9fe`.
- Added best-effort `cancelResponseBody` cleanup and applied it to conflict, missing-anchor, precondition-required, redirect, rate-limit, and server-error early-return/failure paths.
- Cleanup failure does not mask the authoritative HTTP status classification.
- Exact-candidate test run `49647163724`: **PASS**; 449 tests, 444 passed, 0 failed, 5 skipped.
- `npm audit --audit-level=moderate`: **0 vulnerabilities**.
- Gitar: **PASS**.
- SonarCloud Quality Gate: **PASS**; 0 new issues, 0 accepted issues, 0 security hotspots, 0.0% duplication. Sonar reports **0.0% coverage on new code**; this is a coverage-evidence gap and is not described as positive coverage.
- Gitleaks PR-diff and full fetched-ref/reachable-history scan: **PASS**.
- Staging smoke remains **SKIPPED**.

## 3. Cross-language parity branch synchronization and final pins

Security Engine PR #30 is stacked on the current Python PR #29 branch and now pins both exact HTTP CAS candidates:
- Python: `1b41fe87fed8dc5341140f4c8c7cc38de72db945`.
- JavaScript: `976a7d913fcb6e23c51113f633013203a793c9fe`.

Current PR #30 exact head:
- `b4e94f29306e52ed0d2037462069fa8338debcc7`.
- Branch ancestry against current PR #29 candidate: `ahead_by=2`, `behind_by=0`.
- Only the parity workflow and its two runner files differ from the current Python candidate base; the shared status fixture is inherited from the base branch.

Exact-head verification:
- Unit run `49647440268`: Python 3.11.18 and 3.13.17 **PASS**.
- Push parity run `49647432623`: Python 3.11.18 and 3.13.17 **PASS**.
- Pull-request parity run `49647440255`: Python 3.11.18 and 3.13.17 **PASS**.
- Gitar on PR #30 exact head: **PASS**.
- Shared HTTP CAS status fixture SHA-256 remains `4a6cb09aa6447a480f351b1f14f00aa584fe2a87fb3a04d9f4ac9f38549e7772`.

## 4. PR state

- Security Engine PR #29: `1b41fe87fed8dc5341140f4c8c7cc38de72db945`, Draft/Open/unmerged.
- Security Engine PR #30: `b4e94f29306e52ed0d2037462069fa8338debcc7`, Draft/Open/unmerged.
- Chat-gpt PR #701: `976a7d913fcb6e23c51113f633013203a793c9fe`, Draft/Open/unmerged.
- Review-thread resolution counts last verified before these latest commits: PR #29 14/14, PR #30 4/4, PR #701 17/17.

## 5. Operational evidence boundary

The two new corrections are software-layer resource cleanup, not evidence of an operational Witness deployment.

- Python HTTPError response lifecycle: **PASS** in exact-head CI on Python 3.11.18 and 3.13.17.
- JavaScript rejected-response body lifecycle: **PASS** in exact-head CI.
- Cross-language Witness/CAS fixture parity: **PASS** on Python 3.11.18 and 3.13.17 against the exact Python and JavaScript candidates.
- Live independently administered Witness endpoint and external CAS anchor: **BLOCKED / UNKNOWN**.
- Real remote linearizability and durable commit semantics: **UNKNOWN**.
- Restart/PITR continuity and backup restore: **UNKNOWN; operator evidence required**.
- Separate account ownership, administrative control, credentials, and failure domain: **UNKNOWN**.
- Forced network-loss-after-commit reconciliation against a live service: **NOT TESTED**.
- Worker request-path wiring: **NOT IMPLEMENTED**.
- SPKI pinning: **NOT IMPLEMENTED**; platform TLS CA-chain/hostname validation only.
- Staging smoke: **SKIPPED**.
- Sonar new-code coverage: **0.0% reported**, so code coverage remains unproven by Sonar.

R4 activation readiness remains **UNKNOWN/BLOCKED**. No live endpoint was contacted, no external service was provisioned, and no Worker wiring, merge, deploy, Main/Production mutation, or Root activation occurred or is authorized.
