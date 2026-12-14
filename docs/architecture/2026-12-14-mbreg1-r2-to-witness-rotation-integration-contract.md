# MBREG1 R2 to Witness Root-Rotation Integration Contract

**Date:** 2026-12-14  
**Status:** Engineering integration review; not production-approved.  
**Scope:** Map the completed R2 dual-signature proof to the existing AT12/MBREG1 Primary + independent Witness transaction design.  
**Non-goals:** No key activation, Primary/Witness mutation, provider provisioning, deployment, or merge.

## 1. Executive finding

R2 is a cryptographic proof verifier, not yet a complete root-key rotation transaction.

R2 verifies:
- the currently ACTIVE root's authorization signature;
- the PREAUTHORIZED next root's proof-of-possession signature;
- binding to the validator-issued Trust Bundle ID, version, digest, protocol, registry, and trust domain;
- a pure proposed transition result with no state mutation.

The existing Witness transaction state machine defines a stronger append-only authority event, ROOT_KEY_ROTATED. That operation additionally requires an activation revision, policy identity, deterministic idempotency request ID, and separately approved administrative rotation authority. R2 v1 does not carry or verify all of those fields. Therefore R2 success MUST NOT be interpreted as a completed or activated root rotation.

## 2. Normative invariants to preserve

1. The monotonic partition key remains exactly (protocol, registry_id, trust_domain).
2. root_key_id and policy_id are checkpoint attributes, never partition-key dimensions.
3. Rotation MUST preserve the existing registry revision floor, current payload digest, witness sequence history, and predecessor checkpoint chain.
4. A new root MUST NOT sign registry snapshots before its authorized activation revision.
5. The old root remains the authorized signer below the activation revision; the new root is authorized only at or above it.
6. Only a verified, durably committed authority event may change the active-root schedule.
7. No cached, local-only, or primary-only success may authorize the new root.

## 3. R2-to-AT12 mapping

| R2 output / input | AT12 target | Integration rule |
|---|---|---|
| protocol | immutable partition identity | Must equal trusted verifier configuration |
| registry_id | immutable partition identity | Must equal trusted verifier configuration |
| trust_domain | immutable partition identity | Must equal trusted verifier configuration |
| old_root_key_id | currentRootKeyId | Must equal the currently active root at the authority event's linearization point |
| new_root_key_id | nextRootKeyId | Must be PREAUTHORIZED and distinct |
| bundle_digest | rotation proof context | Must remain bound to the exact validated bundle |
| statement_digest | rotationProof reference/digest | May identify the R2 proof, but is not a witness checkpoint |
| proposed_transition | proposal only | Must not mutate active-root state |
| absent in R2 v1 | activationRevision | Must be added to a separately versioned, signed rotation authorization contract |
| absent in R2 v1 | policyId | Must come from trusted policy and be signed/bound into the rotation request |
| absent in R2 v1 | requestId | Must be deterministic over the exact canonical request and predecessor |
| absent in R2 v1 | administrative authorization | Requires a separately approved authority policy and cryptographic verification |

## 4. Required R3 operation

The next implementation stage must be a separate append-only authority transaction, not an extension of the pure R2 verifier:

~~~text
rotateRootKey(
  identity = { protocol, registryId, trustDomain },
  currentRootKeyId,
  nextRootKeyId,
  activationRevision,
  rotationProof,
  policyId,
  administrativeAuthorization,
  expectedPreviousCheckpointDigest,
  requestId
)
~~~

Required semantics:
- Verify the R2 dual-signature proof and its exact Trust Bundle provenance.
- Verify the activation revision is strictly greater than the current witnessed registry revision.
- Verify the policy ID against trusted configuration; never accept it from an untrusted request.
- Verify administrative authorization independently from old/new root signatures.
- Derive a stable request ID from canonical, domain-separated request bytes including immutable identity, current/next key IDs, activation revision, policy ID, R2 proof digest, administrative authorization digest, and expected predecessor checkpoint digest.
- Commit the authority event through the existing Primary-first, Witness-second, journaled, idempotent flow.
- Verify both durable outcomes and the signed Witness checkpoint.
- Append ROOT_KEY_ROTATED, preserving registry revision and payload digest while incrementing witness sequence and checkpoint chain.
- Expose the new key as active only after the final BOTH_COMMITTED state and sequence-fence check.
- Exact retry returns the same logical event; conflicting or stale requests fail closed.

No cross-store distributed atomicity claim is permitted. The journal is recovery metadata, not an authority.

## 5. Required conformance cases before implementation can be called integrated

- valid old-root signature + valid new-root proof + valid administrative authorization;
- invalid or revoked old root;
- new root absent or not PREAUTHORIZED in the validated bundle;
- activation revision equal to or below current witnessed revision;
- policy mismatch;
- missing, invalid, expired, or insufficient administrative authorization;
- same request ID with changed canonical request;
- exact retry after Primary commit and Witness timeout;
- exact retry after Witness commit and lost response;
- old request replay after a later rotation event;
- concurrent competing rotations;
- stale predecessor and verified rebase;
- Primary restore below Witness;
- Witness restore below Primary;
- no new partition or genesis floor after rotation;
- old-root snapshot below activation revision and rejection at/above it;
- new-root snapshot below activation revision rejected and at/above it accepted only after BOTH_COMMITTED;
- delayed old checkpoint response cannot overwrite a newer witness sequence.

The shared conformance suite must assert Primary state, Witness state, journal state, active-root schedule, witness sequence, checkpoint chain, verifier state, and authorization result independently.

## 6. Open policy decision — administrative authority

The existing Witness design explicitly requires separately approved administrative rotation authority and leaves the exact dual-control principals open. The current R2 implementation has no administrative signing key, threshold, or authority source.

Do not invent an administrative key, principal, threshold, approval service, or recovery bypass. Before implementing this input, the owner must select the authority policy (for example, a pinned admin key or an M-of-N approval policy) and its independent custody/revocation model. Until then, R3 must fail closed and root rotation remains unactivated.

## 7. Integration status

- R1 Trust Bundle validator: implemented and exact-head CI verified.
- R2 dual-signature proof verifier: implemented and exact-head CI verified on both languages.
- R2 raw JSON boundary: duplicate-member, UTF-8, size, and depth controls implemented.
- R2 Python/JavaScript parity correction: strict numeric typing and 128-byte UTF-8 identifier limit tested.
- Shared R2 fixture: byte-identical across Security Engine, Cloud Connector, and Master_Brain.
- AT12 Primary/Witness state machine: design and earlier experimental orchestration slice exist; provider-backed independent Witness durability is NOT established.
- R3 root-rotation authority transaction: NOT IMPLEMENTED.
- Production root rotation / anti-rollback: NOT ESTABLISHED.

## 8. Release boundary

All implementation work remains on isolated draft branches. No PR merge, Main/Production change, key activation, cloud resource provisioning, secret creation, or deployment is authorized by this document.
