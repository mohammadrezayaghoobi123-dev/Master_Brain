# MBREG1 Root-Key Rotation — Atomic Contract v1

**Status:** R0 engineering contract proposal; test/documentation branch only.  
**Parent:** `security/at12-witness-transaction-state-machine-20261214`.  
**Scope:** Provider-neutral contract for a root-key authority transition across Primary, Witness, and the verifier.  
**Non-goals:** Provider selection, account/namespace provisioning, credentials, deployment, merge, or Production activation.

## 1. Normative invariants

1. The monotonic partition key remains exactly `(protocol, registryId, trustDomain)`. A root-key ID MUST NOT create a new partition, genesis record, revision floor, or checkpoint chain.
2. Rotation MUST preserve the exact current `highestRevision` and `payloadDigest`. The rotation event advances the Witness checkpoint sequence, not the registry revision.
3. No verifier may authorize a snapshot while rotation is pending, unknown, divergent, or not confirmed by both Primary and Witness.
4. Only the exact rotation tuple durably committed by both stores may transition to `BOTH_COMMITTED`.
5. Retry with identical canonical statement, signatures, policy, predecessor, and `rotationId` MUST be idempotent. Reusing the same `rotationId` with any changed byte MUST be rejected as a collision.
6. No ordinary snapshot-advance operation may implicitly activate, replace, revoke, or re-enroll a root key.
7. The transaction journal is recovery metadata only. It is not the independent anti-rollback authority.
8. Any uncertain commit, unavailable store, invalid proof, sequence gap, policy mismatch, or state disagreement MUST fail closed.

## 2. Trust prerequisites

Before a rotation request is admitted:

- The currently active root public key and its `rootKeyId` MUST match trusted verifier configuration and the latest verified authority state.
- The next root public key MUST already be present in a separately trusted, versioned Trust Bundle. The request cannot enroll its own trust anchor.
- The Trust Bundle digest, version, key fingerprint, permitted algorithm, scope, validity interval, and key status MUST be checked against locally pinned Trust Bundle authority.
- The next key MUST prove possession by signing the canonical rotation statement.
- The current key MUST authorize the same canonical statement.
- A separately authorized administrative approval MUST be verified according to an owner-approved policy. Dual signatures by the two root keys do not replace this administrative control.
- The policy ID and registry/trust-domain scope MUST come from trusted verifier configuration, never from an untrusted request.

If the Trust Bundle authority, administrative approval mechanism, or active-root state is unavailable or ambiguous, the operation is rejected or remains `UNKNOWN`; it MUST NOT fall back to request-supplied trust.

## 3. Canonical rotation statement

The v1 logical statement contains exactly these fields:

| Field | Contract |
|---|---|
| `schemaVersion` | Integer `1` |
| `protocol` | Exact protocol identifier `MBREG1` |
| `registryId`, `trustDomain` | Exact trusted partition identity |
| `oldRootKeyId` | Currently active root key |
| `oldRootKeyFingerprint` | SHA-256 fingerprint of the old raw public key |
| `newRootKeyId` | Pre-registered next root key |
| `newRootPublicKey` | Canonical Base64URL raw Ed25519 public key |
| `newRootKeyFingerprint` | SHA-256 fingerprint of the decoded new raw public key |
| `trustBundleVersion`, `trustBundleDigest` | Exact pre-trusted bundle version and digest |
| `activationRevision` | Positive safe integer strictly greater than the current revision floor |
| `currentRevisionFloor` | Exact current revision |
| `currentPayloadDigest` | Exact digest at that revision |
| `policyId` | Exact trusted policy identifier |
| `predecessorCheckpointDigest` | Exact current Witness checkpoint digest |
| `predecessorWitnessSequence` | Exact current Witness sequence |
| `issuedAt`, `expiresAt` | Bounded UTC epoch seconds; expiry strictly after issue time |
| `statementVersion` | Exact string `MBREG1-ROOT-ROTATION-V1` |

The canonical byte representation MUST use the same cross-language canonical JSON rules already selected for MBREG1. Duplicate object members, unknown fields, missing fields, non-finite numbers, non-canonical Base64URL, unsafe integers, and ambiguous Unicode representations MUST be rejected.

The two signatures are detached from the statement and use separate domain separators:

- Old-key authorization: `MBREG1-ROOT-ROTATION-OLD-AUTH-V1\0 || canonicalStatementBytes`.
- New-key proof of possession: `MBREG1-ROOT-ROTATION-NEW-POP-V1\0 || canonicalStatementBytes`.

Both signatures MUST be Ed25519 v1 signatures over the exact same canonical statement bytes. Signature verification MUST use the trusted old key and the pre-registered new key from the verified Trust Bundle. The administrative approval binds the statement digest and the same scope, activation revision, and policy.

