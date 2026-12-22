# MBREG1 Trust Bundle Version-Floor Witness (TBFW) — Provider-Neutral Contract v1

**Status:** Contract proposal; documentation and conformance-fixture branch only.  
**Parent:** `security/mbreg1-trust-authority-isolation-adr-20261215`.  
**Canonical fixture:** `docs/security/mbreg1/tbfw-conformance-v1.json`.  
**Scope:** A/B adapter contract for Trust Bundle head reads, atomic compare-and-swap, idempotency, and independent checkpoint reconciliation.  
**Non-goals:** Provider selection, account or namespace creation, credentials, deployment, merge, or Production activation.

## 1. Normative trust boundary

TBFW is a monotonic version-floor service for one exact Trust Bundle partition. It is not the Trust Bundle signing authority and is not the MBREG1 Registry Witness.

The partition key is exactly:

`(authorityId, protocol, registryId, trustDomain, policyId)`.

All five values are sourced from independently pinned verifier configuration. They MUST NOT be accepted as authority overrides from the candidate envelope. `rootKeyId` MUST NOT be part of the partition key.

The Trust Bundle Authority (TBA) signs the canonical payload under the R1 domain separator. TBFW independently verifies that signature using a TBA public key pinned outside the bundle. The MBREG1 Registry Witness continues to attest registry checkpoints and root-key rotation events. An independent checkpoint monitor quorum attests TBFW head events. A TBFW-local journal, database, cache, backup, timestamp, or provider audit log is not by itself an independent anti-rollback proof.

## 2. Canonical data model

### 2.1 Partition

Exactly these fields:

| Field | Type | Rule |
|---|---|---|
| `authorityId` | identifier | Exact pinned TBA identity |
| `protocol` | identifier | Exact `MBREG1` |
| `registryId` | identifier | Exact configured registry |
| `trustDomain` | identifier | Exact configured trust domain |
| `policyId` | identifier | Exact configured Trust Bundle policy |

No wildcard, fallback, alias, case-folding, implicit default, or root-key-derived partition is permitted.

### 2.2 Head tuple

A verified head is:

`(partition, version, payloadDigest, sequence, predecessorEventDigest, eventDigest)`.

- `version` is a positive safe integer and MUST strictly increase on a new accepted bundle head. Gaps are permitted; monotonicity, not contiguity, is required.
- `payloadDigest` is SHA-256 over the exact canonical R1 payload bytes, lowercase hexadecimal.
- `sequence` is assigned by TBFW, not supplied by the publisher, and increments exactly once per committed head event.
- `predecessorEventDigest` is the exact current event digest.
- `eventDigest` is derived from the canonical TBFW event bytes and is signed by the TBFW event-signing key.
- Genesis is represented by a verifier-pinned genesis checkpoint/proof. Missing or uncertain genesis is not an invitation to initialize from the first untrusted candidate.

The bundle publisher MUST NOT choose or override the TBFW sequence, predecessor, event digest, or current head.

### 2.3 Advance request

An advance request contains exactly:

- `requestId`: stable opaque identifier, unique within the exact partition.
- `partition`: exact pinned partition.
- `candidateEnvelope`: complete R1 Trust Bundle envelope.
- `expectedHead`: complete previously verified head tuple.
- `expectedCheckpointProofDigest`: exact independently verified checkpoint-proof digest bound to that head.
- `requestDigest`: domain-separated digest of the canonical request bytes, excluding transport-only metadata.

The TBFW computes all event-chain fields itself. It rejects unknown fields and ambiguous encodings. Duplicate JSON members MUST be detected before ordinary object parsing.

In all three domain-separated preimages below, `0x00` denotes exactly one NUL octet with byte value zero. It is not the two literal characters backslash and zero.

The request digest is exactly:

`SHA-256(UTF8("MBREG1-TBFW-REQUEST-V1") || 0x00 || JCS(requestWithoutRequestDigest))`

