# MBREG1 Cross-Runtime Conformance Status — 2026-12-24

## Purpose

This record separates implementation evidence from interoperability claims across the Python Security Engine and JavaScript Cloud Engineering Connector. It is an evidence ledger, not a production-readiness declaration.

## Evidence snapshot

| Surface | Reference | Observed evidence | Boundary |
|---|---|---|---|
| Python TBFW store/runtime | Security Engine PR #32; implementation pin `71a30440ccb99a359617281d1ed1d10556737132`; later PR head `dfcc9d69148c813b2e88b3d51dc0f36b061c6052` | Prior exact implementation-head CI passed Python 3.11/3.13 tests and sidecar build/smoke; later head is documentation-only relative to that implementation pin | Does not qualify an external production provider or independent witness authority |
| JavaScript TBFW adapter | Chat-gpt PR #703; head `6f5d08af511326c8764a3441056a8a2afdd119f6` | CI run `49620882182` passed; 330 passed, 5 skipped, 0 failed; full-history secret scan run `49620882192` passed | Adapter tests do not establish parity with the Python implementation or Cloudflare live behavior |
| JavaScript witness transaction vectors | Chat-gpt PR #691; head `a3a843763936ff51f09b7f1abc4920383b9f37fd` | CI run `51452342514` passed; vector harness reports 320 passed, 5 skipped, 0 failed | Fixture explicitly marks 7 executable and 5 deferred; this is partial consumption, not full 12-scenario conformance |
| JavaScript connector/verifier | Chat-gpt PR #690; head `dd82794b6a53efe3dd43455a3fc84c1e65c79279` | CI run `51453087596` passed; 309 passed, 0 failed | Full-history secret scan run `51453087557` failed with five generic-api-key findings |
| Cross-repository private checkout | Master_Brain PR #52; head `2e32a181012530a104f2fc872acb59f5708a5680` | Public checks pass; private checkout is blocked by GitHub HTTP 401 | Private source conformance has not executed |
| Consumer pin and runtime contract | Master_Brain PR #57; head `fdaad5a53f97bd56b53b34cc7c2107af1cc9a16c` | Runtime build/auth/PostgreSQL contract workflow run `51453984218` passed | Does not imply deployment or provider qualification |

## Required cross-runtime acceptance gates

The following gates remain open until a single fixture/oracle is consumed by both implementations and compared on exact outputs and post-operation state:

1. Canonical serialization: same UTF-8 bytes for the same protocol object, including non-ASCII keys/values, escaped characters, nulls, and integer boundaries.
2. Request identity: same deterministic request ID for the complete transaction tuple; changed predecessor or authenticated attributes must change the ID.
3. Event/checkpoint chain: same event digest, predecessor digest, sequence, and signature-domain separation.
4. Retry and interruption: exact retry is idempotent after ambiguous commit; altered retry is rejected; no duplicate sequence is appended.
5. Rollback and restore: stale Primary, stale Witness, and simultaneous stale restore are rejected against an independently held monotonic floor.
6. Key rotation: rotation preserves the monotonic floor and rejects stale/revoked key material.
7. Policy binding: policy/root-key mismatch is rejected before either store or journal mutates.

## Explicitly deferred scenarios

The shared JavaScript fixture currently labels five scenarios deferred:

- root-key rotation preserves floor;
- Primary restored below Witness;
- Witness restored below Primary;
- both stores restored below an independent checkpoint;
- policy mismatch rejected before store mutation.

The policy-mismatch path has a separate JavaScript verifier regression test, but this does not convert the five-scenario fixture suite to fully consumed status. The three restore scenarios require an independently held monotonic floor; mocks alone cannot prove rollback resistance.

## Security and production boundaries

- PRs remain Draft/Open/Unmerged.
- No Main or Production mutation, deployment, secret read/write, or provider operation is authorized by this record.
- PR #690 full-history secret scan remains failed pending source-coordinate adjudication; no broad allowlist is justified.
- PR #52 private checkout remains blocked by HTTP 401; no bypass or gate weakening is acceptable.
- Cloudflare staging tests and fake Durable Object storage do not establish live Cloudflare execution.
- Production anti-rollback, independent witness administration, key custody, recovery authority, and provider qualification remain UNKNOWN / NOT ESTABLISHED.

## Exit criteria

