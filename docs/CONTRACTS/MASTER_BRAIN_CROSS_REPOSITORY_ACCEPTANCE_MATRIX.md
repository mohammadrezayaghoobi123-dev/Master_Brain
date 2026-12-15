# Master Brain Cross-Repository Acceptance Matrix

**Status:** Draft evidence ledger; non-authorizing. **Snapshot:** 2026-12-15.  
Every result below is limited to its exact repository, PR, commit and environment. Green isolated CI does not prove a combined parent/child runtime. This document authorizes no merge, migration, key provisioning, staging mutation, production operation or deployment.

## 1. End-to-end acceptance boundary

`Task Admission → Artifact → Ledger → Scheduler → Executor → Dashboard`

Cross-cutting trust dependencies:
- `TenantDirectory / TenantRegistry → tenant, project, environment and operation authorization`
- `Security Engine / independent Witness → signed evidence → immutable Ledger receipt → Registry terminal receipt → exact Directory ACK`

Acceptance requires a single authoritative owner per mutable state and immutable receipt; versioned canonical contracts; continuous binding of tenant/task/operation/attempt/generation/idempotency identity; deterministic replay; explicit `IN_DOUBT` / `UNKNOWN` on ambiguity; independent evidence for terminal outcomes; exact combined-head negative/concurrency/crash/restart/migration tests; and separately authorized operational evidence. Unit tests do not establish deployment or production behavior.

## 2. Source-pinned candidate inventory

| Domain | Repository / PR | Exact observed candidate | Evidence boundary |
|---|---|---|---|
| Backend runtime baseline | Master_Brain / Main | `489d086d38f46165084c7b6c5bf918be83f9fa0a` | Main API contract is v1.0.0; data contract still has template placeholders. |
| Backend API contract | Master_Brain / candidate | `991ad8cc841db43c6675c36d1221c274f34f86b6` | API contract v1.2.0 candidate; not active Main/Production evidence. |
| MCP Hub | Master-Brain-MCP-Hub / PR #76 | `85b61175b039247b52a3cf76baa1a7f05b8a7fd6` | Draft; exact-head CI run `49552358621` passed all 8 jobs: Node 22.14/24/26, npm audit, contract/runtime consistency, Backend/PostgreSQL integration, real EAI_AGAIN classification and P1 gate. Branch-protection enforcement and Production activation remain UNKNOWN. |
| Scheduler / Task Admission | Chat-gpt / PR #599 | `74dc4b76ca70a6c85e16eb71a4701358f7701dde` | Draft; 68 files, 371 commits. Exact-head Connector CI, SonarCloud (0 new issues, 2.4% duplication), allowlist integrity and Full History Secret Scan all passed. Staging smoke skipped; new-code coverage reports 0.0%. |
| Executor / bounded admission | Chat-gpt / PR #603 | `8e1776aac0cf2fc9649f43b51614e304b355bfe2` | Draft; 53 files, 242 commits. `VERIFYING` correctly fails closed until signed manifest verification and independent durable read-back. Backend authorization and Artifact Registry are not operationally proven. |
| Dashboard | Chat-gpt / PR #561 | `8661fa0b0200e9e0c7de1a2a237e59c0ea0d9203` | Draft; base synchronized to current #603 head `8e1776aac0cf2fc9649f43b51614e304b355bfe2`. Dashboard CI, Connector CI, Gitleaks Allowlist Integrity and Full History Secret Scan pass; browser/accessibility/staging acceptance remain unproven. |
| TenantDirectory | Chat-gpt / PR #611 | `c953b6ba5b47048927cd7dc8eb5112607bca5fcb` | Draft; separate control-plane candidate based on PR #605; does not establish Registry v15 terminal lifecycle. |
| TenantRegistry | Chat-gpt / PR #618 | `d6997b6c728af3c21d1c2b41928575d64ecc8122` | Draft; 34 files; v14 candidate plus v15 reconciliation design. Not descended from PR #611: the two heads diverge at `7ce3a019...` (#618 is 203 commits ahead, 1 behind). Migration and terminal ACK remain unproven. |
| Registry-bound Scheduler | Chat-gpt / PR #683 | `573b320cc683d7ff046c639c51730d485307a6e1` | Draft; 54 files; now based on exact current PR #618 HEAD `d6997b6c...`; terminal receipt/Directory ACK/Scope Lock completion absent. |
| Registry terminalization | Chat-gpt / PR #693 | `f90c0fa40232661b72e906bf4351c272bad3c0d9` | Draft; design/planning only, no runtime terminal receipt or Directory ACK. |
| Security / Witness protocol | master-brain-security-engine / PR #29 | `a477c028e364f97bc368669cc36620c6af23f3d2` | Draft; historical tests 323 per Python version. Live independent provider, operator separation, key custody and recovery are unproven. |

## 3. Ownership and interface acceptance

