# MBREG1 Independent Witness Protocol — Design Specification

- Status: **User-approved on 2026-12-15; frozen for implementation**
- Date: 2026-12-15
- Scope: R4 Root Key Rotation / Witness read path
- Design baseline: controlled migration (Option A), with an independently operated Witness and cryptographically verifiable append-only history.
- Safety boundary: this document does not authorize merge, deployment, Root activation, or changes to Main/Production.

## 1. Problem statement

The current R4 reconstruction path can obtain Witness history through a provider and call a history-verification callback. A Boolean callback result is not, by itself, inspectable evidence that the provider authenticated the Witness identity, verified the checkpoint signature, proved log inclusion and consistency, enforced freshness, or prevented rollback across restart.

The system must distinguish:
1. a provider response being syntactically valid;
2. a checkpoint being cryptographically authenticated;
3. the checkpoint being consistent with a previously trusted log head;
4. the log head being fresh and monotonic relative to an independently persisted anti-rollback anchor; and
5. the Witness being operationally independent from Primary.

No R4 activation decision may rely on a bare Boolean, an ordinary `activationSchedule` object, or an unauthenticated provider response.

## 2. Goals

- Define one language-neutral Witness protocol consumed identically by Python and JavaScript.
- Require a signed, scoped checkpoint and a verifiable append-only log proof.
- Require explicit inclusion and consistency proofs, with domain-separated SHA-256 hashing and RFC 6962-style Merkle tree semantics.
- Bind checkpoint identity to protocol, registry, trust domain, Witness identity, log identity, tree size, tree root, sequence, revision, timestamp, and prior checkpoint reference.
- Enforce freshness, monotonic sequence/tree size, and anti-rollback using a durable anchor outside Primary's administrative and storage failure domain.
- Detect stale checkpoints, duplicate/replayed sequence values, rollback, conflicting heads/forks, malformed proofs, invalid signatures, and provider failures.
- Make restart and recovery behavior deterministic and fail-closed.
- Preserve the existing R4 controlled migration: v1 only before any active rotation schedule; v2 carries `root_key_id`; once a schedule is active, v1 is rejected; no fixed-key fallback.
- Keep the independent Witness implementation and its operational independence as an explicit proof obligation, not a claim inferred from passing unit tests.

## 3. Non-goals

- This phase does not deploy or provision a Witness service.
- It does not select a cloud vendor or assume a particular storage product.
- It does not introduce a second Witness quorum. A second independent Witness may be a later resilience phase.
- It does not change Main, Production, deployment workflows, or merge policy.
- It does not claim that a single Witness protects against compromise or collusion of that Witness operator and its signing key.
- It does not treat staging smoke tests as production evidence.

## 4. Trust and independence model

The Witness trust boundary must be separate from Primary in all of these dimensions:

1. **Administrative identity:** separate organization/account or equivalent independently administered tenant; Primary administrators cannot administer Witness identities.
2. **Credentials:** distinct authentication material; no shared service token, signing key, secret store, or recovery credential with Primary.
3. **Signing authority:** a dedicated Witness signing key whose public key is pinned through an independently reviewed trust configuration. It is not a Root Key and cannot sign registry snapshots or Root rotations.
4. **Storage and failure domain:** append-only Witness log and anti-rollback state are not stored in Primary's database, object store, account, or backup/PITR domain.
5. **Operations and audit:** Witness access, key rotation, restore, and administrative events are independently auditable. Primary's control plane cannot silently rewrite or truncate the Witness log.
6. **Network/authentication:** the client authenticates the expected Witness service identity and rejects endpoint substitution. Transport security is required but is not a substitute for signed checkpoints.

A deployment is not considered independent until evidence demonstrates these separations. If only the protocol verifier exists, independence status remains **UNKNOWN**.

## 5. Protocol objects

All JSON objects are canonicalized using RFC 8785 JSON Canonicalization Scheme (JCS), UTF-8 encoded, and signed/hashed with explicit domain separation. Unknown fields are rejected for versioned security-critical objects unless a later protocol version explicitly permits them.

### 5.1 Signed checkpoint

Required fields:

- `protocol`
- `protocolVersion`
- `registryId`
- `trustDomain`
- `witnessId`
- `logId`
- `treeSize` (positive safe integer)
- `treeRootHash` (lowercase 64-character SHA-256 hex)
- `sequence` (positive safe integer, strictly increasing)
- `revision` (non-negative safe integer)
- `issuedAt` (UTC RFC 3339 timestamp)
- `previousCheckpointDigest` (digest of the prior accepted checkpoint; genesis uses a protocol-defined null value)
- `payloadDigest` (digest of canonical Witness event batch or payload)
- `signingKeyId`
- `signature`

The signature covers every checkpoint field except `signature`, under a versioned domain string such as `MBREG1-WITNESS-CHECKPOINT-V1\\0`. The signing algorithm is Ed25519. The exact byte encoding and test vectors must be frozen before implementation.

### 5.2 Proof envelope

The provider returns a proof envelope containing:

- the signed checkpoint;
- an inclusion proof for the requested event or event-batch digest;
- a consistency proof from the previously accepted tree head to the returned tree head;
- the canonical event payload or a content-addressed retrieval reference;
- authenticated Witness service identity metadata, minted only by the pinned HTTPS transport adapter after CA-chain and hostname verification;
- an opaque provider request/response correlation identifier for audit.

The verifier must validate proofs locally. A provider's `verified: true`, `valid: true`, or equivalent Boolean is never accepted as proof.

**Transport identity boundary:** v1 authenticates the exact HTTPS endpoint using the platform's standard TLS CA-chain and hostname validation, with redirects disabled. This is not an SPKI/certificate fingerprint pin. The independent cryptographic Witness identity is established by the separately pinned Ed25519 signing key in the trust policy. If deployment policy requires SPKI pinning in addition to standard TLS PKI, that is an explicit deployment blocker until the selected runtime can expose and verify the peer certificate; it must not be represented as already implemented.



