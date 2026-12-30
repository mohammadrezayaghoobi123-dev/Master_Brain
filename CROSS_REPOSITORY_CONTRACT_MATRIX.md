# Phase 01 — Cross-Repository Contract Matrix

Audit baseline: immutable commits recorded in `REPOSITORY_INVENTORY.md`.

| Contract | Authority / source | Producer → consumer | Version / key fields | Compatibility | Evidence and gaps |
|---|---|---|---|---|---|
| Brain API | Backend `CONTRACTS/api_contract.md` at `1e693fca2824b90e64d470b5190321a45710c058`; runtime `infra/src/index.js` at Main `489d086d38f46165084c7c6b5bf918be83f9fa0a` | Backend → Hub BrainClient | API contract `1.2.0`; protected routes require bearer token; BrainEntry fields, `Idempotency-Key`, HTTP 200 replay / 201 create / 409 conflicting reuse; `lastUpdated` null for empty store | Conditionally compatible; see notes | Hub PR #76 exact-head integration run `49664210273` passed against immutable Backend Main snapshot, including process restart recovery. Deployment identity remains UNKNOWN. |
| Hub Brain API client | Hub `src/brain/client.ts`, `src/types/index.ts`, contract at `3bfbaff21089b09aa425736c17c3e37ad5b5610d` | Hub → Backend | `BrainStats.lastUpdated: string | null`; `semantic` mode is declared but Backend returns 501; Hub does not fallback | Compatible with Backend contract candidate | Hub exact-head CI passed; Node 24 integration and P1 release gate passed. |
| Service/package version | Backend `infra/package.json` Main; Hub `package.json` at PR #76 | Each service → health/read-model consumers | Backend package `1.0.0`; Hub package `1.1.0`; API contract is separately `1.2.0` | Not a contract conflict | Backend health endpoint returns package version with `1.0.0` fallback. Contract docs explicitly distinguish service version from API contract version. |
| Task Admission | Chat-gpt `orchestrator-ledger.js`, `platform-admission-scheduler/worker.js`, `orchestrator-admission.js` at PR #706 current head `7056dd9e89dfe9ecaede3a01445f0951bd360676` (the three Task Admission source blobs are unchanged from the earlier `d2475e6d2bc2573cf324f2d2c43f273bd490ea07` snapshot) | Scheduler + Directory Signer + Platform Admission Signer → Ledger | Signed grant claims bind principal, tenant, project, task, task digest, action, resource digest, idempotency digest, admission ID, proof digests, keyset version, expiry, optional Registry linkage digest | Source-level conditional compatibility | Ledger verifies grant and proof digests. Task, immutable Admission Receipt, claim candidate, and Outbox are persisted in one local transaction. Full deployed end-to-end execution not proven. |
| Registry claim ordering | Chat-gpt `platform-admission-scheduler/worker.js` and `orchestrator-ledger.js` at PR #706 current head `7056dd9e89dfe9ecaede3a01445f0951bd360676` | Scheduler → Ledger claim intent → TenantDirectory claim/reservation → Platform Admission → Ledger Task Admission | Claim request ID, tenant/project/task, operation/outbox/attempt, request digest, claim generation, claim JTI, lease expiry, Registry linkage digest | Static order verified; full runtime chain conditional | Scheduler calls `prepareRegistryClaimForAdmission` before `createTask`. Claim intent is persisted before Directory RPC and marked CLAIMED only after Directory evidence checks. Negative/recovery coverage must be assessed separately. |
| Registry historical reservation proof | TenantDirectory `identity/tenant-directory.js`, assertion verifier, adapter at PR #706 head | Directory → intended TenantRegistry consumer | Admission/tenant/project/task/operation/outbox/attempt; operation/acceptance/linkage digests; claim generation/JTI/lease; reservation assertion JTI/key ID/time | Incomplete integration | Directory method verifies the stored append-only reservation and historical assertion; the adapter exposes a tenant-scoped read. PR #706 current head `7056dd9e89dfe9ecaede3a01445f0951bd360676` now calls this reader after the existing Ledger terminal-receipt and Directory terminal/ACK predicates. However, the same source still returns `terminal:false` and `sourceLedgerReceiptDigest:null` from `getRegistryOperationReceipt`; TenantRegistry therefore fails closed with `DIRECTORY_OPERATION_NOT_TERMINAL` before the historical proof can enable a successful terminalization. PR #706 adds admission provenance only; it does not implement terminal ACK. |
| Registry terminalization | Chat-gpt `tenant-registry.js`, `orchestrator-ledger.js`, TenantDirectory | Ledger + Directory → TenantRegistry | Intended Ledger Terminal Receipt digest + Directory terminal ACK + event revision + exact Scope Lock identity | Incompatible / not implemented end-to-end | Ledger receipt is reconstructed from Task/Admission/Completion Review; Directory operation receipt returns `terminal:false` and `sourceLedgerReceiptDigest:null`; resolver requires terminal true and ACK. Scope Lock release remains fail-closed. |
| Artifact verification | Chat-gpt `orchestrator-ledger.js` `transitionTask` | Executor → independent verifier → Ledger (intended) | Task/tenant/project binding, artifact ref, content digest, immutable storage identity, verifier result/receipt | UNKNOWN / unavailable | No authoritative verifier API or Ledger receipt store found. Ledger rejects `VERIFYING` with `ARTIFACT_VERIFICATION_UNAVAILABLE`. This is protective fail-closed behavior, not a passing verification contract. |
| MBREG1 witness protocol fixture | Master_Brain conformance manifest; Chat-gpt and Security Engine fixture files | Shared test vectors → Python and JavaScript verifiers | `MBREG1-WITNESS-CHECKPOINT-V1`; exact byte-identical fixture blob `4efd74c8e741aa132eb96e50cc6ee22f4c72cd4f` | Fixture equivalence verified | Security Engine PR #30 parity passed against its pinned Chat-gpt snapshot, not current PR #701 head. |
| TBFW fixture | Master_Brain, Chat-gpt, Security Engine manifest pins | Declarative test fixture → test harnesses | `MBREG1-TBFW-CONFORMANCE-V1`; fixture status `SPECIFIED_NOT_EXECUTED`; 24 vectors | Byte-identical fixture copies; execution not proven | Manifest pins all three copies. Fixture explicitly states it is specified, not executed. |
| Dashboard read model | Dashboard/runtime source not conclusively identified in this audit | Dashboard → Backend/Ledger (unknown) | Runtime identity, source SHA, freshness/lag and stale-state semantics not established | UNKNOWN | No evidence sufficient to name an authoritative Dashboard runtime or assert freshness. |