The stable `rotationId` is derived from a domain-separated digest over the canonical statement bytes, both detached signatures, and the verified administrative-approval identity/digest. The derivation is deterministic and MUST be implemented identically in Python and JavaScript. A retry MUST reuse the exact `rotationId`; a changed predecessor or statement creates a different request and requires a new admission decision.

## 4. Activation semantics

Let `F` be the current revision floor and `A` the proposed activation revision.

- Admission requires `A > F`.
- Before a rotation is committed, only the old key is active.
- After the exact rotation event is committed by both stores, snapshots with revision `r < A` are verified under the old key; snapshots with `r >= A` are verified under the new key.
- The old key MUST NOT authorize a snapshot at or above `A`.
- The new key MUST NOT authorize a snapshot below `A`.
- No snapshot at or above `A` may be accepted until the rotation is `BOTH_COMMITTED`.
- A rotation MUST NOT change `F`, the current payload digest, the registry/trust-domain partition, or the policy ID.
- The old public key remains available for verification of historical snapshots and the rotation event, but is no longer an active signer for revisions at or above `A`.

The activation threshold is a registry revision, not a wall-clock timestamp. Clock time MUST NOT determine which root key is authoritative.

## 5. Cross-store transaction state machine

The rotation protocol is a recoverable sequence of separate atomic operations, not a distributed ACID transaction.

| State | Durable fact | Authorization |
|---|---|---|
| `STABLE_OLD` | No admitted rotation; old key active | Existing rules |
| `ROTATION_PREPARED` | Exact statement and proof bundle journaled; no store mutation yet | No rotation-derived authorization |
| `PRIMARY_ROTATION_PENDING` | Primary has atomically reserved the exact rotation ID and recorded pending metadata; floor unchanged | Freeze new snapshot authorization until resolution |
| `WITNESS_ROTATION_COMMITTED` | Witness appended signed `ROOT_KEY_ROTATED` event at sequence + 1; floor/digest preserved | Still frozen |
| `BOTH_COMMITTED` | Primary confirms the exact Witness event and records the same rotation tuple; Witness proof independently verifies | Apply activation threshold |
| `REJECTED` | Definitive invalid proof, collision, stale predecessor, wrong scope/policy, or unauthorized transition | Deny |
| `UNKNOWN` | Commit outcome cannot be established | Deny; exact retry or reconciliation only |
| `RECONCILIATION_REQUIRED` | Primary and Witness disagree or one is restored behind verified evidence | Deny; privileged recovery only |

### Required operation order

1. Validate trusted scope, active old key, pre-registered new key, Trust Bundle, policy, admin approval, both signatures, activation threshold, and current checkpoint.
2. Compute the exact canonical statement, proof-bundle digest, and deterministic `rotationId`.
3. Persist `ROTATION_PREPARED` with exact bytes before store mutation.
4. Primary performs an atomic `prepareRootKeyRotation` CAS. It binds the existing partition, current revision/digest, active old key, new key, activation revision, predecessor checkpoint, policy, and `rotationId`; it does not change the active key or revision floor.
5. Witness performs an atomic `appendRootKeyRotation` CAS against the exact predecessor. It appends a signed `ROOT_KEY_ROTATED` event, increments Witness sequence exactly once, and preserves revision/digest.
6. Verify the Witness signature, event type, sequence, predecessor, scope, old/new key IDs and fingerprints, Trust Bundle digest, activation revision, policy, proof-bundle digest, and rotation ID.
7. Primary atomically finalizes the exact Witness event and records the pending-to-committed transition. It MUST NOT activate a different rotation or overwrite a higher revision floor.
8. Re-read/verify both authoritative states and persist journal `BOTH_COMMITTED` for the exact tuple.
9. Only then may the verifier apply the old/new activation threshold.

If step 5 succeeds but step 7 fails or is uncertain, the verifier remains frozen. Recovery MUST replay the same rotation ID and reconcile the exact Witness event into Primary; it MUST NOT create a second Witness event or silently abandon the event.

## 6. Primary and Witness interface requirements

Primary MUST expose atomic operations equivalent to:

- `prepareRootKeyRotation(statement, proofDigest, rotationId)`
- `finalizeRootKeyRotation(statement, verifiedWitnessEvent, rotationId)`
- `getRootKeyRotationState(trustedPartition)`

Primary's durable state MUST bind at least:
`activeRootKeyId`, `pendingRotationId`, `pendingNewRootKeyId`, `activationRevision`, `currentRevisionFloor`, `currentPayloadDigest`, `lastWitnessSequence`, `lastWitnessCheckpointDigest`, and `policyId`.

The Witness MUST expose atomic operations equivalent to:

- `appendRootKeyRotation(statement, proofBundle, rotationId)`
- `getCurrentCheckpoint(trustedPartition)`
- a verifiable current-head proof for exact retry and reconciliation.

