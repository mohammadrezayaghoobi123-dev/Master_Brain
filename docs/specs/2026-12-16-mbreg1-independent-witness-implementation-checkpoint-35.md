# MBREG1 Independent Witness Implementation — Checkpoint 35

Date: 2026-12-16

## Scope

This checkpoint records an atomic cross-language correction to Witness checkpoint timestamp parsing. The previous JavaScript parser accepted timestamps based on a regex plus Date.parse(), which can normalize impossible calendar dates. The Python parser relied on datetime.fromisoformat() after checking only a trailing Z, allowing non-RFC3339 ISO variants. The two runtimes therefore did not enforce the same strict timestamp grammar and calendar semantics.

The correction was made only on isolated feature branches. No merge, deployment, Worker request-path wiring, Main/Production modification, or Root activation was performed.

## Exact candidate revisions

- JavaScript Witness verifier and tests, Chat-gpt PR #701:
  - HEAD: `9c7b7b26e14f87ec71cb63d608c51563299f2771`
  - Verifier file commit: `e9c4a3b6fb103174d75f3904532093b206f33ab2`
  - Regression test commit: `9c7b7b26e14f87ec71cb63d608c51563299f2771`
- Python Witness verifier and tests, Security Engine PR #29:
  - HEAD: `2850252fe295412fff6694793afeeda226e637d4`
- Cross-language parity workflow, Security Engine PR #30:
  - HEAD: `a47041bce14a305a694794a985ec46f22c8e5731`
  - Pins Python PR #29 candidate `2850252fe295412fff6694793afeeda226e637d4`
  - Pins JavaScript PR #701 candidate `9c7b7b26e14f87ec71cb63d608c51563299f2771`

## Implementation

- JavaScript parser now enforces a fixed-width UTC RFC3339 timestamp grammar, validates year/month/day/hour/minute/second ranges, round-trips the calendar fields through UTC Date components to reject impossible dates, and then converts to epoch time.
- Python parser now applies the same fixed-width UTC RFC3339 grammar before datetime parsing, rejecting noncanonical ISO forms and non-UTC offsets.
- Both runtimes reject malformed, impossible, out-of-range, non-UTC, and non-RFC3339 values before external anchor mutation.
- Both runtimes accept valid fractional-second timestamps.
- Regression tests cover invalid dates, invalid month, hour 24, second 60, compact ISO date, space separator, offset timestamp, and valid fractional seconds.

## Exact-head CI evidence

### JavaScript — Chat-gpt PR #701

- Workflow run: `49650884227`
- Commit: `9c7b7b26e14f87ec71cb63d608c51563299f2771`
- Conclusion: SUCCESS
- npm dependency advisory audit: PASS
- Full test step: PASS
- JavaScript syntax and Wrangler configuration checks: PASS
- Staging post-deploy smoke: SKIPPED; no live deployment evidence is claimed.

### Python — Security Engine PR #29

- Workflow run: `49650828942`
- Commit: `2850252fe295412fff6694793afeeda226e637d4`
- Conclusion: SUCCESS
- Unit-test matrices: Python 3.11.18 and 3.13.17 both PASS.

### Cross-language parity — Security Engine PR #30

- Workflow run: `49650967981`
- Workflow update commit: `a47041bce14a305a694794a985ec46f22c8e5731`
- Conclusion: SUCCESS
- Python 3.11.18 and 3.13.17 matrix jobs both PASS.
- Both legs verified byte-identical shared fixtures, executed Python and JavaScript Witness/Merkle vectors, executed Python HTTP CAS and remote-probe safety tests, executed JavaScript HTTP CAS fixture tests, and compared exact Witness/Merkle verifier outputs.
- Security Engine CI on the parity branch: run `49650969417`, SUCCESS.

## Classification

- Strict RFC3339 UTC parsing parity: PASS in exact-head unit CI.
- Invalid/impossible timestamp rejection before anchor writes: PASS in Python and JavaScript regression tests.
- Valid fractional-second timestamp acceptance: PASS in Python and JavaScript regression tests.
- Cross-language Witness/Merkle vector parity: PASS on both Python matrix versions.
- HTTP CAS shared status fixture suite: PASS on both parity matrix versions.
- Live staging smoke: NOT RUN.
- Independent Witness service/provider and independently administered CAS anchor: BLOCKED / UNKNOWN.
- Durable storage, restart/PITR continuity, and real remote two-writer race: UNKNOWN.
- Worker request-path caller wiring: NOT PRESENT / NOT EVIDENCED.
- R4 activation readiness: UNKNOWN / BLOCKED.

## Pull request state

At checkpoint verification time:
- Security Engine PR #29: OPEN, DRAFT, UNMERGED; head `2850252fe295412fff6694793afeeda226e637d4`.
- Security Engine PR #30: OPEN, DRAFT, UNMERGED; head `a47041bce14a305a694794a985ec46f22c8e5731`.
- Chat-gpt PR #701: OPEN, DRAFT, UNMERGED; head `9c7b7b26e14f87ec71cb63d608c51563299f2771`.

## Safety boundary and next gates

These results prove software-level parser correctness and the tested cross-language verifier parity only. They do not prove an independent Witness operator, external CAS durability, restart/PITR, production deployment, or Root activation.

Next atomic gates:
1. Re-run adversarial review on the exact current PR heads and reconcile any newly surfaced findings.
2. Keep independent provider/admin/failure-domain separation blocked until an independently administered endpoint and credentials are available.
3. Run remote CAS conformance only against a disposable test scope after a real endpoint and secret are configured; require real restart/PITR and two-writer evidence.
4. Implement Worker request-path wiring only after the external anchor boundary is established and explicitly authorized.
5. Keep R4 activation blocked until both proof boundaries are independently satisfied.