## Version discrepancy: 1.0.0 versus 1.2.0

The inspected source distinguishes three namespaces:

- Backend service/package version: `1.0.0` (package fallback used by health endpoint).
- Hub package version: `1.1.0`.
- Hub↔Backend API contract version: `1.2.0` in both contract documents.

The apparent 1.0.0/1.2.0 mismatch is therefore not a demonstrated API incompatibility. The API contract is 1.2.0; the health response's 1.0.0 is a service version. The Hub PR #76 candidate explicitly documents the distinction and tests the nullable empty-store stats behavior. Do not silently rewrite package versions to 1.2.0.

## API behavior details established from source

- Empty BrainStats store: `lastUpdated: null`; non-empty store: ISO-8601 string.
- Backend semantic search is unavailable and returns HTTP 501. Hub contract says no automatic fallback to keyword/hybrid.
- Backend `Idempotency-Key` is optional for compatibility; same key/same request replays 200; same key/different request returns 409.
- No end-to-end exactly-once guarantee is claimed.


## 2026-12-19 addendum — superseding Brain API authority row

The earlier Brain API row naming `Master_Brain/infra` / Master_Brain PR #21 as the Backend is historical. It is superseded for current canonical selection by `Activi-AI/The-Brain` and its personal-fork candidate PR #1 → PR #2.

