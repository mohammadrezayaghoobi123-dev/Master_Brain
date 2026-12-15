# MBREG1 Independent Witness — Checkpoint 28

Date: 2026-12-15

## 1. Exact-head closure of the remote CAS probe hardening

Python implementation remains in Security Engine PR #29:
- Branch: `security/mbreg1-independent-witness-protocol-20261215`
- Exact head: `56cf081afd2cec0d174c0807e80f00c162978285`
- Probe: `scripts/mbreg1_remote_cas_conformance.py`
- Tests: `tests/test_mbreg1_remote_cas_conformance.py`
- Operator guide: `docs/MBREG1-REMOTE-CAS-CONFORMANCE.md`

The three adversarial findings on intermediate candidates were fixed:
1. Missing `sys` import in the failure-reporting path.
2. Strong ETag matcher now encodes the complete allowed opaque-tag octet ranges, including obs-text.
3. Concurrent writer timeouts are classified as an explicit ambiguous probe outcome, not leaked as an unhandled exception.

Regression tests cover stderr availability, valid obs-text and invalid weak/quoted ETags, and bounded writer timeout classification. A duplicate trailing module fragment found by compile CI was removed; final module length is 246 lines.

Exact-head checks on `56cf081afd2cec0d174c0807e80f00c162978285`:
- Python 3.11.18 unit tests: **PASS**.
- Python 3.13.17 unit tests: **PASS**.
- Gitar: **PASS** (check run `152894329837`).
- Security Engine workflow run `49642906368`: **PASS**.

PR #29 remains Draft/Open/unmerged. All 14 review threads are resolved.

## 2. Cross-language parity after final Python hardening

Security Engine PR #30:
- Exact head: `43a5383aa9cba6037cf76e5522ca24a97feb6201`.
- Pins Python PR #29 candidate `56cf081afd2cec0d174c0807e80f00c162978285`.
- Pins JavaScript Chat-gpt PR #701 candidate `5583d9313897cfd51e0795fa0230fd7d5d458cec`.
- Python parity leg includes the remote-probe safety suite.
- Exact parity run `49642954232`: **PASS** on Python 3.11.18 and 3.13.17.
- Security Engine CI run `49642954229`: **PASS** on Python 3.11.18 and 3.13.17.
- Gitar on PR #30 candidate: **PASS** (check run on exact head).
- All four PR #30 review threads are resolved.

This is cross-language client and fixture parity. It does not certify a remote provider's atomicity, durability, or independence.

## 3. OpenAPI contract audit — redirect and missing-anchor declarations confirmed

Re-read the current files on Master_Brain design branch:
- `docs/specs/mbreg1-http-cas-anchor-v1.openapi.yaml`
- `scripts/ci/mbreg1_openapi_validator.py`
- `tests/ci/test_mbreg1_openapi_contract.py`

The contract contains explicit `3XX` responses for GET and PUT and a PUT `404` response stating that no write occurred. The contract test `test_redirects_and_put_missing_anchor_are_explicit` asserts these declarations and their fail-closed descriptions. This confirms those cases are present; do not classify them as missing.

The strict YAML duplicate-key loader, full OpenAPI 3.1 semantic validation, strong ETag requirements, mandatory If-Match, closed AnchorRecord, safe integer bounds, and lowercase SHA-256 constraints remain in place. Previously recorded exact-head OpenAPI gate `49639860860` passed six tests on SHA `aa153493480a24e8d825d2049e312009f4429428`.

## 4. PR and branch state

- Security Engine PR #29: Draft/Open/unmerged; head `56cf081afd2cec0d174c0807e80f00c162978285`.
- Security Engine PR #30: Draft/Open/unmerged; head `43a5383aa9cba6037cf76e5522ca24a97feb6201`.
- Chat-gpt PR #701: Draft/Open/unmerged; head `5583d9313897cfd51e0795fa0230fd7d5d458cec`.
- PR #701 checks on that exact head: SonarCloud PASS, Gitleaks full-history scan PASS, Gitar PASS, test workflow PASS; post-deploy staging smoke **SKIPPED**.
- Review threads: PR #29 14/14 resolved; PR #30 4/4 resolved; PR #701 17/17 resolved.
- Master_Brain design branch head observed before this checkpoint: `d4100db28b10947d779ad3cc54f6794eafdc5715`.

## 5. Remaining blockers — unchanged

- Remote CAS client behavior and probe safety: **PASS in code/CI**.
- Shared Python/JavaScript fixture and verifier parity: **PASS**.
- Real independently administered Witness endpoint and external CAS anchor: **BLOCKED / UNKNOWN**.
- Real remote linearizability and durable commit semantics: **UNKNOWN** until exercised against a separately administered disposable service.
- Restart/PITR continuity and backup restore: **UNKNOWN; operator evidence required**.
- Separate account ownership, administrative control, credentials, and failure domain: **UNKNOWN**.
- Forced network-loss-after-commit reconciliation against a live service: **NOT TESTED**.
- Worker request-path wiring: **NOT IMPLEMENTED**.
- SPKI pinning: **NOT IMPLEMENTED**; current client uses platform TLS CA-chain and hostname validation.
- Staging smoke: **SKIPPED**.

R4 activation readiness remains **UNKNOWN/BLOCKED**. No merge, deploy, Worker wiring, Main/Production mutation, or Root activation occurred or is authorized by this checkpoint.
