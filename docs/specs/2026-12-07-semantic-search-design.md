# Semantic Search Design — Path B

**Date:** 2026-12-07  
**Status:** Proposed design; implementation is gated on review of this document.  
**Scope:** Canonical BrainEntry semantic retrieval in the Master Brain Backend and MCP Hub.  
**Decision authority:** User-approved Path B and shared Tenant identity authority.  
**Safety boundary:** No main merge, Production migration, deployment, credential rotation, or live-data backfill is included.

## 1. Problem Statement

The MCP Hub previously advertised `semantic` search while the Backend returned HTTP 501 `SEMANTIC_SEARCH_UNAVAILABLE`. Hub PR #58 correctly removed semantic from its supported runtime schema until the Backend can execute it. Keyword and hybrid behavior must remain available and unchanged.

The Backend has two distinct data domains:

- Legacy Memory: `memory`, accessed through `/memory/*`.
- Canonical Brain: `brain_entries`, accessed through `/api/brain/*`.

Semantic Search in this project applies only to canonical `brain_entries`. It must not merge, rewrite, or silently migrate Legacy Memory.

## 2. Evidence Baseline

The design is based on these immutable source snapshots:

| Evidence | Exact reference | Observation |
|---|---|---|
| Backend PR #2 | `fa99a5e662d8c6d903296af4ee670beb4131df6a` | Open/Draft candidate; current PR #2 head at inspection |
| Backend PR #19 | `5befeb7d08cc9c268e8025b8ff49d2c649268453` | Open/Draft security-audit branch, stacked on PR #2 |
| Backend auth source | blob `3ca59b1b1463ec99c383810a7016deeefae43e69` | One static `API_TOKEN`; no authenticated user or Tenant principal |
| Backend runtime source | blob `2af03c436e04f9a522abd81d06e7ad79eeb976b5` | Semantic mode returns 501; current BrainEntry search has no Tenant predicate |
| Backend schema | blob `8aeb9cc9ff6828e42633b4afbfe73cbe3434be85` | `brain_entries` has no Tenant key; Legacy Memory is separate |
| Backend Compose | blob `6067a06f0568f38d111a4d149672573f85cf8914` | PostgreSQL 16 Alpine; pgvector is not installed by this image |
| Backend package manifest | blob `0411ae0150bc98ec8fa4da1e41cbe75afc9fd75f` | No embedding runtime or vector client dependency |
| Hub PR #58 | `76cce4d93e160a5c052b4a3106bc4616d10eb2e3` | Hub exposes only keyword/hybrid; test explicitly rejects semantic while Backend returns 501 |

The Backend PR #2 and PR #19 are unmerged Draft candidates. Their passing runtime checks do not establish Production readiness or Tenant isolation.

## 3. Goals

1. Implement genuine vector-based semantic retrieval for canonical BrainEntries.
2. Enforce Tenant isolation from a shared, cryptographically verified identity contract.
3. Preserve existing keyword and hybrid semantics and their response compatibility.
4. Make embedding generation deterministic, versioned, bounded, and repeatable.
5. Keep the system usable without paid embedding APIs or mandatory external SaaS.
6. Make failures explicit: no silent fallback from semantic to hybrid or keyword.
7. Provide exact-head tests, measurable retrieval quality, resource limits, and rollback.

## 4. Non-Goals

- Semantic search over the legacy `memory` table.
- Automatic assignment of existing unscoped BrainEntries to a Tenant.
- Building a new identity provider before determining whether a shared authority already exists.
- Changing unrelated authentication, authorization, Ledger, Dashboard, OpenClaw, or Production behavior.
- Claiming exactly-once embedding computation; the target is idempotent persisted results.
- Exposing semantic mode in the Hub before end-to-end acceptance passes.

## 5. Recommended Architecture

### 5.1 Shared Tenant identity

Use the user-approved shared identity authority through a provider-neutral signed-identity contract. The Backend must construct a trusted principal only after verifying the assertion's signature and required claims.

The logical principal contains:

- `issuer`: exact trusted issuer identifier.
- `subject`: stable authenticated subject.
- `tenant_id`: stable Tenant identifier issued by the shared authority.
- `audience`: Backend audience.
- `issued_at`, `not_before` when present, and `expires_at`.
- `key_id`: signing-key identifier used for rotation and verification.

The verification adapter must enforce an explicit algorithm allowlist, signature verification using trusted issuer keys, exact issuer and audience checks, expiry checks, and fail-closed behavior for missing or malformed Tenant claims. Key discovery must be restricted to configured trusted metadata/JWKS endpoints; arbitrary token-supplied key URLs are never followed.

No request header such as `X-Tenant-ID`, no body field, and no `source.user_id` value may establish Tenant identity. Hub must forward the original signed user assertion without minting, editing, or deriving claims. The Backend remains the final authority for verification and authorization.

The existing `API_TOKEN` remains a service credential for compatibility with existing routes. It is not a Tenant identity. Semantic search and Tenant-scoped canonical Brain operations must not infer a Tenant from that shared secret alone.

