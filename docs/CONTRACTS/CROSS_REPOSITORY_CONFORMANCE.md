# Cross-Repository Conformance Gate

## Purpose

This CI control verifies that selected protocol and contract artifacts are taken from immutable source commits and remain byte-identical across repositories. It is an evidence gate, not a deployment mechanism and not a substitute for runtime integration tests.

## Current conformance scope

The manifest, `contracts/cross_repository_sources.json`, currently pins:

| Source | Immutable commit | Artifact |
|---|---|---|
| `mohammadrezayaghoobi123-dev/Chat-gpt` | `a7e11826759712d753f36623eeb2dbd3c2fd7aa0` | Cloud Engineering Connector MBREG1 Witness checkpoint vector |
| `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `4ac79080344fff75d078b3205f5a05599f29bbda` | Security Engine MBREG1 Witness checkpoint fixture |
| `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` | `3bfbaff21089b09aa425736c17c3e37ad5b5610d` | API contract v1.2.0, `src/brain/client.ts`, and `src/types/index.ts` |
| `mohammadrezayaghoobi123-dev/Master_Brain` | `1e693fca2824b90e64d470b5190321a45710c058` | Backend API contract v1.2.0 |
| `mohammadrezayaghoobi123-dev/Master_Brain` | `489d086d38f46165084c7b6c5bf918be83f9fa0a` | Backend runtime and canonical BrainEntry migration |
| `mohammadrezayaghoobi123-dev/Master_Brain` | `eae5594fabd3e9b0eb7a4a7849a3945ec0cb0349` | TBFW conformance vector and schema |
| `mohammadrezayaghoobi123-dev/Chat-gpt` | `6f5d08af511326c8764a3441056a8a2afdd119f6` | TBFW conformance vector, schema, and source manifest |
| `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `6502b4f9357b65ea8bca5a3be519f99908a118d9` | TBFW conformance vector, schema, and source manifest |

The two MBREG1 vector files currently have the same Git blob object ID `4efd74c8e741aa132eb96e50cc6ee22f4c72cd4f`. The gate independently verifies:


The TBFW vector group is currently marked `SPECIFIED_NOT_EXECUTED` with 24 declared vectors. This gate verifies immutable pins, schema artifacts, and byte equality only; it does not execute those vectors or establish formal proof.1. The checkout HEAD equals the full commit SHA in the manifest.
2. Every declared file exists within its checkout and its Git blob object ID matches the manifest.
3. Checkout directories are canonical relative paths and may not overlap or nest; file paths reject traversal, noncanonical separators, and symlink escapes.
4. Members of each equivalence group are byte-identical.
5. Required contract markers are present in both Hub and Backend API contracts: version 1.2.0, `/api/brain/stats` nullability, explicit HTTP 501 semantic-search unavailability, and Idempotency-Key 409 conflict behavior.
6. The MBREG1 fixture parses as UTF-8 JSON without duplicate object members and declares the expected protocol identifier.

The verifier reads files only. It never imports or executes code from external repositories.

## CI credential boundary

Chat-gpt is public. Security Engine is private. GitHub's default repository-scoped `GITHUB_TOKEN` cannot be assumed to read another private repository.

Configure repository Actions secret `CROSS_REPO_READ_TOKEN` in **Master_Brain** with a fine-grained token or GitHub App installation token that has **Contents: read only** access to **master-brain-security-engine**. Do not grant write, administration, workflow, or organization permissions. The credential is used by the preflight Contents API request and the Security Engine checkout step. The checkout sets `persist-credentials: false`, so the credential is not retained in the checkout's local Git configuration.

Before checkout, the workflow requests the exact pinned Security Engine fixture through the GitHub Contents API. This proves that the configured credential can read the required file, rather than merely read repository metadata. The current `gh api --silent` preflight deliberately emits a generic failure message for API errors; it does not claim to distinguish HTTP 401, 403, and 404. The subsequent pinned checkout is the final verification. The workflow deliberately fails closed if this credential is absent or cannot read the pinned file. Unit tests run in a separate job and remain independently observable. Do not mark the overall conformance gate successful by skipping the private source.

