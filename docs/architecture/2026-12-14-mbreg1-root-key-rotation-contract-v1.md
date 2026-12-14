# MBREG1 Root-Key Rotation Contract v1

**Date:** 2026-12-14  
**Status:** Normative design contract for experimental implementation; no provider qualification or production activation.  
**Parent:** MBREG1 witness transaction state machine and shared schema-v2 vector `root-key-rotation-preserves-floor`.  
**Scope:** Provider-neutral contract shared by Security Engine (Python A) and Cloud Connector (JavaScript B).  
**Out of scope:** Provider provisioning, live key custody, production trust-root changes, deployment, merge, or Main/Production mutation.

## 1. Security objective

Rotate the registry snapshot root key without creating a new monotonic partition, lowering or resetting the existing revision floor, breaking the witness checkpoint chain, or authorizing a snapshot while the two authorities disagree.

The rotation is an append-only, witnessed trust transition followed by a normal dual-authority snapshot advance at a predeclared activation revision. It is **not** an in-place mutation of a verifier's constructor key and it is **not** a distributed atomic transaction.

The only monotonic partition remains:

`(protocol, registry_id, trust_domain)`

`root_key_id`, `policy_id`, and key-bundle version are authenticated attributes, never partition dimensions.

## 2. Trust Bundle contract

A Trust Bundle is supplied through trusted verifier configuration, not from a snapshot, rotation request, registry response, or witness response.

Each bundle MUST contain:
- an immutable bundle identifier and strictly monotonic bundle version;
- the exact registry/trust-domain scope and protocol;
- a set of unique `rootKeyId -> public-key-bytes + key-algorithm + key-digest` entries;
- explicit key status (`ACTIVE`, `PREAUTHORIZED`, `RETIRED`, or `REVOKED`);
- a canonical bundle digest;
- an independently pinned bundle-signing authority or an equivalent out-of-band trust mechanism.

Rules:
1. The next root key MUST be present as `PREAUTHORIZED` before a rotation statement can be accepted.
2. A key ID is immutable: the same ID with different public-key bytes or algorithm is a hard rejection.
3. Bundle versions MUST NOT decrease. Same version with a different digest is equivocation and a hard rejection.
4. Unknown, revoked, malformed, weak/unsupported-algorithm, or scope-mismatched keys fail closed.
5. The bundle digest is computed from a versioned canonical encoding; JSON object insertion order, whitespace, and host-language serialization defaults MUST NOT affect it.
6. Trust Bundle update and root rotation are separate operations. A rotation request cannot smuggle a new key into trust.
7. Revocation and emergency compromise handling are separate protocols; this rotation contract MUST NOT silently treat a normal rotation as compromise recovery.

## 3. Canonical Rotation Statement

The immutable statement MUST bind at least:
- `protocol` and `rotationFormat`;
- `registryId` and `trustDomain`;
- `rotationId`;
- `oldRootKeyId` and `newRootKeyId`;
- old and new public-key digests;
- `trustBundleId`, `trustBundleVersion`, and `trustBundleDigest`;
- `policyId`;
- `expectedPredecessorCheckpointDigest` and `expectedPredecessorWitnessSequence`;
- `currentRevisionFloor` and `currentPayloadDigest`;
- `activationRevision`, which MUST equal `currentRevisionFloor + 1`.

The canonical bytes MUST use a versioned, deterministic encoding and a dedicated domain-separation label such as `MBREG1-ROOT-KEY-ROTATION-v1`. The rotation digest is SHA-256 over those exact bytes. `rotationId` is stable and derived from the scope plus canonical rotation digest; exact retry preserves it. A changed field produces a different digest and MUST NOT be treated as a retry.

### Required proofs

The exact same canonical statement bytes MUST be signed by:
1. the old root key, authorizing the transition; and
2. the new root key, proving possession.

The verifier independently checks both signatures against the corresponding keys in the already trusted bundle. The old signature MUST NOT authorize a key absent from the trusted bundle. The new proof MUST NOT be accepted as self-enrollment. Signature algorithms, key encodings, canonicalization test vectors, and domain separation MUST be pinned in the protocol implementation; algorithm negotiation from the request is forbidden.

Dual signatures do not by themselves mitigate a fully compromised old key. Trust Bundle authorization and independent bundle-signing authority remain required.

## 4. Rotation state machine

The protocol has these externally observable states:

| State | Meaning | Snapshot authorization |
|---|---|---|
| `STABLE_OLD` | Both authorities agree on the current floor and old key | Existing normal rules |
| `ROTATION_PREPARED` | Statement, bundle membership, signatures, floor and predecessor verified; no store mutation yet | No new snapshot authorization |
| `WITNESS_ROTATION_COMMITTED` | Witness appended `ROOT_KEY_ROTATED`; new key is pending at activation revision; floor is unchanged | Fail closed |
| `PRIMARY_ACTIVATION_COMMITTED` | Primary atomically advanced to activation revision using new key; witness snapshot advance is not yet verified | Fail closed |
| `BOTH_COMMITTED` | Primary and Witness agree on the exact activation snapshot and checkpoint | Yes, for the new key and exact current head |
| `STABLE_NEW` | The activation checkpoint is current; new key is active for new snapshots | Normal rules |
| `UNKNOWN` | A commit may have occurred but cannot be established | No |
| `RECONCILIATION_REQUIRED` | Primary, Witness, bundle, or journal disagree and exact retry cannot safely resolve it | No |
| `REJECTED` | Invalid proof, scope, policy, floor, predecessor, ID collision, or rollback | No |

A verifier MUST fail closed for new snapshot authorization from `ROTATION_PREPARED` through `PRIMARY_ACTIVATION_COMMITTED`. The current previously accepted snapshot may be retained as historical evidence, but it MUST NOT be represented as a newly authorized post-rotation snapshot.

## 5. Normative operation order

Assume the current accepted floor is revision N, digest D, current root `root-old`, and witness sequence S.

1. **Prepare locally (read-only):** validate trusted bundle version/digest, both keys, both signatures, exact scope/policy, current floor N/D, current witness head digest/sequence S, and `activationRevision = N + 1`.
2. **Freeze new authorization:** persist the exact rotation intent in the transaction journal. The journal is recovery metadata only, not anti-rollback authority.
3. **Witness rotation CAS:** call `rotateRootKey(statement, proofs)`. In one serialized durable operation, the Witness verifies its current predecessor and active old key, appends a signed `ROOT_KEY_ROTATED` event at sequence S+1, preserves revision N and digest D, and records the new key as pending for activation revision N+1. It MUST NOT reset or replace the floor.
4. **Verify witness event:** independently verify signature, domain separation, scope, old/new key IDs and digests, bundle digest/version, policy, floor N/D, activation revision N+1, predecessor digest/sequence, event sequence S+1, rotation ID and rotation digest.
5. **Primary activation CAS:** advance Primary using the first new-key snapshot at exactly revision N+1. The Primary MUST atomically persist revision, payload digest, and `rootKeyId = root-new` in the same transaction. The old floor N/D remains the predecessor; no reset or intermediate floor is allowed.
6. **Witness snapshot CAS:** advance Witness using the exact same new-key snapshot candidate, with predecessor equal to the verified rotation-event checkpoint at sequence S+1. Witness commits the activation snapshot at sequence S+2 and transitions the pending key to active only as part of this successful transition.
7. **Final verification:** verify both durable results, exact candidate tuple, rotation ID/digest, bundle identity, predecessor, sequence, checkpoint signature, and current-head fence. Persist `BOTH_COMMITTED` only after all checks.
8. **Activate:** expose `STABLE_NEW` only after the final journal state and current sequence fence are verified. The old key may validate historical records and the rotation event, but MUST NOT authorize snapshots at or after activation revision N+1.

This order intentionally matches the shared fixture: Witness rotation event first (sequence S+1, floor N/D unchanged), Primary activation snapshot second (revision N+1 with new key), Witness activation snapshot third (sequence S+2). The Witness event is not a snapshot revision advance.

## 6. Atomicity, idempotency, and crash recovery

There is no cross-store atomic commit. Each store MUST provide its own atomic compare-and-set boundary.