Do not claim cross-runtime conformance until both language implementations run the same complete fixture set, compare canonical bytes and resulting state, and pass the adversarial restore tests against a separately administered monotonic witness or equivalent independently controlled floor.

## Addendum — CI revalidation after ledger commit

This addendum records a later re-read of exact PR heads and workflow jobs.

| Surface | Exact head | Workflow evidence | Updated assessment |
|---|---|---|---|
| Master_Brain PR #57 | `3420e9aebd3b5bc67d38ea288695a2bae0602e3e` | Runtime Build and Contract CI run `51454988203`: SUCCESS; CI run `51454988296`: all required jobs SUCCESS; MBREG1 Conformance run `51454994656`: SUCCESS | The evidence-ledger change passes its repository checks and the closed schema/reference-model/SQLite-adapter validation. Production Gate was SKIPPED, not passed. |
| Chat-gpt PR #703 | `6f5d08af511326c8764a3441056a8a2afdd119f6` | Connector CI run `49620882182`: SUCCESS; 330 passed, 5 skipped, 0 failed. Full History Secret Scan run `49620882192`: SUCCESS | This JavaScript adapter path has a clean observed full-history scan at that exact head. It is not proof of Python/JavaScript parity or live Cloudflare behavior. |
| Chat-gpt PR #690 | `dd82794b6a53efe3dd43455a3fc84c1e65c79279` | Connector CI run `51453087596`: SUCCESS; Full History Secret Scan run `51453087557`: FAILURE | Keep blocked pending exact finding adjudication. |
| Chat-gpt PR #691 | `a3a843763936ff51f09b7f1abc4920383b9f37fd` | Connector CI run `51452342514`: SUCCESS; Full History Secret Scan run `51452342504`: FAILURE | Keep blocked pending exact finding adjudication. Seven fixture scenarios are executable; five remain deferred. |
| Master_Brain PR #52 | `2e32a181012530a104f2fc872acb59f5708a5680` | Cross-Repository Conformance run `51444113085`: FAILURE; public quality/runtime/org-policy checks SUCCESS | Private checkout remains blocked by HTTP 401; no private fixture validation was completed. |

### Interpretation

The new Master_Brain ledger commit is validated by its required CI and conformance jobs. This does not close the system-level integration gaps. PR #703's clean history scan is specific to its own exact commit and does not clear the independent failures on PRs #690 and #691. The five deferred restore/rotation/policy scenarios remain deferred; no status promotion is justified.

No PR was merged, no deployment was performed, no Main/Production state was changed, and no secret or credential was read or modified during this revalidation.


## Addendum — CI completion for ledger revalidation commit

The documentation-only evidence update at exact HEAD `ad258e54b43f5b21aa0416d09693b21c5079ccdf` has now completed its required checks:

- CI run `51455275813`: Secrets Scan, Structure, Lint & Test, Contracts, Capabilities, and CI Gate all SUCCESS.
- Runtime Build and Contract CI run `51455275746`: Runtime build, auth, and PostgreSQL contract SUCCESS.
- Production Gate was SKIPPED. This is not a production qualification or deployment result.

The pull request remains OPEN / DRAFT / UNMERGED. This revalidation adds no new evidence for production provider qualification, independent administrator/key custody, anti-rollback recovery, or complete cross-language fixture parity. PR #52 private checkout remains HTTP 401; PRs #690 and #691 retain their observed Full History Secret Scan failures; PR #703 retains its separate clean scan result.


## Addendum — forensic triage of the five historical generic-api-key findings

The Full History Secret Scan job logs for Chat-gpt PR #690 (run `51453087557`, job `158999361111`) and PR #691 (run `51452342504`, job `158996834237`) were inspected without reproducing candidate values.

Both runs report the same five finding locations:

| Historical commit (short) | Path | Line | Source-level classification |
|---|---|---:|---|
| `1614dc26851b` | `docs/security/2026-12-18-worker-access-oidc-integration-execution-ledger.md` | 155 | A 40-character Git commit object ID in a documented implementation-commit list. The referenced commit resolves in this repository. |
| `a0eacc025682` | `security/tests/test_full_history_scan_orchestration.py` | 315 | Test assertion containing a literal regex pattern with a 64-character digest; that digest matches the pinned `GENERIC_API_KEY_RULE_REGEX_SHA256` constant. |
| `fb79e2eb4ca4` | `security/tests/test_full_history_scan_orchestration.py` | 315 | Same test-file blob and same digest-backed regex assertion as the preceding finding; duplicate historical occurrence. |
| `8d00c96d0817` | `security/tests/test_full_history_scan_orchestration.py` | 315 | Earlier form of the test assertion: a regex literal used to verify the allowlist rule pattern, not a credential value. |
| `6cb32e784ead` | `security/validate_gitleaks_allowlists.py` | 458 | The named `GENERIC_API_KEY_RULE_REGEX_SHA256` constant: a 64-character SHA-256 digest pinning the upstream Gitleaks generic-api-key regex. |

### Triage decision

These five observed matches are source-level false positives: one Git commit identifier, two historical occurrences of the same pinned rule digest in a test assertion, one earlier regex-test literal, and the digest constant itself. The classification is based on the exact historical file, line, surrounding code, and (where applicable) matching constant—not on the rule name alone.

No secret value was copied into this ledger. No broad rule suppression, fingerprint allowlist, or source-history rewrite was added. The Full History Secret Scan remains mechanically red until the scanner's policy is updated or its matching behavior is changed. Any future exception must bind to the exact finding identity and independently verified source semantics; a blanket `generic-api-key` exception is prohibited.

This triage does not establish that the repository contains no other secrets, and it does not replace credential hygiene or a clean full-history scan.


## Addendum — root cause in Full History Secret Scan control flow

A source read of Chat-gpt `security/run_full_history_secret_scan.sh` and `security/validate_gitleaks_allowlists.py` identified a control-flow gap beyond the five adjudicated matches:

1. The script runs Gitleaks against all fetched refs first.
2. Any non-zero baseline result immediately emits redacted coordinates and exits.
3. The baseline validator and all downstream necessity analysis are unreachable when findings exist.
4. The script itself states `NECESSITY_NOT_RUN: UNKNOWN` and explicitly says the claim-evidence-derived necessity plan is not implemented.

Therefore, the five findings can be correctly classified as source-level false positives while the gate remains mechanically red. The present design has no complete, executable path that proves exact exceptions are necessary and that all non-exempt findings remain rejected.

### Required atomic remediation design (not yet implemented)

- Keep the raw Gitleaks report private; never print Secret, Match, Line, author, or commit-message fields.
- Normalize each finding to a strict identity: full commit SHA, normalized repository-relative path, rule ID, start/end line and column.
- Compare the complete observed finding multiset against a version-controlled, reviewed manifest. Reject malformed, duplicate, missing, stale, or extra identities.
- For each exception, run the prescribed necessity matrix against the exact historical object and neighboring non-matching controls; prove the exception removes only that one reviewed finding.
- Independently run a full-history scan after applying only those exact exceptions and fail on every unlisted finding.
- Add TDD coverage for duplicate findings, moved lines, changed commit IDs, path traversal, rule changes, new unlisted findings, missing matrix runs, and secret-material non-disclosure.
- Do not report the gate PASS until both exact necessity and residual full-history cleanliness are demonstrated.

No Gitleaks configuration, ignore file, allowlist, workflow, or source history was modified in this step. This is a verified design blocker, not a completed repair.


## Addendum — exact-line historical Gitleaks remediation verified

The five previously adjudicated source-level false positives were added to the existing commit/path/line-scoped policy on the PR #690 base branch. No broad rule suppression was introduced.

### Exact source identity additions

- `1614dc26851bcf39385309d4883f990a44d75fcd` — OIDC execution ledger, line 155.
- `a0eacc025682d4f5dc174a8f1344e3bb67974d23` — historical orchestration test, line 315.
- `fb79e2eb4ca471356b41a4e605149bc906b7d47f` — historical orchestration test, line 315.
- `8d00c96d0817be5aa6437be9cf10cc05c7314575` — historical orchestration test, line 315.
- `6cb32e784ead2c2e7604093a8490e4d2cede46c0` — allowlist validator, line 458.

Each exception is bound to the exact full commit, repository-relative path, source line, and `generic-api-key` rule. The validator derives and verifies the literal line regex from the pinned historical Git object. The total policy inventory is now 49 entries, including 32 pinned line exceptions; existing 15 baseline entries and 2 synthetic fixtures remain intact.