| Current contract | Authority / source | Producer → consumer | Exact evidence | Compatibility / limits |
|---|---|---|---|---|
| Canonical Brain API v1.2 | `Activi-AI/The-Brain`; implementation candidate in `mohammadrezayaghoobi123-dev/The-Brain` PR #2, SHA `21f3797dcd5f780c85cbcdd96fac5d67ac5f5828` | The-Brain → Hub BrainClient | Backend CI `50372938710` SUCCESS; Hub PR #79 integration `50398135552` SUCCESS against the exact SHA; Hub CI `50398135594` SUCCESS | Candidate-level integration only; no merge/deploy/live secret; fixed service principal only; keyword search only; semantic/hybrid explicitly return 501 |
| Hub auth + v1.2 consumer | `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` PR #79 SHA `40b1bf692c1a5a08a417a620e4ac0e1693530988` | Hub workload → Backend service principal | Exact-pair integration covers concurrent idempotent saves, replay/conflict, auth, keyword search, explicit hybrid 501, recent/stats, soft delete, response loss and Backend restart | Shared service credential is workload authentication, not human Actor identity or per-user authorization |
| Parallel Hub candidate | PR #81 SHA `50f45b34cc60f0b68a14bb3400035d34a85834ae` | Hub → earlier Backend runtime pin `6b565a24b3c6a4492b1bc7010b78b18c64d51171` | Exact integration `50372976656` and Hub CI `50372976853` SUCCESS | Its base diverges from current PR #79 head; do not treat it as incorporating PR #79's latest 12 commits until reconciled |

No second canonical Brain runtime is permitted. The PostgreSQL runtime under `Master_Brain/infra` remains an alternate/historical implementation and must not become a dual-writer or competing source of truth.


## 2026-12-19 addendum — idempotency is currently content-addressed deduplication

A source audit of Hub PR #79 and Backend PR #2 found a semantic distinction that the API contract does not currently state.

- Hub `BrainClient.save()` derives the `Idempotency-Key` as SHA-256 of the canonicalized complete request body.
- Therefore every separate `save()` call with a canonically equivalent payload receives the same key.
- Backend stores idempotency records under `(orgId, projectId, operation, idempotencyKey)` with no expiry and replays the original response for the same key + same request.
- Hub unit and integration tests explicitly assert equivalent/sequential identical saves replay the original entry.

Consequently the current Hub behavior is **permanent content-addressed deduplication**, not only request-scoped retry idempotency. Two intentional logical saves with identical payloads cannot create two separate entries through this Hub client. The Backend endpoint itself permits a new entry when the optional header is omitted; the deduplication behavior is introduced by the Hub client.

Disposition: **SEMANTIC DECISION REQUIRED**. Either document/test permanent content dedup as intentional, or move to caller-supplied stable operation IDs so retries of one logical operation replay while two intentional identical saves can use distinct keys. Do not change the hash algorithm or expire records without compatibility review. The existing CI success proves replay behavior, not that the product-level duplicate semantics are correct.


## 2026-12-19 addendum — idempotency replay after soft-delete

A further composition audit found a high-severity interaction not covered by the current isolated tests:

1. Hub derives the idempotency key solely from the canonical request payload.
2. Backend persists the original response snapshot indefinitely and returns it for the same key/request.
3. Backend soft-delete changes the memory row and writes an audit event, but leaves the idempotency record and its response snapshot unchanged.
4. Active search/recent exclude the soft-deleted memory.

Thus saving payload P, deleting the resulting entry, then saving P again through Hub can return the original deleted entry ID as a successful response; the returned entry is absent from active search/recent. This is a false-success path. Existing tests cover replay and soft-delete separately, but no composed replay-after-delete regression was found in the inspected Backend test files.

Required disposition: **HIGH / OPEN**. Add the composed regression test and choose a safe explicit contract: (a) request-scoped operation IDs so a new logical save can use a new key, or (b) if permanent content dedup is intended, return a stable explicit conflict for replay whose stored result is tombstoned. Do not silently restore deleted rows or erase idempotency history.


### Hub tool-level operation identity limitation

At the exact Hub PR #79 head, `src/tools/save.ts` exposes no caller-supplied `operationId` or `idempotencyKey`; the MCP `brain_save` schema accepts only content/type/tags/summary/project. The handler passes only the payload to `BrainClient.save()`, which always derives the idempotency key from that payload. Thus no current MCP caller can intentionally distinguish a new identical save from a retry or request a new key after a soft-delete. Any request-scoped fix must update the MCP schema/definition, handler, client, Backend contract and integration tests together.


## 2026-12-19 addendum — Brain write operation identity candidate

