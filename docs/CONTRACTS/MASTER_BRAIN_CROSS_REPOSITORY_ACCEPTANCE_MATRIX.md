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
| Backend API contract | Master_Brain / candidate | `aac2aae8d038de47a43cef3777ad91d86b05c53f` | API contract v1.2.0 candidate; not active Main/Production evidence. |
| MCP Hub | Master-Brain-MCP-Hub / PR #76 candidate | `85b61175b039247b52a3cf76baa1a7f05b8a7fd6` | API contract v1.2.0; revalidate exact-head CI before integration decisions. |
| Scheduler / Task Admission | Chat-gpt / PR #599 | `74dc4b76ca70a6c85e16eb71a4701358f7701dde` | Draft; 68 files, 371 commits. Exact-head Connector CI passed (test, npm audit, syntax/Wrangler); SonarCloud passed with 0 new issues and 2.4% duplication; allowlist integrity passed. Full-history secret scan still in progress; staging smoke skipped; new-code coverage reports 0.0%. |
| Executor / bounded admission | Chat-gpt / PR #603 | `8e1776aac0cf2fc9649f43b51614e304b355bfe2` | Draft; 53 files, 242 commits. `VERIFYING` correctly fails closed until signed manifest verification and independent durable read-back. Backend authorization and Artifact Registry are not operationally proven. |
| Dashboard | Chat-gpt / PR #561 | `ff5645e6a5c313e4c3fa16fb50c2d9270a4aceab` | Draft; base is historical #603 SHA `a74f12f7103406afead5cb3bde10dbcc791efc61`, not current #603 head `8e1776a...`. Parent synchronization and browser/accessibility/staging acceptance remain unproven. |
| TenantDirectory | Chat-gpt / PR #611 | `c953b6ba5b47048927cd7dc8eb5112607bca5fcb` | Draft; separate control-plane candidate based on PR #605; does not establish Registry v15 terminal lifecycle. |
| TenantRegistry | Chat-gpt / PR #618 | `d6997b6c728af3c21d1c2b41928575d64ecc8122` | Draft; v14 implementation candidate plus v15 reconciliation design. No v15 migration implementation or terminal ACK. |
| Registry-bound Scheduler | Chat-gpt / PR #683 | `573b320cc683d7ff046c639c51730d485307a6e1` | Draft; claim linkage and immutable admission digest candidate; terminal receipt/Directory ACK/Scope Lock completion absent. |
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
| Chat-gpt #561 Dashboard | `ff5645e6a5c313e4c3fa16fb50c2d9270a4aceab` | Draft/open/unmerged; base `a74f12f...` is historical #603 head, not current #603 `8e1776a...`. | Do not rebase until Executor parent contract is frozen; browser, keyboard, screen-reader and responsive acceptance still unproven. |
| Chat-gpt #618 TenantRegistry | `d6997b6c728af3c21d1c2b41928575d64ecc8122` | Draft/open/unmerged. | v14 candidate and v15 reconciliation design; migration from both v14 shapes not implemented/proven. |
| Chat-gpt #683 Registry-bound Scheduler | `573b320cc683d7ff046c639c51730d485307a6e1` | Draft/open/unmerged; current-head branch checks reported successful, staging skipped. | No Registry terminal receipt, exact Directory ACK, or Scope Lock release proof. |
| Chat-gpt #693 terminalization | `f90c0fa40232661b72e906bf4351c272bad3c0d9` | Draft/open/unmerged; documentation-only. | No runtime terminalization implementation. |

### Refresh interpretation

- PR #599 moved from `8ae771e...` to `74dc4b7...`; the old SHA's test/Sonar/Gitleaks evidence is not evidence for the new head.
- PR #35's exact observed head has all listed checks complete and successful. This refresh commit will itself require a fresh exact-head run.
- PR #52's private checkout remains the only explicit external-source credential blocker for its current Gate workflow. Do not convert a missing secret into a skip/pass.
- No branch was merged, no Main/Production ref was changed, and no deployment or live migration was performed.


## 8. Scheduler PR #599 test-quality refresh — 2026-12-15

- Exact current head: `74dc4b76ca70a6c85e16eb71a4701358f7701dde`.
- Refactored repeated Ledger no-write assertions and Admission Grant fixture setup; shared canonical JSON/SHA-256 helpers are now used by both Scheduler test suites.
- Canonical JSON key ordering uses explicit locale-independent UTF-16 code-unit comparison, matching RFC 8785. Locale-sensitive collation is intentionally excluded from digest construction.
- Exact-head Connector CI and SonarCloud passed; new-code duplication is 2.4% (≤3%) and new issues are zero.
- New-code coverage remains 0.0%; full-history secret scan was still running at last observation; staging smoke was skipped. These are explicit evidence gaps, not inferred passes.