### 5.3 Complete event-history payload

For protocol version 1, `eventPayload` is an object with the exact shape `{ "events": [...] }`. It contains the complete ordered event history from sequence 1 through the signed checkpoint's `sequence`; provider-selected excerpts and truncated history are forbidden.

- The array length must equal checkpoint `sequence`, with a hard maximum of 4,096 events and a 128 KiB canonical payload limit. Exceeding either limit yields a typed bounded/unavailable result; the verifier must not truncate or infer absence.
- Each event has exactly `sequence`, `revision`, `eventType`, and `payload`. Sequence values are contiguous from 1; revisions are non-decreasing and never exceed the checkpoint revision. The final event revision equals the checkpoint revision.
- A `ROOT_KEY_ROTATED` event's `payload` has exactly the R3 root-rotation event fields: `protocol`, `registryId`, `trustDomain`, `revision`, `payloadDigest`, `requestId`, `predecessorCheckpointDigest`, `predecessorWitnessSequence`, `rootKeyId`, `nextRootKeyId`, `activationRevision`, `rotationProofDigest`, `adminAuthorizationDigest`, and `policyId`.
- For a root-rotation event, scope must match the signed checkpoint; `predecessorWitnessSequence` must equal event sequence minus one; activation revision must exceed event revision; digest fields must be lowercase SHA-256 hex; old and next key IDs must differ.
- The latest rotation is the last `ROOT_KEY_ROTATED` entry in this complete history. Proving there is no later rotation depends on authenticating the entire event-history payload, not a Boolean provider assertion or a provider-supplied latest-event pointer.
- The complete canonical payload is digest-bound by the signed checkpoint and covered by the inclusion proof. This v1 full-history strategy is intentionally bounded; a later protocol version may replace it with authenticated range proofs without weakening completeness.



### 5.4 Checkpoint snapshot and Merkle leaf semantics

- `eventPayload` is the complete history snapshot for the checkpoint. Its leaf hash is `SHA-256(0x00 || canonical(eventPayload))`; internal nodes use `SHA-256(0x01 || left || right)`.
- `treeSize` counts appended checkpoint snapshots; `sequence` counts Witness events. They are related by monotonic progress but are not required to be equal because one snapshot can cover multiple events.
- The inclusion proof must authenticate the latest checkpoint snapshot leaf: `leafIndex == treeSize - 1`. A proof for an older leaf is insufficient to establish the current head.
- `consistencyProof.fromTreeSize` must equal the external anchor's tree size and prove that the new tree extends the anchored tree root.
- In v1, `previousCheckpointDigest` means the digest of the last externally accepted/anchored checkpoint, not an untrusted provider-selected pointer. It must equal the digest held by the external anchor. The complete event history and Merkle consistency proof permit a bounded catch-up from that anchor without trusting a Boolean or a latest-event pointer.
- A new checkpoint must strictly advance both tree size and event sequence; revision cannot decrease. Exact replay of the same anchored checkpoint is read-only and idempotent.

### 5.5 Durable anti-rollback anchor

The anchor records at least:

- protocol / registry / trust-domain / Witness / log identity tuple;
- last accepted tree size and root hash;
- last accepted sequence and checkpoint digest;
- last accepted revision and issuedAt;
- anchor generation/version and compare-and-swap token.

The anchor is hosted and administered outside Primary's storage and administrative failure domain. Updates are atomic compare-and-swap operations. A verifier must not advance the anchor until all checkpoint, signature, inclusion, consistency, scope, freshness, and transition checks pass.

## 6. Verification algorithm

For every Witness read:

1. Validate exact object schemas, canonical encoding constraints, integer bounds, digest formats, and trusted scope.
2. Authenticate the exact pinned HTTPS endpoint URL using the platform TLS trust store and hostname validation; reject redirects, endpoint changes, non-JSON responses, duplicate JSON members, non-canonical JSON, and oversized bodies. Mint the in-process Witness identity capability only after transport validation, then bind it to the expected `witnessId`, `logId`, registry, and trust domain.
3. Resolve `signingKeyId` only from a separately pinned Witness trust configuration; enforce key validity, revocation, and algorithm policy.
4. Verify the Ed25519 checkpoint signature over canonical, domain-separated bytes.
5. Compare the returned head with the durable anchor:
   - tree size and sequence must not decrease;
   - equal sequence/tree size is accepted only for the exact same checkpoint digest and root;
   - a changed root at the same size/sequence is a fork and is rejected;
   - a larger head must prove consistency from the anchored head.
6. Verify inclusion of the complete ordered event-history payload; reject excerpts, gaps, or truncation before schedule reconstruction.
7. Verify consistency proof using the specified Merkle algorithm; reject malformed, incomplete, or non-canonical proofs.
8. Enforce freshness using a trusted clock policy, maximum checkpoint age, and bounded future skew. Clock uncertainty must fail closed or produce **UNKNOWN**, never implicit acceptance.
9. Validate event ordering, sequence continuity, predecessor digest, registry scope, revision monotonicity, and allowed state transitions.
10. Atomically advance the external anti-rollback anchor with compare-and-swap. On CAS conflict, reread and re-verify from the newer anchor; never overwrite.
11. Only after all checks, mint an in-process `VerifiedWitnessHead` capability bound to the exact verified checkpoint digest and scope.
12. Reconstruct the activation schedule only from the verified event chain and capability. Ordinary caller-created objects cannot mint this capability.

A failure at any step is fail-closed. The caller receives a typed failure category; it must not fall back to a fixed Root Key, an unverified cache, or a v1 snapshot after a schedule is active.

## 7. State transitions and replay/fork handling