### Exact-head evidence

| PR | Head | Run | Result |
|---|---|---:|---|
| Chat-gpt #690 | `8ec7a87a2cd2316f8975cd61a56167be6d48019f` | `51457151061` Allowlist Integrity | SUCCESS |
| Chat-gpt #690 | same | `51457151128` Connector CI | SUCCESS — 214 tests across 27 files; staging smoke SKIPPED |
| Chat-gpt #690 | same | `51457151082` Full History Secret Scan | SUCCESS |
| Chat-gpt #691 | `468dc80b5b4c3ea8d2b1a3f66975dda01d7bcec0` | `51457321767` Allowlist Integrity | SUCCESS |
| Chat-gpt #691 | same | `51457321684` Connector CI | SUCCESS — 214 tests across 27 files; staging smoke SKIPPED |
| Chat-gpt #691 | same | `51457321673` Full History Secret Scan | SUCCESS |

Both full-history jobs completed the PR diff scan, merge-resolution coverage checks, Git object inventory audit, merge-resolution scan, and fetched-ref/reachable-commit scan. The full-history baseline report was a valid empty JSON array after the exact exceptions.

### Remaining limitation — necessity proof is still UNKNOWN

Both successful full-history logs explicitly retain:

`NECESSITY_NOT_RUN: UNKNOWN`

The independently reconstructed full-coordinate manifest and claim-evidence-derived necessity plan are not implemented. Therefore:
- Full-history secret detection is now clean at the two exact tested PR heads.
- Exact-line policy integrity is tested and passed.
- A complete necessity proof for all 32 historical line exceptions is NOT established.
- No production provider, live staging smoke, or Cloudflare behavior is qualified by these CI results.

Both PRs remain OPEN / DRAFT / UNMERGED. No merge, deployment, Main/Production mutation, secret read/write, or provider operation occurred.


## Correction — fail-fast baseline behavior is intentional

A clarification to the earlier control-flow analysis: the baseline script's immediate exit on a non-zero Gitleaks result is a deliberate fail-closed behavior, not itself a defect. It correctly prevents later validation from being reported as successful while unapproved findings remain.

The actual blocker for the five reviewed matches was that their exact historical source identities were not present in the approved line-exception inventory. Adding five narrow, source-verified exceptions made the baseline report empty; the existing fail-fast behavior was preserved unchanged. No scanner control-flow bypass or suppression was introduced.

The separate necessity-proof limitation remains real: the claim-evidence-derived necessity plan and independently reconstructed full-coordinate manifest are not implemented, so necessity remains UNKNOWN.

## Master_Brain PR #57 exact-head revalidation after evidence update

The evidence-ledger update at exact HEAD `60b14b49b5463b4bfcf5157091b3b335997c7796` completed:

- CI run `51457770232`: CI Gate SUCCESS; Structure, Capabilities, Contracts, Secrets Scan, and Lint & Test SUCCESS. Production Gate SKIPPED.
- Runtime Build and Contract CI run `51457770233`: Runtime/auth/PostgreSQL tests, dependency audit, Compose validation, private TBFW overlay validation, container build, and container smoke test all SUCCESS.
- MBREG1 TBFW Conformance run `51457777975`: schema, reference model, Python/JavaScript SQLite adapter validation SUCCESS. The 24-vector abstract reference-model execution is not adapter conformance by itself.

PR #57 remains OPEN / DRAFT / UNMERGED. These are repository CI and test-container results only; they do not qualify a production provider or authorize deployment.


## Correction — necessity work must be derived from claims, not a preset scan count

A fixed “16-scan matrix” is not an approved acceptance definition. An earlier fixed-count proposal was rejected because it did not derive its executions from the claims being proved. The scan count must be generated from the claim-evidence model and the current active exception inventory; no preset count is to be assumed.

The current proof obligations are separated as follows:

1. **32 historical line exceptions:** independently reconstruct the full seven-field Gitleaks identities (Commit, File, RuleID, StartLine, StartColumn, EndLine, EndColumn) from trusted Git history and independently sourced raw-scan evidence. Reject duplicates, omissions, moved coordinates, invalid commits, changed paths/rules, and tampered manifests.
2. **15 legacy allowlists:** establish causal necessity one exception at a time. Each in-scope removal must reproduce its attributable finding under the same fixed history and scan configuration; an exception that produces no attributable finding is redundant or UNKNOWN pending adjudication. Do not treat aggregate scans as proof of individual necessity.
3. **2 synthetic fixtures:** establish independent positive and negative controls for each fixture; demonstrate that the exact approved fixture is suppressed and a minimally mutated or unrelated value is still detected.
4. **Clean baseline and replication:** run the complete fixed-history scan with the approved policy and require zero residual findings; repeat the evidence generation in an independent clean workspace and compare the complete seven-field identities.

The runner must not accept a user-supplied manifest as its own reference truth. The reference manifest must be independently reconstructed, versioned, and integrity-checked; the observed raw Gitleaks report must be a separate input. All malformed, missing, extra, duplicate, relocated, or tampered evidence must fail closed.

Evidence statuses are limited to `PROVEN`, `DISPROVEN`, `CONTRADICTED`, and `UNKNOWN`. A clean baseline alone does not prove necessity. No fixed number of scans, a green aggregate run, or an ordinal-derived coordinate list can substitute for claim-level causal evidence.

No necessity-matrix implementation is claimed by this correction. The current successful Full History Secret Scan remains valid for residual cleanliness at the tested PR heads; necessity for the active allowlists remains UNKNOWN.


## Addendum — per-exception causal necessity runner implemented; exact-head scan pending

This addendum supersedes only the implementation-status statements above that say the causal necessity runner is not implemented. It does not change any earlier CI result or unknown evidence boundary.

### Implementation

Chat-gpt PR #690 now contains a real per-exception Gitleaks necessity runner:

- `security/validate_gitleaks_allowlists.py` builds a diagnostic config removing exactly one named, reviewed historical line exception while preserving the other 48 policy entries.
- `security/run_gitleaks_line_necessity.py` iterates the actual `EXPECTED_LINE_EXCEPTIONS` inventory. For each exception it verifies the full commit object and parent, writes a private config, runs the pinned Gitleaks binary against only that commit range, requires exit code 2 and exactly one finding, and verifies the full seven-field identity is well-formed with Commit, File, RuleID, and StartLine matching the pinned source tuple.
- Only safe identity fields are emitted or recorded. Raw Secret, Match, Line, Author, and Message fields are never printed.
- The shell gate invokes the runner only after the full-history baseline is a valid empty JSON array. Runner failure fails the gate closed.
- The scan count is derived from the active exception mapping; no fixed count is embedded.
- Raw reports, configs, and the generated manifest remain in a private temporary workspace and are removed by the parent shell trap.

### Gitleaks pathspec correction

A repository-path filter was removed from the per-commit `--log-opts` command. Gitleaks uses Git patch parsing, and a documented pathspec issue can cause the parser to report zero commits. The runner now scans the exact single-commit range without a pathspec and validates the returned Finding path afterward. Reference: https://github.com/gitleaks/gitleaks/issues/1153.

### Exact-head evidence, pending

- PR #690 HEAD: `c59ddfc75ab35ab6cac563cc4503ae0bc7aa19b0`.
- Allowlist Integrity run `51460791175`: SUCCESS; 98 tests, 10 skipped.
- Full History Secret Scan run `51460791146`: IN_PROGRESS at `Scan every two-parent merge resolution diff`; the per-exception necessity runner has not yet been observed.
- Connector CI run `51460791117`: SUCCESS — 309 Node tests, 214 Vitest tests across 27 files, zero npm audit vulnerabilities, syntax/Wrangler checks successful; staging smoke SKIPPED.

PR #690 remains OPEN / DRAFT / UNMERGED.

### Evidence boundary

Until the exact-head Full History Secret Scan completes and its logs show every generated per-exception scan, no causal necessity PASS is claimed. If it succeeds, it will establish causal necessity for the 32 pinned line exceptions only. The 15 legacy allowlist entries still require their own claim-derived necessity evidence; an independent full-coordinate oracle remains UNKNOWN. Synthetic unit-test doubles are test harnesses, not Gitleaks execution evidence.

No secret values were read, written, or disclosed. No Main/Production mutation, merge, or deployment occurred.


## Result update — 32/32 pinned line exceptions causally necessary

The exact-head Full History Secret Scan for Chat-gpt PR #690 has now completed successfully.

### Exact evidence

