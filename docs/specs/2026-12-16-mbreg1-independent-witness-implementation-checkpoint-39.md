# MBREG1 Independent Witness Implementation — Checkpoint 39

Date: 2026-12-16

## Scope

This checkpoint records the completed exact-head Gitleaks full-history scan for Chat-gpt PR #701 and a follow-up adversarial audit of the still-unimplemented legacy allowlist necessity proof.

All changes remain on isolated feature/test branches. No merge, deployment, Worker request-path wiring, Main/Production modification, provider provisioning, or Root activation was performed.

## Exact candidate and completed scan

- Chat-gpt PR #701 candidate: `dd55b1856252631d978914a5d43eefc4f4c7f89a`
- Full History Secret Scan run: `49664535118`
- Job: `152972055020`, `Gitleaks PR diff and all fetched refs`
- Job conclusion: SUCCESS.

Decoded job log confirms:
- Gitleaks full-history baseline scanned 9,685 commits and approximately 28.47 MB.
- Gitleaks reported `no leaks found`.
- Merge-resolution scan completed with `covered=229 eligible=228 unsupported=0 unscanned=0`.
- Git object audit observed 10,021 reachable commits and 229 merges; its pre-merge-scan inventory showed 228 eligible merges and 0 covered at that stage. The subsequent merge-resolution scanner completed all 228 eligible merges.
- Baseline validator accepted an empty JSON finding report.
- No secret-bearing report fields were printed in diagnostics.

This PASS applies only to the baseline full-history scan and merge-resolution coverage on the exact candidate above. It does not prove that every legacy allowlist exception is necessary.

## Adversarial audit: necessity-proof test currently has a false-independence defect

The existing test `test_necessity_report_requires_exactly_twenty_seven_unique_full_coordinate_findings` constructs its expected manifest by enumerating `EXPECTED_LINE_EXCEPTIONS` and assigning synthetic columns from the enumeration index:

- `StartColumn = index`
- `EndColumn = index + 12`

Those coordinates are not derived from an independent source-bound oracle, nor verified against Gitleaks' detector match coordinates. The test only proves that the verifier compares a report against a supplied manifest; it does not prove that the manifest is correct or independent.

Therefore:
- The current test is useful as a verifier contract test, but it is not evidence of an independent coordinate oracle.
- The 27 expected records are bound to commit/path/line/rule tuples, but their column ranges are presently fabricated test values.
- No production necessity run may use those synthetic coordinates as an approved manifest.
- The current `verify_necessity_report` correctly compares full seven-field identities, but that strict comparison cannot repair an untrusted expected manifest.

## Scope/count ambiguity requiring resolution before implementation

The orchestration warning and checkpoint language refer to a reviewed “16-scan legacy allowlist matrix”, while the current validator defines 27 `EXPECTED_LINE_EXCEPTIONS` and the necessity test removes all 27 from a 44-entry configuration, retaining 17 entries (15 baseline entries plus 2 synthetic fixtures).

These are different dimensions and currently lack a documented mapping:
- 27 line-scoped exception entries;
- 16 scans described as the required legacy matrix;
- 44 total allowlists;
- 17 allowlists retained by the existing reduced necessity configuration.

Do not infer that 16 means 16 exceptions, 16 scan groups, or 16 test cases. The matrix design must explicitly map every scan to the exact rule/configuration/revision scope and the subset of the 27 entries it evaluates. Until that mapping is reviewed and deterministic, necessity remains UNKNOWN.

## Required next atomic work

1. Design a source-bound, independent full-coordinate oracle. It must not derive its expected columns by copying Gitleaks output or by synthetic enumeration. It must independently identify detector match spans from immutable commit blobs and a documented compatible rule implementation, then validate the coordinate convention against separately obtained Gitleaks observations.
2. Add adversarial tests proving the oracle rejects altered start/end columns, wrong source blobs, changed line contents, duplicate identities, missing findings, extra findings, and unsupported detector semantics.
3. Define the 16-scan matrix explicitly and reconcile it with the 27 line-scoped exceptions, 44 configured entries, and 17-entry reduced configuration. Each matrix row must state purpose, config transformation, revision scope, expected finding set, and fail-closed condition.
4. Only after independent review of the oracle and matrix, execute the 16 scans in an isolated CI job. Do not modify the allowlist configuration as a side effect of this proof.
5. Keep PR #701 full-history baseline PASS separate from allowlist necessity PASS.

## Current classification

- Exact-head full-history baseline scan: PASS.
- Exact-head merge-resolution scan: PASS (228/228 eligible merges; 0 unsupported; 0 unscanned).
- Git object enumeration and inventory: PASS for this workflow execution.
- Full-coordinate verifier comparison: implemented.
- Independent full-coordinate expected-manifest oracle: NOT IMPLEMENTED.
- Necessity manifest column provenance: INVALID / SYNTHETIC IN TEST FIXTURE; not acceptable for production proof.
- Reviewed 16-scan legacy allowlist matrix: NOT IMPLEMENTED / COUNT MAPPING UNRESOLVED.
- Allowlist necessity: UNKNOWN / NOT RUN.
- Live staging smoke: NOT RUN.
- Independent Witness provider and independently administered CAS anchor: BLOCKED / UNKNOWN.
- Durable storage, restart/PITR continuity, and real remote two-writer race: UNKNOWN.
- Worker request-path caller wiring: NOT PRESENT / NOT EVIDENCED.
- R4 activation readiness: UNKNOWN / BLOCKED.

## Safety boundary

No provider resource was provisioned. No credentials were created or requested. No merge, deployment, Main/Production change, Worker wiring, or Root activation occurred.