- **First contact / genesis:** accept only a pinned genesis checkpoint or an independently provisioned initial anchor. Never trust an arbitrary provider-supplied starting head.
- **Normal advance:** require strictly increasing sequence/tree size and a valid consistency proof from the anchored head.
- **Exact replay:** the exact same checkpoint digest may be treated as idempotent read-only evidence; it must not advance state.
- **Conflicting same-size head:** reject as a fork and raise a security incident.
- **Rollback:** reject any lower tree size, sequence, revision, or predecessor state.
- **Gap:** if event sequence continuity cannot be proven, reject reconstruction.
- **Provider unavailable / timeout:** return unavailable/unknown; do not accept stale data unless a separately specified read-only policy explicitly permits it. No R4 activation while freshness is unknown.
- **Restore/PITR:** restore of Primary does not restore or reset the external anchor. If the external anchor is unavailable or behind the restored Primary state, activation is blocked pending verified catch-up.

## 8. Cross-language contract

Python and JavaScript implementations must share:
- exact schema, complete event-history contract, and unknown-field policy;
- JCS canonicalization behavior;
- domain-separation strings;
- Ed25519 signature byte vectors;
- Merkle leaf/node hashing and tree-shape rules;
- inclusion/consistency proof vectors;
- timestamp and integer-bound behavior;
- typed failure codes and fail-closed semantics.

A checked-in language-neutral vector corpus is the source of truth. Each language must consume the same vectors; duplicating hand-authored expected outputs is prohibited. Tests must include valid and adversarial vectors.

## 9. Required adversarial tests

At minimum:

1. invalid checkpoint signature => rejected before any activation-schedule read;
2. wrong Witness ID, log ID, registry, or trust domain;
3. unpinned, expired, revoked, or wrong-algorithm Witness signing key;
4. tampered checkpoint field or non-canonical JSON;
5. invalid inclusion proof and invalid consistency proof;
6. stale checkpoint and excessive future timestamp;
7. sequence/tree-size/revision rollback;
8. duplicate sequence with different digest;
9. same-size conflicting root / split-view fork;
10. skipped event sequence or broken predecessor digest;
11. anchor CAS race between concurrent readers;
12. anchor service timeout, corruption, and unavailable state;
13. restart with valid persisted anchor;
14. restart after Primary rollback while external anchor remains ahead;
15. restore/PITR where Primary state is older than Witness;
16. provider endpoint substitution and identity mismatch;
17. Witness signing-key rotation with old/new key overlap and revocation;
18. Python/JavaScript parity for every valid and invalid vector;
19. no v1 acceptance after active schedule;
20. no fixed-key fallback under any failure.

Tests must assert exact typed failure codes and provider/anchor call counts where relevant; broad exception assertions are insufficient.

## 10. R4 integration order

1. Freeze this protocol design and language-neutral vectors.
2. Implement pure schema/canonicalization/signature/Merkle verification modules in Python and JavaScript, with failure-first tests.
3. Implement the external anchor interface and deterministic CAS/recovery tests.
4. Implement the authenticated Witness provider adapters separately from the pure verifier.
5. Replace Boolean-only history verification with a typed verified-proof result; keep any Boolean adapter test-only and explicitly non-production.
6. Bind R4 schedule reconstruction to the verified capability and verified event chain.
7. Re-run R4 snapshot-v2 and root-selection suites, including signature-before-Witness-read.
8. Run exact-head CI, dependency/security scans, cross-language vectors, and independent code review.
9. Separately collect deployment evidence proving account, credential, key, storage, and operational independence.
10. Only then reassess whether R4 can be marked provisionally supported. No automatic merge/deploy/activation follows.

## 11. Acceptance gates

The protocol is **not implementation-complete** until all are true:

- [ ] User-reviewed and frozen protocol contract.
- [ ] Exact schemas and canonical byte vectors are checked in.
- [ ] Python and JavaScript verify identical vectors.
- [ ] Checkpoint signature and Witness identity are locally verified.
- [ ] Inclusion and consistency proofs are locally verified.
- [ ] External anchor uses atomic CAS and survives restart.
- [ ] Rollback, replay, fork, stale-head, and restore/PITR adversarial tests pass.
- [ ] No Boolean-only production trust path remains.
- [ ] R4 v1/v2 migration invariants remain intact.
- [ ] Exact-head CI and security scans pass with skipped tests explicitly accounted for.
- [ ] Independent operational deployment evidence is reviewed.

Until all gates are met, overall Witness independence and R4 activation readiness remain **UNKNOWN** or **DISPUTED**, as supported by the evidence; they must not be marked PASS.

## 12. Residual risks

A single independent Witness still creates a single trust and availability dependency. Compromise or collusion of its operator and signing authority can undermine its attestations. The protocol provides tamper-evident history and rollback/fork detection relative to trusted anchors; it does not prove that the Witness's recorded events were truthful at source. A later multi-Witness/quorum design may reduce this residual risk but is outside this phase.

## 13. Explicit safety invariants

- No Main or Production changes.
- No merge or deployment.
- No Root activation.
- No OpenClaw or OpenCode dependency.
- No Boolean-only trust.
- No fixed-key fallback.
- No v1 snapshot after an active schedule.
- No claim of independent Witness operation without external evidence.


## 14. Implementation evidence checkpoint — 2026-12-15

This section records the state observed on 2026-12-15. It does not amend the protocol or relax any acceptance gate.

### 14.1 Exact implementation heads and CI

- Python repository `mohammadrezayaghoobi123-dev/master-brain-security-engine`, PR #29, head `06cd8e2c84323e74a8d07e60595998eb2ee111e2`: Security Engine CI run `49424807902` completed successfully. The recorded matrix result is 302 tests per Python 3.11 and 3.13 environment, with 5 skipped per environment.
- JavaScript repository `mohammadrezayaghoobi123-dev/Chat-gpt`, PR #701, head `7d19b58ab2b1a1ab2ae60af560a2bd080a62a9a7`: Cloud Engineering Connector CI run `49424812265` completed successfully; 420 tests, 415 passed, 0 failed, 5 skipped. Post-deploy staging smoke was skipped and is not operational evidence.
- The same JavaScript head's Full History Secret Scan run `49424812344` completed successfully. Its log records 9,509 commits scanned and “no leaks found”; the merge-resolution scan reports 219 covered, 218 eligible, 0 unsupported, 0 unscanned. The baseline scan is PASS. Allowlist-necessity proof is explicitly `UNKNOWN / NOT RUN` because the independent full-coordinate oracle and reviewed 16-scan legacy allowlist matrix are not implemented. Do not describe this as a complete allowlist-necessity pass.
- Review-thread snapshots: PR #29 has 7 threads, 0 unresolved; PR #701 has 11 threads, 0 unresolved. This is a review-thread status, not independent approval of the entire architecture.