## Updating pins safely

When an upstream protocol artifact intentionally changes:
1. Review the upstream PR and exact immutable commit.
2. Confirm the source file path and Git blob object ID from that exact commit.
3. Update the source commit and blob pin in the manifest together.
4. Update the corresponding immutable checkout SHA in the workflow.
5. Keep all source references on full 40-character commit IDs; never use branch names or tags.
6. Run the full workflow and review the exact-head evidence before accepting the change.

A changed vector or contract marker must be reviewed as a protocol/API change, not normalized or reformatted by this gate.

## Security and verification limits

- Git commit and blob IDs use Git's current SHA-1 object format; the verifier also prints a SHA-256 digest of each equivalence group's bytes for audit correlation.
- Commit pinning plus blob pinning protects against accidental drift and mutable-branch substitution. It is not a claim that SHA-1 is collision-resistant against a determined cryptographic attacker.
- Byte equality proves shared test-vector content only. It does not prove equivalent implementation behavior, independent deployment, key custody, provider durability, rollback resistance, or operational Witness trust-domain separation.
- This workflow is not yet a required branch-protection check. Required-check enforcement remains UNKNOWN until repository protection settings are independently verified.


## Canonical Brain Backend v1.2 and MCP Hub candidate pins — 2026-12-18

The manifest now distinguishes the historical PostgreSQL runtime inside Master_Brain from the selected canonical Backend repository Activi-AI/The-Brain. Historical source snapshots remain pinned under explicitly legacy IDs; they are not the canonical Brain store.

| Source ID | Repository | Immutable commit | Verified artifact boundary |
|---|---|---|---|
| canonical_backend_contract | mohammadrezayaghoobi123-dev/The-Brain | 21f3797dcd5f780c85cbcdd96fac5d67ac5f5828 | Backend README credential mapping and v1.2 architecture record |
| canonical_backend_runtime | mohammadrezayaghoobi123-dev/The-Brain | 6b565a24b3c6a4492b1bc7010b78b18c64d51171 | HTTP routes, SQLite migration/idempotency, scoped domain operations and service auth |
| canonical_hub_contract | mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub | 50f45b34cc60f0b68a14bb3400035d34a85834ae | Hub README, API contract v1.2.0 and data contract |
| canonical_hub_runtime | mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub | b030b5d70e6d849719c6ff49d752f20d9299a494 | BrainClient, types, consumer tests, canonical integration script and immutable Backend pin |

The Backend runtime code commit is intentionally distinct from the later README-only Backend head. The Hub runtime/test commit is intentionally distinct from the later README-only Hub head. The separate Hub integration workflow pins Backend runtime commit 6b565a24b3c6a4492b1bc7010b78b18c64d51171.

### Candidate evidence (separate from this static gate)

- Backend CI run 50372932786: SUCCESS on Node 22/24, including build, 33 tests and dependency audit.
- Hub CI run 50372976853: SUCCESS on Node 22.14/24/26, including typecheck, unit tests, native SQLite smoke, build and moderate-plus dependency audit.
- Exact Hub-to-Backend integration run 50372976656: SUCCESS against the immutable Backend runtime commit; real compiled Hub BrainClient, exact type/tag filtering, recent-by-type, full summary/metadata and explicit semantic/hybrid 501 behavior.
- These runs verify the candidate pair in isolated CI. They do not prove live deployment, production secret provisioning, dynamic Actor identity, TenantDirectory authorization or full multi-tenant runtime.

### Gate semantics and current blocker

This manifest gate verifies immutable repository origins, commit heads, Git blob object IDs and declared text markers. It does not execute Backend/Hub source or independently reproduce the HTTP integration; the Hub's separate canonical integration workflow is the behavioral consumer/provider test.

The full conformance job still requires CROSS_REPO_READ_TOKEN for the private Security Engine repository. If the credential is absent or cannot read the exact pinned fixture, the workflow fails closed before source checkout. The new public Backend/Hub pins do not bypass or weaken that private-source gate. The unit job remains independently observable; no full cross-repository conformance PASS is claimed until the private-source preflight and all source checks complete.

