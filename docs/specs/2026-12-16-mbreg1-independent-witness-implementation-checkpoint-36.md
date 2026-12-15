# MBREG1 Independent Witness Implementation — Checkpoint 36

Date: 2026-12-16

## Scope

This checkpoint records the precision-alignment correction, exact-boundary adversarial tests, refreshed cross-language pins, CI evidence, and a research-only independent-anchor provider assessment.

All code changes remain on isolated feature/test branches. No merge, deployment, Worker request-path wiring, Main/Production modification, or Root activation was performed.

## Exact candidate revisions

- JavaScript / Chat-gpt PR #701 HEAD: `0a9e5335f19bdf7a320a8db7771d707cda66cd07`
- Python / Security Engine PR #29 HEAD: `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`
- Cross-language parity / Security Engine PR #30 HEAD: `7e72ece293080f9b98bcfedadfa1758a68642cf7`

The parity workflow at PR #30 HEAD was verified to pin the exact JavaScript and Python candidate SHAs above.

## Root cause and correction

The Witness timestamp parser previously accepted RFC3339 fractions but the runtimes represented time at different precision:
- JavaScript `Date.parse()` truncates fractional seconds to millisecond precision.
- Python `datetime` preserves microseconds (and parses longer fractions by truncating to microseconds).

This could create a sub-millisecond discrepancy in checkpoint freshness decisions at exact boundaries.

Correction:
- Python `_timestamp()` now truncates the parsed UTC instant to milliseconds, matching JavaScript.
- Python's supplied/current verification clock is normalized to milliseconds before calculating age, matching JavaScript `Date` precision.
- Both runtimes retain the signed original `issuedAt` string; normalization affects only freshness calculation.
- Tests exercise both accepted sides of the millisecond normalization boundary and a rejected checkpoint one millisecond beyond the configured maximum age.
- Tests assert that rejection occurs before any anchor write.
- Zero maximum checkpoint age is not a valid policy: `_scope` requires `max_checkpoint_age_seconds >= 1`. A dedicated test now confirms zero is rejected as `TRUST_POLICY_INVALID` before anchor access. The invalid policy is not treated as an allowed freshness configuration.

## Exact-head CI evidence

### JavaScript — Chat-gpt PR #701

- Workflow run: `49652165265`
- Commit: `0a9e5335f19bdf7a320a8db7771d707cda66cd07`
- Conclusion: SUCCESS
- npm dependency advisory audit: PASS
- Full test step: PASS
- JavaScript syntax and Wrangler configuration checks: PASS
- Staging post-deploy smoke: SKIPPED; no live deployment evidence is claimed.

### Python — Security Engine PR #29

- Workflow run: `49652173873`
- Commit: `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`
- Conclusion: SUCCESS
- Unit-test matrices: Python 3.11.18 and 3.13.17 both PASS.

### Cross-language parity — Security Engine PR #30

- Workflow run: `49652191994`
- Workflow commit: `7e72ece293080f9b98bcfedadfa1758a68642cf7`
- Conclusion: SUCCESS
- Python 3.11.18 and 3.13.17 matrix jobs both PASS.
- Both matrix legs verified byte-identical shared fixtures, executed Python and JavaScript Witness/Merkle vectors, executed Python HTTP CAS and remote-probe safety tests, executed JavaScript HTTP CAS fixture tests, and compared exact verifier outputs successfully.

### Full-history secret scan

- Workflow run: `49652165373`
- JavaScript candidate: `0a9e5335f19bdf7a320a8db7771d707cda66cd07`
- Status at checkpoint creation: IN PROGRESS.
- PR-diff scan and preliminary scanner safety/orchestration steps passed.
- Full merge-resolution and fetched-ref scans had not completed. No full-history secret-scan PASS is claimed in this checkpoint.

## Review state

At the last review-thread query:
- PR #29: 15 threads, 0 unresolved.
- PR #30: 4 threads, 0 unresolved.
- PR #701: 17 threads, 0 unresolved.

These are thread-resolution counts, not a claim that a new independent Gitar review was performed on every latest commit.

## Independent anchor provider assessment

A separate research-only assessment was recorded at:
`docs/specs/2026-12-16-mbreg1-independent-anchor-provider-assessment.md`

Neon Free is classified as a disposable conformance-test candidate only, not a production R4 anchor. Its documented Free-plan restore history is capped at six hours and one gigabyte, and separate administrator ownership, independent backups, live CAS behavior, and recovery evidence remain unproven.

No Neon account, project, database, endpoint, credential, or secret was created. No external resource was modified.

## Classification

- Cross-runtime millisecond precision for Witness checkpoint freshness: PASS in unit CI.
- Exact-age acceptance and one-millisecond-over-age rejection: PASS in Python and JavaScript unit CI.
- Invalid zero-age trust policy rejected before anchor access: PASS in Python and JavaScript unit CI.
- Python CI on 3.11.18 and 3.13.17: PASS.
- JavaScript CI: PASS.
- Cross-language Witness/Merkle and HTTP CAS parity on 3.11.18 and 3.13.17: PASS.
- Full-history secret scan: IN PROGRESS at checkpoint creation.
- Live staging smoke: NOT RUN.
- Independent Witness service/provider and independently administered CAS anchor: BLOCKED / UNKNOWN.
- Durable storage, restart/PITR continuity, and real remote two-writer race: UNKNOWN.
- Worker request-path caller wiring: NOT PRESENT / NOT EVIDENCED.
- R4 activation readiness: UNKNOWN / BLOCKED.

## Safety boundary and next gates

1. Allow the full-history secret scan to finish; inspect and reconcile any finding before further PR readiness claims.
2. Run a fresh adversarial review on the exact latest PR heads after the final tests settle.
3. Keep provider/admin/failure-domain separation blocked until an independently administered endpoint and credentials are available.
4. Run remote CAS conformance only against a disposable test scope after a real endpoint and secret are configured; require real restart/PITR and two-writer evidence.
5. Implement Worker request-path wiring only after the external anchor boundary is established and explicitly authorized.
6. Keep R4 activation blocked until both proof boundaries are independently satisfied.
