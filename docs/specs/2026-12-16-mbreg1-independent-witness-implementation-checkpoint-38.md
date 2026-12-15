# MBREG1 Independent Witness Implementation — Checkpoint 38 (Revalidated)

Date: 2026-12-16

## Scope

This checkpoint supersedes the earlier Checkpoint 38 draft. It records the NUL-path correction, subsequent canonical-path validation hardening, removal of duplicated baseline diagnostic validation, and current exact-head CI/parity evidence.

All changes remain on isolated feature/test branches. No merge, deployment, Worker request-path wiring, Main/Production modification, or Root activation was performed.

## Exact current PR candidates

- Chat-gpt PR #701: `dd55b1856252631d978914a5d43eefc4f4c7f89a`
- Security Engine PR #29: `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`
- Security Engine PR #30: `720a85e419557ed46a3ad588cb26f9c1def91fca`

PRs #29, #30, and #701 remain Open / Draft / Unmerged.

The parity workflow at PR #30 head pins the exact current connector candidate `dd55b1856252631d978914a5d43eefc4f4c7f89a` and Python candidate `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`.

## Findings and atomic corrections

### 1. Actual NUL byte validation

The canonical identity predicate rejects an actual NUL byte/code point in the finding path. A regression test appends an actual NUL character to a valid path and verifies that the identity is rejected.

### 2. Canonical repository-relative path and RuleID validation

The full-coordinate identity validator previously accepted more malformed paths than the shell script's diagnostic validator. This created inconsistent trust decisions between the necessity verifier and baseline diagnostic output.

The canonical validator now enforces:
- Commit is a lowercase full SHA-1 or SHA-256 object ID.
- File path is non-empty, at most 512 characters, repository-relative, and canonical.
- Reject absolute paths, drive-qualified paths, backslashes, empty path segments, `.` and `..` segments, NUL, and ASCII control characters.
- Rule ID must match `[A-Za-z0-9_.-]{1,128}`.
- All four source coordinates are positive strict integers; booleans and floats are rejected.
- End coordinates cannot reverse or produce an empty same-line range.

Regression tests cover path traversal, duplicate separators, dot segments, Windows drive/backslash paths, control characters, excessive path length, malformed Rule IDs, NUL, and malformed coordinate types.

### 3. One source of truth for baseline diagnostics

The baseline diagnostic path in `security/run_full_history_secret_scan.sh` now imports and calls `canonical_finding_identity` rather than maintaining a second implementation. It emits only the seven redacted-safe identity fields; secret-bearing report fields are never printed.

This removes policy drift between baseline diagnostics and full-coordinate necessity verification.

## Exact CI evidence

### Chat-gpt PR #701

- Cloud Engineering Connector CI: run `49664535024`, SUCCESS.
  - npm dependency advisory audit: PASS.
  - Full tests: PASS.
  - JavaScript syntax and Wrangler configuration checks: PASS.
  - Staging post-deploy smoke: SKIPPED.
- Gitleaks Allowlist Integrity: run `49664535049`, SUCCESS.
  - Allowlist integrity tests: PASS.
  - Gitleaks allowlist policy validation: PASS.
- Full History Secret Scan: run `49664535118`, IN PROGRESS at checkpoint creation.
  - No result is claimed for this exact latest candidate until the job completes.

Previous full-history scan on earlier PR #701 candidate `cd5cd9fad1aa9530e68cc1254c289872be517491` passed (run `49653324831`), but that result is not transferred to the newer candidate after shell-script and identity-validator changes.

### Security Engine PR #30

- Cross-Language Parity: run `49664572248`, SUCCESS.
- Python 3.11.18 and 3.13.17 matrix legs both PASS.
- Both legs checked byte-identical shared fixtures, Python and JavaScript Witness/Merkle vectors, Python HTTP CAS and remote-probe safety tests, JavaScript HTTP CAS fixture tests, and exact verifier output parity.
- The workflow pins the exact current PR #29 and PR #701 candidate SHAs listed above.

### Security Engine PR #29

- Exact Python candidate: `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`.
- Security Engine CI run `49652173873`: SUCCESS; Python 3.11.18 and 3.13.17 both PASS.

## Review thread inventory

Latest thread inventory:
- PR #701: 17 total, 0 unresolved.
- PR #29: 15 total, 0 unresolved.
- PR #30: 4 total, 0 unresolved.

Thread closure is not equivalent to a fresh independent review on each exact current head.

## Classification

- Actual NUL byte rejection: PASS in allowlist-integrity tests.
- Canonical path/RuleID validation: PASS in Cloud Engineering Connector CI.
- Baseline diagnostics and necessity verification use the same canonical identity function: implemented; latest full-history workflow still running.
- JavaScript CI: PASS on exact current PR #701 head.
- Gitleaks allowlist integrity: PASS on exact current PR #701 head.
- Cross-language Witness/Merkle and HTTP CAS parity: PASS on exact current pins, Python 3.11.18 and 3.13.17.
- Full-history secret scan on latest PR #701 head: IN PROGRESS.
- Legacy allowlist necessity proof: UNKNOWN / NOT RUN; independent full-coordinate oracle and reviewed 16-scan legacy allowlist matrix remain unimplemented.
- Live staging smoke: NOT RUN.
- Independent Witness provider and independently administered CAS anchor: BLOCKED / UNKNOWN.
- Durable storage, restart/PITR continuity, and real remote two-writer race: UNKNOWN.
- Worker request-path caller wiring: NOT PRESENT / NOT EVIDENCED.
- R4 activation readiness: UNKNOWN / BLOCKED.

## Next atomic gates

1. Inspect the exact-head full-history scan on `dd55b1856252631d978914a5d43eefc4f4c7f89a`; investigate any finding before claiming PASS.
2. Implement the independent full-coordinate oracle and reviewed 16-scan legacy allowlist necessity matrix without weakening baseline protections.
3. Obtain fresh independent adversarial review against the exact PR #29, #30, and #701 heads.
4. Establish an independently administered external Witness/CAS provider and verify its administrative, credential, storage, backup, and failure domains.
5. Run remote CAS two-writer, ambiguous-commit, restart, and PITR tests against a disposable scope only after a real endpoint and secrets exist.
6. Keep Worker request-path wiring and R4 activation blocked until the external Witness continuity proof is independently established and explicitly authorized.

## Safety boundary

No provider resource was provisioned. No credentials were created or requested. No merge, deployment, Main/Production change, Worker wiring, or Root activation occurred.