## Verifier portability and explicit artifact identity — 2026-12-19

The verifier now reads each pinned file's canonical bytes from the Git object database (`git cat-file blob HEAD:path`) rather than hashing the checked-out working-tree bytes. This prevents platform line-ending conversion (for example, LF to CRLF on Windows) from changing a Git blob digest or causing false cross-platform mismatches. The checkout path is still required to exist and symlink path components remain rejected; no source code from the pinned repositories is executed.

Equivalence groups support:
- `identity_field`: JSON object member used to identify the artifact; defaults to `protocol` for existing groups.
- `identity_value`: expected value of that member. For backward compatibility, legacy `protocol` is accepted as the expected value when `identity_value` is absent.

This distinction is required because the MBREG1 witness fixture identifies itself with `protocol`, the TBFW conformance fixture and source manifest use `fixtureId`, and the JSON Schema uses `$id`. The manifest now pins those actual identifiers instead of assuming every JSON artifact exposes a `protocol` property.

### Fresh local verification (Windows)

- Regression suite: 26/26 passed, including LF/CRLF portability and explicit fixture identity selection.
- Full offline verifier: PASS across all 11 source pins and all 4 byte-identical equivalence groups.
- Verified groups: witness checkpoint fixture (2 repos), TBFW fixture (3 repos), TBFW schema (3 repos), and TBFW source manifest (2 repos).
- `git diff --check`: PASS.
- This local result does not override the separate GitHub Actions private-source preflight failure. CI still requires a `CROSS_REPO_READ_TOKEN` authorized for the private Security Engine repository; the configured Actions credential currently receives HTTP 404 even though the exact repository/file/commit was independently verified as present.


## Cloudflare Staging topology gate source — 2026-12-21

The conformance manifest adds source ID `chat_gpt_staging_topology_gate`, pinned to Chat-gpt PR #751 exact commit `9c9a6df30f476fa8336b2d790888a583c9c1b6a0`. It pins 13 files, including the machine-readable topology manifest, evaluator, CLI, tests, all five relevant Wrangler configurations, package command, gate specification, and manual Staging release workflow.

The source pin proves which topology gate and configuration declarations are under review. It does **not** make the live Staging topology conformant. The pinned read-only snapshot remains BLOCKED: four Worker scripts and six Durable Object classes are not observed; two Connector service edges are confirmed absent; two Scheduler service edges are unobservable; connected-account identity is not independently verified. The gate enforces one-day evidence freshness and blocks the manual Staging release workflow before credentialed preflight or deployment.

This is source-pin verification only. The cross-repository workflow does not execute code from the pinned Chat-gpt repository. The private Security Engine read-token preflight remains mandatory; no full cross-repository PASS is claimed until it succeeds.


## Canonical MCP Hub runtime reconciliation — 2026-12-21

The current `canonical_hub_runtime` manifest pin is MCP Hub PR #93 exact HEAD `3845d1bbd6199a723007f6ab572ae9663a91c871`. The 14-file snapshot includes the stable per-claim operation-ID derivation, the read-only Backend operation resolver, Store-level atomic receipt reconciliation for memory and SQLite, the operator-only `dedup-admin reconcile --yes` path, targeted `--operation-id` selection independent of the bounded list page, and regression/integration tests.

- Hub PR #93 exact-head CI run `50800802562`: **SUCCESS**.
- Hub → The-Brain exact-pair contract run `50800802498`: **SUCCESS** against immutable Backend PR #11.
- Master_Brain PR #52 public-source-pin gate run `50800207602`: **SUCCESS**; all 13 public sources and declared blob/marker pins verified. The cross-repository conformance unit job also passed.
- PR #52 Runtime Build and Contract CI `50800207502`, Quality Gate `50800207500`, PR Quality Checks `50800207489`, and organization policy `50800207460`: **SUCCESS**.
- The private Security Engine fixture read preflight still returns HTTP 404; the private checkout and private source verification are skipped. Full 16-source conformance remains **BLOCKED / NOT VERIFIED**. Public-source success does not waive this gate.

