# MBREG1 Independent Witness — Checkpoint 29

Date: 2026-12-15

## 1. Strict remote Anchor record parsing

A further hostile review of the opt-in Python remote CAS probe found a gap: the parser used Python's permissive default JSON behavior and only checked that `issuedAt` was non-empty. This was hardened in Security Engine PR #29.

Exact Python branch/head:
- Branch: `security/mbreg1-independent-witness-protocol-20261215`
- Head: `b4395cdc7b74bb3b3197d67c552b28ee03fc496d`
- Implementation: `scripts/mbreg1_remote_cas_conformance.py`
- Tests: `tests/test_mbreg1_remote_cas_conformance.py`

New parser behavior:
- Reject duplicate JSON object members at any nesting level.
- Reject non-finite JSON constants such as NaN and Infinity.
- Reject escaped lone-surrogate Unicode that cannot be represented as valid UTF-8 canonical JSON.
- Require the exact closed AnchorRecord field set and canonical byte representation.
- Continue to enforce exact five-part scope, safe non-negative integers, and lowercase SHA-256 digests.
- Validate `issuedAt` as a real RFC3339 UTC timestamp ending in `Z`, including calendar validity.

Regression coverage added:
- valid canonical record acceptance;
- duplicate member rejection;
- non-finite constant rejection;
- invalid, non-UTC, and impossible calendar timestamp rejection;
- escaped lone-surrogate rejection.

## 2. Exact-head CI and parity evidence

Python PR #29 candidate `b4395cdc7b74bb3b3197d67c552b28ee03fc496d`:
- Unit tests Python 3.11.18: **PASS**.
- Unit tests Python 3.13.17: **PASS**.
- Gitar: **PASS**.
- Workflow run `49644064259`: **PASS**.

Parity PR #30:
- Exact head: `8daba2c79670eba06945075369b1196916f2d271`.
- Python pin: `b4395cdc7b74bb3b3197d67c552b28ee03fc496d`.
- JavaScript pin: Chat-gpt PR #701 `5583d9313897cfd51e0795fa0230fd7d5d458cec`.
- Exact parity workflow run `49644105786`: **PASS** on Python 3.11.18 and 3.13.17.
- Additional exact-head unit workflow run `49644112306`: **PASS** on Python 3.11.18 and 3.13.17.
- Gitar on PR #30 exact head: **PASS**.
- All four PR #30 review threads are resolved.

PR review state:
- Security Engine PR #29: 14/14 review threads resolved.
- Security Engine PR #30: 4/4 review threads resolved.
- Chat-gpt PR #701: 17/17 review threads resolved.

All three PRs remain Draft/Open/unmerged.

## 3. Previously confirmed OpenAPI contract detail

Checkpoint 28 verified that the current Master_Brain OpenAPI document explicitly declares:
- `3XX` redirect responses for GET and PUT;
- PUT `404` as no-write/no-Genesis behavior;
- a contract test asserting those declarations.

These cases are present and must not be reported as missing. The existing strict duplicate-key YAML loader, OpenAPI 3.1 semantic validation, strong ETag requirements, mandatory If-Match, closed AnchorRecord, safe integer bounds, and lowercase SHA-256 constraints remain in place.

## 4. Remaining blockers and evidence boundary

- Strict remote-record parsing, probe safety, Python CI, Gitar, and Python/JavaScript fixture parity: **PASS**.
- Live independently administered Witness endpoint and external CAS anchor: **BLOCKED / UNKNOWN**.
- Real remote linearizability and durable commit semantics: **UNKNOWN** until the opt-in probe runs against a separately administered disposable service.
- Restart/PITR continuity and backup restore: **UNKNOWN; operator evidence required**.
- Separate account ownership, administrative control, credentials, and failure domain: **UNKNOWN**.
- Forced network-loss-after-commit reconciliation against a live service: **NOT TESTED**.
- Worker request-path wiring: **NOT IMPLEMENTED**.
- SPKI pinning: **NOT IMPLEMENTED**; platform TLS CA-chain/hostname validation only.
- Staging smoke on PR #701: **SKIPPED**.

R4 activation readiness remains **UNKNOWN/BLOCKED**. No merge, deploy, Worker wiring, Main/Production mutation, or Root activation occurred or is authorized.