| Capability | Authoritative owner required | Required proof | Current status |
|---|---|---|---|
| Tenant/project/environment policy | Backend policy boundary, informed by TenantDirectory | Versioned policy decision, scoped identity, policy digest, deny-by-default tests | **BLOCKED** — integrated runtime policy capability not proven. |
| Registry claim/generation | TenantRegistry / Directory claim authority | Canonical v15 schema; request digest, JTI, principal, generation, lease and append-only events | **BLOCKED** — both v14 shapes need tested v15 migration. |
| Task and Lease | OrchestratorLedger | Atomic Task + Admission Receipt + Claim Candidate + Outbox; fencing and replay invariants | **CANDIDATE** — combined exact-head acceptance absent. |
| Artifact metadata/ownership | Ledger admission receipt + Backend Artifact Registry policy | Immutable manifest, canonical digest, tenant/task binding, signed verification, durable read-back | **BLOCKED** — fail-closed `VERIFYING`; full verifier/storage proof absent. |
| Artifact bytes | Independent durable storage | Digest read-back, retention, tenant isolation, corruption/outage tests | **BLOCKED** — contract is not operational proof. |
| Scheduler intent | Platform Scheduler | Event-bound assertion, distinct Directory Policy Receipt, exact proof replay; fetch cannot mint authority | **CANDIDATE** — #599 must reconcile with #683. |
| Executor effect | Executor Gateway + independent effect source | Worker assertion, lease fencing, idempotency, independently observable effect evidence | **BLOCKED** — independent external-effect witness absent. |
| Terminal outcome | Independent Evidence Verifier / policy quorum | Signed immutable Terminal Receipt, source independence, freshness, anti-replay, conflict handling | **BLOCKED** — #693 is design; library tests do not prove live witnesses. |
| Registry terminalization | TenantRegistry after verified evidence | Exact receipt binding; atomic resolution receipt/event + exact lock deletion | **BLOCKED** — runtime Directory ACK and Registry terminal receipt absent. |
| Dashboard projection | Read-only Dashboard | Projection version, allowlist, evidence freshness, authorization, stale/unknown display | **CANDIDATE** — parent synchronization and browser/accessibility tests pending. |

## 4. Contract reconciliation

### Backend API
- Main `489d086d...`: v1.0.0.
- Backend candidate `aac2aae8...`: v1.2.0.
- MCP Hub candidate `85b61175...`: v1.2.0.

Before integration: select canonical version and exact commit; map every endpoint/request/response/nullability/error/idempotency behavior; add consumer-provider tests on both sides; do not describe Main or Production as v1.2.0 until that exact contract is integrated and operationally verified.

### TenantRegistry
- Preserve both known v14 shapes and historical evidence.
- Implement a new restart-safe, idempotent v15 migration.
- Quarantine ambiguous active leases; expiry alone never authorizes a new generation.
- Retry only after authoritative reconciliation proves the prior generation cannot still deliver.
- Reject unknown/partial migration states.
- No ACK, terminalization or Scope Lock release before exact terminal receipt and Directory ACK semantics are implemented.

## 5. Exact-combined-head acceptance gates

- [ ] Immutable full commit pins, unique source IDs/paths, safe checkout paths, exact origin and HEAD.
- [ ] Git blob integrity and byte-identical protocol vectors.
- [ ] Provider/consumer schema, type and contract tests.
- [ ] Tenant isolation, confused-deputy, revoked principal and stale policy-version tests.
- [ ] Admission atomicity under crash between claim/receipt/outbox writes, lost RPC response, duplicate event and concurrent claim.
- [ ] Idempotency: same key/same digest replay; same key/different digest conflict; replay after restart.
- [ ] Lease fencing: stale generation/assertion and concurrent renew/release.
- [ ] Artifact signed manifest, digest verification, independent durable read-back, corruption and storage outage.
- [ ] Terminal evidence source independence, signature, freshness, anti-fork, equivocation and conflict resolution.
- [ ] Registry resolution: exact terminal receipt, atomic event/receipt + exact lock deletion, rollback on every failed write/postcondition.
- [ ] Dashboard exact parent SHA, browser, keyboard, screen reader, responsive and stale/unknown evidence behavior.
- [ ] Secret scan, dependency audit, static analysis, allowlist integrity and necessity review.
- [ ] Separately authorized staging validation and rollback evidence; Production remains out of scope without explicit authorization.

## 6. Cross-repository Gate #52

Exact HEAD `d7cab0d8d5ffa3a900698c0d1d6c0470be90e0d7`:
- Focused conformance unit suite: 10/10 passed.
- Nine direct action references are full commit SHAs; transitive dependencies are not thereby proven.
- Runtime build, PostgreSQL, dependency audit, Compose and smoke CI passed on this head.
- End-to-end source checkout is **BLOCKED**: `CROSS_REPO_READ_TOKEN` is absent/unavailable. Private Security Engine checkout and downstream source comparisons did not run.
- PR #52 remains Draft/open/unmerged.

Required credential: fine-grained PAT or GitHub App installation token scoped only to `master-brain-security-engine`, `Contents: Read-only`, stored as Actions secret `CROSS_REPO_READ_TOKEN`. Never place credentials in source, PR text, logs or chat.

