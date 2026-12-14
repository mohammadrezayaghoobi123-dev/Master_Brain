# MBREG1 R4 Witness-History Schedule Reconstruction — Evidence

**Date:** 2026-12-14  
**Migration policy:** Option A — controlled compatibility  
**Status:** First runtime slice implemented in isolated Python and JavaScript PRs; exact-head application CI passed. Real Witness provider qualification and snapshot Schema v2 integration remain open.

## 1. Scope delivered

The R3 transaction result contains a process-local activation-schedule object. R4 must not treat that object as durable authority after process restart. This slice adds fresh reconstruction from a trusted local Witness-history provider:

- Python: `reconstruct_verified_activation_schedule(validated_bundle, provider)`
- JavaScript: `reconstructVerifiedActivationSchedule(validatedBundle, provider)`
- Provider contract: fresh `read_current_state/readCurrentState` plus `verify_history/verifyHistory`.
- Both the current Witness head and latest `ROOT_KEY_ROTATED` checkpoint are passed through the existing Witness-head verifier.
- Provider verification contract requires signatures, full predecessor-chain continuity, current-head freshness, event inclusion, and proof that no later rotation event exists.
- Revision fence: current revision below activation uses the old root; current revision at/above activation uses the new root.
- Trust Bundle presence/status checks reject missing, revoked, retired-next, or non-active current root keys.
- No cached R3 schedule object is used as durable authority. The provider is re-read after process restart.

## 2. Exact-head CI

### Python Security Engine PR #25

- PR: https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/25
- Head: `63dc54ef54ded7eba162160a88da5731f738454f`
- CI run: `49302929754` — SUCCESS.
- Python 3.11.18: 265 tests, 5 skipped, 0 failures.
- Python 3.13.17: 247 tests, 5 skipped, 0 failures.

### JavaScript Cloud Connector PR #698

- PR: https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/698
- Head: `429217c5f2cf0e368fc1f9d3f4a34f72a76ec88b`
- Connector CI run: `49302600925` — SUCCESS.
- Node suite: 389 tests, 384 passed, 5 skipped, 0 failures.
- npm audit: 0 vulnerabilities.
- JavaScript syntax and Wrangler dry-run checks: passed.
- Staging post-deploy smoke: skipped because no deployment occurred.
- Full-history secret scan run `49302600947`: PASS; 9,429 commits scanned, no leaks. Merge-resolution scan: 219 covered, 218 eligible, 0 unsupported, 0 unscanned. Legacy allowlist necessity remains UNKNOWN / NECESSITY_NOT_RUN; the independent full-coordinate oracle and reviewed 16-scan matrix are not implemented.

## 3. Test boundary and limitations

The new tests use deterministic fake providers. They establish the verifier contract and application behavior, not an operational Witness provider's truthfulness or durability. In particular, the following remain NOT ESTABLISHED:

- Provider-backed signature verification against a deployed, independently administered Witness key.
- Real history completeness, latest-event proof, and source freshness.
- Independent failure domain and administrative separation.
- Crash/restore/PITR resistance and restart recovery against real provider state.
- Schema v2 envelope parsing and actual snapshot root-key selection.
- v1 downgrade rejection in the runtime snapshot verifier.
- Cross-language shared R4 snapshot conformance vectors.

The current snapshot adapters still use a static pinned Root key and schema v1. This slice does not change those adapters. It is not end-to-end R4 completion. All inline review threads on PRs #25 and #698 are resolved after exact-head CI.

## 4. Release boundary

Both PRs are draft/open/unmerged. No key provisioning, active-root pointer mutation, merge, deployment, or Production change occurred. No Production anti-rollback claim is made. Continue with a separate TDD slice for schema-v2 parsing/root selection only after the provider contract is implemented by a real trusted adapter or a clearly isolated provider integration boundary is approved.
