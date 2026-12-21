# Phase 01 — Cross-Repository Contract Matrix

Audit baseline: immutable commits recorded in `REPOSITORY_INVENTORY.md`.

| Contract | Authority / source | Producer → consumer | Version / key fields | Compatibility | Evidence and gaps |
|---|---|---|---|---|---|
| Brain API (historical, superseded) | Historical Master_Brain/infra `CONTRACTS/api_contract.md` at `1e693fca2824b90e64d470b5190321a45710c058`; runtime `infra/src/index.js` at Main `489d086d38f46165084c7c6b5bf918be83f9fa0a` | Historical Backend → Hub BrainClient | API contract `1.2.0`; protected routes require bearer token; BrainEntry fields, `Idempotency-Key`, HTTP 200 replay / 201 create / 409 conflicting reuse; `lastUpdated` null for empty store | Historical snapshot only; not current canonical Backend | Hub PR #76 exact-head integration run `49664210273` tested immutable Backend Main snapshot, not PR #21 contract candidate. Superseded for canonical selection by `Activi-AI/The-Brain`; deployment identity remains UNKNOWN. |
| Hub Brain API client | Hub `src/brain/client.ts`, `src/types/index.ts`, contract at `3bfbaff21089b09aa425736c17c3e37ad5b5610d` | Hub → Backend | `BrainStats.lastUpdated: string | null`; `semantic` mode is declared but Backend returns 501; Hub does not fallback | Compatible with Backend contract candidate | Hub exact-head CI passed; Node 24 integration and P1 release gate passed. |
| Service/package version (historical PR #76 snapshot) | Historical Backend `infra/package.json` Main; Hub `package.json` at PR #76 | Each historical service → health/read-model consumers | Backend package `1.0.0`; Hub package `1.1.0`; API contract separately `1.2.0` | Historical namespace distinction only | This row records the old Master_Brain/infra pairing; it does not identify the current canonical Backend package version. |
| Task Admission | Chat-gpt `orchestrator-ledger.js`, `platform-admission-scheduler/worker.js`, `orchestrator-admission.js` at PR #706 head `d2475e6d2bc2573cf324f2d2c43f273bd490ea07` | Scheduler + Directory Signer + Platform Admission Signer → Ledger | Signed grant claims bind principal, tenant, project, task, task digest, action, resource digest, idempotency digest, admission ID, proof digests, keyset version, expiry, optional Registry linkage digest | Source-level conditional compatibility | Ledger verifies grant and proof digests. Task, immutable Admission Receipt, claim candidate, and Outbox are persisted in one local transaction. Full deployed end-to-end execution not proven. |
| Registry claim ordering | Chat-gpt `platform-admission-scheduler/worker.js` and `orchestrator-ledger.js` at PR #706 head | Scheduler → Ledger claim intent → TenantDirectory claim/reservation → Platform Admission → Ledger Task Admission | Claim request ID, tenant/project/task, operation/outbox/attempt, request digest, claim generation, claim JTI, lease expiry, Registry linkage digest | Static order verified; full runtime chain conditional | Scheduler calls `prepareRegistryClaimForAdmission` before `createTask`. Claim intent is persisted before Directory RPC and marked CLAIMED only after Directory evidence checks. Negative/recovery coverage must be assessed separately. |
| Registry historical reservation proof | TenantDirectory `identity/tenant-directory.js`, assertion verifier, adapter at PR #706 head | Directory → intended TenantRegistry consumer | Admission/tenant/project/task/operation/outbox/attempt; operation/acceptance/linkage digests; claim generation/JTI/lease; reservation assertion JTI/key ID/time | Incomplete integration | Directory method verifies stored append-only reservation and historical assertion. Adapter exposes tenant-scoped read. TenantRegistry currently does not call this method. |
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

At the historical PR #76 snapshot, the apparent 1.0.0/1.2.0 mismatch was a namespace distinction: service package version versus API contract version. This is not a statement about the current canonical Backend package. Do not silently rewrite package versions to 1.2.0.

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


## 2026-12-20 addendum — current exact-head integration and Registry proof status

### Canonical Hub ↔ Backend candidate chain

- Canonical service authority: `Activi-AI/The-Brain`; active personal-fork candidate is `mohammadrezayaghoobi123-dev/The-Brain` PR #11 at exact HEAD `86c3a9972fad1c44e30964ebff1ecfebbba34c9c` (Draft/open).
- Hub candidate: `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` PR #87 at exact HEAD `76797872408b3834e2e3c322a3089803d56376dd` (Draft/open).
- Hub-to-pinned-Backend integration run `50545906971`: **SUCCESS**. The workflow checked out and asserted the exact Backend SHA above, then ran the real Hub client against that Backend. The integration test covered concurrent replay, conflict, post-commit response loss, process restart durability, reads, authentication, and delete.
- Hub CI run `50545906962`: **SUCCESS**. Backend PR #11 CI runs `50545313720` and `50545313745`: **SUCCESS**.
- This is candidate-level exact-pair evidence only; no merge, deployment, production credential, or live runtime proof is implied.

### Chat-gpt Registry historical-proof candidate

- Chat-gpt PR #760 exact HEAD `0982f518aa3ecf807f4a47d12e19479462da2825`: Draft/open.
- Connector CI run `50624839343`: **SUCCESS** — 49 test files / 510 tests, Admission Signer 10/10, Scheduler 10/10, npm audit 0 vulnerabilities.
- Full History Secret Scan run `50624839364`: **SUCCESS** — 10,565 commits scanned; no leaks; 260/260 merge-resolution diffs covered; 259 eligible, 0 unsupported, 0 unscanned.
- SonarCloud: **Quality Gate PASS** — 0 new issues, 0 security hotspots, 1.1% duplicated lines, Reliability A / 0 new bugs. New-code coverage remains 0.0%, so coverage instrumentation/report ingestion is not demonstrated.
- Scope: historical Registry admission provenance is now consumed at the permit-admission boundary. This does not implement terminal ACK or independently attest terminal Task completion.
- Historical key lifecycle limitation: the Directory reservation row stores key ID, assertion, and reservedAt, but no reservation-time public-key/status snapshot. The historical reader verifies against currently configured retained keys/statuses; the retained `verify_only` path is tested, explicit current revocation fails closed, and removing old key material makes historical proof unavailable. Do not claim a persisted key snapshot.

### Terminalization trust boundary remains blocked

- Chat-gpt PR #763 is design-only and Draft. PR #762 is explicitly superseded and must not be used as implementation acceptance criteria.
- G0 independent Terminal Attestor and G1 independently verifiable Artifact Verifier receipt remain **NOT ESTABLISHED**.
- Ledger-owned terminal signing, positive Directory terminal ACK, and TenantRegistry terminal resolution remain fail-closed. Do not infer terminalization readiness from the PR #760 historical-proof CI results.
- No Main/Production mutation, merge, deploy, migration, or secret change was performed.


## 2026-12-20 addendum — Security Engine replay and attestation readiness

- Security Engine `main` remains bootstrap-only at `1a4efaf72683c1b3309030e663d79cf22d50a1e8`; its README states scanner code, workflow dispatch, Sigstore signing, and target-object intake are not implemented.
- Security Engine PR #34 (`88e41dccbbc95dcc6794843480a9c6ac4c218b80`) defines AT-05B independent B-side authentication/replay/attestation, but its own specification labels it **design proposal only; not implemented and not authorized for dispatch**. No exact-head PR workflow run was returned.
- Security Engine PR #38 (`fac3bf72401e91982f4b11b40f72f498830dfcfd`) adds a fail-closed external Replay Registry consumer. Exact-head Python workflows `50543407954` and `50543407902` passed (99 tests each). This is consumer code only: `docs/replay-registry-contract.md` keeps `anti_replay_status=NOT_IMPLEMENTED`; the Cloudflare Worker is unmerged/undeployed, `REPLAY_REGISTRY_URL` and `REPLAY_REGISTRY_AUTH_TOKEN` are not provisioned, the response is not a signed receipt, no independently authenticated receipt-recovery endpoint exists, and anti-rollback/backup/recovery remain unverified.
- Security Engine PR #29 (`30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`) contains an MBREG1 Witness verifier candidate, but its runtime composition requires an injected external CAS anchor and explicitly does not provision or prove an independently operated production anchor. It is not a Terminal Attestor or Artifact Verifier receipt authority.

**Disposition:** these candidates are useful protocol/consumer work but do not establish G0 independent terminal attestation or G1 independent artifact verification. Registry terminalization remains fail-closed until separate issuer/key custody, independent operation, signed result receipt, durable anti-rollback, and tested recovery are evidenced.