**Integration seam:** The exact shared issuer, token transport from MCP host to Hub, claim names, key-discovery URL, and audience must be bound to the existing Master Brain identity authority after its source is located. No issuer or endpoint is invented in this design. Until that binding is verified, Tenant-scoped semantic execution remains disabled.

### 5.2 Tenant data boundary

Add an explicit Tenant key to canonical BrainEntry ownership. New canonical writes must obtain Tenant identity from the verified principal, never from client metadata. Reads, recent lists, statistics, deletes, keyword search, hybrid search, and semantic search must all be Tenant-scoped before multi-Tenant access is enabled.

Existing rows without verified ownership remain unassigned and are excluded from Tenant-scoped results. No backfill may use `source.user_id` as proof of ownership. A separately authorized, evidence-backed ownership reconciliation process is required before assigning historical rows.

Legacy `memory` and `/memory/*` remain unchanged in this feature.

### 5.3 Embedding subsystem

Introduce a provider-neutral embedding interface with explicit model identity and dimensions. It accepts normalized text and returns a finite vector with the configured dimension. The adapter must expose model/version metadata and deterministic preprocessing rules.

Provider selection should prefer a locally hosted, multilingual, CPU-capable open model to avoid paid APIs and external account dependencies. The exact model, artifact checksum, license, runtime compatibility, memory footprint, and Persian/English/German retrieval quality must be benchmarked before pinning it. No model is assumed installed in the Backend environment.

Embedding generation must have bounded input length, batch size, concurrency, timeout, memory use, and queue depth. Cache keys must include the model version and a content hash. Logs must not contain source content, raw embeddings, tokens, or personal data.

### 5.4 Vector persistence and retrieval

Use PostgreSQL with a pgvector-capable PostgreSQL 16 image/runtime. The current `postgres:16-alpine` image does not prove pgvector availability; extension availability must be tested in the exact CI and deployment image before migration approval.

Use an additive embedding table linked to canonical BrainEntries. Persist the Tenant key, model identifier, content hash, vector, and timestamps with database constraints preventing cross-Tenant or cross-entry association. Keep embedding rows separate from source content and idempotency receipts.

The initial retrieval implementation should use exact distance ordering with Tenant filtering and bounded candidate limits. Introduce approximate indexes only after a reproducible dataset benchmark demonstrates the need and proves recall under Tenant filters. Do not select HNSW/IVFFlat parameters by guesswork.

### 5.5 Search behavior

- `keyword`: preserve current behavior.
- `hybrid`: preserve current behavior until a separately measured hybrid-ranking change is approved.
- `semantic`: embed the query with the same pinned model family, retrieve only entries for the verified Tenant and active model version, rank by the selected distance metric, and return the established BrainEntry response shape.
- Missing identity, missing Tenant, unavailable model, unavailable vector extension, or unavailable embeddings must produce a stable explicit error. They must never trigger hidden keyword/hybrid fallback.
- Hub must advertise `semantic` only after the Backend exact-head integration suite proves the complete path.

## 6. Atomic Delivery Stages

### B0 — Identity and repository contract discovery

- Locate the existing shared identity authority and authoritative contract across the repositories available to the project.
- Record issuer, subject, Tenant claim, audience, signing algorithm, key rotation, token transport, and ownership rules.
- If the authority is not present in the accessible repositories, record the missing repository/access boundary as UNKNOWN; do not create a replacement issuer by assumption.
- Deliverable: verified identity integration contract or a precisely bounded blocker.

### B1 — Embedding contract and provider benchmark

- Define versioned input/output interfaces, normalization, model metadata, dimensions, and failure semantics.
- Benchmark candidate multilingual open models on Persian, English, and German examples.
- Verify license, artifact checksum, offline startup, CPU latency, peak memory, and deterministic output tolerance.
- Deliverable: one pinned model/provider decision supported by benchmark evidence.

### B2 — Vector infrastructure

- Select and pin a PostgreSQL 16 + pgvector image by digest.
- Add an isolated CI service and extension smoke test.
- Design an additive migration and rollback procedure; do not apply it to live data.
- Deliverable: reproducible disposable-PostgreSQL test environment.

### B3 — Tenant authorization and ownership schema

- Implement verified-principal middleware and a Tenant-scoped repository seam.
- Add Tenant ownership to canonical BrainEntries and enforce Tenant predicates across canonical read/write operations.
- Keep unassigned historical rows excluded; add negative cross-Tenant tests.
- Deliverable: Tenant isolation proven in real PostgreSQL integration tests.

### B4 — Idempotent embedding pipeline

- Generate embeddings on canonical write or through a bounded retryable worker.
- Use unique constraints on entry/model version and content hash to make retries safe.
- Test concurrent writes, process restarts, stale model versions, malformed vectors, timeouts, and partial failures.
- Deliverable: persisted embeddings with no duplicate or cross-Tenant association.

### B5 — Semantic retrieval