| Contract | Authority / source | Producer → consumer | Exact evidence | Compatibility / limits |
|---|---|---|---|---|
| Tombstoned idempotency replay | The-Brain PR #6 candidate SHA `2b61bf9175fad2bb43a9e2be680affc3e33bd2bc` | Backend receipt lookup → BrainClient | Backend run `50407641968` SUCCESS Node 22/24; RED run `50407463796` failed on both Node 22/24 before fix. Hub PR #82 exact-pair run `50407862533` SUCCESS. | Same-key replay of soft-deleted result returns 409 `IDEMPOTENCY_RESULT_TOMBSTONED`; missing referenced row returns 409 `IDEMPOTENCY_RESULT_UNAVAILABLE`. No restoration or receipt deletion. Candidate only. |
| Caller-stable operation ID | Hub PR #83 candidate SHA `d8408cb250e9f1476484b511534317df989e8ec9`; Backend pin remains PR #6 SHA above | MCP brain_save → handler → BrainClient → Backend Idempotency-Key | Hub CI `50413525309` SUCCESS Node 22.14/24/26, SQLite smoke, type checks, unit tests, builds and dependency audit; exact-pair integration `50413525322` SUCCESS (1 real HTTP test passed, not skipped), including response-loss/restart and same-operation-ID/different-payload HTTP 409 conflict. | Optional field; supplied IDs are forwarded unchanged and reused for retries. Distinct IDs permit identical-content logical saves. Omitted ID preserves old content-derived deduplication. Candidate only; all callers still need audit for durable ID reuse. |

### Current write semantics

- With no caller `operationId`, Hub keeps the legacy content-derived key; identical canonical payloads deduplicate.
- With a caller `operationId`, the ID is the logical operation identity. Reuse the same ID for retries, including response loss/restart; use a new ID for a new intentional save.
- Same key + different request is rejected by Backend's existing 409 conflict behavior.
- Replay of a tombstoned stored result is rejected with a typed 409 and never restores the deleted entry.
- An operation ID is not an Actor/user identity, authorization token, or proof of key ownership.

The end-to-end candidates remain Draft and unmerged. Cross-repository caller inventory, concurrency/failure-injection stress, and stacked-branch reconciliation remain acceptance gates.


## 2026-12-19 addendum — authenticated service scope and local Dedup isolation

| Contract | Authority / source | Producer → consumer | Exact evidence | Compatibility / limits |
|---|---|---|---|---|
| Authenticated Backend identity | The-Brain PR #10 code commit `d4c20be7fa9410ff08071f09d9e2856301e4bead`; latest PR head `4b9aee416cefe3505122ba9d995dc1a6221435d7` | Backend service-principal middleware → Hub BrainClient | Backend CI `50519567199` and The-Brain CI `50519567344` PASS; Hub PR #87 exact-head integration `50519719049` PASS. | `GET /api/brain/identity` returns version, server-configured orgId/projectId and fixed service role. Caller-supplied identity headers do not alter the response. This is a fixed service scope, not end-user authentication. |
| Receipt resolution | The-Brain PR #10 | Backend idempotency receipt → Hub AutoMemory | Same Hub integration run `50519719049` PASS against immutable Backend code pin. | Authenticated, read-only lookup; no receipt mutation or expiry extension. Only a positive receipt matching operation ID, content hash and normalized source tool can clear UNKNOWN. |
| Local Dedup identity binding | Hub PR #87 exact head `68703ad4d025f971ab4b8fc972d35490c7653da2` | Authenticated Backend identity → Hub SQLite Dedup store | Real Backend integration `50519719049` PASS; full Hub CI `50519718980` remains PENDING. | Each SQLite file binds to one org/project/service scope using an immediate transaction. A mismatch fails closed. A non-empty legacy DB without proven identity cannot be auto-adopted. Mixed-version writers sharing the same file are not approved. |

### Contract governance gate

The protected Hub `CONTRACTS/api_contract.md` still does not declare `GET /api/brain/identity` or `POST /api/brain/operations/resolve`. Its header requires the exact approval phrase `ÄNDERUNG ERLAUBT: ...` before contract changes. This addendum records implementation evidence only; it does not amend or override the protected API contract. Hub PR #87 remains Draft until that gate is explicitly satisfied and latest exact-head Hub CI passes.