This is exact source and CI evidence only. It does not prove deployment, production configuration, independent provider custody, or end-to-end Task→Artifact→Ledger→Scheduler→Executor→Dashboard acceptance. PR #52 remains Draft/open/unmerged; no Main/default or Production mutation, merge, or deployment occurred.


## Canonical MCP Hub runtime pin refresh — 2026-12-22

This section supersedes the earlier `canonical_hub_runtime` pin summary above. The conformance manifest and both workflow checkout profiles now pin MCP Hub PR #93 exact HEAD `983cf3916066183d0747d1f9d5f39f8234cbde68`.

- The immutable runtime snapshot now covers 15 files. It refreshes the Git blob pins for `src/brain/client.ts` and `tests/dedup-operator-resolution.test.ts`, and adds `tests/brain-client.test.ts`.
- The BrainClient resolver now accepts only HTTP 200 at the resolver transport boundary. Regression tests reject HTTP 201 with `found: false` and accept HTTP 200 when the receipt records the original create status as 201.
- Hub PR #93 exact-head CI run `50849030557`: **SUCCESS** across Node.js 22, 24 and 26, plus the dependency audit.
- Hub → The-Brain exact-pair contract run `50849030538`: **SUCCESS** on the same Hub commit.
- Before this pin refresh, Master_Brain PR #52 exact-head checks for `d1a5d6f4b6d7bbae8470a70bb44b10b5a3a591bc` passed PR Quality, Quality Gate, organization policy, Runtime Build/Contract CI and the 13-source public pin gate. The full private conformance job remained **FAIL-CLOSED / NOT VERIFIED** at the Security Engine repository-access preflight; private checkouts and final conformance verification were skipped.
- The private Security Engine fixture itself was independently read at its manifest-pinned commit `4ac79080344fff75d078b3205f5a05599f29bbda`; its Git blob is `4efd74c8e741aa132eb96e50cc6ee22f4c72cd4f`, matching the manifest. This independent read does not substitute for the Actions credential preflight.
- This pin refresh changes only the PR #52 feature branch manifest, workflow references and conformance documentation. It does not modify Main/default, Production, secrets, or deployments. PR #52 remains Draft/open/unmerged.


## Canonical Hub tenant-boundary reconciliation refresh — 2026-12-22

This section supersedes the prior canonical Hub runtime pin refresh. The manifest, public-source profile, both workflow checkout paths and conformance unit assertions now pin MCP Hub PR #93 exact HEAD `8a7271ed06d19f74b9f38a317b50e04fff97ffe6`.

- The 15-file runtime snapshot refreshes the blob pins for `src/cli/dedup-reconcile.ts` and `tests/dedup-operator-resolution.test.ts`. The source pin now explicitly requires authenticated Backend identity verification and immutable SQLite tenant-scope binding before any UNKNOWN receipt lookup.
- The regression test proves that a mismatched authenticated Backend tenant returns refusal, does not call the operation resolver, preserves the UNKNOWN row, and writes no resolution audit record.
- Hub PR #93 CI run `51029671762`: **SUCCESS** across Node.js 22, 24 and 26, with lint, typecheck, unit tests, native SQLite smoke, build and dependency audit.
- Hub → The-Brain exact-pair run `51029671781`: **SUCCESS** against the immutable Backend PR #11 commit.
- Master_Brain PR #52 pre-refresh head `99ceedc1af163cfd95f358dbee6ff73ecbe74a8a`: Quality Gate, PR Quality, Runtime Build/Contract CI, organization policy, conformance unit tests and the 13-source public pin gate all **SUCCESS**. The private full-conformance job remained **FAIL-CLOSED / NOT VERIFIED** at the Security Engine repository-access preflight (HTTP 404); private checkouts and final conformance verification were skipped.
- The private Security Engine fixture remains independently verified at its pinned commit and blob, but this does not substitute for the GitHub Actions credential preflight.
- This refresh changes only the PR #52 feature-branch manifest, policy profile, workflow pins, unit assertions and conformance documentation. Main/default, Production, repository secrets and deployments are untouched. PR #52 remains Draft/open/unmerged.


