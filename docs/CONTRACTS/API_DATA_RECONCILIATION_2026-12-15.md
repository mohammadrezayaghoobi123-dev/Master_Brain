# Backend API/Data Contract Reconciliation

**Audit date:** 2026-12-15  
**Result:** Source-level BrainEntry API/domain alignment is provisionally supported. Main documentation canonicalization remains open. Deployed conformance and full platform integration remain UNKNOWN / NOT ACCEPTED.

## 1. Immutable evidence

| Evidence role | Exact source | Path | Git blob |
|---|---|---|---|
| Backend runtime | `Master_Brain@489d086d38f46165084c7b6c5bf918be83f9fa0a` | `infra/src/index.js` | `98e2dbcd320a5280904988041971eac77b6a6a5e` |
| Backend schema bootstrap | same commit | `infra/init.sql` | `8aeb9cc9ff6828e42633b4afbfe73cbe3434be85` |
| Backend additive migration | same commit | `infra/migrations/002_brain_entries_contract.sql` | `dc71907fbc5ceb18b025489339eb225f25b37032` |
| Backend Main API template | same commit | `CONTRACTS/api_contract.md` | `4ba9d50b2426a434c3677f23cf750f607dcc8c89` |
| Backend Main Data template | same commit | `CONTRACTS/data_contract.md` | `b88f506fb16e809030c5bd32d9b3e5af3691a3f3` |
| Backend API candidate | `Master_Brain@991ad8cc841db43c6675c36d1221c274f34f86b6` | `CONTRACTS/api_contract.md` | `94a393d3cd525dca5624c73aa06ca7d36ffcd7d4` |
| Hub API consumer | `Master-Brain-MCP-Hub@85b61175b039247b52a3cf76baa1a7f05b8a7fd6` | `CONTRACTS/api_contract.md` | `fc3ef923f4287dc2abed6f056f96e236d4dda3bd` |
| Hub domain/local-dedup contract | same Hub commit | `CONTRACTS/data_contract.md` | `aae9b4b9aec6be9589326a09f463fef20efbc926` |
| Hub domain types | same Hub commit | `src/types/index.ts` | `874db20161067bb2442df040bd9a4c034ead6d72` |

These immutable source snapshots do not prove deployed revision identity, production availability, or live endpoint conformance.

## 2. Version and authority findings

| Artifact | Version | Finding | Classification |
|---|---:|---|---|
| Backend Main API document | 1.0.0 | Generic template with placeholder business endpoint and broad response alternatives; not a precise BrainEntry API contract. | STALE / NON-AUTHORITATIVE for BrainEntry |
| Backend Main Data document | 1.0.0 | Generic template containing `[YOUR_TABLE]` and an unspecified database choice. | STALE / NON-AUTHORITATIVE for BrainEntry schema |
| Backend API candidate | 1.2.0 | Detailed source-aligned Brain API contract; explicitly separates source implementation from deployment proof. | BEST CURRENT API CONTRACT CANDIDATE |
| Hub API contract | 1.2.0 | Documents Hub↔Backend API semantics, response validation, semantic 501 and stats nullability. | CONSUMER CONTRACT CANDIDATE |
| Hub Data contract | 1.2.1 | Defines BrainEntry domain shape and Hub-local SQLite dedup state machine; explicitly excludes external Backend DB schema. | DOMAIN + LOCAL DEDUP CONTRACT |

**Traceability correction (Draft candidate):** Backend PR #21 now pins the consumer baseline to Hub PR #76 candidate commit `85b61175b039247b52a3cf76baa1a7f05b8a7fd6`. This was committed as `991ad8cc841db43c6675c36d1221c274f34f86b6` on 2026-12-15. PR #21 and PR #76 both remain Draft/open/unmerged; this fixes the candidate's source reference but does not activate the contract or establish deployed conformance.

## 3. API/domain conformance matrix

| Element | Backend runtime/schema | Hub consumer | Result |
|---|---|---|---|
| Type enum | Nine values: decision, fix, learning, pattern, preference, config, error, context, conversation. | Same nine values in `MEMORY_TYPES`. | ALIGNED |
| Content | String, 0–10,000 chars; empty string is accepted by current runtime; DB non-null TEXT with max 10,000. | String ≤10,000. | ALIGNED; zero-length behavior must remain tested. |
| Summary | Optional, max 200; omitted if absent. | Optional, max 200. | ALIGNED |
| Tags | Runtime 1–10 non-empty strings; DB enforces cardinality only. | 1–10 non-empty strings. | ALIGNED at API boundary; DB alone is weaker. |
| Source tool | Six-value allowlist: claude-code, codex, cursor, api, manual, auto-memory. | Same six-value union. | ALIGNED |
| Other source fields | Optional string session_id, project, file, user_id; unknown keys rejected. | Same optional fields. | ALIGNED |
| Metadata | Optional object; DB defaults to `{}`; response normalizes to object. | Optional object. | COMPATIBLE |
| Server fields | Backend generates UUID id and ISO timestamp. | Hub validates UUID and ISO timestamp. | ALIGNED |
| Stats lastUpdated | ISO timestamp or null when store empty. | `string | null`. | ALIGNED |
| Search modes | keyword/hybrid implemented; semantic returns 501 `SEMANTIC_SEARCH_UNAVAILABLE`. | semantic declared in union; 501 preserved without fallback. | ALIGNED; semantic unavailable by design |
| POST success | 201 new write; 200 same-key replay. | Hub accepts only 200/201 and validates complete BrainEntry. | ALIGNED |
| Idempotency | Optional receiver header; 1–255 printable ASCII; same key/body replay; different body 409; receipt and entry share transaction. | Hub derives deterministic SHA-256 key; local UNKNOWN quarantine is separate. | ALIGNED WITH BOUNDARY; no exactly-once claim |
| DELETE | Deletes BrainEntry row; API candidate says idempotency receipts are not documented as deleted. | Hub expects 200 and empty body or `{ok:true}`. | PARTIAL; receipt lifecycle decision/test required |