### Latest exact-head update — Hub tenant-boundary candidate

Hub PR #87 latest head is `ccd10ed9db121e517d30d4dfcf21521765961ef2`. Its exact-pair real Backend integration run `50520022898` passed against immutable Backend code commit `d4c20be7fa9410ff08071f09d9e2856301e4bead`. The operator-only Dedup CLI now refuses production access without authenticated identity binding, preventing an offline admin command from bypassing the runtime scope guard. The full Hub CI run `50520022949` remains PENDING; do not treat integration PASS as full CI PASS. The protected API contract approval gate remains unresolved.


## 2026-12-19 exact candidate-pair refresh — supersedes prior Backend/Hub pins

The prior addendum's Backend pins (21f379 / 6b565a) and Hub pins (50f45 / b030b5) are historical snapshots and are superseded by the exact candidate pair below. Existing branches were not rebased or rewritten.

| Source | Repository / PR | Exact immutable commit | Evidence | Status |
|---|---|---|---|---|
| Backend contract + runtime | The-Brain PR #11, stacked directly on current PR #2 head ca6bc301b60059cc4bd17270b7dcdecff9593925 | b0fc8e1efa85616664beab6b9147fc7b26eff7a0 | The-Brain CI 50542272018 and Backend CI 50542272034 passed on Node 22/24; authenticated identity, receipt resolver, tenant/project scope and tombstone behavior tested | Candidate; Draft / unmerged |
| Hub contract + runtime | Master-Brain-MCP-Hub PR #87 | 379c35c98e9fbdc887b55a8e539393ad8147a89b | Hub CI 50542489283 passed on Node 22/24/26 (299 passed, 1 skipped); exact-pair integration 50542489315 passed against Backend b0fc8e1 | Candidate; Draft / unmerged |
| Exact Backend↔Hub pair | Hub PR #87 workflow pinned to Backend PR #11 exact commit | Backend b0fc8e1efa85616664beab6b9147fc7b26eff7a0 + Hub 379c35c98e9fbdc887b55a8e539393ad8147a89b | Concurrent replay/conflict, post-commit response-loss recovery, process restart, auth, reads and delete exercised by real compiled Hub client | CI-only evidence; no live deployment |

### Formal contract gaps remain open

The code-level pair passes its exact-head CI, but this is not yet a complete formal contract match:

1. Hub `CONTRACTS/api_contract.md` is still version 1.2.0 at blob `7611ba7714645f3bdc53c912c69dadd7fb72a022`. It documents the existing `Idempotency-Key` / `brain_save` behavior, but does **not** document `GET /api/brain/identity` or `POST /api/brain/operations/resolve`, which the current Hub runtime calls.
2. Hub `CONTRACTS/data_contract.md` is still version 1.1.0 at blob `5e7ba695ee2c7d2d17fe294626342569109bdbfc`. It describes only the legacy two-column `content_hashes(hash, expires_at)` table. The current runtime has PENDING/UNKNOWN/COMMITTED state, owner lease, operation_id, source_tool, tenant binding, additive migration, and recovery metadata.
3. The Hub API contract has a protected approval-phrase rule. The Data Contract explicitly states that type/field changes require the exact phrase `ÄNDERUNG ERLAUBT: ...`. No such approval phrase has been supplied in this work. Neither protected contract file was modified.
4. Therefore: runtime-level interoperability is **PROVISIONALLY SUPPORTED by exact-pair CI**; formal API/Data Contract conformance remains **DISPUTED / NOT VERIFIED** until the protected contracts are explicitly authorized and updated, then revalidated.

### Cross-repository gate blocker

Master_Brain PR #52's cross-repository gate remains blocked by Actions authorization for the private Security Engine fixture. The exact immutable fixture path at commit `4ac79080344fff75d078b3205f5a05599f29bbda` exists and its blob was independently read as `4efd74c8e741aa132eb96e50cc6ee22f4c72cd4f`. GitHub Actions still returns 404 using the configured `CROSS_REPO_READ_TOKEN`. Replace that secret with a valid, unexpired credential scoped to `mohammadrezayaghoobi123-dev/master-brain-security-engine` and `Contents: Read`, then rerun the gate. Do not remove the private fixture preflight or weaken the conformance gate.