- PR #690 HEAD: `c59ddfc75ab35ab6cac563cc4503ae0bc7aa19b0`.
- Full History Secret Scan run `51460791146`: SUCCESS.
  - PR diff scan: SUCCESS.
  - Merge-resolution scan: SUCCESS.
  - All fetched refs and reachable commits scan: SUCCESS.
  - Full-history baseline: PASS (valid empty report).
  - Per-exception causal necessity: `CAUSAL_NECESSITY_PASS total=32`.
- Log-level independent parsing verified exactly 32 records, indices 1–32 complete, 32 unique seven-field identities, all full 40-character commit IDs, and all rule IDs `generic-api-key`.
- Each one-exception-removed scan returned exactly one finding at its pinned commit/path/rule/start-line, with valid observed start/end coordinates.
- Allowlist Integrity run `51460791175`: SUCCESS; 98 tests, 10 skipped.
- Connector CI run `51460791117`: SUCCESS; 309 Node tests, 214 Vitest tests across 27 files, zero npm audit vulnerabilities, syntax and Wrangler checks SUCCESS; staging smoke SKIPPED.

### Exact interpretation

**PROVEN at this tested HEAD:** each of the 32 pinned historical line exceptions is individually causally necessary under the current Gitleaks v8.30.1 configuration and exact-commit scan procedure; removing any one exposes exactly one matching finding. The complete configured history scan is clean with the reviewed policy active.

**Still UNKNOWN:**
- Independent full-coordinate oracle for StartColumn/EndLine/EndColumn. The runner validates their shape and records them; it does not yet independently recompute those coordinate values with a second oracle.
- Necessity of the 15 legacy allowlist entries. They have not yet been subjected to equivalent claim-derived causal removal tests.
- Necessity/negative controls for the two synthetic fixtures beyond their existing exact-literal and mutation checks.
- Production provider qualification and live Staging behavior.

The earlier pending status is superseded by this result. PR #690 remains OPEN / DRAFT / UNMERGED. No merge, deployment, Main/Production mutation, or secret operation occurred.


## Addendum — legacy allowlist entry-level causal runner implemented; exact-head scan pending

After the 32/32 line-exception causal proof, PR #690 adds a second runner for the 15 trusted legacy allowlist entries.

### Implementation

- `build_single_legacy_allowlist_necessity_config` removes exactly one legacy entry and preserves the other 48 policy entries.
- `verify_legacy_allowlist_necessity_report` requires one or more valid findings, all from the exact scanned commit and within that entry's rule and anchored path scope; duplicate identities and out-of-scope findings fail.
- `security/run_gitleaks_legacy_necessity.py` derives one exact-commit scan for each commit scope present in the 15 legacy entries. It removes one entry at a time, invokes the pinned Gitleaks engine, records only safe full-coordinate identities, and fails closed if any commit scope yields no attributable finding or produces an out-of-scope finding.
- The full-history shell gate invokes the legacy runner only after the 32 line-exception runner succeeds.
- No fixed scan count is embedded; executions derive from the current policy's entry/commit inventory.
- This is entry/commit-scope necessity evidence, not proof that every individual regex alternative within a multi-regex entry is necessary.

### Exact-head test evidence

- PR #690 HEAD: `f7c8d0235312a6983fdf11f973aaec366966f63f`.
- Allowlist Integrity run `51461963979`: SUCCESS; 102 tests, 10 skipped.
- Connector CI run `51461963993`: test suites SUCCESS — 309 Node tests, 214 Vitest tests across 27 files, zero npm audit vulnerabilities, syntax/Wrangler checks successful; Staging smoke SKIPPED.
- Full History Secret Scan run `51461963986`: IN_PROGRESS at `Scan every two-parent merge resolution diff`; neither causal runner has yet been observed in this run.

### Evidence boundary

The prior 32/32 line-exception result at HEAD `c59ddfc75ab35ab6cac563cc4503ae0bc7aa19b0` remains valid for that exact tested HEAD. It does not automatically transfer to the newer HEAD containing the legacy runner. The new full-history run must revalidate the entire history and execute both runners before any new PASS is claimed.

If successful, the legacy runner will establish necessity for each of the 15 legacy entries' individual commit scopes. The following remain separate UNKNOWN claims: individual regex-alternative necessity within multi-regex entries; independent full-coordinate oracle for all seven fields; production provider qualification; live Staging behavior.

