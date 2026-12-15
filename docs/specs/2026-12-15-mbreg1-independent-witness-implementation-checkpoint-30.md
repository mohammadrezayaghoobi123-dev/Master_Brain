# MBREG1 Independent Witness — Checkpoint 30

Date: 2026-12-15

## 1. Remote CAS probe response-resource lifecycle hardening

A hostile review of `scripts/mbreg1_remote_cas_conformance.py` found that caught `urllib.error.HTTPError` instances were returned/classified without closing their underlying response stream. This affected both ordinary handled HTTP errors and rejected redirects.

Failure-first evidence:
- Regression test added to `tests/test_mbreg1_remote_cas_conformance.py`.
- Test covers HTTP 404 (handled response) and HTTP 302 (rejected redirect), asserting the underlying response stream is closed.
- Red workflow run `49645883479`, Python 3.11.18 job `152905108580`: **FAIL as expected**, with exactly two failures on the stream-closure assertions.

Implementation:
- In the `HTTPError` handler, status classification/return now occurs inside `try` and `exc.close()` executes in `finally`.
- The cleanup therefore runs for both returned HTTP statuses and raised redirect rejection.
- No retry, write, scope, status classification, or endpoint behavior was changed.

Exact Python PR #29 candidate:
- Branch: `security/mbreg1-independent-witness-protocol-20261215`
- Head: `1b41fe87fed8dc5341140f4c8c7cc38de72db945`
- Green workflow run: `49645992492`.
- Python 3.11.18: **PASS**, 345 tests, 5 skipped.
- Python 3.13.17: **PASS**, 345 tests, 5 skipped.
- Gitar on the exact candidate: **PASS**.

## 2. Cross-language parity candidate and branch synchronization

Parity PR #30 was updated to pin the exact Python PR #29 candidate above. The parity workflow continues to pin the JavaScript HTTP CAS candidate from Chat-gpt PR #701:
- JavaScript candidate: `5583d9313897cfd51e0795fa0230fd7d5d458cec`.
- Shared HTTP CAS status fixture SHA-256 remains `4a6cb09aa6447a480f351b1f14f00aa584fe2a87fb3a04d9f4ac9f38549e7772`.

An ancestry audit found the parity branch had not incorporated the latest Python PR #29 head. The parity branch was synchronized atomically:
- New parity head: `f42e8be750aeb5573494c3bcd0e1f8368d7110c4`.
- Parent: exact Python PR #29 head `1b41fe87fed8dc5341140f4c8c7cc38de72db945`.
- The existing parity workflow and two parity runner files were preserved; the HTTP CAS fixture already existed on the updated base with the same blob SHA.
- Force-with-lease ref update used the previously observed parity head `f8b37f2279a54a8984d3332894cc525c49a5863d`.
- Post-update compare: `ahead_by=1`, `behind_by=0`; only the parity workflow and two parity runner files are additions relative to the Python candidate base.

Exact-head verification on parity head `f42e8be750aeb5573494c3bcd0e1f8368d7110c4`:
- Unit tests Python 3.11.18: **PASS**.
- Unit tests Python 3.13.17: **PASS**.
- Cross-language parity Python 3.11.18: **PASS**.
- Cross-language parity Python 3.13.17: **PASS**.
- Push and pull_request parity workflow runs `49646691068` and `49646697349`: both matrices **PASS**.
- Gitar: **PASS**.

## 3. PR state

- Security Engine PR #29: `1b41fe87fed8dc5341140f4c8c7cc38de72db945`, Draft/Open/unmerged.
- Security Engine PR #30: `f42e8be750aeb5573494c3bcd0e1f8368d7110c4`, Draft/Open/unmerged.
- Chat-gpt PR #701: `5583d9313897cfd51e0795fa0230fd7d5d458cec`, Draft/Open/unmerged.
- Existing review-thread resolution counts last verified before this checkpoint: PR #29 14/14, PR #30 4/4, PR #701 17/17.

## 4. Evidence boundary and remaining blockers

The latest work strengthens client-side resource cleanup and synchronizes the stacked parity branch. It does not change the operational R4 status.

- Python remote-probe stream lifecycle regression: **PASS** on both supported Python CI versions.
- Python/JavaScript verifier and CAS fixture parity: **PASS** on both Python CI versions.
- Exact parity branch ancestry against current Python candidate: **PASS** (`ahead_by=1`, `behind_by=0`).
- Live independently administered Witness endpoint and external CAS anchor: **BLOCKED / UNKNOWN**.
- Real remote linearizability and durable commit semantics: **UNKNOWN**.
- Restart/PITR continuity and backup restore: **UNKNOWN; operator evidence required**.
- Separate account ownership, administrative control, credentials, and failure domain: **UNKNOWN**.
- Forced network-loss-after-commit reconciliation against a live service: **NOT TESTED**.
- Worker request-path wiring: **NOT IMPLEMENTED**.
- SPKI pinning: **NOT IMPLEMENTED**; platform TLS CA-chain/hostname validation only.
- Staging smoke: **NOT RUN**.

R4 activation readiness remains **UNKNOWN/BLOCKED**. No live endpoint was contacted, no external service was provisioned, and no Worker wiring, merge, deploy, Main/Production mutation, or Root activation occurred or is authorized.