## Canonical Hub API-contract and receipt-guard snapshot refresh — 2026-12-22

This section supersedes the prior 15-file summary. The canonical Hub runtime candidate remains pinned to PR #93 exact HEAD `8a7271ed06d19f74b9f38a317b50e04fff97ffe6`; its immutable snapshot now contains 16 files.

- Added `CONTRACTS/api_contract.md` at blob `606b7e3a566ad3a10002a1b5715145b26df57d1a`. It pins the exact legacy idempotency-key canonicalization contract (including JavaScript UTF-16 key ordering and the domain-separated SHA-256 input) and the non-empty/empty `lastUpdated` rules.
- Refreshed `tests/brain-client.test.ts` to blob `550e0c655b63232a77bb2bae4b1581b22317cc85`, including the resolver HTTP 200-only regression and the exact legacy SHA-256 golden vector.
- Refreshed `src/cli/dedup-reconcile.ts` and `tests/dedup-operator-resolution.test.ts` to pin the Backend tenant-identity check before receipt lookup. A tenant mismatch refuses reconciliation, leaves UNKNOWN untouched, and does not call the resolver.
- Hub PR #93 CI run `51029671762`: **SUCCESS**. Hub → The-Brain exact-pair run `51029671781`: **SUCCESS**.
- The previous PR #52 head `777b6b4302c17817ded5b30895f474b4b2a8c4ad` passed Quality Gate, PR Quality, Runtime Build/Contract CI and organization policy. The conformance unit job passed, but the public-source pin job failed on the newly added `tests/brain-client.test.ts` blob pin; this refresh corrects that pin. The private Security Engine preflight also remained **FAIL-CLOSED / NOT VERIFIED** with HTTP 404.
- This refresh changes only the PR #52 feature-branch manifest, workflow/profile pins, conformance unit assertions and documentation. Main/default, Production, repository secrets and deployments are untouched. PR #52 remains Draft/open/unmerged.


## Operator CLI tenant-boundary documentation snapshot — 2026-12-22

This refresh advances the canonical Hub runtime pin to PR #93 exact HEAD `e7c16cc036de5e9034f5bae0280135fe0474b47c` and updates the operator guide blob in the 16-file manifest. The guide now explicitly states that both `dedup-admin resolve` and `dedup-admin reconcile` authenticate the configured Backend identity and verify the persistent SQLite tenant binding before any UNKNOWN mutation or receipt lookup. An unavailable or mismatched identity aborts without changing the quarantine or audit history.

- Hub PR #93 CI run `51031208003`: **SUCCESS**.
- Hub → The-Brain exact-pair run `51031208267` was still running when this pin was prepared; its terminal result must be checked before promotion.
- The previous PR #52 head `5d7ae5a4e621eb628b8456e7833da8c4c555bc04` passed Quality Gate, PR Quality, Runtime Build/Contract CI, organization policy, conformance unit tests and all 13 public source pins. Full private conformance remained **BLOCKED / NOT VERIFIED** at the Security Engine repository-access preflight (HTTP 404).
- This refresh changes only PR #52's feature-branch manifest, workflow/profile pins, conformance unit assertions and documentation. Main/default, Production, repository secrets and deployments remain untouched. PR #52 remains Draft/open/unmerged.

## Terminalization candidate-pair pin reconciliation — 2026-12-30

The candidate pin set now distinguishes three different immutable artifacts instead of treating the Backend PR #12 tip as the only Backend source used by the Hub integration workflow:

| Candidate source | Repository | Immutable commit | Meaning |
|---|---|---|---|
| Hub terminalization PR #97 | `Master-Brain-MCP-Hub` | `e5a6f3741e9a479e2defb6cbfa27fea27926d1a5` | Current PR #97 head; proposed Hub behavior only |
| Backend terminalization PR #12 | `The-Brain` | `c7f1228c32015e8b0194279d7ea47d7ceb30fdf8` | PR #12 branch tip; proposed terminalization implementation |
| Backend schema-v7 integration candidate | `The-Brain` | `80d29754c0e44e5f0a1703d7f280de2b15603015` | Code-bearing two-parent integration merge consumed by the Hub PR #97 exact-pair workflow; includes PR #12 terminalization code and PR #13 schema-v7 identity guards |