### 14.2 Runtime integration gap

The proof-based reconstruction functions now exist in both language implementations. However, the current evidence does not establish a production runtime composition:

- JavaScript `createAuthenticatedRegistryVerifier` accepts an injected `activationScheduleProvider`, and schema-v2 root selection calls it. The inspected `cloud-engineering-connector/worker.js` contains no reference to the security-gate snapshot verifier or the new Witness reconstruction function; `index.js` only re-exports the worker.
- Python `AuthenticatedRegistryAdapter` accepts an injected `activation_schedule_provider` and calls it during schema-v2 validation. The new `reconstruct_verified_activation_schedule` function exists, but no production composition root binding the validated Trust Bundle, pinned Witness policy, independent proof provider, external anchor store, and callback was evidenced in this repository inspection.
- Accordingly, the implementation PRs establish verifier/helper-level behavior, not end-to-end caller integration. Runtime composition remains an explicit blocking acceptance gate.

### 14.3 Operational proof still unknown

No evidence in these CI runs proves an independently administered Witness or durable external CAS anchor. Restart, process-loss, restore/PITR, anchor outage/corruption, concurrent CAS, and real provider continuity remain unproven operational scenarios. The current fake-anchor tests do not establish an independent failure domain. Standard platform HTTPS validation is implemented, but SPKI pinning is not; if SPKI pinning is required by deployment policy, deployment remains blocked pending runtime support.

### 14.4 Current classification

- Protocol/helper implementation and exact-head CI: **PROVISIONALLY SUPPORTED** at the recorded heads, subject to the stated skipped tests and review scope.
- Full-history secret baseline scan: **PASS**; allowlist necessity: **UNKNOWN / NOT RUN**.
- Production runtime composition and caller-path integration: **UNKNOWN / NOT EVIDENCED**.
- Independent Witness and external-anchor operational continuity: **UNKNOWN**.
- R4 activation readiness: **UNKNOWN**. No merge, deployment, or Root activation is authorized by this evidence checkpoint.


## 15. Runtime composition implementation checkpoint — 2026-12-15

### 15.1 New composition code

- JavaScript repository `Chat-gpt`, branch `security/mbreg1-independent-witness-protocol-20261215`, head `c36a7276db0aed8bf89a2ddc23148f125104210c`:
  - Added `cloud-engineering-connector/security-gate-witness-runtime.js`.
  - `PinnedHttpsWitnessProofProvider.readCurrentProof` validates the requested protocol/registry/trust-domain scope before calling the existing pinned HTTPS transport adapter.
  - `createIndependentR4RegistryVerifier` composes proof fetching, cryptographic proof verification, activation-schedule reconstruction, and the schema-v2 snapshot verifier callback. It requires injected CAS anchor, monotonic revision store, and independent root-rotation transaction adapters.
  - Exported the composition API from `cloud-engineering-connector/index.js`.
  - Exact-head CI run `49427351805`: 424 tests, 419 passed, 0 failed, 5 skipped; npm audit reported 0 vulnerabilities; syntax and Wrangler configuration checks passed. Post-deploy staging smoke was skipped.
- Python repository `master-brain-security-engine`, branch `security/mbreg1-independent-witness-protocol-20261215`, head `28cd552cd8e1fc0f3249a71129c210e29107dbb8`:
  - Added `scripts/mbreg1_witness_runtime.py`.
  - `PinnedHttpsWitnessProofProvider.read_current_proof` validates the exact registry/trust-domain scope before invoking the existing bounded HTTPS reader.
  - `create_independent_r4_registry_adapter` composes the provider, cryptographic activation-schedule reconstruction, and the registry snapshot adapter. It requires a validated Trust Bundle, typed Witness policy, injected CAS anchor, and independent root-rotation transaction adapters.
  - Exact-head CI run `49427462793`: 306 tests passed in each Python 3.11 and 3.13 environment, with 5 skipped in each.

### 15.2 Failure-first evidence

For each language, the new provider behavior tests were committed against a temporary explicit `NOT_IMPLEMENTED` seam and observed failing for the intended missing behavior; after implementation, the same focused contract tests passed as part of the exact-head CI. JavaScript additionally tests that the R4 composition refuses an anchor without compare-and-swap and constructs a verifier only when the required trust-boundary adapters are present. Python tests that the adapter factory binds the proof provider and verified schedule closure and rejects an anchor without compare-and-swap.

### 15.3 Remaining non-claims and blockers

- The composition factories now exist, but no inspected Chat-gpt Worker request handler calls `createIndependentR4RegistryVerifier`; the Worker runtime path is not yet integrated.
- The factories validate required adapter interfaces, not the actual cloud account, operator, credential, storage, backup, or failure-domain independence of the supplied anchor. Those remain deployment evidence requirements.
- No live independent Witness endpoint, external CAS anchor service, restart/PITR test against real durable storage, or live staging smoke has been demonstrated.
- The JavaScript full-history Secret Scan for head `c36a7276db0aed8bf89a2ddc23148f125104210c` completed successfully in run `49427351819`: 9,514 commits scanned, no leaks found, merge-resolution scan complete (219 covered, 218 eligible, 0 unsupported, 0 unscanned). The baseline is PASS; allowlist-necessity remains `UNKNOWN / NOT RUN` because the independent full-coordinate oracle and reviewed 16-scan matrix are not implemented.