Witness event fields MUST bind the same values as the statement plus event type, checkpoint version, witness sequence, predecessor digest, witness signing-key ID, and witness signature.

The Primary API MUST reject a root-key rotation if it would alter the revision floor, digest, partition, policy, or predecessor. The Witness API MUST reject a second event for the same rotation ID with changed bytes and MUST return the same logical event for an exact retry while it remains the current head; if superseded, it returns a verified current-head proof and does not authorize the old rotation response.

## 7. Crash and retry matrix

| Failure boundary | Permitted recovery |
|---|---|
| Before journal prepare | Start from validation; no state changed |
| After journal prepare, before Primary | Retry exact statement |
| Primary prepare response lost | Query/retry exact Primary CAS; no Witness call until Primary state is known |
| Primary pending, before Witness | Exact retry continues with the same rotation ID |
| Witness append response lost | Exact Witness retry; recover the same event or verified superseded head |
| Witness committed, Primary finalization unavailable | Freeze authorization; retry finalization against the exact signed Witness event |
| Primary finalization response lost | Read exact Primary state; idempotently finalize or reconcile |
| Journal finalization lost | Reconstruct from authoritative Primary and Witness states; journal alone cannot authorize |
| Primary restored below Witness event | Freeze; restore Primary forward from the exact independently verified event |
| Witness restored below Primary's committed event | Freeze; require independently retained checkpoint evidence and privileged recovery |
| Both stores restored below independent evidence | Freeze; no automatic re-enrollment or reset |
| Two rotations race from the same predecessor | At most one CAS succeeds; the loser is rejected as stale and must be explicitly re-admitted from a verified current head |
| Exact rotation ID reused with changed bytes | Reject collision; do not mutate either store |

No recovery procedure may decrement a sequence, lower a revision floor, delete an authority event, or re-activate a retired key.

## 8. Required A/B conformance vectors

Both implementations MUST execute the same language-neutral fixture against their actual orchestration code. At minimum:

1. valid old authorization + valid new proof + valid admin approval;
2. missing old signature;
3. invalid old signature;
4. missing new proof of possession;
5. invalid new proof of possession;
6. new key absent from Trust Bundle;
7. Trust Bundle digest/version mismatch;
8. admin approval absent, invalid, expired, or for a different statement digest;
9. activation revision equal to or below current floor;
10. changed registry ID or trust domain;
11. changed policy ID;
12. wrong predecessor digest or sequence;
13. Primary prepare succeeds, Witness unavailable;
14. Witness append succeeds, response lost, exact retry;
15. Witness append succeeds, Primary finalization fails, exact recovery;
16. exact duplicate rotation request;
17. same rotation ID with changed bytes;
18. two concurrent rotations against one predecessor;
19. old key attempts revision >= activation revision;
20. new key attempts revision < activation revision;
21. new key signs at/above activation before BOTH_COMMITTED;
22. floor and payload digest remain unchanged through rotation;
23. primary restore below Witness rotation event;
24. witness restore below Primary rotation event;
25. correlated restore below independently retained evidence;
26. historical verification of pre-activation snapshots with the old key;
27. retry after event has been superseded by a later authority event.

Each vector MUST assert Primary state, Witness state, journal state, active key selection, revision floor, payload digest, witness sequence, verifier state, authorization boolean, and incident classification. Deferred vectors remain `NOT_RUN`; they are not passes.

## 9. Explicit unresolved owner decisions

This contract does not silently select:

- administrative approval principals, threshold, and dual-control requirements;
- Trust Bundle root authority, distribution, rollback protection, and emergency revocation;
- emergency recovery authority and evidence-retention policy;
- Witness owner, provider, topology/quorum, administrative boundary, and availability SLO;
- key custody/HSM requirements and operational rotation cadence.

These decisions are hard gates before provider implementation or Production use. The current code-only/test-branch authorization does not approve any of them.

## 10. R0 acceptance checklist

- [ ] The contract preserves the existing partition key and revision floor.
- [ ] The contract is consistent with the parent state-machine rule: append-only `ROOT_KEY_ROTATED`, activation revision greater than current floor, and old/new signer threshold.
- [ ] Both signatures bind identical canonical statement bytes and use distinct domain separators.
- [ ] Trust Bundle and administrative approval are independent trust prerequisites.
- [ ] Primary and Witness operations are individually atomic and retry-idempotent.
- [ ] All uncertain/divergent states freeze authorization.
- [ ] A/B schema and vector parity is defined before runtime code changes.
- [ ] Owner-controlled decisions remain explicitly unresolved.

**R0 result:** contract authored for review. No runtime code, fixture, provider, or production resource changed. R1 is blocked until this contract is reviewed and accepted as the implementation baseline.