The previous Hub candidate pin `cfa1f41e7a8dc6910904bd3a3da72e2d2aafb248` was three commits behind PR #97's current head. The comparison showed that the intervening changes were confined to the exact-pair workflow, which now consumes Backend code-bearing commit `80d29754c0e44e5f0a1703d7f280de2b15603015` rather than the PR #12 branch tip directly. The new source pin records that actual integration dependency and its HTTP, terminalization, schema-v7, and SQLite backup artifacts.

Verification evidence available before this manifest refresh:
- Hub PR #97 exact current HEAD `e5a6f3741e9a479e2defb6cbfa27fea27926d1a5`: Master Brain MCP Hub CI **SUCCESS**.
- Backend code-bearing integration commit `80d29754c0e44e5f0a1703d7f280de2b15603015`: Build/tests/dependency-audit run `51445605521`, Node 22 and 24 **SUCCESS**.
- Backend PR #13 later documentation-updated head `b8a74ca3b915528205b91fd6c3d3d9bf867c5e1a`: The-Brain CI run `51446651311`, Node 22 and 24 **SUCCESS**. The four commits after the code-bearing merge changed only the two schema-v7 design/plan documents.

All three remain proposed, non-canonical candidates. The canonical Hub pin remains `e7c16cc036de5e9034f5bae0280135fe0474b47c`; the canonical Backend pin remains `86c3a9972fad1c44e30964ebff1ecfebbba34c9c`. This refresh does not authorize either candidate as canonical and does not change Main/default, Production, secrets, or deployments.

## 2026-12-30 candidate source-profile expansion — Hub PR #126 and Chat-gpt PR #833

Master_Brain PR #52 now explicitly classifies two additional Draft source candidates. Both are public-profile pins with exact immutable commits, checkout paths, Git blob IDs, and required-text markers. Neither candidate is promoted to a canonical runtime source.

| Candidate source ID | Repository / PR | Exact commit | Files pinned | Evidence state |
|---|---|---|---:|---|
| `candidate_mcp_hub_search_pr126` | `Master-Brain-MCP-Hub` PR #126 | `49c30ec0f9c3fe3937e194cc5d6ff598ff556a4a` | 4 | PROPOSED |
| `candidate_chat_gpt_admission_outbox_pr833` | `Chat-gpt` PR #833 | `d56c7c5b5aff64a94a2b982ae2227c16576bdc3c` | 3 | PROPOSED |

The Hub candidate pins the API search capability boundary, keyword/hybrid search implementation, idempotent Brain client, and its regression tests. The Chat-gpt candidate pins the Orchestrator Ledger Outbox receipt gate, immutable receipt tests, and Tenant Directory registry-operation admission tests.

### Exact-head verification

- Master_Brain PR #52 HEAD: `1d3fa86215b459973a6e747b3f13fc59d314f40f`; Draft/open/unmerged.
- Cross-Repository Conformance Gate run `52831358430`: SUCCESS.
  - Unit job `163541629262`: PASS.
  - Public source-pin job `163541734275`: PASS; all 18 public source pins verified without private credentials.
  - Full conformance job `163541734157`: PASS; all 21 public/private source pins verified, including the private Security Engine read preflight.
  - Four existing equivalence groups passed: MBREG1 witness checkpoint, TBFW conformance fixture, TBFW schema, and TBFW source manifest.
  - Final log: `CROSS-REPOSITORY CONFORMANCE: PASS`.
- Runtime Build and Contract CI `52831358191`: SUCCESS.
- Quality Gate `52831358254`: SUCCESS.
- PR Quality Checks `52831358479`: SUCCESS.
- Organization policy `52831358194`: SUCCESS.