### 15.4 Classification after composition work

- Provider-to-verifier composition seam and unit/contract tests: **PROVISIONALLY SUPPORTED** at the exact heads above.
- Actual Worker/runtime caller wiring: **UNKNOWN / NOT EVIDENCED**.
- Independent operational Witness and durable anchor: **UNKNOWN**.
- Full-history Secret Scan for the latest JavaScript head: **PASS** for baseline scanning; allowlist necessity remains **UNKNOWN / NOT RUN**.
- R4 activation readiness: **UNKNOWN**. No merge, deploy, Main/Production change, or Root activation is authorized.


## 16. Cloudflare deployment inventory and independence blocker — 2026-12-15

Read-only Cloudflare API inspection was performed for the connected account and deployed Workers. No resource was created, changed, or deployed.

### 16.1 Observed inventory

- Only one Cloudflare account is currently accessible to this connection.
- The account contains three Workers: `chat-gpt111`, `chat-gpt111-staging`, and `master-brain-cloud-agent`.
- The deployed `chat-gpt111` architecture has no Durable Object, D1, or KV storage binding for the R4 verifier or Witness anchor; its only observed resource binding is the request rate limiter.
- `chat-gpt111-staging` has a `WriteControl` Durable Object and rate limiter. `master-brain-cloud-agent` has `AgentBudget` and `AgentSession` Durable Objects, an AI binding, and a rate limiter.
- The account-wide inventory contains three Durable Object namespaces, zero D1 databases, and two KV namespaces used for OAuth. No Witness Worker or dedicated anchor service was found in this inventory.

### 16.2 Security decision

The existing `WriteControl`, `AgentBudget`, and `AgentSession` Durable Objects are in the same Cloudflare account as Primary and therefore cannot be accepted as the independent Witness anti-rollback anchor required by Section 4. The same-account account administrators and failure domain violate the required independence boundary. The two OAuth KV namespaces are not an anchor and must not be repurposed. No local Durable Object, D1, KV, or in-memory store fallback is permitted.

### 16.3 Current classification

- Runtime composition factories and their tests: **PROVISIONALLY SUPPORTED** at JavaScript head `526b1cf248eb22a4d54bbfc51204378fbc04d095` and Python head `1549da317eeddfa96953384f07db2148f0731dcd`.
- JavaScript exact-head CI run `49428327913`: 428 tests, 423 passed, 0 failed, 5 skipped; npm audit reported 0 vulnerabilities; syntax/Wrangler checks passed. Post-deploy staging smoke skipped.
- Python exact-head CI run `49428281111`: 310 tests passed in each Python 3.11 and 3.13 environment, 5 skipped each.
- JavaScript full-history Secret Scan run `49428327865`: 9,518 commits scanned; no leaks found; merge-resolution scan complete (219 covered, 218 eligible, 0 unsupported, 0 unscanned). Baseline **PASS**; allowlist necessity remains **UNKNOWN / NOT RUN**.
- Deployed Worker caller wiring: **NOT PRESENT / NOT EVIDENCED**.
- Independent Witness and external CAS anchor: **BLOCKED / UNKNOWN** because no separately administered account or anchor service is accessible.
- R4 activation readiness: **UNKNOWN**. No deployment, merge, Main/Production change, or Root activation is authorized.

### 16.4 Required next prerequisite

Before any live R4 caller wiring, a Witness/Anchor service must be provisioned under a separately administered account or provider, with distinct credentials and independently durable CAS storage. The user must identify or connect that independent administrative domain. Existing same-account Cloudflare resources cannot satisfy this requirement, regardless of whether a new namespace or Worker is created inside that account.


## 17. Vendor-neutral HTTPS CAS Anchor API — approved design decision, 2026-12-15

The user approved a vendor-neutral HTTP CAS client contract. This section defines the client-side wire contract; it does not select, provision, or certify an Anchor operator.

### 17.1 Endpoint and scope addressing

- Configuration contains one canonical HTTPS base URL with no user-info, query, or fragment. The URL is deployment configuration, never request input.
- The client addresses one Anchor record at `{baseUrl}/v1/anchors/{scopeKey}`.
- `scopeKey` is unpadded Base64URL of the UTF-8 JSON array `[protocol, registryId, trustDomain, witnessId, logId]`, preserving this exact field order.
- Redirects are forbidden. TLS uses platform CA-chain and hostname validation. No SPKI pinning is claimed.
- Every request uses a distinct Anchor bearer credential supplied from a secret-backed callback/binding. The credential must never be embedded in source, URL, error text, or logs.

### 17.2 Read contract

- `GET` returns HTTP 200, `Content-Type: application/json`, a bounded JSON object, and one strong ETag response header.
- The JSON object contains exactly: `protocol`, `registryId`, `trustDomain`, `witnessId`, `logId`, `treeSize`, `treeRootHash`, `sequence`, `revision`, `checkpointDigest`, and `issuedAt`.
- The response body must be compact canonical JSON with recursively sorted object keys (JCS-compatible for this fixed ASCII-key schema); duplicate members and non-canonical encodings are rejected. The client validates exact fields, requested scope, non-negative safe integers, lowercase SHA-256 digests, content type, response-size limit, and a strong ETag. The ETag becomes the opaque `AnchorRecord.token`.
- HTTP 404 maps to a missing Anchor. The verifier must continue to reject missing Anchor; this client never initializes Genesis.
- Weak ETags, missing ETags, malformed records, scope mismatch, oversized responses, redirects, and unexpected statuses fail closed.

### 17.3 Conditional write contract

- `PUT` uses the same scoped resource and sends the exact replacement record fields as JSON.
- `If-Match` is mandatory and carries the strong ETag returned by the immediately preceding GET. The caller cannot supply a wildcard or weak validator.
- HTTP 200 or 204 means the CAS committed. HTTP 409 or 412 means a CAS conflict and maps to `false`; the verifier must reread and reverify from the new Anchor head. HTTP 428 is a protocol/configuration error because conditional writes are mandatory.
- The server, not the client, issues the new ETag. The client must not predict or synthesize the next ETag.
- An ambiguous network failure after PUT is not interpreted as success. The caller must reread and compare the complete persisted record before treating the operation as committed.