## 4. Database and legacy-domain boundary

Backend `infra/init.sql` contains both legacy `memory` / `memory_idempotency` and separate `brain_entries` / `brain_entry_idempotency` tables. Migration `002_brain_entries_contract.sql` creates the BrainEntry tables/indexes with `IF NOT EXISTS`.

- Legacy `/memory/append` uses legacy `memory` and `memory_idempotency`.
- BrainEntry `POST /api/brain/entries` uses `brain_entries` and `brain_entry_idempotency`.
- Hub SQLite `content_hashes` is a local Auto-Memory dedup/quarantine store, not the Backend BrainEntry database or an external trust anchor.
- Hub UNKNOWN means the remote write outcome is unproven; it is not proof of commit or failure.
- Receiver idempotency receipts are documented as indefinitely retained. The observed API contract does not define receipt deletion when a BrainEntry is deleted.

## 5. Material gaps and required corrections

1. **Main documentation drift — OPEN.** Backend Main API/Data documents remain generic v1.0 templates. Canonicalization requires a separate reviewed change with contract tests; this audit does not edit Main.
2. **Consumer baseline metadata — OPEN.** Update Backend v1.2.0 candidate's Hub consumer pin to the exact reviewed Hub snapshot only after re-running same-commit consumer comparison.
3. **Delete/receipt lifecycle — DECISION + TEST REQUIRED.** Decide whether indefinite receipt retention after entry deletion is intentional permanent replay protection or requires a tombstone/retention policy. No silent receipt deletion.
4. **Runtime vs SQL validation — TEST REQUIRED.** SQL checks do not enforce every API rule, including each tag being non-empty and rejection of unknown JSON keys. API-level contract tests remain required.
5. **Bootstrap/migration equivalence — TEST REQUIRED.** Prove fresh bootstrap and migration-after-bootstrap converge to equivalent BrainEntry tables/indexes.
6. **Deployment conformance — UNKNOWN.** No deployment identity, URL, environment config, secret equivalence, or live endpoint test is established by these snapshots.
7. **Platform propagation — NOT COVERED.** This contract does not define Task, Artifact, Ledger, Scheduler, Executor, TenantDirectory, Registry terminal receipts, or Dashboard status propagation.

## 6. Required falsifiable acceptance tests

- Exact pinned Backend runtime + disposable PostgreSQL: enum boundaries, empty content, summary, tags, source allowlist, unknown keys, metadata normalization.
- Idempotency: same key/body replay; different body 409; invalid key 400; concurrent same-key writes; transaction rollback after injected failure; receipt retention after DELETE.
- Search: keyword/hybrid behavior, PostgreSQL wildcard semantics for `%` and `_`, exact tag filter, semantic 501 with no fallback.
- Stats: empty DB yields `lastUpdated=null`; non-empty DB yields valid ISO timestamp.
- Hub client: full BrainEntry response validation, strict POST 200/201 acceptance, malformed/ambiguous response quarantine, no blind retry.
- Schema: bootstrap and migration converge on empty DB and on DB where bootstrap already ran.
- Record exact source refs and CI run IDs. Deployment conformance stays UNKNOWN until deployment identity is independently verified.

## 7. Decision

Use Backend API v1.2.0 and Hub API v1.2.0 as the current **candidate pair** for the BrainEntry HTTP boundary; use Hub Data v1.2.1 for Hub domain and local dedup semantics. Do not treat Backend Main v1.0 templates as authoritative BrainEntry specifications. Do not claim production conformance, cross-service Task/Artifact integration, or exactly-once delivery.

**Classification:** SOURCE-LEVEL API/DOMAIN ALIGNMENT = PROVISIONALLY SUPPORTED; MAIN DOCUMENTATION CANONICALIZATION = OPEN; DEPLOYED CONFORMANCE = UNKNOWN; FULL PLATFORM INTEGRATION = NOT ACCEPTED.


## 8. Exact source-pin refresh — 2026-12-15

This section supersedes the earlier Backend API candidate commit/blob references in this file.

| Evidence role | Authoritative candidate | Exact evidence |
|---|---|---|
| Backend API contract candidate | Master_Brain PR #21 | Commit `991ad8cc841db43c6675c36d1221c274f34f86b6`; `CONTRACTS/api_contract.md` blob `94a393d3cd525dca5624c73aa06ca7d36ffcd7d4`; PR remains Draft/open/unmerged. |
| Hub API consumer candidate | Master-Brain-MCP-Hub PR #76 | Commit `85b61175b039247b52a3cf76baa1a7f05b8a7fd6`; PR remains Draft/open/unmerged. |
| Backend runtime/schema baseline | Master_Brain Main | Commit `489d086d38f46165084c7b6c5bf918be83f9fa0a`; this is the implementation baseline, not evidence of deployed revision identity. |

The Backend PR #21 candidate's declared consumer baseline and the cross-repository Gate manifest now name the same Hub PR #76 candidate. This is a source-reference correction only. The private-source checkout in Master_Brain PR #52 has not run because `CROSS_REPO_READ_TOKEN` is unavailable; therefore the cross-repository blob and protocol comparison remains **BLOCKED / NOT VERIFIED**. No deployment, merge, or Main mutation is implied.
