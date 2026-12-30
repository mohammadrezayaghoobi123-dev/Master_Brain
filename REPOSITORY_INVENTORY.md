# Phase 01 — Repository Inventory

Audit date: 2026-12-19 (rolling evidence update)  
Evidence policy: immutable commit references only; branch names are labels, not source identity.

## Repositories in the demonstrated dependency chain

| Repository | Visibility / identity | Default branch baseline | Relevant candidate branches / PRs | Access |
|---|---|---|---|---|
| `Master_Brain` | `mohammadrezayaghoobi123-dev/Master_Brain` | `main` — `489d086d38f46165084c7c6b5bf918be83f9fa0a` | PR #21 head `1e693fca2824b90e64d470b5190321a45710c058`, base `489d086d38f46165084c7c6b5bf918be83f9fa0a`; PR #52 head `d8a823a852fd66ba23a1e9203ec1256aab55b44e`, base `489d086d38f46165084c7c6b5bf918be83f9fa0a` | Read/write verified through connected GitHub integration |
| `Master-Brain-MCP-Hub` | `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` | `main` — `07c0a5c392a50fbd1b4adde93be033f406e76243` | PR #74 `b582139d56648601ecb8ac276cc3f5a776038613`; PR #76 `3bfbaff21089b09aa425736c17c3e37ad5b5610d`; PR #79 `40b1bf692c1a5a08a417a620e4ac0e1693530988`; PR #82 `197afd74f36d1236b74bf555375f8ab8629cae7c`; PR #83 `d8408cb250e9f1476484b511534317df989e8ec9` (PR #83 includes PR #82 ancestry) | Read/write verified |
| `Chat-gpt` | `mohammadrezayaghoobi123-dev/Chat-gpt` | `main` — `c17d5385a62d2d1ea3be7ff7577b52be7ffafb8b` | PR #683 head `8440c484f0e7f3ed599561228c6209e50be4477d`, base `d6997b6c728af3c21d1c2b41928575d64ecc8122`; PR #693 head `7f30ea6121e0177a7398d689de314d4b2add8d0d`, base `8440c484f0e7f3ed599561228c6209e50be4477d`; PR #706 current head `7056dd9e89dfe9ecaede3a01445f0951bd360676`, base `1ef7988f0866fea30a052002975aaa01251db4dc`; key predecessor heads, oldest first: `1a5cd53eb6c68e8861ae6a81287f9becdd8e427d` → `dbbf6b15436fb00171d13cebf8da3c72c51d5561` → `7c20d79a8c7e2a3de3c1a195709bcd2ac6c30e95` → `e65ecf5560aa79889631bde30cc711e2bcab49c1` → `efec25f4e024fb963d9cefd9fe95d34c42a8f25b` → `4b694343ed7db36fbea9bbf0e8973462136ef079` → `345d5c9da5fe214f56e4b385c764556fac2622b2` → `663b3fba44d049471ebcd3c2a6fb001ec662015e`; PR #701 head `5435c7ea2fd9f614b8c40a533e6af0488e413917`, base `adb41f8df07414a8c49ffb7913e35e07cb8f673b` | Read/write verified |
| `The-Brain` | Canonical source `Activi-AI/The-Brain`; writable personal fork `mohammadrezayaghoobi123-dev/The-Brain` | Fork Main matches canonical Main `a7717602ed448d9e121f271434df0a1c1fa087bb` | PR #1 `e5c230f10ef58f569472ec757a8f5d964c487876`; PR #2 `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828`; PR #6 `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc` | Canonical source read-only; personal fork read/write verified |
| `master-brain-security-engine` | `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `main` — `1a4efaf72683c1b3309030e663d79cf22d50a1e8` | PR #29 head `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`, base `0420c5d6216bb49efbdc227ea4b6057655d103dd`; PR #30 head `890af421d10d6ea9a3e3f466c2e3919caf1a9438`, base `1b41fe87fed8dc5341140f4c8c7cc38de72db945` | Private repository; content read and branch/PR metadata access verified through connected GitHub integration |

Ellipses in the PR #74 row are intentionally not treated as immutable references; the exact head was not needed for the contract baseline. The exact PR #76 base relationship was verified against PR metadata.

## Dependency determination

The repositories below are demonstrably linked by source-level imports, API contracts, pinned CI checkouts, or shared protocol fixtures. The 2026-12-19 rolling update adds the canonical Backend service repository `Activi-AI/The-Brain`, distinct from the historical `Master_Brain` contract/runtime repository.

- Hub consumes the Backend Brain API.
- Chat-gpt contains the Cloud Engineering Connector, Platform Admission, Orchestrator Ledger, Tenant Directory, Tenant Registry, and their tests.
- Master_Brain hosts the cross-repository conformance manifest and Backend API.
- Security Engine is a private protocol-fixture / cross-language-test dependency in the inspected chain. Its Main README describes a bootstrap-only trusted engine; no deployed scanner or production runtime was established.

## Immutable conformance source pins

Manifest at Master_Brain PR #52 candidate `d8a823a852fd66ba23a1e9203ec1256aab55b44e` declares eight source snapshots:

| Source ID | Repository | Commit | Checkout directory |
|---|---|---|---|
| chat_gpt | Chat-gpt | `a7e11826759712d753f36623eeb2dbd3c2fd7aa0` | `.cross-repo/chat-gpt` |
| security_engine | master-brain-security-engine | `4ac79080344fff75d078b3205f5a05599f29bbda` | `.cross-repo/security-engine` |
| mcp_hub | Master-Brain-MCP-Hub | `3bfbaff21089b09aa425736c17c3e37ad5b5610d` | `.cross-repo/mcp-hub` |
| backend_contract | Master_Brain | `1e693fca2824b90e64d470b5190321a45710c058` | `.cross-repo/backend-contract` |
| backend_runtime | Master_Brain | `489d086d38f46165084c7c6b5bf918be83f9fa0a` | `.cross-repo/backend-runtime` |
| master_brain_tbfw | Master_Brain | `eae5594fabd3e9b0eb7a4a7849a3945ec0cb0349` | `.cross-repo/master-brain-tbfw` |
| chat_gpt_tbfw | Chat-gpt | `6f5d08af511326c8764a3441056a8a2afdd119f6` | `.cross-repo/chat-gpt-tbfw` |
| security_engine_tbfw | master-brain-security-engine | `6502b4f9357b65ea8bca5a3be519f99908a118d9` | `.cross-repo/security-engine-tbfw` |

The pinned file blob IDs were checked against the manifest for the witness fixture, Hub contract/client/types, Backend contract, and TBFW fixtures. The two MBREG1 witness fixture copies and the three TBFW conformance fixture copies have matching blob IDs/content at the declared commits.

## Access and credential findings

- GitHub connector read/write access was demonstrated by reading private Security Engine files and creating/updating isolated branches and PRs.
- GitHub Actions did **not** receive a usable `CROSS_REPO_READ_TOKEN` in the PR #52 conformance workflow. Exact-head run `49773842736` failed at the explicit read-access preflight with the workflow's missing-or-empty credential error; all downstream private checkouts were skipped.
- The token value was not read, printed, modified, or copied. The workflow log is the evidence for the effective missing credential.

## Discovery limitations

Branch enumeration was paginated for the larger repositories. The active PR heads, bases, integration branches, relevant workflow definitions, and pinned source refs were individually inspected. This inventory does not claim that every historical branch in the organization was enumerated.

## Scope

All baseline SHAs above are read-only observations. No default branch, Production branch, deployed service, production database, or secret was modified during this audit.


## 2026-12-19 addendum — canonical Backend repository and repository identity

This addendum supersedes the earlier four-repository Backend identification where it names `Master_Brain/infra` or `Master_Brain PR #21` as the selected canonical Backend. The 2026-12-16 inventory predates the explicit canonical Backend selection.