PR #690 remains OPEN / DRAFT / UNMERGED. No merge, deployment, Main/Production mutation, or secret operation occurred.


## Addendum — redundant legacy allowlist retired; source-predicate verification strengthened

The first real legacy necessity execution exposed a policy defect rather than a scanner defect. At PR #690 HEAD `f7c8d0235312a6983fdf11f973aaec366966f63f`, the 32/32 historical line-exception scans passed, but legacy scan 14/16 returned Gitleaks exit 0 after removal of the exact `apiKey` negative-test allowlist at commit `916436f86dc076916bc5588a61b92e710a6680f9`. The removed entry produced no attributable finding and was therefore not necessary under the pinned Gitleaks policy.

### Atomic policy correction

- Retired only the exact `apiKey` allowlist entry at the pinned commit and path; no other allowlist or rule was broadened.
- Added an immutable-baseline retirement record binding its exact commit, path, target rule, line regex, and description.
- Validator now requires the current policy to equal the immutable 15-entry legacy baseline minus this one reviewed retirement, plus the 32 separately pinned line exceptions and two synthetic fixtures.
- Active legacy inventory is now 14 entries spanning 15 commit scopes; total active allowlist inventory is 48 (14 legacy + 2 fixtures + 32 line exceptions). The immutable historical baseline remains 17 entries and was not rewritten.
- Strengthened `verify_legacy_allowlist_necessity_report`: a finding must now match the exact commit, normalized safe path, rule, one source line, and at least one literal line-regex predicate from the removed allowlist. Merely sharing a file and rule is no longer sufficient causal evidence.
- Added regression coverage for source-line predicate matching and mismatched-line rejection.

### Exact-head evidence

- PR #690 HEAD: `d4c37c6db57de669c7b73b7eccdecc56efe4fdbc`.
- Gitleaks Allowlist Integrity run `51465801324`: SUCCESS; 103 tests, 10 skipped.
- Connector CI run `51465801327`: SUCCESS — 309 Node tests, 214 Vitest tests across 27 files, npm audit reports zero vulnerabilities, syntax and Wrangler dry-run checks passed; Staging smoke SKIPPED.
- Full History Secret Scan run `51465801315`: IN PROGRESS at `Scan every two-parent merge resolution diff`. No full-history PASS is claimed until both causal runners and all remaining history scans complete.

The 32/32 line-exception causal scans are still not an independent full-coordinate oracle: exact seven-field independent identity reconstruction remains UNKNOWN. Legacy regex-alternative necessity also remains UNKNOWN even if the entry/commit-scope runner succeeds. PR #690 remains OPEN / DRAFT / UNMERGED; no merge, deployment, Main/Production mutation, or secret operation occurred.


## Final revalidation — PR #690 exact-head Full History Secret Scan SUCCESS

The previously in-progress scan at PR #690 HEAD `d4c37c6db57de669c7b73b7eccdecc56efe4fdbc` has now completed successfully.

- Full History Secret Scan run `51465801315`: SUCCESS.
- Pull-request change-range scan: SUCCESS.
- Every two-parent merge-resolution diff scan: SUCCESS.
- Every fetched Git ref and reachable-commit scan: SUCCESS.
- Full-history baseline: PASS (valid empty redacted report).
- Historical line-exception causal necessity: `CAUSAL_NECESSITY_PASS total=32`.
- Active legacy allowlist entry/commit-scope necessity: PASS — 14 entries, 15 commit scopes; every reported finding was checked against the exact historical source line and at least one configured line-regex predicate.
- Independent full-coordinate oracle: UNKNOWN.
- Individual legacy regex-alternative necessity: UNKNOWN.

This is stronger than the previous state: the exact redundant legacy `apiKey` entry was removed, the remaining 14 active legacy entries passed entry/commit-scope causal scans, and the complete reachable-history and merge-resolution scan passed. It does not prove that every alternative regex within multi-regex entries is necessary, nor independently reconstruct all seven Gitleaks coordinates.

PR #690 remains OPEN / DRAFT / UNMERGED. Connector CI at the same head also passed (309 Node tests, 214 Vitest tests, zero npm audit vulnerabilities; Staging smoke SKIPPED). No merge, deployment, Main/Production mutation, secret operation, or live provider qualification occurred.