where `requestWithoutRequestDigest` contains exactly `partition`, `candidateEnvelope`, `requestId`, `expectedHead`, and `expectedCheckpointProofDigest`. The candidate envelope is the original UTF-8 JSON text, represented as a string in the canonical request object; its bytes MUST NOT be parsed and reserialized before the request digest is calculated. No implicit defaults or omitted nullable fields are permitted.

The expected checkpoint proof is a separately verifiable monitor statement with exactly `schemaVersion=1`, `monitorPolicyVersion`, `source=INDEPENDENT_MONITOR_QUORUM`, `partition`, `sequence`, and `eventDigest`. Its digest is:

`expectedCheckpointProofDigest = SHA-256(JCS(checkpointProofStatement))`

The statement MUST bind the exact same partition, sequence, and event digest as `expectedHead`. The proof digest is not required to equal `expectedHead.eventDigest`; it identifies the canonical monitor proof statement. The monitor quorum's detached attestation is verified independently and MUST cover this statement.

### 2.4 Signed event and external checkpoint

A TBFW head event binds:

`partition, version, payloadDigest, sequence, predecessorEventDigest, requestId, requestDigest, tbaKeyId, tbaSignatureDigest, tbfwKeyId, eventDigest`.

The event digest is exactly:

`SHA-256(UTF8("MBREG1-TBFW-EVENT-V1") || 0x00 || JCS(eventWithoutEventDigestAndTbfwSignature))`

The object hashed contains exactly the event fields listed above except `eventDigest` and `tbfwSignature`. The TBFW event signer signs:

`UTF8("MBREG1-TBFW-EVENT-SIGNATURE-V1") || 0x00 || JCS(eventIncludingEventDigest)`

The detached signature metadata is stored in the event field `tbfwSignature` and is added only after the event digest is calculated; it is not included in the event-digest preimage. It has exactly `keyId`, `algorithm`, and `signature`; `algorithm` is exactly `Ed25519`, `keyId` MUST equal the event's `tbfwKeyId` and the independently pinned TBFW event-signing key ID, and `signature` is canonical unpadded Base64URL for exactly 64 bytes. The TBFW event-signing key ID and public key are pinned independently of TBA and the monitor quorum. A signer result with an unknown key ID, algorithm, field, or malformed signature MUST be rejected before the TBFW store CAS. `tbaSignatureDigest` is SHA-256 over the decoded 64-byte detached TBA signature, not over the envelope or its Base64URL text. The TBA key ID is the independently pinned key identity used to verify the envelope; it is not supplied by the candidate.

The external monitor quorum signs or otherwise cryptographically attests a checkpoint that binds the TBFW event digest, sequence, exact partition, and monitor-policy version. The verifier MUST pin the monitor trust configuration independently of both TBA and TBFW.

A monitor checkpoint is not a substitute for TBA signature verification. A valid TBA signature is not a substitute for a current monitor checkpoint.

## 3. Required adapter interface

The Python and JavaScript adapters MUST expose equivalent operations. Names may differ only by language idiom; semantics and fixture outcomes MUST match.

### 3.1 `readHead(partition)`

Returns one of:

- `VERIFIED_HEAD`: complete head tuple, TBFW signature, and independently verified monitor checkpoint proof.
- `GENESIS_VERIFIED`: pinned genesis proof for an explicitly configured partition.
- `UNKNOWN`: unavailable, stale, divergent, missing, or unverifiable evidence.

The method MUST NOT return an older cached head as current when a newer independent checkpoint is known or freshness cannot be established. `UNKNOWN` is not equivalent to genesis.

### 3.2 `advanceHead(request)`

Performs these steps in order:

1. Validate exact pinned partition and policy.
2. Parse raw envelope with duplicate-member rejection and strict canonicalization.
3. Validate the R1 closed schema and semantic invariants.
4. Verify TBA authority pin, domain-separated Ed25519 signature, payload digest, key uniqueness, scope, policy, validity, status, and revocation rules.
5. Read the current head plus independent checkpoint proof. If absent/uncertain, fail closed; do not bootstrap from candidate.
6. Compare the complete `expectedHead` tuple and proof against the current verified head.
7. Apply version rules:
   - lower version: `TRUST_BUNDLE_VERSION_ROLLBACK`;
   - equal version + same payload digest: idempotent read of the existing logical head;
   - equal version + different payload digest: `TRUST_BUNDLE_VERSION_EQUIVOCATION` and freeze;
   - higher version: candidate may proceed to atomic CAS.