### Canonical Backend candidate

| Repository | Relationship / access | Main baseline | Candidate |
|---|---|---|---|
| `Activi-AI/The-Brain` | Organization source repository; connected GitHub access is read-only | `a7717602ed448d9e121f271434df0a1c1fa087bb` | Organization PR #2 was not found |
| `mohammadrezayaghoobi123-dev/The-Brain` | Confirmed fork of `Activi-AI/The-Brain`; connected account has admin/write access | Same main SHA `a7717602ed448d9e121f271434df0a1c1fa087bb` | PR #1 head `e5c230f10ef58f569472ec757a8f5d964c487876`; PR #2 head `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828` |

PR #2 is stacked on PR #1. The organization repository remains the named canonical service/source, while the implementation candidate currently exists in the personal fork. This connection cannot write to the organization repository. Do not describe the fork PR as merged into or deployed from the organization repository.

### Hub repository identity

The active Hub repository used by the current PR chain is `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub`, Main `07c0a5c392a50fbd1b4adde93be033f406e76243`. The same-named `Activi-AI/Master-Brain-MCP-Hub` is a separate organization repository (not marked as a fork), Main `28b24810c8dd2eed8eb3ac4881cc502e5df3160e`; connected access to the organization repository is read-only. These must not be treated as interchangeable repository identities.

