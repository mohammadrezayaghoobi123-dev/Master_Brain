# MBREG1 Independent Witness Implementation — Checkpoint 37

Date: 2026-12-16

## Scope

This checkpoint closes the full-history secret-scan execution gate that remained in progress at Checkpoint 36. It records exact workflow evidence and preserves the remaining allowlist-necessity uncertainty.

No merge, deployment, Worker request-path wiring, Main/Production modification, or Root activation was performed.

## Exact candidate and workflow

- Repository: `mohammadrezayaghoobi123-dev/Chat-gpt`
- PR: #701
- Exact candidate SHA: `0a9e5335f19bdf7a320a8db7771d707cda66cd07`
- Workflow run: `49652165373`
- Job: `Gitleaks PR diff and all fetched refs`
- Job conclusion: SUCCESS

## Full-history scan evidence

The workflow log reports:

- Gitleaks version: 8.30.1.
- 9,662 commits scanned.
- Approximately 28,440,170 bytes (28.44 MB) scanned.
- Result: `no leaks found`.
- Full-history baseline: PASS.
- Redacted baseline report: valid empty JSON array.
- Synthetic HMAC allowlists: both pinned to verified exact source lines.
- Merge-resolution scanner: `status=complete covered=225 eligible=224 unsupported=0 unscanned=0`.
- One octopus merge was scanned conservatively using first-parent mode.
- Every fetched Git ref and reachable commit was included in the completed scan job.

The scanner's Git object audit separately reported 9,994 reachable commits and 225 merge commits in the checked-out object inventory. The baseline Gitleaks run reports 9,662 commits; these are distinct enumerations/scopes and must not be conflated.

## Explicit unresolved classification

The workflow explicitly reported:

`NECESSITY_NOT_RUN: UNKNOWN`

Reason:
- Independent full-coordinate oracle is not implemented.
- Reviewed 16-scan legacy allowlist matrix is not implemented.

Therefore:
- Full-history baseline scan: PASS.
- Merge-resolution coverage scan: PASS.
- Allowlist necessity proof: UNKNOWN / NOT RUN.
- This checkpoint does not claim that any legacy allowlist is necessary or fully justified.

## PR communication

A top-level evidence comment was added to PR #701 (comment ID `7750592838`) with the exact scan results and the explicit `NECESSITY_NOT_RUN` limitation.

## Current branch and PR state

At checkpoint time:
- PR #29 HEAD: `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`, OPEN, Draft.
- PR #30 HEAD: `7e72ece293080f9b98bcfedadfa1758a68642cf7`, OPEN, Draft.
- PR #701 HEAD: `0a9e5335f19bdf7a320a8db7771d707cda66cd07`, OPEN, Draft.

Review thread state at last query:
- PR #29: 15 total, 0 unresolved.
- PR #30: 4 total, 0 unresolved.
- PR #701: 17 total, 0 unresolved.

Thread closure is not equivalent to a fresh independent review on the latest exact heads. Gitar review submissions in the available timeline predate the final December 16 candidate commits.

## Classification after this checkpoint

- Python Witness CI: PASS (3.11.18 and 3.13.17).
- JavaScript Witness CI: PASS.
- Cross-language Witness/Merkle and HTTP CAS parity: PASS (Python 3.11.18 and 3.13.17).
- Full-history Gitleaks baseline: PASS, no leaks found in 9,662 scanned commits.
- Merge-resolution coverage: PASS, 225 covered, 0 unscanned.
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