## 7. Merge-train policy

- Keep candidates Draft/open until dependency ancestry is synchronized and the relevant suite passes on one exact combined head.
- Never merge a child solely because isolated CI is green.
- Do not move Dashboard onto an Executor parent before its contract is frozen.
- Do not activate v15 until both v14 migrations and crash/replay tests pass.
- Do not release Registry Scope Lock without independently verified terminal evidence and exact Directory ACK.
- No Main, Production, key, secret, live migration or deployment changes are authorized here.
- `UNKNOWN` is neither pass nor fail; it remains unknown until evidence exists.

**Overall disposition: BLOCKED / NOT END-TO-END ACCEPTED.** This matrix is a control artifact, not proof that the listed gaps have been closed.


## 8. Exact-head refresh — 2026-12-15 18:xx UTC

This section supersedes earlier Scheduler (#599) and audit-PR verification references where they conflict with the exact heads below.

| PR | Exact observed head | Current observed state | Evidence boundary |
|---|---|---|---|
| Master_Brain #35 audit | `87b63b954868d999c80161a64d220224fa30b2d3` | Draft/open/unmerged; changed files: 2. Quality Gate, Quality Gates, Organization Policy, structure, brief, test plan, capabilities, Runtime Build/PostgreSQL and Gitar all SUCCESS on this SHA. | Documentation and acceptance-matrix evidence only; not deployment proof. |
| Master_Brain #52 conformance | `d7cab0d8d5ffa3a900698c0d1d6c0470be90e0d7` | Draft/open/unmerged. Unit 10/10 and runtime/PostgreSQL checks SUCCESS; both conformance job attempts FAIL at credential precondition. | Five-repository checkout and comparison are not completed; `CROSS_REPO_READ_TOKEN` remains absent/unavailable. |
| Chat-gpt #599 Scheduler | `74dc4b76ca70a6c85e16eb71a4701358f7701dde` | Draft/open/unmerged; 68 files, 371 commits. Test and Gitleaks currently IN_PROGRESS; allowlist integrity and Gitar SUCCESS; staging smoke SKIPPED. | SonarCloud for this exact SHA not observed yet. Earlier SHA `8ae771e...` status is historical and cannot be carried forward. |
| Chat-gpt #603 Executor | `8e1776aac0cf2fc9649f43b51614e304b355bfe2` | Draft/open/unmerged; 53 files, 242 commits. | Candidate only; `VERIFYING` must remain fail-closed pending signed manifest and independent durable read-back. |
| Chat-gpt #561 Dashboard | `8661fa0b0200e9e0c7de1a2a237e59c0ea0d9203` | Draft/open/unmerged; base is current #603 head `8e1776aac0cf2fc9649f43b51614e304b355bfe2`. | Dashboard CI, Connector CI, Gitleaks Allowlist Integrity and Full History Secret Scan pass. Browser, keyboard, screen-reader and responsive acceptance remain unproven. |
| Chat-gpt #618 TenantRegistry | `d6997b6c728af3c21d1c2b41928575d64ecc8122` | Draft/open/unmerged. | v14 candidate and v15 reconciliation design; migration from both v14 shapes not implemented/proven. |
| Chat-gpt #683 Registry-bound Scheduler | `573b320cc683d7ff046c639c51730d485307a6e1` | Draft/open/unmerged; base synchronized to PR #618 HEAD `d6997b6c...`; 54 files. | Connector CI and Full History Secret Scan passed on exact head before base metadata retarget; no Registry terminal receipt, exact Directory ACK, or Scope Lock release proof. |
| Chat-gpt #693 terminalization | `f90c0fa40232661b72e906bf4351c272bad3c0d9` | Draft/open/unmerged; documentation-only. | No runtime terminalization implementation. |

### Refresh interpretation

- PR #599 exact HEAD `74dc4b76ca70a6c85e16eb71a4701358f7701dde`: Connector CI, SonarCloud, Gitleaks Allowlist Integrity and Full History Secret Scan passed. New-code coverage remains 0.0%; staging smoke was skipped.
- PR #35 exact current HEAD `04395610f02eab85266da6ebccb7fa3a1da7f8a6` is documentation-only. The latest exact-head runtime build was still in progress at the time of this edit; this commit requires fresh exact-head checks.
- PR #52's private checkout remains the only explicit external-source credential blocker for its current Gate workflow. Do not convert a missing secret into a skip/pass.
- No branch was merged, no Main/Production ref was changed, and no deployment or live migration was performed.


## 9. MCP Hub PR #76 exact-head confirmation — 2026-12-15

- Exact PR HEAD `85b61175b039247b52a3cf76baa1a7f05b8a7fd6`; workflow run `49552358621` completed **SUCCESS**, all eight jobs passed.
- The backend contract candidate pin is `991ad8cc841db43c6675c36d1221c274f34f86b6`. Integration assertions passed for empty-store `lastUpdated: null`, post-write ISO timestamp, concurrent replay, conflicting idempotency key, post-commit response loss, process-restart durability, reads, auth and delete.
- This confirms exact-head workflow success, not branch-protection enforcement, deployed Backend identity or Production activation. PR #76 remains Draft/open/unmerged.

## 10. Authoritative head refresh — 2026-12-15 18:xx UTC

This table supersedes earlier HEAD/state claims in Sections 2 and 8. Every row is a repository-local PR snapshot, not evidence of a combined runtime.

| PR | Exact HEAD | Exact base | State | Current boundary |
|---|---|---|---|---|
| Master_Brain #35 | cfb74b120c8a3f150a1a997fd3b99cd48fe53002 | 489d086d38f46165084c7b6c5bf918be83f9fa0a | Draft/open/unmerged; 2 files | Audit and acceptance-matrix documentation only. Latest exact-head CI must be checked before declaring all checks green. |
| Master_Brain #52 | 84629d78602fbcd9e44aaf0524c30f9195ca7782 | 489d086d38f46165084c7b6c5bf918be83f9fa0a | Draft/open/unmerged; 7 files | Unit tests 10/10 pass; Runtime Build/PostgreSQL and Quality Gate were still running at refresh. Conformance unit passes; end-to-end job fails closed because CROSS_REPO_READ_TOKEN is unavailable. |
| MCP Hub #74 | b582139d56648601ecb8ac276cc3f5a776038613 | fbdbee31c8aac768214b045a3305f286d23ed854 | Draft/open/unmerged; 7 files | Parent CI candidate; PR #76 is its child. |
| MCP Hub #76 | 85b61175b039247b52a3cf76baa1a7f05b8a7fd6 | b582139d56648601ecb8ac276cc3f5a776038613 | Draft/open/unmerged; 4 files | Exact-head CI run 49552358621 passed all 8 jobs. No merge or Production activation. |
| Chat-gpt #599 | 74dc4b76ca70a6c85e16eb71a4701358f7701dde | c17d5385a62d2d1ea3be7ff7577b52be7ffafb8b | Draft/open/unmerged; 68 files | 371 commits ahead by PR metadata; historical Sonar/scan results are not substitutes for fresh combined-head coverage/staging. |
| Chat-gpt #603 | 8e1776aac0cf2fc9649f43b51614e304b355bfe2 | 30f67e0d8fc0e48d398fa46fbc3b6a5e70e78b27 | Draft/open/unmerged; 53 files | Executor/Artifact candidate; VERIFYING must remain fail-closed pending signed manifest and independent durable read-back. |
| Chat-gpt #561 | 8661fa0b0200e9e0c7de1a2a237e59c0ea0d9203 | 8e1776aac0cf2fc9649f43b51614e304b355bfe2 | Draft/open/unmerged; 22 files | Parent synchronization complete; Dashboard CI, Connector CI, Gitleaks Allowlist Integrity and Full History Secret Scan pass; UI/Staging acceptance remains open. |
| Chat-gpt #611 | c953b6ba5b47048927cd7dc8eb5112607bca5fcb | 8cf79c819fac274dbcc10c9c0c3302b89032dd8f | Draft/open/unmerged; 10 files | TenantDirectory control-plane candidate; does not complete Registry v15 terminal lifecycle. |
| Chat-gpt #618 | d6997b6c728af3c21d1c2b41928575d64ecc8122 | 398dd25f2f609c55efeaca84e623608cc9b1a009 | Draft/open/unmerged; 34 files | v14 candidate plus v15 reconciliation design; migration remains unproven. |
| Chat-gpt #683 | 573b320cc683d7ff046c639c51730d485307a6e1 | d6997b6c728af3c21d1c2b41928575d64ecc8122 | Draft/open/unmerged; 54 files | Base synchronized to current #618 HEAD; no terminal receipt, exact Directory ACK or Scope Lock release proof. |
| Chat-gpt #693 | f90c0fa40232661b72e906bf4351c272bad3c0d9 | 573b320cc683d7ff046c639c51730d485307a6e1 | Draft/open/unmerged; 3 files | Documentation/design only. |
| Security Engine #29 | 8096f02cea7cff13052065cdfd16fdf48610cf99 | 0420c5d6216bb49efbdc227ea4b6057655d103dd | Draft/open/unmerged; 9 files | Protocol implementation candidate; live provider/operator/key-custody independence is unproven. |

### Gate workflow duplicate-run correction

- PR #52 workflow previously triggered on both branch push and pull_request, creating duplicate check names for the same head SHA.
- Commit 84629d78602fbcd9e44aaf0524c30f9195ca7782 removes the redundant push trigger. PR synchronize events remain the single check source for branch updates.
- This is a workflow-only atomic correction. It does not resolve the missing private-repository credential or convert the failed full conformance job into a pass.

**Disposition remains BLOCKED / NOT END-TO-END ACCEPTED.** All PRs listed above remain Draft/open/unmerged; Main and Production remain unchanged.


## 9. Contract-pin and audit refresh — 2026-12-15

This section supersedes earlier exact-head notes for Backend PR #21, audit PR #35 and Gate PR #52 where their HEADs differ.

| PR | Exact HEAD | Exact-head checks | Current disposition |
|---|---|---|---|
| Master_Brain #21 Backend API contract | `991ad8cc841db43c6675c36d1221c274f34f86b6` | Runtime Build/Contract CI `49611394794`, Quality Gate `49611394844`, PR Quality Checks `49611394834`, Organization Policy `49611394838`, Gitar: all SUCCESS. | Draft/open/unmerged. Consumer baseline now explicitly pins Hub PR #76 candidate `85b61175b039247b52a3cf76baa1a7f05b8a7fd6`. No activation/deployment. |
| Master_Brain #35 integration audit | `38cd2713a9d7432731a9386d418ac58794c5ffcd` | Runtime Build/Contract CI `49611536771`, Quality Gate `49611537024`, PR Quality Checks `49611536986`, Organization Policy `49611536845`, Gitar: all SUCCESS. | Draft/open/unmerged; three documentation files only, including API/Data reconciliation. |
| Master_Brain #52 cross-repository Gate | `27557b2494d8f904bb8b35fce7cfc03006ee94c8` | Conformance unit SUCCESS; Runtime Build/Contract CI `49611721212`, Quality Gate `49611721258`, PR Quality Checks `49611721291`, Organization Policy `49611721270`: SUCCESS. Gitar was still in progress at refresh. | Draft/open/unmerged. Full conformance FAILS CLOSED at missing/unavailable `CROSS_REPO_READ_TOKEN`; private Security Engine checkout and downstream source comparisons were skipped. |
| MCP Hub #76 | `85b61175b039247b52a3cf76baa1a7f05b8a7fd6` | Historical exact-head run `49552358621`: 8/8 jobs passed. | Draft/open/unmerged; candidate source only, not active Main or Production. |

### Contract-pair pin invariant

- Gate manifest now pins Backend API candidate commit `991ad8cc841db43c6675c36d1221c274f34f86b6` and API contract blob `94a393d3cd525dca5624c73aa06ca7d36ffcd7d4`.
- Its required-text assertion binds the Backend contract's declared consumer baseline to the same Hub candidate commit pinned by the manifest (`85b61175b039247b52a3cf76baa1a7f05b8a7fd6`).
- This prevents silent drift between the Backend candidate's consumer metadata and the Hub source pin when the private-source Gate eventually executes.
- The assertion itself has not yet been exercised against all external checkouts because the missing credential stops the job before checkout. The unit verifier passes; end-to-end conformance remains BLOCKED.

**Disposition remains BLOCKED / NOT END-TO-END ACCEPTED.** Candidate metadata traceability is corrected, but no merge, Main mutation, secret provisioning, migration, staging operation, or Production deployment occurred.


## 11. Live evidence refresh — 2026-12-15

This section supersedes earlier Backend PR #21 and Cross-Repository Gate PR #52 head/status statements in this matrix. Evidence below is tied to exact commit SHAs and run IDs.

| PR / component | Exact HEAD | Exact observed checks | Current disposition |
|---|---|---|---|
| Master_Brain #21 Backend contract | `991ad8cc841db43c6675c36d1221c274f34f86b6` | Runtime Build/Contract CI `49611394794`, Quality Gate `49611394844`, PR Quality Checks `49611394834`, Organization Policy `49611394838`: all completed SUCCESS. | Draft/open/unmerged; source contract candidate only. |
| Master_Brain #52 Cross-Repository Gate | `25f2025cf6a09f0ac6488809d906bb1d0f6c5306` | Unit verifier job `152795158078`: SUCCESS. Main conformance job `152795236476`: FAIL at required-secret precondition. All five external/source checkouts and verifier step SKIPPED. Other PR checks: Quality Gate `49615214748`, PR Quality Checks `49615214657`, Runtime Build/Contract CI `49615214805`, Organization Policy `49615214641`: all completed SUCCESS. | Draft/open/unmerged. Five-repository checkout, blob verification and protocol-vector comparison remain BLOCKED; `CROSS_REPO_READ_TOKEN` is absent/unavailable. |
| MCP Hub #76 consumer candidate | `85b61175b039247b52a3cf76baa1a7f05b8a7fd6` | Historical exact-head workflow `49552358621`: 8/8 jobs SUCCESS. | Draft/open/unmerged; not active Main or Production. |
| Chat-gpt #599 Scheduler candidate | `74dc4b76ca70a6c85e16eb71a4701358f7701dde` | Connector CI `49609702182`, Gitleaks Allowlist Integrity `49609702361`, Full History Secret Scan `49609702203`: SUCCESS. | Draft/open/unmerged. This list is limited to the three observed workflow runs; it does not assert SonarCloud, staging, or combined-parent acceptance. |
| Chat-gpt #603 Executor candidate | `8e1776aac0cf2fc9649f43b51614e304b355bfe2` | Lost BTC Scout `47720609027`, Gitleaks Allowlist Integrity `47720609092`, PR 603 Free Security Scans `47720609262`, Connector CI `47720609105`, CTP Evidence Lab Checks `47720609008`, Full History Secret Scan `47720608998`: SUCCESS. | Draft/open/unmerged. `VERIFYING` remains fail-closed pending signed manifest verification and independent durable read-back. |
| Chat-gpt #683 Registry-bound Scheduler | `573b320cc683d7ff046c639c51730d485307a6e1` | Connector CI `49299036756`, Full History Secret Scan `49299036879`: SUCCESS. | Draft/open/unmerged; only these two observed workflows are asserted. Terminal receipt, exact Directory ACK and Scope Lock release remain unproven. |
| Chat-gpt #693 terminalization design | `f90c0fa40232661b72e906bf4351c272bad3c0d9` | Full History Secret Scan `49299293480`: SUCCESS. | Draft/open/unmerged; documentation/design only, no runtime terminalization proof. |

### Required interpretation

- The PR #52 workflow pin correction is source-level verified, but the end-to-end conformance job still fails closed before any private or cross-repository checkout.
- A green isolated PR suite does not establish a combined parent/child head. Dashboard #561 has now been retargeted to the current Executor #603 HEAD `8e1776aac0cf2fc9649f43b51614e304b355bfe2`; this corrects the former historical-parent mismatch but does not establish browser/accessibility or Staging acceptance.
- The current exact-head metadata for this audit PR itself must be re-read after this documentation commit; its previous head and CI results do not carry forward.
- No merge, Main/Production mutation, secret provisioning, migration, staging operation or deployment is authorized or claimed.

**Disposition: BLOCKED / NOT END-TO-END ACCEPTED.**


## 20. Dashboard parent and scope correction — 2026-12-15

This section supersedes prior Dashboard #561 parent/scope observations in this matrix.

- Dashboard PR #561 exact HEAD: `7171bdc9076bc32e661d336a76626418b1004f30`.
- Its base was retargeted to the current Executor PR #603 branch `feature/platform-admission-executor-integrated-20261205`, exact base SHA `8e1776aac0cf2fc9649f43b51614e304b355bfe2`. GitHub reports mergeable=true; PR remains Draft/open/unmerged.
- Dashboard CI run `49622224915`: SUCCESS; JavaScript syntax and dashboard contract tests passed.
- Cloud Engineering Connector CI run `49622224645`: SUCCESS; tests, npm audit, syntax and Wrangler configuration checks passed. Post-deploy Staging smoke was SKIPPED.
- Full History Secret Scan run `49622224658`: IN_PROGRESS at this snapshot; do not infer success.
- Current Dashboard architecture model contains no OpenClaw runtime module. Current README, active architecture boundary, security-scan scope, and Executor contract explicitly exclude external agent runtimes from Master Brain architecture, integration requirements, acceptance criteria, release blockers and dependency chain. OpenClaw-specific legacy drafts are archived historical material only.
- Browser, keyboard, screen-reader, cross-viewport and live Staging acceptance remain NOT VERIFIED. No merge, Main mutation, Production operation, credential provisioning or deployment occurred.

**Disposition:** parent synchronization and static contract CI are supported; Dashboard end-to-end acceptance remains **NOT ACCEPTED** pending full-history scan completion and independent UI/Staging evidence.


## 21. Dashboard full-history scan closure — 2026-12-15

This section supersedes Section 20's in-progress scan status.

- Dashboard PR #561 HEAD: `8661fa0b0200e9e0c7de1a2a237e59c0ea0d9203`; base is exact Executor PR #603 HEAD `8e1776aac0cf2fc9649f43b51614e304b355bfe2`.
- Dashboard CI `49623429184`: SUCCESS.
- Cloud Engineering Connector CI `49623429169`: SUCCESS; Staging smoke SKIPPED.
- Gitleaks Allowlist Integrity `49623429286`: SUCCESS.
- Full History Secret Scan `49623429278`: SUCCESS; 9,579 commits scanned, no leaks; 9,579/9,579 commit coverage; 219 merge resolutions covered, 218 eligible, zero unsupported and zero unscanned.
- Six historical false positives were classified from exact source coordinates and added as commit/path/full-line-scoped exceptions. The Gitleaks allowlist now has 44 entries: 15 immutable baseline entries, 2 synthetic fixtures and 27 exact historical line exceptions. The allowlist-necessity proof remains UNKNOWN / NOT RUN; no necessity PASS is claimed.
- PR #561 remains Draft/open/unmerged. Browser, keyboard, screen-reader, cross-viewport and live Staging acceptance remain NOT VERIFIED. No merge, Main mutation, Production operation or deployment occurred.

**Disposition:** source scope, parent synchronization, static CI and full-history secret-scan coverage are verified on the exact Dashboard head; end-to-end UI/Staging acceptance remains **NOT ACCEPTED**.


## 22. TenantRegistry → Scheduler → terminalization parent graph — 2026-12-15

- PR #618 TenantRegistry HEAD: `d6997b6c728af3c21d1c2b41928575d64ecc8122`; base remains `audit/tenant-registry-hostile-review-20261208` at `398dd25f2f609c55efeaca84e623608cc9b1a009`; 34 files; Draft/open/unmerged.
- PR #611 TenantDirectory HEAD: `c953b6ba5b47048927cd7dc8eb5112607bca5fcb`. PR #611 and #618 heads diverge at `7ce3a019b1906d729fb6c335df83a1ec3cdbf53f`: #618 has 203 commits beyond the merge base; #611 has 1 commit not present in #618. Do not retarget #618 to #611 without reconciling the missing commit and overlapping files.
- PR #683 Scheduler HEAD: `573b320cc683d7ff046c639c51730d485307a6e1`; base now exact PR #618 branch `feature/tenant-registry-v1-core-20261208` / SHA `d6997b6c728af3c21d1c2b41928575d64ecc8122`. Git ancestry confirms #618 HEAD is the exact merge base; #683 is 300 commits ahead, 0 behind. GitHub reports mergeable=true. PR #683 is Draft/open/unmerged; current diff is 54 files.
- PR #693 terminalization design HEAD `f90c0fa40232661b72e906bf4351c272bad3c0d9` remains based on exact #683 HEAD `573b320cc683d7ff046c639c51730d485307a6e1`; 3 files; documentation/design only.
- #683 exact-head Connector CI `49299036756` and Full History Secret Scan `49299036879` passed before the base metadata retarget; the code HEAD did not change. Staging smoke remains skipped.
- The terminal operation chain is still absent: signed Registry terminal receipt, exact TenantDirectory ACK, and TenantRegistry Scope Lock completion. The current #683 candidate must not be called end-to-end accepted.
- No merge, Main mutation, Production operation, migration or deployment occurred.

**Disposition:** #618 → #683 → #693 is now an ancestry-aligned candidate chain. #611 ↔ #618 remains divergent and requires explicit reconciliation; Registry terminalization remains **BLOCKED**.


## 23. Atomic TenantDirectory reconciliation repair and refreshed dependency chain — 2026-12-15 19:35 UTC

This section supersedes earlier #618/#683/#693 HEAD and ancestry statements above.

| PR | Exact HEAD | Exact base branch / SHA | Exact-head evidence | Disposition |
|---|---|---|---|---|
| Chat-gpt #618 TenantRegistry | `810df4e24c08ab56c71a985c0a4973a34862d9a4` | `audit/tenant-registry-hostile-review-20261208` / `398dd25f2f609c55efeaca84e623608cc9b1a009` | Connector CI `49628400563` SUCCESS (npm audit, configured full npm test, JS/Wrangler checks); Gitleaks Allowlist Integrity `49628400831` SUCCESS; Full History Secret Scan `49628400575` SUCCESS. Staging smoke SKIPPED. | Draft/open/unmerged. Reconciliation-summary fail-closed validation and hostile tests are now present. This does not implement schema-v15 migration or terminal lifecycle. |
| Chat-gpt #683 Registry-bound Scheduler | `db178a8236f9e183f4f493b36a35443fedd6dcd4` | `feature/tenant-registry-v1-core-20261208` / `810df4e24c08ab56c71a985c0a4973a34862d9a4` | Connector CI `49628819605` IN_PROGRESS; Full History Secret Scan `49628819645` IN_PROGRESS at snapshot. | Draft/open/unmerged. Two-parent synchronization preserves #618 ancestry and ports the same validator/tests. |
| Chat-gpt #693 Registry terminalization | `344265babf43bca6867a6854ae92c11b81888782` | `feature/scheduler-directory-signer-linkage-20261213` / `db178a8236f9e183f4f493b36a35443fedd6dcd4` | Full History Secret Scan `49628953764` IN_PROGRESS at snapshot. No runtime acceptance is claimed. | Draft/open/unmerged; child compare remains exactly the three documentation/audit/plan files. Validator is inherited from #683. |

### Reconciliation repair details

- The missing PR #611 control-plane behavior was independently reconciled into PR #618 without rebasing or cherry-picking the divergent 203-commit histories.
- Worker validation now requires the exact summary/row keys, safe counters, counter/result cardinality agreement, unique transition IDs, allowed statuses, bounded reasons without control characters, and a valid pagination cursor bound to the final result row.
- Both the standalone reconciliation endpoint and the post-Ledger revoke path convert malformed/inconsistent summaries to HTTP 202 with `reconciliation: { status: "unknown" }`; they do not report malformed summaries as authoritative completion.
- Regression tests cover malformed summaries, inconsistent revoke summaries, duplicate transition IDs, counter/status disagreement, and cursor substitution. Existing fixtures explicitly include nullable `reason`.
- PR #618 exact-head configured test suite passed in CI. The exact-head Full History Secret Scan and Gitleaks Allowlist Integrity also passed. No Staging smoke was run.
- The PR #611 and #618 histories remain divergent; the specific fail-closed control-plane correction is now present in #618, but this does not establish that all other #611 changes are integrated.

### Current chain and remaining blockers

- Exact ancestry: #618 `810df4e...` → #683 `db178a8...` → #693 `344265b...`. Branch-to-branch comparisons report 0 commits behind at both parent boundaries.
- The Registry schema-v15 dual-v14 migration remains unimplemented/unverified; the migration contract itself explicitly requires runtime-backed SQLite transaction evidence.
- The Registry terminal receipt → exact TenantDirectory ACK → Scope Lock completion path remains unimplemented. #693 is design/planning only; no terminal quorum, independent external-effect witness, or lock release is claimed.
- The cross-repository conformance Gate PR #52 still fails closed because Actions secret `CROSS_REPO_READ_TOKEN` is unavailable. It must be added by the repository owner as a fine-grained read-only credential scoped to `master-brain-security-engine`; the token must never be pasted into chat.
- Dashboard browser/accessibility/responsive/Staging acceptance, Backend tenant isolation, Artifact durable read-back, and combined Task→Artifact→Ledger→Scheduler→Executor→Dashboard E2E remain open evidence gaps.
- OpenClaw remains excluded from active Master Brain scope. No PR was merged; no Main/Production mutation, live migration, secret provisioning, deployment, Cron activation, real tenant enrollment, or permit activation occurred.

**Overall disposition remains BLOCKED / NOT END-TO-END ACCEPTED.** Passing exact-head CI for one branch does not close the cross-repository or operational acceptance gates.


## 24. Exact-head closure update — TenantDirectory reconciliation chain — 2026-12-15 19:38 UTC

This section supersedes the IN_PROGRESS statuses in Section 23.

| PR | Exact HEAD | Exact-head verification | Current boundary |
|---|---|---|---|
| Chat-gpt #618 | `810df4e24c08ab56c71a985c0a4973a34862d9a4` | Connector CI `49628400563` SUCCESS; Gitleaks Allowlist Integrity `49628400831` SUCCESS; Full History Secret Scan `49628400575` SUCCESS. Gitleaks: 9,581 commits scanned, zero leaks; merge coverage 219/218 eligible, zero unsupported/unscanned. | Draft/open/unmerged. Reconciliation-summary fail-closed validator and hostile tests pass configured CI. |
| Chat-gpt #683 | `db178a8236f9e183f4f493b36a35443fedd6dcd4` | Connector CI `49628819605` SUCCESS; Full History Secret Scan `49628819645` SUCCESS. Gitleaks: 9,582 commits scanned, zero leaks; merge coverage 220/219 eligible, zero unsupported/unscanned. | Draft/open/unmerged. Two-parent ancestry reconciliation; exact compare to #618 branch: 302 ahead / 0 behind. Staging smoke SKIPPED. |
| Chat-gpt #693 | `344265babf43bca6867a6854ae92c11b81888782` | Full History Secret Scan `49628953764` SUCCESS. Gitleaks: 9,583 commits scanned, zero leaks; merge coverage 221/220 eligible, zero unsupported/unscanned. | Draft/open/unmerged; exact compare to #683 branch: 21 ahead / 0 behind; delta remains exactly three documentation files. |

### Security-scan interpretation

- All three exact-head full-history baselines above passed with zero leaks.
- The allowlist-necessity proof remains **UNKNOWN / NOT RUN** on these scans; baseline cleanliness and allowlist integrity do not prove each exception is necessary.
- #618's exact configured test suite passed; #683's exact configured test suite passed. #693's child delta is documentation-only; parent runtime CI applies to parent SHA #683.
- Staging smoke was skipped; no deployment or live migration occurred.

### Master_Brain PR #35 exact-head checks

For PR #35 exact HEAD `3058922606894dcb6964de13e047306dda4bb1cd`:
- PR Quality Checks `49629193666`: SUCCESS.
- Quality Gate `49629194003`: SUCCESS.
- Organization Policy `49629193585`: SUCCESS.
- Runtime Build and Contract CI `49629194054`: SUCCESS.
- Separate push-triggered `.github/workflows/ci.yml` run `49629186582`: FAILURE with no jobs returned by the connected job-list endpoint. This is an unresolved workflow-level signal; it is not represented as a PR-check pass and no root cause is asserted.
- PR #35 remains Draft/open/unmerged.

### Still-blocking cross-repository acceptance

1. PR #52's Cross-Repository Conformance Gate still requires Actions secret `CROSS_REPO_READ_TOKEN` to read private `master-brain-security-engine`. The secret must be added by the repository owner with Contents: Read-only; never paste it into chat.
2. TenantRegistry schema-v15 migration from both known v14 shapes remains unimplemented/unverified.
3. Signed Registry terminal receipt → exact TenantDirectory ACK → Scope Lock completion remains unimplemented.
4. Backend tenant isolation, Artifact durable read-back, Dashboard UI/accessibility/Staging acceptance, and combined Task→Artifact→Ledger→Scheduler→Executor→Dashboard E2E remain unproven.

**Disposition remains BLOCKED / NOT END-TO-END ACCEPTED.** The reconciliation validation gap is closed at the source/test boundary on the exact candidate heads above; it does not close the Registry terminal lifecycle or cross-repository operational gates.
