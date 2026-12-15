# MBREG1 Independent Witness Implementation — Checkpoint 37 (Revalidated)

Date: 2026-12-16

## Scope

This checkpoint supersedes the earlier draft of Checkpoint 37 and records exact-head evidence after the connector PR advanced. It closes the full-history secret-scan execution gate and refreshes the cross-language parity workflow against the exact latest PR heads.

No merge, deployment, Worker request-path wiring, Main/Production modification, or Root activation was performed.

## Exact current PR candidates

- Chat-gpt PR #701: `cd5cd9fad1aa9530e68cc1254c289872be517491`
- Security Engine PR #29: `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`
- Security Engine PR #30: `8f5520bad7821fcd31a4d8b9f33d89c129dd47bf`

All three PRs remain Open / Draft / Unmerged.

PR #701 advanced by two commits from the previously checkpointed JavaScript candidate `0a9e5335f19bdf7a320a8db7771d707cda66cd07`. GitHub compare reports only two files changed:
- `security/tests/test_gitleaks_necessity_identity.py`
- `security/validate_gitleaks_allowlists.py`

The Witness protocol implementation and its tests are byte-identical to the previous candidate. The latest commit adds a test rejecting an actual NUL byte in a Gitleaks finding path. The validator changes strengthen full-coordinate finding identity and allowlist necessity evidence checks.

The parity workflow was updated and committed at PR #30 head `8f5520bad7821fcd31a4d8b9f33d89c129dd47bf` to pin exact current candidates:
- Python PR #29: `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`
- JavaScript PR #701: `cd5cd9fad1aa9530e68cc1254c289872be517491`

## Exact-head CI and security evidence

### Chat-gpt PR #701

- Cloud Engineering Connector CI: run `49653324832`, SUCCESS.
  - npm dependency advisory audit: PASS.
  - Tests: PASS.
  - JavaScript syntax and Wrangler configuration checks: PASS.
  - Post-deploy staging smoke: SKIPPED; no live deployment evidence is claimed.
- Full History Secret Scan: run `49653324831`, SUCCESS.
  - Gitleaks version: 8.30.1.
  - 9,670 commits scanned; approximately 28,449,114 bytes (28.45 MB).
  - Result: `no leaks found`.
  - Full-history baseline: PASS.
  - Redacted baseline report: valid empty JSON array.
  - Merge-resolution scanner: `status=complete covered=225 eligible=224 unsupported=0 unscanned=0`.
  - One octopus merge was conservatively scanned using first-parent mode.
  - All fetched Git refs and reachable commits were included in the completed scan job.
  - The separate Git object inventory observed 10,002 reachable commits and 225 merge commits. Do not conflate this object inventory count with Gitleaks' 9,670 scanned-commit count.
- Gitleaks Allowlist Integrity: run `49653324732`, SUCCESS.
  - Allowlist integrity tests: PASS.
  - Allowlist policy validation: PASS.

### Security Engine PR #29

- Security Engine CI: run `49652173873`, SUCCESS.
- Python 3.11.18 and 3.13.17 unit-test matrix: PASS.

### Security Engine PR #30

- Security Engine CI: run `49663645368`, SUCCESS.
- Cross-Language Parity: run `49663645383`, SUCCESS.
- Python 3.11.18 and 3.13.17 matrix legs both PASS.
- Both legs checked byte-identical shared fixtures, Python and JavaScript Witness/Merkle vectors, Python HTTP CAS and remote-probe safety tests, JavaScript HTTP CAS fixture tests, and exact verifier output parity.
- The parity workflow pins the exact current PR #29 and PR #701 candidate SHAs listed above.

## Explicit unresolved allowlist classification

The full-history workflow explicitly reports:

`NECESSITY_NOT_RUN: UNKNOWN`

Reason:
- An independent full-coordinate oracle is not implemented.
- The reviewed 16-scan legacy allowlist necessity matrix is not implemented.

Therefore:
- Full-history baseline scan: PASS.
- Merge-resolution coverage scan: PASS.
- Gitleaks allowlist integrity: PASS.
- Legacy allowlist necessity proof: UNKNOWN / NOT RUN.
- No claim is made that any legacy allowlist is necessary or fully justified.

## Review thread inventory

Latest thread inventory:
- PR #701: 17 total, 0 unresolved.
- PR #29: 15 total, 0 unresolved.
- PR #30: 4 total, 0 unresolved.

These are thread-resolution counts only; they do not represent a new independent Gitar review on every exact latest head.

## Classification

- Python Witness CI: PASS (3.11.18 and 3.13.17).
- JavaScript CI on exact current PR #701 head: PASS.
- Cross-language Witness/Merkle and HTTP CAS parity on exact current candidate pins: PASS (Python 3.11.18 and 3.13.17).
- Full-history Gitleaks baseline on exact current PR #701 head: PASS; no leaks found in 9,670 scanned commits.
- Merge-resolution coverage: PASS; 225 covered, 0 unscanned.
- Gitleaks allowlist integrity on exact current PR #701 head: PASS.
- Legacy allowlist necessity: UNKNOWN / NOT RUN.
- Live staging smoke: NOT RUN.
- Independent Witness provider and independently administered CAS anchor: BLOCKED / UNKNOWN.
- Durable storage, restart/PITR continuity, and real remote two-writer race: UNKNOWN.
- Worker request-path caller wiring: NOT PRESENT / NOT EVIDENCED.
- R4 activation readiness: UNKNOWN / BLOCKED.

## Next atomic gates

1. Implement the independent full-coordinate oracle and reviewed 16-scan allowlist necessity matrix; do not weaken the current fail-closed baseline.
2. Obtain a fresh independent adversarial review against the exact PR #29, #30, and #701 heads.
3. Establish an independently administered external Witness/CAS provider and verify its administrative, credential, storage, backup, and failure domains.
4. Run remote CAS two-writer, ambiguous-commit, restart, and PITR tests against a disposable scope only after the external endpoint and secrets exist.
5. Wire the Worker request path only after the external anchor proof boundary is established and explicitly authorized.
6. Keep R4 activation blocked until both root-key selection and independently verifiable Witness continuity are satisfied.

## Safety boundary

No provider resource was provisioned. No credentials were created or requested. No merge, deployment, Main/Production change, Worker wiring, or Root activation occurred.
