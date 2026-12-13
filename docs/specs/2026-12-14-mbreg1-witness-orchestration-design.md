# MBREG1 Witness Orchestration — Implementation Design

**Date:** 2026-12-14  
**Status:** Approved architecture direction; implementation design submitted for owner review.  
**Scope:** Provider-neutral Python A-side and JavaScript B-side verifier orchestration on existing draft branches.  
**Out of scope:** Cloudflare/DO, Rekor, other provider provisioning, credentials/secrets, deployment, production activation, PR merge.

## 1. Objective

Compose the existing primary monotonic revision store with an independently administered witness. The verifier may authorize a registry snapshot only after it has verified durable, matching primary and witness outcomes for the exact trusted scope and candidate tuple. There is no distributed transaction or cross-provider atomicity claim.

## 2. Trust and identity model

The only monotonic partition key is:

`(protocol, registry_id, trust_domain)`

The following are signed checkpoint attributes, not partition dimensions: `root_key_id`, `policy_id`, revision, payload digest, request ID, witness sequence, predecessor checkpoint digest, and witness key ID. A root-key rotation must preserve the existing floor and chain.

All scope, policy, root-key, witness endpoint, and witness verification-key configuration is injected from trusted verifier configuration. None may be selected from an untrusted snapshot or request.

## 3. Canonical request and checkpoint

The provider-neutral request is an immutable, versioned value with:
- protocol and exact trusted partition key;
- root key ID and policy ID;
- positive safe-integer revision;
- lowercase SHA-256 digest of the exact canonical authenticated payload bytes;
- expected predecessor checkpoint digest (explicit genesis sentinel only for first enrollment);
- stable request ID;
- request schema/version and domain-separation label.

The request ID is stable across retries of the same exact request and changes only when a verified predecessor rebase changes the canonical request. Its derivation must be specified over canonical bytes and tested identically in Python and JavaScript; random retry IDs are forbidden.

A witness checkpoint must bind every request field plus witness sequence, predecessor digest, witness key ID, checkpoint format/version, and signature. A configured cryptographic verifier must validate signature, domain separation, key authorization, and every field before the checkpoint is trusted. Symbolic fixture labels are not cryptographic proof material.

## 4. Injected interfaces

A-side and B-side expose equivalent provider-neutral interfaces:
- primary store: atomic, durable compare-and-advance for the candidate and trusted scope;
- witness: `advance(request) -> typed signed checkpoint/result`;
- checkpoint verifier: validates witness signature and all bound fields using pinned trust configuration;
- transaction journal: durable append/transition record keyed by request ID and scope, with compare-and-set state transitions and sequence fencing.

Every dependency is mandatory for the authenticated path. Missing witness, verifier, or journal is a construction/configuration error; no implicit local-only success mode is allowed in the dual-authority path.

The journal is recovery metadata, not the anti-rollback authority. It must not be used to lower either store's floor or to authorize a candidate on its own. If journal durability or integrity is uncertain, fail closed.

## 5. Transaction sequence

1. Parse and canonicalize MBREG1; verify root signature, freshness, configured identity and policy.
2. Compute the exact canonical payload SHA-256 and immutable candidate tuple.
3. Derive canonical request bytes and stable request ID.
4. Persist `UNSEEN -> PRIMARY_COMMIT_PENDING` before calling Primary.
5. Call Primary atomic compare-and-advance. Only ACCEPTED/IDEMPOTENT are eligible to continue; rollback/equivocation reject.
6. Persist `PRIMARY_COMMITTED_WITNESS_PENDING` with the exact primary decision and request digest.
7. Call Witness advance with the exact request.
8. Verify the signed checkpoint and compare every scope, candidate, policy, predecessor, sequence and request binding.
9. Persist `BOTH_COMMITTED` only after both exact durable results are verified.
10. Return an authenticated snapshot only from the `BOTH_COMMITTED` state after a final sequence-fence check.

No state other than `BOTH_COMMITTED` authorizes. A successful Primary write alone never authorizes.

## 6. State and recovery rules

Externally observable states: `UNSEEN`, `PRIMARY_COMMIT_PENDING`, `PRIMARY_COMMITTED_WITNESS_PENDING`, `BOTH_COMMITTED`, `REJECTED`, `UNKNOWN`, and `RECONCILIATION_REQUIRED`.

- Crash/timeout before known Primary commit: mark or retain UNKNOWN; retry the exact request and resolve through idempotent Primary semantics.
- Primary committed, Witness unavailable or response lost: remain unauthorized; retry the exact same request ID. Never create a new logical request for a transport retry.
- Witness committed but response lost: exact retry must return the same current logical checkpoint, or SUPERSEDED plus a verified current head if a later checkpoint exists.
- Stale predecessor: accept PREDECESSOR_STALE only with a valid signed current-head proof; rebase the same candidate against that verified head using a new request ID. Unknown chain or invalid proof is rejected.
- Primary restored below intact Witness: reconcile Primary forward only from exact independently verified witnessed state; no rollback.
- Witness restored below Primary: lock normal advancement and enter RECONCILIATION_REQUIRED; require independent retained evidence and separately authorized recovery.
- Correlated restore of both stores without independent evidence: remain UNKNOWN; do not authorize or re-enroll.
- Any timeout, malformed result, signature mismatch, policy mismatch, storage exception, journal inconsistency, or sequence-fence failure: fail closed.

## 7. A/B parity and conformance

The same shared transaction fixture must be consumed by both implementations. The current 12 schema-v2 scenarios are symbolic state-machine vectors; they must not be described as real cryptographic vectors. Tests must independently assert Primary state, Witness state, journal state, verifier state, and authorization boolean.

Add implementation tests for:
- deterministic canonical request bytes and request ID parity;
- valid and invalid signed checkpoints, including every bound field;
- missing injected dependencies;
- crash at each boundary and exact retry;
- witness commit with lost acknowledgement and superseded replay;
- stale predecessor proof/rebase and chain mismatch;
- concurrent competing candidates and delayed old response sequence fencing;
- each restore/reconciliation direction;
- journal corruption, loss, and uncertain durability;
- Python/JavaScript fixture parity and negative cases.

Use deterministic test keys and real cryptographic signatures for signature verification tests. Provider test doubles prove interface behavior only, not production durability or administrative independence.

## 8. Failure and release gates

The implementation remains experimental and fail-closed. Production anti-rollback remains NOT ESTABLISHED until independently administered durable witness qualification, restore/recovery tests, external monitoring, operational ownership, cost approval, exact-head CI, and end-to-end integration evidence are complete.

No Main/Production changes, cloud resources, secrets, deployments, or merges are part of this design approval.

## 9. Known source-boundary mismatch to resolve during implementation

The A-side adapter currently imports MBTG1 envelope primitives and documents MBTG1 terminology in places while the cross-repository protocol is called MBREG1. The implementation must not silently rename or break the existing envelope contract. The design/adapter boundary must explicitly distinguish the existing envelope protocol identifier from the MBREG1 monotonic-witness transaction protocol identifier and add compatibility tests before changing any wire-level value.