- Witness `rotateRootKey` is idempotent on exact `rotationId + rotationDigest`. Same ID with different digest is equivocation.
- A retry after lost Witness acknowledgement returns the same logical rotation event if it remains the current pending transition; it MUST NOT allocate another sequence.
- A later or conflicting rotation cannot supersede a pending rotation silently.
- Primary activation is idempotent on the exact full candidate tuple including `rootKeyId`; same revision with another digest or root key is equivocation.
- Witness activation is idempotent on the exact request ID and candidate. It MUST return the same current logical checkpoint, or a typed superseded/current-head proof; never an old checkpoint as current.
- Any changed predecessor, bundle digest/version, key ID, policy, revision, digest, or signature is not an exact retry.
- A crash after Witness rotation but before Primary activation leaves the system frozen and unauthorized. Recovery retries the exact same activation candidate; it MUST NOT roll back the Witness event or start a second rotation.
- A crash after Primary activation but before Witness activation leaves the system frozen and unauthorized. Recovery retries the exact same witness activation request.
- A timeout or uncertain commit is `UNKNOWN`, not failure and not success.
- A stale predecessor requires a separately verified current-head proof and an explicitly specified rebase policy. Rotation activation MUST NOT be silently rebased to a different activation revision.
- Restore of either store below the rotation event or activation checkpoint requires `RECONCILIATION_REQUIRED`; no automatic floor lowering, key rollback, or re-enrollment is permitted.
- If the Trust Bundle rolls back below the bundle version/digest bound by the witnessed rotation, normal authorization remains frozen until independently trusted bundle state is restored.

## 7. Mandatory invariants

1. Partition key is unchanged.
2. Revision floor never decreases and is never reset.
3. The current floor digest is preserved by the rotation event.
4. Witness sequence increases exactly once for the rotation event and once for the activation snapshot.
5. `activationRevision = priorFloor + 1`; no skipped or retroactive activation.
6. Primary stores `rootKeyId` atomically with revision and payload digest.
7. Witness binds old/new key IDs, bundle digest, policy, rotation ID/digest, floor, activation revision and checkpoint chain.
8. New key is preauthorized before the rotation request.
9. Both old-key authorization and new-key proof-of-possession are mandatory.
10. No new snapshot authorization while rotation is pending or uncertain.
11. Old key cannot authorize any snapshot at or after activation revision.
12. Exact retry never allocates a second logical rotation or sequence.
13. Same identifier with different content is rejected.
14. Journal state alone never authorizes.
15. A valid final state requires independent verification of both store outcomes and a current sequence fence.

## 8. Required A/B implementation tests

The Python and JavaScript suites MUST consume the same canonical fixture and assert the same externally visible outcomes.

### Trust Bundle and statement
- preauthorized new key accepted; absent/unknown/revoked key rejected;
- key ID reused with another public-key digest rejected;
- lower bundle version rejected; same version/different digest rejected;
- malformed canonical encoding, wrong domain separation, wrong scope or policy rejected;
- old signature invalid, new proof invalid, and cross-statement signature substitution rejected;
- changed statement with reused rotation ID rejected.

### Store atomicity and orchestration
- successful rotation preserves floor N/D and increments Witness sequence once;
- exact rotation retry returns the same event/sequence;
- Primary activation persists revision N+1, digest and new root ID atomically;
- Witness activation binds the rotation-event checkpoint as predecessor and advances sequence once;
- failure after each of the three store boundaries remains unauthorized and recovers only by exact retry;
- two competing rotations cannot both become active;
- old-key snapshot at/after activation revision is rejected;
- new-key snapshot before witnessed rotation is rejected;
- delayed old response cannot overwrite a newer sequence;
- primary-only, witness-only, and correlated restore cases fail closed;
- journal loss/corruption cannot authorize;
- A/B canonical statement, digest, rotation ID, and checkpoint bytes are byte-identical.

A passing test with in-memory stores establishes interface/state-machine behavior only. It does not establish real provider durability, signature custody, administrative independence, or production anti-rollback.

## 9. Fixture mapping and current limitations

The shared symbolic vector `root-key-rotation-preserves-floor` defines:
- initial Primary and Witness floor N=10, digest `digest-J`, sequence S=10, current root `root-old`;
- Witness `ROOT_KEY_ROTATED` event at sequence 11, preserving revision 10 and digest `digest-J`;
- Primary activation at revision 11 with `root-new`;
- Witness activation at sequence 12 with predecessor `checkpoint-key-rotation`;
- final authorization only after `BOTH_COMMITTED`.

The fixture's `rotationProof` label is symbolic and MUST NOT be treated as a real signature. Implementation must add deterministic cryptographic test keys and byte-level test vectors before claiming cryptographic conformance.

## 10. Explicit non-goals and release gates

This contract does not authorize:
- provisioning or selecting a live Witness provider;
- creating or rotating real root keys or production credentials;
- deploying Cloudflare resources or changing live Trust Bundles;
- merging stacked PRs or changing Main/Production;
- claiming production anti-rollback.

Release remains blocked until provider-backed atomicity/linearizability, independent administrative control, key custody, restore resistance, monitoring/quorum, exact-head CI, A/B cryptographic conformance and end-to-end sequence fencing are independently evidenced.
