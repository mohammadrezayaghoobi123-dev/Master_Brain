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
- Derive a stable request ID from canonical, domain-separated rotation intent bytes including immutable identity, current/next key IDs, activation revision, policy ID, pinned admin key ID, R2 proof digest, and expected predecessor checkpoint digest. The admin signature binds the derived request ID; its signature digest is recorded separately in the authority event to avoid a circular dependency.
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

## 6. Administrative authority decision — resolved for the verifier contract

The owner selected one independently pinned Ed25519 administrative authorization key. The key is separate from the old/new Root keys and the Trust Bundle signer; it is scoped by trusted policy and must fail closed when missing, disabled, revoked, or mismatched. No M-of-N fallback or second-human approval is implied.

The exact R3 verifier contract, canonical authorization envelope, deterministic request-ID construction, trust separation, and test-only fixture are specified in `docs/architecture/2026-12-14-mbreg1-r3-pinned-admin-authorization-contract.md`. Real key custody, provisioning, and revocation remain out-of-band operational gates. No live key is configured.

## 7. Integration status

- R1 Trust Bundle validator: implemented and exact-head CI verified.
- R2 dual-signature proof verifier: implemented and exact-head CI verified on both languages.
- R2 raw JSON boundary: duplicate-member, UTF-8, size, and depth controls implemented.
- R2 Python/JavaScript parity correction: strict numeric typing and 128-byte UTF-8 identifier limit tested.
- Shared R2 fixture: byte-identical across Security Engine, Cloud Connector, and Master_Brain.
- AT12 Primary/Witness state machine: design and earlier experimental orchestration slice exist; provider-backed independent Witness durability is NOT established.
- R3 root-rotation authority transaction: NOT IMPLEMENTED.
- Production root rotation / anti-rollback: NOT ESTABLISHED.

## 7.1 R3 administrative authorization implementation boundary

The pinned-key decision is now recorded in the R3 contract. R3 remains a pure authorization verifier until a separately authenticated Witness-head reader and the append-only Primary/Witness transaction are implemented. A successful R3 verifier result MUST NOT be treated as a rotation event or key activation.

## 8. Release boundary

All implementation work remains on isolated draft branches. No PR merge, Main/Production change, key activation, cloud resource provisioning, secret creation, or deployment is authorized by this document.
