# MBREG1 Independent Witness Implementation — Checkpoint 40

Date: 2026-12-16

## Scope

This checkpoint records the source-bound Gitleaks necessity-coordinate oracle, its correction to match upstream Gitleaks location semantics, the exact-head allowlist-integrity CI result, and cross-repository parity pin refresh.

All changes remain on isolated feature/test branches. No merge, deployment, Worker request-path wiring, Main/Production modification, provider provisioning, or Root activation was performed.

## Chat-gpt PR #701 — exact candidate

- Branch: `security/mbreg1-independent-witness-protocol-20261215`
- Latest candidate SHA: `df8e278d55a81394bd69cf5e09479165a10c9421`
- PR #701 remains Open / Draft / Unmerged.

### Source-bound necessity-coordinate oracle

The prior necessity identity tests manufactured StartColumn/EndColumn from an enumeration index. That fixture was removed from the production-like test manifest path.

The replacement `derive_source_bound_necessity_manifest(repo_root)`:
- Pins the Gitleaks v8.30.1 `generic-api-key` rule source to upstream commit `83d9cd684c87d95d656c1458ef04895a7f1cbd8e`.
- Pins the exact rule-regex bytes by SHA-256 `7495022a38032a23021a467d3489c2092ffc4d38de187712c81413ef3cdbf7fa`.
- Reads each historical source blob with `git show <commit>:<path>`; it does not consume Gitleaks JSON.
- Evaluates the pinned rule over the complete source blob, requires exactly one match overlapping each designated line, and rejects matches whose start or normalized end crosses that line boundary.
- Requires a non-empty ASCII target line and ASCII match, avoiding Unicode character-vs-byte offset ambiguity.
- Enforces the rule's first capture group and entropy threshold (>3.5).
- Derives Gitleaks full-match coordinates from the match span, not the captured secret.

Upstream Gitleaks v8.30.1 source inspection established that finding location uses the full regex match, not the captured Secret group, and that trailing LF is trimmed before location calculation. The oracle now mirrors this exact trailing-LF normalization. This was necessary for the historical ICU metadata line, where the regex match included the following LF but the reported finding location did not.

A regression test injects a synthetic cross-line match and verifies the oracle rejects it. The source-derived manifest now resolves all 27 pinned line exceptions without synthetic coordinates.

### TDD and CI evidence

- Test-first commit `ae4bb17ca546602b9fdfc84fb9b3347500fabdf6`: expected CI failure, ImportError because the new source-oracle function did not yet exist.
- Initial implementation commit `6cb32e784ead2c2e7604093a8490e4d2cede46c0`: allowlist-integrity CI SUCCESS, 97 tests, 10 skipped.
- Full-source boundary audit exposed a cross-line normalization issue at the historical ICU metadata entry. The first strict version failed closed; this was not waived.
- Cross-line regression test commit `64666264330863b2ddba7c4fe740727680b88925` initially retained that failure.
- Corrective commit `df8e278d55a81394bd69cf5e09479165a10c9421`: mirrors upstream trailing-LF normalization while still rejecting matches that start on a prior line.
- Exact-head Gitleaks Allowlist Integrity run `49668192324`: SUCCESS.
  - 98 tests ran.
  - 10 skipped because the pinned Gitleaks binary was unavailable in this workflow.
  - Policy validation step SUCCESS.
  - This verifies the source oracle and its regression tests, not a live Gitleaks necessity scan.

### Full-history scan status

- Exact candidate full-history scan run `49668192168` is IN PROGRESS at checkpoint creation.
- Its merge-resolution coverage step is still running; no PASS is claimed for this candidate yet.
- Prior exact candidate `dd55b1856252631d978914a5d43eefc4f4c7f89a` full-history scan run `49664535118` passed (9,685 commits; no leaks; 228/228 eligible merge resolutions covered), but that result is not transferred to the newer candidate.

## Cross-repository parity refresh

Security Engine PR #30 branch `test/mbreg1-cross-language-parity-20261215` was updated so `.github/workflows/mbreg1-cross-language-parity.yml` pins the exact current Chat-gpt candidate `df8e278d55a81394bd69cf5e09479165a10c9421` rather than the older `dd55b1856252631d978914a5d43eefc4f4c7f89a`.

- Security Engine parity branch head: `330fd9dea7eaa7df5c352a11c68211c0b471eed3`.
- Cross-Language Parity run `49668326501`: SUCCESS.
- Python 3.11.18 and 3.13.17 matrix jobs both PASS.
- Both jobs checked out the exact pinned Chat-gpt candidate `df8e278d55a81394bd69cf5e09479165a10c9421`.
- Shared fixture byte identity, Python/JavaScript verifier and Merkle vectors, Python HTTP CAS and remote-probe tests, JavaScript HTTP CAS fixture tests, and exact final output comparison all PASS.

## Important boundaries and unresolved work

- Source-bound coordinate oracle: IMPLEMENTED; exact-head unit/integrity CI PASS.
- Actual Gitleaks-vs-oracle coordinate comparison for all 27 records: NOT RUN.
- Allowlist necessity proof: UNKNOWN / NOT RUN.
- The “16-scan” matrix still has no authoritative mapping to 27 line-scoped entries, 44 configured entries, and 17 entries in the reduced config. Do not infer the meaning of 16 or launch a necessity scan until the matrix rows and their exact revision/config scopes are specified and reviewed.
- Baseline full-history scan on latest candidate: IN PROGRESS.
- Live staging smoke: NOT RUN.
- Independent Witness provider and independently administered CAS anchor: BLOCKED / UNKNOWN.
- Durable storage, restart/PITR continuity, and real remote two-writer race: UNKNOWN.
- Worker request-path caller wiring: NOT PRESENT / NOT EVIDENCED.
- R4 activation readiness: UNKNOWN / BLOCKED.

## Safety boundary

No provider resource was provisioned. No credentials were created or requested. No merge, deployment, Main/Production change, Worker wiring, or Root activation occurred.
