# MBREG1 R3 Root Rotation Transaction Contract

**Date:** 2026-12-14  
**Status:** Proposed executable contract; test-only orchestration is the next implementation slice.  
**Depends on:** R1 validated Trust Bundle, R2 dual-signed Rotation Statement, R3 pinned-admin authorization, AT12 Witness transaction state machine.  
**Non-goals:** No live provider adapter, production key provisioning, deployment, merge, or root activation.

## 1. Authority inputs

The transaction builder accepts only:
- a validator-issued Trust Bundle;
- a process-branded R3 VerifiedAdminRotationAuthorization;
- a process-branded VerifiedWitnessHead obtained by verifying the complete signed Witness checkpoint over immutable canonical bytes.

The Witness head must bind: protocol, registry ID, trust domain, registry revision, payload digest, witness sequence, checkpoint digest, and currently active rootKeyId. The R2 oldRootKeyId MUST equal the active rootKeyId from that verified head. An ordinary object or a caller-supplied revision/digest is not sufficient.

The selected administrative authority remains one independently pinned Ed25519 key. The authorization digest is audit metadata and is not included in requestId derivation.

## 2. Root rotation event candidate

The canonical event candidate has exactly these fields:

| Field | Meaning |
|---|---|
| eventType | Literal ROOT_KEY_ROTATED |
| protocol, registryId, trustDomain | Existing immutable partition identity |
| revision | Current registry revision; MUST remain unchanged |
| payloadDigest | Current registry payload digest; MUST remain unchanged |
| requestId | R3 deterministic request ID |
| predecessorCheckpointDigest | Current verified Witness checkpoint digest |
| predecessorWitnessSequence | Current verified Witness sequence |
| rootKeyId | Currently active/old Root key ID |
| nextRootKeyId | R2 preauthorized next Root key ID |
| activationRevision | R3 authorized activation revision; strictly greater than current revision |
| rotationProofDigest | R2 Rotation Statement digest |
| adminAuthorizationDigest | Digest of the verified signed R3 admin authorization |
| policyId | Trusted pinned-admin rotation policy ID |

The event digest is:

~~~text
SHA-256(
  "MBREG1-ROOT-ROTATION-EVENT-v1\\0"
  || UTF8(JCS(eventCandidate))
)
~~~

The event candidate binds requestId, proof digest, admin authorization digest, previous checkpoint, sequence, and the exact old/new key transition. The R3 requestId remains intent-only to avoid circularity.

## 3. Primary / Witness / journal contract

Required injected interfaces:

- Primary: appendRootRotation(candidate) -> ACCEPTED | IDEMPOTENT | definitive rejection.
- Witness: appendRootRotation(candidate) -> ROTATED | IDEMPOTENT plus a signed ROOT_KEY_ROTATED checkpoint.
- Journal: begin, markPrimaryCommitted, markWitnessPending, markBothCommitted. It must bind requestId to the exact canonical event candidate bytes; same requestId with different bytes is a conflict.
- Checkpoint verifier: verify the complete signed checkpoint, including the event candidate, exact predecessor, sequence, revision, payload digest, key IDs, activation revision, policy, requestId, and Witness signer status.
- Current-head reader: return a newly verified process-branded Witness head.

Ordering is strictly Primary first, Witness second, journal state durable before each transition. Primary success alone never authorizes. Witness/checkpoint failure leaves PRIMARY_COMMITTED_WITNESS_PENDING and must not authorize. The journal is recovery metadata, not an authority.

## 4. Checkpoint invariants

The signed Witness checkpoint returned for the event MUST satisfy all of the following:
- eventType is ROOT_KEY_ROTATED;
- revision equals the predecessor registry revision;
- payloadDigest equals the predecessor payload digest;
- sequence equals predecessorWitnessSequence + 1;
- previousCheckpointDigest equals predecessorCheckpointDigest;
- rootKeyId equals the old/current Root key;
- nextRootKeyId, activationRevision, rotationProofDigest, adminAuthorizationDigest, policyId, and requestId exactly match the candidate;
- checkpointDigest is valid lowercase SHA-256 hex and the signature is independently verified.

The event does not create a new partition or reset a floor. The partition remains exactly (protocol, registryId, trustDomain).

## 5. Final sequence fence and activation schedule

After journal-confirmed BOTH_COMMITTED, the orchestrator MUST re-read and verify the current Witness head. It may return an activation schedule only if the current head still equals the event checkpoint by exact sequence and checkpoint digest. If a later event superseded it, return SUPERSEDED with authorization false; do not return a stale activation schedule.

A successful result contains only a proposed schedule:
- old Root remains eligible below activationRevision;
- next Root is eligible at or above activationRevision;
- current registry revision and payload digest remain unchanged by the rotation event.

This orchestrator does not mutate an active-root pointer. Downstream snapshot verification must enforce the activation schedule and monotonic Witness sequence.

## 6. Recovery and fail-closed outcomes

- NEW: no durable Primary commit is established.
- PRIMARY_COMMITTED_WITNESS_PENDING: Primary accepted; Witness event/checkpoint not yet proven.
- BOTH_COMMITTED: exact Primary and Witness event agreement plus valid signed checkpoint and journal confirmation.
- SUPERSEDED: event committed but no longer the current Witness head at the final fence; no authorization is returned.
- UNKNOWN / RECONCILIATION_REQUIRED: must remain unauthorized. Full operational handling remains a separate recovery implementation; no automatic reset or floor lowering.

Exact retry uses the same requestId and exact candidate bytes. Conflicting reuse is rejected. No retry may change the predecessor, activation revision, Root IDs, policy, proof digest, or admin authorization digest.

## 7. Required conformance tests

- valid rotation preserves revision and payload digest while sequence advances exactly one;
- active Witness root must equal R2 oldRootKeyId;
- nextRootKeyId and activationRevision match R2/R3 authorization;
- Primary rejection prevents Witness call;
- Witness outage or invalid checkpoint leaves pending and unauthorized;
- exact retry is idempotent and does not repeat Primary;
- same requestId with changed event bytes is rejected;
- checkpoint mismatch in any field is rejected;
- current-head mismatch after BOTH_COMMITTED returns SUPERSEDED, not authorization;
- missing verifier, missing journal, unbranded authorization/head, and malformed digest fail closed;
- no live provider or Production state is mutated by tests.

## 8. Release boundary

This contract is not proof of a provider-backed Witness. The first implementation may use fake stores and a test-only checkpoint verifier solely to exercise ordering, binding, retry, and sequence-fence semantics. It must not be described as production-ready until independent Witness signing, durability, recovery, and live adapter qualification are separately evidenced.