Likewise, `mohammadrezayaghoobi123-dev/Master_Brain` is a confirmed fork of `Activi-AI/Master_Brain`; the fork Main is six commits ahead and zero behind the organization Main observed at `e3a238ce0dc56a0556cbbad84f9c25a196c3d8b8`. The organization repository is read-only through this connection. Active candidate work is on the personal fork.

### Exact candidate integration evidence

- Backend PR #2 head `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828`: Backend CI run `50372938710` SUCCESS.
- Hub PR #79 head `40b1bf692c1a5a08a417a620e4ac0e1693530988`: canonical Backend integration run `50398135552` SUCCESS against exact Backend commit `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828`; Hub CI run `50398135594` SUCCESS.
- Hub PR #81 head `50f45b34cc60f0b68a14bb3400035d34a85834ae`: its own exact integration run `50372976656` and Hub CI `50372976853` SUCCESS against Backend runtime commit `6b565a24b3c6a4492b1bc7010b78b18c64d51171`.

PR #81 is not based on the current PR #79 head. PR #81 base SHA `53b7b727d0f789f949b6c0f0600f80d2c53ee948`; PR #79 head `40b1bf692c1a5a08a417a620e4ac0e1693530988`. GitHub compare reports these branches diverged: PR #79 contains 12 commits not in PR #81, and PR #81 contains 8 commits not in PR #79. Therefore PR #81's green exact-head CI is valid for its own snapshot but does not establish that it contains the latest PR #79 branch. Rebase/cherry-pick reconciliation is required before treating the stacked Hub candidate as one linear integration chain.

All evidence above is candidate/CI evidence only. No organization Main, merge, live secret, production database, or deployment was changed.

## 2026-12-19 integration evidence update

- Backend PR #6 is pinned at `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc`; exact-head Node 22/24 CI run `50407643100` passed.
- Hub PR #83 head `d8408cb250e9f1476484b511534317df989e8ec9` descends directly from PR #82 head `197afd74f36d1236b74bf555375f8ab8629cae7c` (compare: 13 commits ahead, 0 behind) and its integration workflow pins Backend PR #6.
- Chat-gpt PR #706 latest head `efec25f4e024fb963d9cefd9fe95d34c42a8f25b` adds a cross-tenant reservation-proof replay regression test. Its Connector CI and full-history scan are pending; do not record them as PASS.


## 2026-12-19 AutoMemory caller-identity candidate

- MCP Hub PR #84 `feature/brain-observe-operation-id-20261219` is stacked on PR #83 `feature/brain-operation-id-20261219` and has exact head `4c8bffac365df2bf573b536eb17584bcfb14fd09`.
- PR #84 adds optional validated `operationId` propagation from `brain_observe` through `AutoMemoryMiddleware.processInteraction` and `saveDirectly` to `BrainClient.save`.
- PR #84 remains Draft/open. Its current exact-head CI and real Hub↔Backend integration passed; see `EXACT_HEAD_CI_EVIDENCE.md`.


## 2026-12-19 latest atomic write-chain candidates

