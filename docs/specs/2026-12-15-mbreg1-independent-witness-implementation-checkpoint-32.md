# MBREG1 Independent Witness — Checkpoint 32

Date: 2026-12-15

## 1. Read-only independent-provider inventory

A read-only Supabase inventory was performed to determine whether an already connected external service could serve as a candidate for the R4 independent Witness/CAS anchor.

Observed account inventory:
- Supabase organizations accessible: **1**.
- Organization ID/slug: `vspqlcdyzlfxzsyyloef`.
- Supabase projects accessible: **1**.
- Project: `cloud-engineering-auth`.
- Project ref: `ypzfoptzyvpgoewymuma`.
- Region: `eu-central-1`.
- Project status from both list and detail lookup: **INACTIVE**.
- No project was created, restored, paused, modified, or queried for data.
- No credentials or endpoint were provisioned or configured.

Disposition:
- The only connected Supabase project is explicitly named for authentication and is inactive.
- It is **not** adopted or repurposed as the Witness/CAS anchor.
- Its presence does not establish a separately administered account, independent credentials, or an independent failure domain relative to Primary.
- Restoring or modifying this project would be an unapproved operational change and is not part of this checkpoint.

## 2. Current code candidates and exact-head evidence

Python Security Engine PR #29:
- Head: `1b41fe87fed8dc5341140f4c8c7cc38de72db945`.
- HTTPError response-stream cleanup: failure-first regression followed by exact-head green CI.
- Python 3.11.18 and 3.13.17: **PASS**, 345 tests per runtime.
- Gitar: **PASS**.

JavaScript Chat-gpt PR #701:
- Head: `976a7d913fcb6e23c51113f633013203a793c9fe`.
- Rejected HTTP response-body cancellation: failure-first regression followed by exact-head green CI.
- 449 tests: 444 passed, 0 failed, 5 skipped.
- npm audit: **0 vulnerabilities**.
- Gitar: **PASS**.
- SonarCloud Quality Gate: **PASS**; 0 new issues, 0 accepted issues, 0 security hotspots, 0.0% duplication; Sonar reports 0.0% new-code coverage.
- Gitleaks PR diff and full fetched-ref/reachable-history scan: **PASS**.
- Staging smoke: **SKIPPED**.

Cross-language parity PR #30:
- Head: `b4e94f29306e52ed0d2037462069fa8338debcc7`.
- Python pin: `1b41fe87fed8dc5341140f4c8c7cc38de72db945`.
- JavaScript pin: `976a7d913fcb6e23c51113f633013203a793c9fe`.
- Unit tests Python 3.11.18 and 3.13.17: **PASS**.
- Parity runs `49647432623` (push) and `49647440255` (pull_request): both Python matrices **PASS**.
- Gitar: **PASS**.
- Branch ancestry against current PR #29: 2 commits ahead, 0 behind.

All three PRs remain Draft/Open/unmerged. No code was changed by the Supabase inventory.

## 3. Infrastructure disposition

The earlier Cloudflare read-only inventory found only one accessible Cloudflare account and no dedicated Witness Worker or independent CAS anchor. The current Supabase inventory adds one inactive authentication project, not a second operationally independent service.

Therefore:
- Independently administered Witness endpoint: **NOT AVAILABLE / NOT EVIDENCED**.
- External CAS anchor with verified administrative separation: **NOT AVAILABLE / NOT EVIDENCED**.
- Real remote linearizability and durable commit semantics: **UNKNOWN**.
- Restart/PITR continuity and backup restore: **UNKNOWN**.
- Operator/account/credential/failure-domain independence: **UNKNOWN**.
- Live conformance probe: **NOT RUN**.
- Worker request-path wiring: **NOT IMPLEMENTED**.
- SPKI pinning: **NOT IMPLEMENTED**; platform TLS CA-chain/hostname validation only.

R4 activation readiness remains **UNKNOWN/BLOCKED**. No Supabase project was altered or restored, no external service was provisioned, and no Worker wiring, merge, deploy, Main/Production mutation, or Root activation occurred or is authorized.