The public profile now contains 18 sources; the complete manifest contains 21 sources (18 public + 3 private). The canonical Hub runtime remains pinned to `e7c16cc036de5e9034f5bae0280135fe0474b47c`; the canonical Backend runtime remains pinned to `86c3a9972fad1c44e30964ebff1ecfebbba34c9c`. The two new Draft candidates remain proposed-only and are not members of the canonical runtime pins.

No Main/default-branch mutation, merge, deployment, Production change, private credential change, force push, or history rewrite occurred.


## Replay Registry v2 cross-runtime candidate — 2026-12-31

The manifest records the two Replay Registry v2 implementations as separate proposed candidates. The Node candidate was advanced to include an independently reproduced and TDD-fixed numeric wire-profile mismatch: the previous JavaScript parser and canonicalizer accepted floating-point and unsafe integer values that the Python implementation rejects. The updated JavaScript candidate rejects decimal/exponent tokens and values outside the interoperable safe-integer range.

| Candidate | Repository PR | Exact immutable commit | Profile |
|---|---|---|---|
| JavaScript verifier | Chat-gpt PR #904 | `d31549c619b3519b82242ab15ba82fe6c120411a` | Public |
| Python verifier | master-brain-security-engine PR #48 | `d177a4fbd54e332ad48d9c2f813cbd43cfca07c0` | Private |

Both repositories contain the same golden vector, identified by `vector_id=master-brain-replay-registry-v2-golden-001`. The two fixture paths have the identical Git blob object ID:

`b4e308a644a777bb0d190156f08f0c3975fafdb1`

The manifest declares the cross-repository equivalence group `replay-registry-v2-golden-vector`, with an explicit identity field/value. The verifier checks exact repository origin, commit, fixture path, Git blob, and byte equality. The public profile deliberately excludes the mixed public/private equivalence group from evaluation; it verifies the public Node candidate without a private credential. The full gate checks the complete group after the private Security Engine preflight.

The workflow also executes the language-specific conformance tests against the pinned checkouts:

- Public job: Node golden-vector test `test/replay-receipt-v2.test.js`.
- Full job: Node checkpoint test `test/replay-registry-checkpoints-v2.test.js` and Python Replay Registry v2 tests `test_replay_registry_v2.py`.

### Exact-head evidence

Master_Brain PR #76 exact HEAD `5115265a7d665b7a0d18573dcabcb5c5e12995e7` completed Cross-Repository Conformance Gate run `52872029265` successfully. The unit, full conformance, and public source-pin jobs all passed, including both language-specific test steps and the mixed-profile fixture equivalence check.

This is candidate-level source and test evidence only. It does not promote either implementation to canonical, wire either verifier into a live consumer, persist high-water state, establish operational anti-replay, qualify independent key custody, or prove production readiness. Both upstream PRs and Master_Brain PR #76 remain Draft; no merge or deployment is authorized by this evidence.

## Replay Registry v2 adversarial cross-runtime differential gate

The full conformance job now runs a shared, language-neutral adversarial corpus through both pinned implementations. The Python harness invokes a Node probe against the exact checked-out JavaScript candidate, loads the exact checked-out Python candidate, and compares semantic results rather than language-specific exception text.

The corpus covers duplicate and NFC-colliding JSON member names, malformed surrogate escapes, the 64 KiB and 16-level nesting boundaries, floating-point and exponent tokens, the interoperable safe-integer boundary, NFC value normalization, and JCS UTF-16 member ordering. The same test also compares the shared golden-vector fixture bytes and request/authorization/event hashes.

A Node-generated ephemeral Ed25519 keyset/Anchor chain is used to compare verifier state-machine outcomes across both runtimes: genesis, contiguous advance, idempotent retry, rollback, skipped epoch/sequence, same-epoch/sequence fork, and signature tampering. The Python verifier callback is constrained to exact public-key/signature/message tuples emitted by the Node fixture generator; cryptographic primitive correctness remains covered by the candidates' separate language-specific tests.

Local exact-worktree differential evidence: 4/4 tests passed. This is candidate-level behavioral conformance evidence only; it does not establish persistent operational high-water storage, production consumer wiring, independent key custody, or canonical promotion.