| Repository | PR | Exact current head | Base / dependency | State |
|---|---:|---|---|---|
| `Chat-gpt` | #751 | `5bb56cc82f581a03ff978dee0b13dc52a5bb79af` | `feature/registry-historical-reservation-proof-red-20261216` | Draft/open; exact-head Connector CI and full-history secret scan PASS; Staging smoke skipped. |
| `The-Brain` | #10 | `4b9aee416cefe3505122ba9d995dc1a6221435d7` | `feature/brain-tombstone-replay-atomic-20261219` | Draft/open; adds authenticated service identity and receipt resolution; exact-head Backend and The-Brain CI PASS. |
| `Master-Brain-MCP-Hub` | #87 | `68703ad4d025f971ab4b8fc972d35490c7653da2` | stacked on Hub PR #84 branch `feature/brain-observe-operation-id-20261219` | Draft/open; exact-head real Backend integration PASS; Hub full CI pending. |

Hub PR #87 pins immutable Backend code commit `d4c20be7fa9410ff08071f09d9e2856301e4bead` for the identity and operation-resolution integration test. Backend PR #10 has a later README-only documentation commit at `4b9aee416cefe3505122ba9d995dc1a6221435d7`; both exact-head Backend CI workflows passed on that later head. All three PRs remain unmerged. No default-branch or production deployment is implied.


### Latest Hub identity-binding revalidation — 2026-12-19

- Hub PR #87 current head: `ccd10ed9db121e517d30d4dfcf21521765961ef2`; Draft/open, stacked on PR #84.
- Exact-head Hub↔Backend integration run `50520022898`: PASS against immutable Backend code commit `d4c20be7fa9410ff08071f09d9e2856301e4bead`.
- Exact-head Hub CI run `50520022949`: PENDING with no job records returned. Do not claim full Hub CI PASS.
- PR #87 now also fails closed in the operator-only Dedup CLI under production/required-binding mode; it refuses list/audit/resolve until an identity-aware operator workflow exists.


## 2026-12-21 addendum — Staging topology gate joined to cross-repository manifest

- Chat-gpt PR #751 exact head: `9c9a6df30f476fa8336b2d790888a583c9c1b6a0`; exact-head Cloud Engineering Connector CI run `50698152440` SUCCESS and Full History Secret Scan run `50698152133` SUCCESS. Staging post-deploy smoke remained SKIPPED; no deployment occurred.
- Master_Brain PR #52 candidate adds source ID `chat_gpt_staging_topology_gate` to `contracts/cross_repository_sources.json`, increasing the manifest from 14 to 15 immutable source pins. The new source pins 13 exact files from the Chat-gpt commit above and adds a public checkout under `.cross-repo/chat-gpt-staging-topology-gate`; no private credential is required for this source.
- The new source pin is additive; existing Security Engine private-source preflight and all other source pins remain unchanged.
- The Chat-gpt Staging topology result is **BLOCKED**, not PASS: four required Workers, six required Durable Object classes, and two confirmed Connector service edges are missing from the dated connected-account snapshot; two Scheduler service edges are unobservable. The release workflow blocks before credentialed preflight and deployment.
- No Main/default branch, merge, live Cloudflare resource, migration, secret/key, or Production state was changed.


## 2026-12-22 active integration candidates

| Repository | PR | Exact head | Base / dependency | Exact-head evidence |
|---|---:|---|---|---|
| `Master_Brain` | #52 | `fa56d9b42c95e121ad1cef5597b21f358b7f308c` | `main` candidate base `489d086d38f46165084c7b6c5bf918be83f9fa0a` | Unit and public-source pin gates PASS; private Security Engine preflight FAIL (HTTP 404). |
| `Master-Brain-MCP-Hub` | #93 | `e7c16cc036de5e9034f5bae0280135fe0474b47c` | `fix/dedup-persistent-tenant-binding-20261221` | Hub CI and exact-pair integration PASS. |
| `Chat-gpt` | #749 | `48e8491a65acea217d2980411bfc312265c69a58` | Parent chain for PR #755 | Gitleaks integrity and full-history scan PASS. |
| `Chat-gpt` | #755 | `576e752ebb132384cdc75c1c7ecfabd707821c07` | PR #749 base | Cloud Agent CI and full-history scan PASS. |
| `master-brain-security-engine` | #38 | `fac3bf72401e91982f4b11b40f72f498830dfcfd` | `feat/pin-chat-gpt-gitleaks-manifest-20261219` | Python unit and pin-validator CI PASS. |

All rows above are Draft/open candidates. No merge, Main/default-branch mutation, Production change, or deployment is implied.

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