### 17.4 Resource bounds and failure taxonomy

- Default request timeout: 5 seconds; configurable only within 1–15 seconds.
- Maximum response body: 16 KiB.
- No redirects, retries that mutate state, automatic Genesis, local persistence fallback, or stale-cache fallback.
- Failures are typed: `ANCHOR_AUTH_UNAVAILABLE`, `ANCHOR_UNAVAILABLE`, `ANCHOR_HTTP_INVALID`, `ANCHOR_HTTP_UNAVAILABLE`, `ANCHOR_REDIRECT_REJECTED`, `ANCHOR_RESPONSE_TOO_LARGE`, `ANCHOR_CORRUPT`, `ANCHOR_SCOPE_INVALID`, `ANCHOR_TOKEN_INVALID`, and `ANCHOR_PRECONDITION_REQUIRED`.
- An ambiguous PUT outcome remains UNKNOWN until a fresh GET establishes whether the exact target record was committed.

### 17.5 Independence and acceptance boundary

The HTTP client proves only that it spoke HTTPS to the configured endpoint and enforced the client-side CAS contract. It does not prove separate administration, separate credentials in practice, operator identity, durable storage, backup/PITR independence, audit controls, or service continuity. Those remain mandatory operational evidence gates. A new endpoint under the current Primary Cloudflare account does not satisfy independence.

The API contract is approved for draft implementation and contract testing only. No endpoint, credentials, service, account, storage, deployment, merge, or Root activation is authorized by this decision.


## 18. HTTP CAS client implementation checkpoint — 2026-12-15

This checkpoint records the approved vendor-neutral client implementation. It does not certify or provision an operational Anchor service.

### 18.1 Implemented artifacts

- Python: `master-brain-security-engine/scripts/mbreg1_http_cas_anchor.py`, implementing the existing `WitnessAnchorStore` interface.
- Python tests: `tests/test_mbreg1_http_cas_anchor.py`.
- JavaScript: `Chat-gpt/cloud-engineering-connector/security-gate-http-cas-anchor.js`, implementing the corresponding `readAnchor` / `compareAndSwap` interface.
- JavaScript tests: `cloud-engineering-connector/test/security-gate-http-cas-anchor.test.js`.
- JavaScript public module export added in `cloud-engineering-connector/index.js`. The Worker request handler does not instantiate or call this adapter.
- Vendor-neutral server wire contract: `docs/specs/mbreg1-http-cas-anchor-v1.openapi.yaml` (OpenAPI 3.1.0), including strong consistency, no Genesis bootstrap, mandatory conditional writes, typed status outcomes, exact schema, and strong ETag requirements.
- This section 17 contract and its canonical-record requirement are recorded on the isolated Master_Brain design branch.

### 18.2 Client-side controls implemented

- HTTPS-only configured base URL; no embedded credentials, query, or fragment.
- Platform TLS CA-chain and hostname validation; redirects are not followed.
- Secret-backed bearer-token callback; no credential in URL or source.
- `Cache-Control: no-store`, bounded timeout, bounded response reads, and typed transport failures.
- Scope-bound resource key derived from the exact ordered five-field scope tuple.
- Exact record schema, canonical JSON, duplicate-member rejection, digest validation, safe-integer bounds, strong ETag validation, and requested-scope equality.
- Conditional PUT requires a strong `If-Match` ETag; 409/412 map to CAS conflict; 428 fails closed; successful PUT requires a new strong server ETag.
- 404 returns missing state only. There is no Genesis bootstrap, local fallback, retry-write, or cache fallback.
- Both read and write paths enforce the same safe-integer and record-field invariants.

### 18.3 Exact-head verification

- Python PR #29, head `a477c028e364f97bc368669cc36620c6af23f3d2`, CI run `49495134085`: 323 tests passed on Python 3.11 and 3.13; 5 skipped in each matrix job.
- JavaScript PR #701, head `d56da4e66b2968d9072f59891db28a65439ee002`, CI run `49494827767`: 437 tests, 432 passed, 0 failed, 5 skipped; `npm audit` reported 0 vulnerabilities. Post-deploy staging smoke was skipped.
- Current review-thread snapshot: Python PR #29 has 11 threads, 0 unresolved; JavaScript PR #701 has 17 threads, 0 unresolved. This is not an independent architectural approval.
- The latest recorded Full History Secret Scan run `49494475154` is on the earlier JavaScript head `86090a180739160f60506d44644f0e5885d49a7d`, not the current head. That run scanned 9,530 commits with no leaks; merge-resolution scan reports 219 covered, 218 eligible, 0 unsupported, 0 unscanned; baseline PASS. Allowlist necessity remains **UNKNOWN / NOT RUN**. Do not present this as a latest-head scan or as a complete allowlist-necessity PASS.

### 18.4 Remaining blockers and classification

- HTTP CAS client implementation and unit contract tests: **PROVISIONALLY SUPPORTED** at the exact heads above.
- Live Anchor endpoint, real secret binding, independent operator/account, durable CAS semantics, and service-side ETag/If-Match implementation: **NOT PRESENT / UNKNOWN**.
- Restart/PITR, ambiguous PUT recovery against a real service, concurrent CAS race, storage durability, and operator separation: **UNKNOWN**.
- Worker request-path integration: **NOT PRESENT / NOT EVIDENCED**; the adapter is exported but not wired into the Worker or deployed.
- Latest-head Full History Secret Scan for JavaScript: **NOT EVIDENCED**.
- Overall independent Witness operation and R4 activation readiness: **UNKNOWN**.

No merge, deployment, Worker wiring, Main/Production change, or Root activation is authorized by this checkpoint.