- Add a dedicated semantic retrieval service and route behavior.
- Filter by verified Tenant before ranking; bound candidate count and query cost.
- Return explicit unavailable errors when dependencies are absent; no silent fallback.
- Deliverable: real PostgreSQL vector retrieval, not mocked vectors.

### B6 — Hub contract integration

- Restore semantic mode in Hub schema/client only after Backend acceptance.
- Forward the original signed identity assertion through the documented trusted transport.
- Add real Hub-to-Backend tests for accepted and rejected identity, Tenant separation, semantic ranking, and failure propagation.
- Deliverable: end-to-end semantic search contract.

### B7 — Quality, performance, and hostile verification

- Build a versioned multilingual golden set with relevant and adversarial near-miss examples.
- Measure Recall@k, MRR, and nDCG@10; record latency and peak memory.
- Test cross-Tenant leakage, spoofed Tenant headers, expired/wrong-audience tokens, key rotation, embedding poisoning, prompt-like content, oversized queries, model outage, and database outage.
- Deliverable: reproducible evidence and explicit pass/fail/unknown outcomes.

### B8 — Rollback and capability registry

- Add a feature gate that defaults semantic mode off until dependencies and identity are verified.
- Keep keyword/hybrid behavior available independently.
- Document safe rollback that disables semantic execution without deleting source entries or legacy data.
- Update the capability registry only when the exact acceptance evidence exists.
- Deliverable: truthful capability status and rollback evidence.

## 7. Acceptance Criteria

Semantic Search is accepted only when all conditions hold:

1. The shared identity authority and token transport are verified from authoritative source, not inferred.
2. Backend validates signature, issuer, audience, expiry, and Tenant claim; invalid or missing identity fails closed.
3. Every canonical query is constrained by verified Tenant identity in SQL, before ranking.
4. Real PostgreSQL integration tests prove Tenant A cannot retrieve, count, update, or delete Tenant B's records.
5. Embeddings use a pinned, licensed, multilingual model with artifact checksum and resource benchmarks.
6. Persisted vectors match the model dimension and version; retries are idempotent.
7. Semantic results are produced by actual vector distance retrieval.
8. No semantic failure silently falls back to keyword or hybrid.
9. Hub and Backend exact HEADs pass cross-repository integration tests.
10. Retrieval quality and resource limits meet thresholds set from the benchmark before release.
11. Legacy Memory and existing idempotency behavior remain unchanged.
12. Rollback disables semantic execution without deleting source data.

Passing unit tests alone, a mocked vector provider, or a successful keyword/hybrid test does not satisfy these criteria.

## 8. Threat Model and Hostile Review

| Threat | Required defense | Falsification test |
|---|---|---|
| Caller forges Tenant header/body | Tenant derived only from verified signed assertion | Send another Tenant's ID in every untrusted field; result must remain scoped to token Tenant |
| Shared service token mistaken for user identity | Separate service authentication from Tenant principal | Valid API_TOKEN without signed Tenant identity must not authorize semantic access |
| Cross-Tenant vector leakage | Tenant filter in SQL before ranking; relational ownership constraints | Seed near-identical cross-Tenant records and assert zero leakage |
| Stale or revoked signing key | Trusted JWKS rotation and bounded key cache | Rotate key; old key rejected after defined cache window |
| Wrong audience or issuer | Exact configured issuer/audience checks | Valid signature with wrong issuer/audience must fail |
| Model mismatch | Versioned model ID and dimensions | Query with unavailable/different model must fail explicitly |
| Embedding resource exhaustion | Input, batch, concurrency, timeout, and queue bounds | Oversized and concurrent requests remain within limits |
| Hidden fallback | Stable semantic-specific error contract | Disable model/vector dependency and assert no keyword/hybrid results |
| Historical ownership guess | Unassigned rows excluded | Caller-supplied `source.user_id` never assigns ownership |

## 9. Rollback

- Disable semantic execution through a feature gate.
- Keep keyword and hybrid routes available.
- Stop embedding workers and prevent new embedding writes.
- Retain source BrainEntries and idempotency receipts.
- Do not drop the pgvector extension or delete vector rows automatically during rollback.
- Any schema rollback that removes Tenant or embedding data requires a separately reviewed backup and restore plan; it is not part of routine application rollback.

## 10. Explicitly Unresolved Integration Decisions

These are evidence-dependent seams, not permission to guess:

1. Exact shared identity authority repository/service and authoritative claim contract.
2. How the MCP host supplies a user-bound signed assertion to the Hub without allowing the Hub to mint or modify it.
3. Pinned multilingual embedding model/provider after benchmark and license verification.
4. Exact pgvector image digest and compatible extension version.
5. Retrieval quality and latency thresholds derived from the golden-set baseline.
6. Historical BrainEntry ownership reconciliation authority and approval.

## 11. Change Boundary

This design authorizes no Production operation. All implementation work must occur on an isolated feature branch with exact-head tests. Existing Backend PR #2, Backend PR #19, Hub PR #58, main branches, and Production must not be merged, retargeted, or deployed as part of this design step.