8. Enforce durable request-ID uniqueness and request-digest binding.
9. Atomically reserve/append exactly one TBFW head event with sequence + 1 and the exact predecessor.
10. Obtain an independent monitor-quorum checkpoint for that event.
11. Mark the event `WITNESSED` only after the exact external checkpoint is verified and durably associated with the event.
12. Return the signed receipt and verified current head.
13. After the witness receipt is durably attached, re-read the current head and independent checkpoint. If a newer witnessed head has already superseded this event, return `COMMITTED_SUPERSEDED` with the original event receipt and the separately verified newer current head. The adapter MUST NOT return `ACCEPTED` while presenting a newer head as though it were the request's own event.
14. The durable pending record MUST retain the exact predecessor head and predecessor checkpoint-proof digest. On retry, if the independent monitor still reports that predecessor, publish the exact pending event. If the monitor has already committed the exact pending event but local witness finalization was interrupted, `readCheckpoint` MUST return the proof object; verify the TBFW event signature and monitor proof, then idempotently finalize the local witnessed marker. If the monitor reports neither the exact predecessor nor the exact pending event, freeze with `DIVERGENCE`; do not republish a different event or infer success.

No invalid, stale, unauthorized, equivocal, or uncertain candidate may mutate the authoritative version floor.

### 3.3 Crash boundary: TBFW commit before monitor quorum

TBFW storage and independent monitor quorum are not a distributed ACID transaction. The adapter MUST model the boundary explicitly:

- A TBFW event committed locally but not yet externally checkpointed is `COMMITTED_UNWITNESSED`.
- `COMMITTED_UNWITNESSED` MUST NOT be returned as a verified current head and MUST NOT authorize root rotation.
- The partition MUST be write-frozen while an unwitnessed event is pending; a later candidate cannot supersede it.
- Exact retry with the same request ID and identical request digest resumes publication of the same event to the monitor quorum. It MUST NOT append a second logical event.
- After a valid monitor quorum receipt is verified and attached, the event becomes `WITNESSED`.
- If monitor publication cannot be reconciled, the result remains `UNKNOWN` and authorization remains denied.

This is a recoverable state machine, not a claim of cross-provider atomicity.

## 4. Atomic compare-and-swap requirements

The storage primitive MUST provide a linearizable per-partition compare-and-swap or an equivalent serializable transaction. The CAS comparison MUST include the complete current head tuple and the exact expected checkpoint proof digest; comparing only version or sequence is insufficient.

For two different candidates from the same predecessor:
- exactly one candidate may reserve/commit the next sequence;
- the loser receives a stable stale-head/CAS-conflict classification;
- the loser MUST re-read the verified current head and obtain a new explicit admission decision;
- no last-write-wins overwrite is permitted.

A candidate's `version` MUST be greater than the current head version. TBFW assigns `sequence = current.sequence + 1`; a caller cannot select a sequence.

## 5. Idempotency and collision rules

TBFW MUST maintain durable request identity evidence for the partition:

- same `requestId` + same `requestDigest`: return the same logical receipt;
- same `requestId` + different `requestDigest`: reject as `REQUEST_ID_COLLISION`, with zero mutation;
- a committed request retried after a later head supersedes it: return its original signed receipt with status `COMMITTED_SUPERSEDED` and the separately verified current head. The old receipt MUST NOT be represented as the current head.
- an event whose local state is restored behind an external monitor checkpoint MUST be classified as rollback, not silently reinitialized.

The request identity/event history MUST be covered by independently retained checkpoint evidence. A local idempotency table alone can be rolled back with the database.

## 6. Independent rollback and restore proof

Before TBFW is accepted as an anti-rollback authority, the operator MUST demonstrate:

- independent monitor quorum membership and administrative ownership;
- monitor keys, credentials, backups, restore, retention, and deletion controls separated from TBA and TBFW administrators;
- checkpoint continuity that detects a TBFW restore to a valid but stale snapshot;
- monitor equivocation detection for two different heads at the same partition/sequence;
- quorum unavailability and collusion produce `UNKNOWN`, never a positive freshness result;
- restore drills cover TBFW database, request ledger, local journals, caches, replicas, and ordinary backups restored together;
- recovery cannot decrement sequence/version, rewrite historical event digests, or re-enroll a revoked key.

Separate vendors or cloud accounts are not sufficient if organization super-admins, identity federation, automation credentials, billing recovery, or restore principals remain shared.

## 7. Stable outcome classifications

The A/B adapters MUST preserve these classifications:

| Classification | Meaning | Durable mutation |
|---|---|---:|
| `ACCEPTED` | Higher valid bundle head committed and externally witnessed | 1 logical event |
| `IDEMPOTENT` | Exact already-accepted bundle/head | 0 |
| `IDEMPOTENT_RETRY` | Exact request retry returns same event receipt | 0 additional |
| `COMMITTED_UNWITNESSED` | Local event committed; independent checkpoint pending | 1 local event; no authorization |
| `COMMITTED_SUPERSEDED` | Exact old receipt returned with verified newer current head | 0 additional |
| `AUTHORITY_UNPINNED` | TBA not independently pinned | 0 |
| `SIGNATURE_INVALID` | TBA signature invalid | 0 |
| `SCOPE_POLICY_MISMATCH` | Partition or policy differs | 0 |
| `VERSION_ROLLBACK` | Candidate version below head | 0 |
| `VERSION_EQUIVOCATION` | Same version, different digest | 0; freeze |
| `CAS_CONFLICT` | Expected head lost a race | 0 for losing request |
| `CAS_CONFLICT_ONE_WINNER` | Concurrent race aggregate: exactly one candidate wins and the loser is classified `CAS_CONFLICT` | 1 logical event |
| `REQUEST_ID_COLLISION` | Same request ID, changed request bytes | 0 |
| `FLOOR_UNAVAILABLE` | No current independent proof | 0 |
| `ROLLBACK_DETECTED` | Local state behind independent checkpoint | 0; freeze |
| `DIVERGENCE` | TBFW, monitor, or Registry Witness evidence disagrees | 0; freeze |
| `REVOKED_KEY_REJECTED` | Bundle attempts to restore a revoked key | 0 |
| `FRESHNESS_PROOF_UNAVAILABLE` | Independent monitor quorum cannot prove current head | 0; freeze |
| `INDEPENDENCE_GATE_FAILED` | TBA, TBFW, or monitor administrative/credential boundaries are not independent | 0 |
| `RECOVERY_DECREMENT_REJECTED` | Recovery attempts to reduce the version or sequence floor | 0; freeze |
| `EXACT_HEAD_BINDING_REQUIRED` | Rotation reference does not bind the exact verified TBFW head | 0 |
| `UNKNOWN` | Current head or required evidence is unavailable or unverifiable | 0; no authorization |

Classification names are protocol data and MUST be identical across Python and JavaScript. An adapter MUST NOT collapse `UNKNOWN`, `ROLLBACK_DETECTED`, `VERSION_EQUIVOCATION`, and `CAS_CONFLICT` into one generic error.

## 8. Security invariants and mutation accounting

For every request, record and assert:

- exact partition;
- pre-state and post-state head tuple;
- request ID and request digest;
- TBA key ID and signature-verification result;
- TBFW event ID/digest and sequence, if any;
- independent monitor checkpoint identity and quorum policy;
- logical mutation count and whether a local unwitnessed event exists;
- outcome classification and incident ID;
- whether root-rotation admission is permitted.

Global invariants:

1. Bundle validation/head advancement alone never authorizes a snapshot or activates a root key.
2. Root-key rotation MUST bind the exact verified current bundle version and payload digest.
3. No root-key ID creates a new TBFW partition.
4. No uncertain or divergent state authorizes a new root rotation.
5. A failed validation or failed CAS causes zero durable mutation.
6. A monitor failure after local event commit leaves the partition frozen until exact reconciliation.
7. External monitor proofs must survive rollback of TBFW local state.
8. The same canonical fixture MUST be executed by both language adapters.
9. Test doubles prove only adapter/state-machine behavior, not provider-level restore resistance.
10. A local event without a verified external checkpoint is COMMITTED_UNWITNESSED, write-frozen, and never returned as a verified current head.
11. Equal-version/equal-digest is read-only IDEMPOTENT; same request ID with changed bytes is REQUEST_ID_COLLISION.
12. A committed request retried after a newer head returns its original immutable receipt as COMMITTED_SUPERSEDED, never as the current head.

## 9. Integration sequence and gates

- **T0 — Contract freeze:** review this interface and fixture schema; no runtime changes.
- **T1 — A/B deterministic test keys:** create non-production fixture TBA/TBFW/monitor keys and canonical signed test envelopes. Never reuse these keys outside tests.
- **T2 — Python adapter:** implement provider-neutral in-memory and SQLite test adapters with stateful CAS and fault injection.
- **T3 — JavaScript adapter:** implement equivalent adapters and execute the exact same JSON vectors.
- **T4 — Differential conformance:** compare every result field and before/after state across languages.
- **T5 — Adversarial fault injection:** races, lost responses, restart, stale cache, restore, equivocation, monitor quorum failure, and correlated restore.
- **T6 — Cross-repository integration:** Security Engine and Cloud Connector consume the canonical fixture by pinned commit/digest; no copied divergent vectors.
- **T7 — Provider qualification:** only after owner decisions and independently witnessed restore drills. Provider choice remains outside this contract.

Any failed, skipped, deferred, or unknown vector blocks the claim of full conformance. No provider provisioning, deployment, merge, or Production activation is authorized by this document.

## 10. Execution evidence qualification

A fixture MUST remain `SPECIFIED_NOT_EXECUTED` or `PARTIALLY_EXECUTED` until the same exact 24-vector corpus has been executed by all three independent implementations:

1. A provider-neutral reference oracle implementing the normative TBFW state machine.
2. The Python adapter.
3. The JavaScript adapter.

The reference oracle MUST be independently implemented: it MUST NOT import, invoke, or delegate decision logic to either adapter. Adapter tests against SQLite primitives are not a substitute for the reference oracle. A cryptographic single-envelope check is not a substitute for 24-vector state-machine execution.

A fixture may claim `EXECUTED` only when its `executionEvidence` binds:
- `adapterCommit`: exact source commit for the adapter implementations;
- `pythonResultDigest` and `javascriptResultDigest`: SHA-256 digests of the canonical per-vector result ledgers;
- `differentialResultDigest`: SHA-256 digest of the canonical Python/JavaScript comparison ledger;
- `executedVectorCount=24`;
- `referenceOracleCommit`: exact source commit of the independent reference oracle;
- `referenceOracleResultDigest`: SHA-256 digest of the canonical reference-oracle result ledger;
- `oracleExecutedVectorCount=24`.

Each result ledger MUST contain exactly one entry for every fixture vector, ordered by vector ID, and bind the input request digest, outcome classification, logical mutation count, before/after state digest, write-freeze state, and authorization decision. Canonical serialization MUST use the protocol's defined canonical JSON profile. Missing, duplicate, skipped, unknown, or errored vectors MUST prevent `EXECUTED`.

The reference-oracle result and both adapter result ledgers MUST agree with the fixture's expected outcomes and state transitions. The differential ledger MUST show zero mismatches. A digest is only an integrity reference to an artifact; it does not by itself establish independence, correctness, or successful execution. Reviewers MUST inspect the referenced commit and result artifacts before qualifying this evidence.

Provider-level monitor quorum, restore/anti-rollback drills, key custody, and operational independence remain separate proof obligations. Passing the deterministic reference-oracle and adapter suite does not satisfy those operational gates.