## 19. Cross-language parity hardening checkpoint — 2026-12-15

This checkpoint records the final test-only parity hardening and exact-head CI evidence. It does not change the protocol or production runtime.

### 19.1 Test-gate changes

- Security Engine PR #30 now pins the JavaScript verifier candidate at `b7975b56af475b9aa015b4f0b754729e61039e06` and Python verifier candidate at the PR #30 base SHA `8096f02cea7cff13052065cdfd16fdf48610cf99`.
- Added an endpoint-origin substitution negative control to both parity runners: a transport-observed capability issued for the pinned endpoint must be rejected when the verifier policy is changed to another origin.
- Both runtimes must emit the exact error code `WITNESS_IDENTITY_MISMATCH`.
- JavaScript canonical output ordering now uses deterministic default UTF-16 code-unit ordering rather than locale-dependent `localeCompare`.
- The parity workflow is explicitly triggered on the hardening branch and retains immutable action pins and the approved runner image.
- Only parity runners and their workflow were changed; no protocol/runtime source, Worker route, credentials, provider configuration, or deployment behavior changed.

### 19.2 Exact final-head evidence

- Security Engine PR #30 head: `f9e20a91c1b827d10cb3aa1b05fab4cb42f16c14`.
- Cross-language parity run `49624174993`: **PASS** on Python 3.11.18 and 3.13.17; both jobs verified byte-identical fixture files, ran Python and JavaScript verifiers, checked the six Merkle vectors, and compared exact canonical outputs.
- Security Engine CI run `49624174969`: **PASS** on Python 3.11.18 and 3.13.17.
- An initial hardening attempt at `50edfd080227b3dc7fbe9347e535afd39060e61f` failed; the cause was corrected, and the subsequent exact-head runs above passed. The failed run is retained as failure evidence, not reclassified.
- PR #30 remains Draft/Open and unmerged. Its description was updated to reflect the actual final HEAD and exact CI run IDs.

### 19.3 JavaScript Quality Gate remains separate

- The PR #701 discussion contains a SonarQube Cloud Quality Gate failure on New Code Reliability Rating (required A, observed D).
- The Sonar issue details were not available through the connected GitHub evidence path in this checkpoint. No claim is made that this gate has been repaired.
- PR #701 remains Draft/Open; its JavaScript verifier SHA is pinned by PR #30. Any change to that pinned JavaScript candidate requires a deliberate pin update and a fresh exact-head parity run.

### 19.4 Updated classification

- Python/JavaScript parity for the pinned candidates and tested vectors, including endpoint-origin substitution: **PROVISIONALLY SUPPORTED**.
- Cryptographic correctness beyond the tested vectors: **UNKNOWN**.
- CAS service linearizability, durable storage, ambiguous-write recovery, and independent administration: **UNKNOWN / NOT EVIDENCED**.
- Worker request-path wiring and live Witness service: **NOT PRESENT / BLOCKED**.
- SonarQube New Code Reliability Quality Gate for PR #701: **FAILED / UNRESOLVED**.
- Operational R4 activation readiness: **UNKNOWN**.

No merge, deployment, Main/Production mutation, Worker wiring, or Root activation is authorized by this checkpoint.


## 20. SonarQube reliability remediation checkpoint

### 20.1 Root-cause evidence

The earlier SonarQube Cloud New Code Quality Gate failure on Chat-gpt PR #701 was not left as an unexplained dashboard rating. The issue API was queried for the exact PR and New Code scope. It returned eight OPEN/CONFIRMED findings:
- Seven Critical `javascript:S2871` issues across `security-gate-http-cas-anchor.js`, `security-gate-root-rotation-transaction.js`, and `security-gate-witness-protocol.js`. They were emitted as Reliability/High-impact BUG findings because canonical object-key and exact-key comparisons used `Array.prototype.sort()` without an explicit comparator.
- One Major `javascript:S8786` issue in the Base64URL scope-key padding removal expression.

The prior Sonar gate failure is retained as historical evidence; it is not represented as a passing result.

### 20.2 Atomic implementation correction

Chat-gpt PR #701 was updated only on its isolated feature branch. Exact final JavaScript candidate HEAD:
`a225724a70b23a97237e3532c34533600b578df4`.

Changes:
- Added `security-gate-jcs-key-order.js` with an explicit RFC 8785 property-name comparator using lexicographic UTF-16 code-unit order.
- Replaced implicit default sorts in the affected production canonicalization and exact-key validation paths with that comparator.
- Did not use `String.localeCompare`: locale collation is not the JCS ordering contract and would make canonical bytes dependent on runtime locale.
- Removed the Base64URL trailing-padding regex and replaced it with a bounded character-code loop. A regression assertion compares the emitted scope key with Node's Base64URL encoding of the exact JSON scope.
- Added Unicode ordering coverage including a supplementary-plane character versus a BMP private-use character.
- No Worker request-path wiring, endpoint provisioning, credentials, deployment, or production configuration was added.

### 20.3 Exact verification

- SonarQube Cloud Quality Gate comment `7747463257`: PASS. It reports 0 New Issues, 0 Accepted Issues, 0 New Dependency Risks, and 0 Security Hotspots.
- A fresh Sonar issue API query for PR #701 OPEN/CONFIRMED issues returned total 0.
- Chat-gpt Cloud Engineering Connector CI run `49629972489` on exact HEAD `a225724a70b23a97237e3532c34533600b578df4`: PASS. Dependency audit, Node tests, syntax, and Wrangler configuration checks completed successfully. Post-deploy staging smoke was skipped and is not claimed.
- Security Engine parity PR #30 was advanced to head `4b9fb7b7625393b89bac9e64d5a18ec368869412` and now pins exact JS HEAD `a225724a70b23a97237e3532c34533600b578df4`.
- Cross-language parity workflow run `49630210291`: PASS on Python 3.11.18 and 3.13.17; both languages verified the shared byte-identical fixture, all six Merkle vectors, and byte-identical canonical outputs.
- Security Engine CI run `49630210374`: Python 3.11.18 and 3.13.17 unit-test jobs PASS.
- Chat-gpt Full History Secret Scan run `49629972584` was still running its fetched-ref/reachable-commit scan at checkpoint time. No final scan PASS is claimed until the run completes.