### Release boundary

All evidence above is from isolated GitHub CI and immutable source reads. No Main/default branch changes, PR merges, production deployment, live migration, namespace materialization, or production secret changes occurred. These candidate PRs remain Draft and unmerged.


## 2026-12-19 Replay Registry worker/consumer pair

| Component | Repository / PR | Exact immutable commit | Verification evidence | State |
|---|---|---|---|---|
| Replay Registry Worker producer | Chat-gpt PR #755 | 576e752ebb132384cdc75c1c7ecfabd707821c07 | Cloud Agent CI #578 (57 Node + 44 Workers Runtime tests, npm audit 0, both Wrangler dry-runs); Full History Secret Scan #11938: all 12 substantive steps passed, including every two-parent merge-resolution diff and every fetched Git ref/reachable commit | Draft candidate; not deployed |
| Replay Registry consumer | Security Engine PR #38 | fac3bf72401e91982f4b11b40f72f498830dfcfd | Python Unit Tests #50543407902: 99/99 on Python 3.11 and 99/99 on Python 3.13; Pin Validator Unit Tests #50543407954 passed | Draft candidate; no live call |
| Consumer↔Worker protocol | Worker #755 + Consumer #38 | Exact commits above | Worker expects authenticated POST /internal/replay-registry/consume; consumer pins HTTPS hostname/path, issuer, workflow identity, repository ID, and accepts only HTTP 201 + CONSUMED | Provisionally supported by independent component CI; no live E2E |

The consumer's successful unit tests use controlled HTTP fixtures. They do not prove that the deployed Cloudflare Worker is reachable, that the production secret matches, or that a live Durable Object namespace has been materialized. The Worker has not been deployed; `anti_replay_status` must remain `NOT_IMPLEMENTED`. No signed receipt/recovery, backup/restore, privileged rollback resistance, or tamper-evident audit is claimed.

The current Master_Brain conformance manifest now pins both exact commits and the checkout workflow uses the private Security Engine read token only for the private consumer repository; Chat-gpt is public and requires no additional credential. Full manifest verification remains blocked by the existing `CROSS_REPO_READ_TOKEN` authorization 404 at the private fixture preflight. Do not weaken that preflight.


### Replay Registry source-read verification

The 11 files in the two Replay Registry manifest sources were independently read through the authenticated GitHub connector at their exact immutable commits. All 11 returned Git blob IDs matched the manifest, and every declared required-text marker was present (6/6 Worker files; 5/5 Consumer files). This independently validates the newly added source pins but does not replace the blocked Actions checkout/conformance job or establish a live Worker↔consumer call.


## 2026-12-21 addendum — Chat-gpt Staging topology gate source pin

| Boundary | Exact source | Producer → consumer | Evidence | Classification |
|---|---|---|---|---|
| Cloudflare Staging topology gate | Chat-gpt PR #751 head `9c9a6df30f476fa8336b2d790888a583c9c1b6a0`; manifest source ID `chat_gpt_staging_topology_gate` | Chat-gpt Wrangler graph → Master_Brain cross-repository conformance gate; Staging release workflow consumes the local gate | 13 exact file blob pins cover the manifest, evaluator, CLI, tests, five Wrangler configs, package command, gate specification, and manual Staging release workflow | Source pin is defined; source conformance is locally verified. Live Staging topology remains **BLOCKED** |

The pinned topology snapshot reports four missing Staging Worker scripts, six missing Durable Object classes, two confirmed missing Connector service edges, and two Scheduler service edges that remain unobservable because the Scheduler Worker is absent. Account identity is not independently verified. The gate blocks the manual Staging release workflow before credentialed Cloudflare preflight and deployment. This is a dated, read-only snapshot, not a live Cloudflare query on each conformance run.

The cross-repository conformance workflow checks out this exact Chat-gpt commit under `.cross-repo/chat-gpt-staging-topology-gate`. It verifies immutable source identities and blob contents; it does not execute code from pinned repositories. The separate private Security Engine `CROSS_REPO_READ_TOKEN` preflight remains mandatory and unresolved. No overall cross-repository PASS is claimed while that preflight fails.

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
