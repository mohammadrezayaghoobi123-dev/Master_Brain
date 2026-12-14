# MBREG1 R4 Snapshot Schema v2 — Runtime Evidence

**Date:** 2026-12-14  
**Migration policy:** Option A — controlled compatibility  
**Status:** Python and JavaScript application-level Schema v2 root selection implemented in stacked Draft PRs; exact-head unit CI passed. Real Witness provider qualification and Production anti-rollback remain NOT ESTABLISHED.

## 1. Delivered behavior

The R4 implementation is split into two dependent slices:

1. Fresh Witness-history activation-state reconstruction:
   - Python Security Engine PR #25.
   - JavaScript Cloud Connector PR #698.
2. Snapshot Schema v2 root selection:
   - Python Security Engine PR #26, stacked on #25.
   - JavaScript Cloud Connector PR #699, stacked on #698.

Schema v2 requires signed `root_key_id` and uses the independent domain separator `MB-SECURITY-GATE-REGISTRY-SNAPSHOT-V2\0`.

The verifier selects signing keys only from a validator-issued Trust Bundle. The activation-state provider is called for each snapshot; the returned state must carry the process-local verifier brand and match the exact Trust Bundle digest. Both active-rotation and no-rotation states are branded. A plain `null/None` provider result is rejected, preventing a callback from suppressing an active rotation by claiming no schedule.

Option A downgrade boundary:
- Explicit legacy single-root verifier: schema v1 only.
- Rotation-aware verifier: schema v1 rejected, including when a verified no-rotation state is present.
- Rotation-aware verifier: schema v2 only.

Revision/key selection:
- Snapshot revision below activationRevision: old root only; key may be ACTIVE or RETIRED, never REVOKED.
- Snapshot revision at/above activationRevision: new root only; new root must be ACTIVE.
- Snapshot revision cannot exceed the current revision in verified Witness state.
- Verified no-rotation state requires exactly one ACTIVE key matching both current Witness root and signed `root_key_id`.
- Snapshot result records schema version and root key ID.

## 2. Shared cross-language vector

- Python path: `tests/vectors/mbreg1-v2-authenticated-registry-test-vector.json`
- JavaScript path: `cloud-engineering-connector/test-vectors/mbreg1-v2-authenticated-registry-test-vector.json`
- Independently fetched Git blob SHA in both repositories: `ae3fdf040c7cfd504ed0a25e9ebf7a6ad7ea6cea`
- Expected canonical payload SHA-256: `0b10b79f5c1b98680f300976a7f918713466077b09699f05a34da0f668004f0d`

Both language suites assert identical canonical bytes and digest from this shared vector.

## 3. Exact-head test evidence

### Python Security Engine

- [PR #25 — Witness-history schedule reconstruction](https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/25)
  - Current base for the stacked Schema v2 work: `81e9514aff2daee7e521ad3d570ff6e5ff3d1a06`
  - Exact-head CI run `49304528144`: PASS; Python 3.11 and 3.13 each ran 269 tests, 264 passed, 5 skipped.
- [PR #26 — Snapshot Schema v2](https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/26)
  - Exact HEAD: `7371bb3510f7dd94f6f04d86abcd06d265e68f69`
  - Exact-head CI run `49308051240`: PASS; Python 3.11.18 and 3.13.17 each ran 277 tests, 272 passed, 5 skipped, 0 failures.

### JavaScript Cloud Connector

- [PR #698 — Witness-history schedule reconstruction](https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/698)
  - Exact-head CI run `49304733926`: PASS; 392 tests, 387 passed, 5 skipped; npm audit 0 vulnerabilities; syntax and Wrangler dry-run passed.
  - Full-history secret scan `49304733616`: PASS; 9,433 commits scanned, no leaks; merge-resolution scan 219 covered / 218 eligible / 0 unsupported / 0 unscanned.
- [PR #699 — Snapshot Schema v2](https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/699)
  - Exact HEAD: `d9653914b8e91f4a5b5a7577c0c13251e321728e`
  - Exact-head Connector CI run `49308116225`: PASS; 400 tests, 395 passed, 5 skipped, 0 failures; npm audit 0 vulnerabilities; syntax and Wrangler dry-run passed; staging smoke skipped because no deployment occurred.
  - Full-history secret scan `49308115837` was still running at evidence capture; no pass claim.

## 4. Limits and release boundary

All four PRs are Draft/open/unmerged. The R4 tests use deterministic fake Witness-history providers. The code defines and enforces the provider contract but does not qualify a deployed provider or prove:
- independently administered Witness failure domain;
- authoritative current-head freshness and complete history in a live provider;
- crash/restore/PITR resistance;
- durable provider restart reconstruction;
- active-root pointer update or production anti-rollback.

No key provisioning, merge, deployment, or Production mutation occurred. End-to-end anti-rollback remains **NOT ESTABLISHED** until the real provider and restore/PITR evidence exist.