### 20.4 Evidence boundary unchanged

These results close the Sonar New Code reliability findings and re-establish tested Python/JavaScript parity for the pinned candidate. They do not prove a live independent Witness service, external CAS linearizability/durability, operational restart/PITR continuity, Worker caller wiring, or R4 activation readiness. Cloudflare inventory still shows no independently administered Witness/anchor service available. PRs #29, #30, and #701 remain Draft/Open/unmerged. No Merge, Deploy, Main/Production mutation, Worker wiring, or Root activation occurred.


### 20.5 Subsequent completion — full-history secret scan

After the initial checkpoint above, Chat-gpt Full History Secret Scan run `49629972584` completed with **SUCCESS** on exact JavaScript candidate HEAD `a225724a70b23a97237e3532c34533600b578df4`. The job completed the PR change-range scan, merge-resolution coverage and synthetic-history checks, reachable Git object database audit, every two-parent merge-resolution diff scan, and every fetched ref/reachable commit scan. This closes the previously pending scan item for this exact SHA only; it does not establish that future commits or other repositories have been scanned.


## 21. CAS concurrency and ambiguous-commit hardening checkpoint

### 21.1 Root cause and atomic runtime correction

The JavaScript HTTP CAS client previously required a strong ETag on successful PUT but did not require the returned ETag to differ from the supplied `If-Match` token. This allowed a defective service implementation to claim success without observable version advancement.

On isolated Chat-gpt branch `security/mbreg1-independent-witness-protocol-20261215`, exact candidate HEAD:
`7ceb58acfd54f2f6868ae95e7671bd278b5e07ae`.

The client now rejects an unchanged ETag with typed error `ANCHOR_ETAG_NOT_ADVANCED`. No retry-write behavior was introduced.

### 21.2 Adversarial conformance tests added

Three tests were added to `cloud-engineering-connector/test/security-gate-http-cas-anchor.test.js`:
1. A successful PUT response returning the same ETag as the prior token is rejected.
2. Two concurrent writers using the same prior ETag produce exactly one winner and one conflict; a subsequent GET observes the single committed record.
3. An ambiguous PUT scenario simulates server-side commit followed by connection loss. The client returns `ANCHOR_UNAVAILABLE`, performs no automatic retry, and a subsequent GET reconciles the committed revision and new ETag.

These are deterministic in-process protocol simulations. They test client behavior and a linearizable fake endpoint; they do not prove a real remote service's storage, transaction, or durability guarantees.

### 21.3 Exact CI evidence

- Chat-gpt Cloud Engineering Connector CI push run `49631106008` on exact candidate HEAD: PASS. Node test job reports 445 tests, 440 passed, 0 failed, 5 skipped. The three new CAS tests passed as cases 80–82. Dependency audit, syntax, and Wrangler configuration checks passed. Post-deploy staging smoke was skipped.
- SonarQube Cloud Quality Gate comment `7747652646` for PR #701: PASS; 0 new issues, 0 accepted issues, 0 new dependency risks, 0 security hotspots.
- Security Engine parity PR #30 exact head `51a5e1b523691d9b06bd3fb05bbff27780f8b8b3` pins the exact JavaScript candidate SHA above.
- Cross-language parity workflow run `49631218940`: both Python 3.11.18 and 3.13.17 jobs PASS; shared fixture byte identity, both language verifiers, six Merkle vectors, and exact canonical outputs passed.
- Security Engine CI run `49631218659`: Python 3.11.18 and 3.13.17 jobs PASS.
- Chat-gpt Full History Secret Scan run `49631115948` remained in progress at the time this checkpoint was written. No final secret-scan pass is claimed until it completes.

### 21.4 Status and evidence boundary

PR #701 remains Draft/Open/unmerged at `7ceb58acfd54f2f6868ae95e7671bd278b5e07ae`. PR #30 remains Draft/Open/unmerged at `51a5e1b523691d9b06bd3fb05bbff27780f8b8b3`. No Worker caller wiring, independent endpoint provisioning, credentials, deployment, merge, Main/Production mutation, or Root activation occurred.

This checkpoint advances protocol-client conformance only. Real external CAS linearizability, durable commit semantics, restart/PITR continuity, and independent administrative/failure-domain evidence remain UNKNOWN/BLOCKED.


### 21.5 Python parity and completed secret scan

The same root defect was found in the Python HTTP CAS client: it validated that a successful PUT returned a strong ETag but did not reject an ETag identical to the expected token. The Python client now raises the same typed code, `ANCHOR_ETAG_NOT_ADVANCED`, as JavaScript.

Python candidate exact HEAD:
`0e9e60f384a4959978a66c4f36ce7cad4ff31298`.

Three matching Python tests were added:
- successful CAS with unchanged ETag is rejected;
- two concurrent writers with the same prior ETag yield exactly one winner;
- ambiguous committed PUT followed by connection loss is reconciled by GET without automatic retry.

Security Engine CI run `49631628732`: PASS on Python 3.11.18 and 3.13.17; each job ran 326 tests and the three new CAS tests passed.

The JavaScript Full History Secret Scan run `49631115948` subsequently completed with SUCCESS on exact candidate HEAD `7ceb58acfd54f2f6868ae95e7671bd278b5e07ae`. The PR diff scan, merge-resolution coverage, reachable Git object database audit, every two-parent merge-resolution diff, and every fetched ref/reachable commit scan all completed successfully.

Both language clients now enforce the same successful-CAS ETag advancement rule and the same three adversarial behaviors. This is cross-language client conformance evidence; the independent external service and its real storage semantics remain unproven.
