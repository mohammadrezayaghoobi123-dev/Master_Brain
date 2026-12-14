# MBREG1 R4 Snapshot Root-Selection Gap Analysis

**Date:** 2026-12-14  
**Status:** Option A approved. R4 schedule reconstruction and application-level snapshot Schema v2 root selection are implemented in stacked Draft PRs #25/#26 (Python) and #698/#699 (JavaScript), with exact-head unit CI passing. Real Witness provider qualification and Production anti-rollback remain NOT ESTABLISHED.  
**Depends on:** R1 Trust Bundle validation, R2 dual-signed Rotation Statement, R3 pinned-admin authorization, R3 ROOT_KEY_ROTATED transaction candidate, AT12 Witness state machine.  
**Release boundary:** No merge, deployment, key provisioning, activation, provider selection, or Production mutation.

## 1. Finding

The current registry snapshot verifier is pinned to one Ed25519 public key at verifier construction. It does not consume an R3 activation schedule and cannot safely switch between old and new Root keys by registry revision.

### Python evidence

File: `scripts/registry_snapshot_adapter.py`

- `AuthenticatedRegistryAdapter.__init__` accepts one `root_public_key_raw` and stores a byte copy in `self._root_public_key_raw`.
- `_verify_envelope` accepts the current four-segment `mbreg1.{revision}.{payload}.{signature}` envelope.
- Schema version 1 has exactly `schema_version`, `revision`, `generated_at`, and `records`; it has no signed `root_key_id`.
- Signature verification always calls `_verify_ed25519(self._root_public_key_raw, ...)`.
- The optional `witness_transaction.root_key_id` is used as trusted metadata when constructing the monotonic candidate. It does not select the key used to verify the snapshot signature.

### JavaScript evidence

File: `cloud-engineering-connector/security-gate-registry-snapshot.js`

- `createAuthenticatedRegistryVerifier` copies one `rootPublicKeyRaw` into `pinnedRootKey`.
- `verifyRegistrySnapshot` accepts the current four-segment `mbreg1.{revision}.{payload}.{signature}` envelope.
- Schema version 1 has exactly `schema_version`, `revision`, `generated_at`, and `records`; it has no signed `root_key_id`.
- Signature verification imports and uses the same `pinnedRootKey` for every snapshot.
- The optional `witnessTransaction.rootKeyId` is used in the monotonic candidate only; it is not the signature-key selector.

### Consequence

The R3 transaction orchestrator can return a proposed `activationSchedule`, but the current snapshot-verification path cannot consume it. Replacing the configured static key manually would bypass the required revision fence and would not establish old/new key eligibility or downgrade resistance.

R3 must therefore remain test-only and non-activating until R4 is specified and implemented.

## 2. Required R4 security invariants

1. Root selection is based on a signed key identifier in the snapshot payload and a process-verified activation schedule. A request or payload may name a key only as a selector into trusted key material; it may never supply trusted public-key bytes.
2. The activation schedule is accepted only after validating the exact `ROOT_KEY_ROTATED` event, its Primary/Witness/journal outcome, and independently verified Witness evidence.
3. For a schedule `oldRootKeyId -> nextRootKeyId` at `activationRevision`:
   - revisions below the activation revision MUST use the old Root;
   - revisions at or above the activation revision MUST use the next Root;
   - the old Root MUST NOT authorize a snapshot at or above the activation revision;
   - the next Root MUST NOT authorize a snapshot below the activation revision.
4. The immutable monotonic partition remains exactly `(protocol, registryId, trustDomain)`. Root rotation must not create a new floor, change the payload digest of an existing revision, or reset the Witness sequence.
5. The selected key must be found in a validator-issued Trust Bundle or another explicitly trusted key set. Algorithm must remain Ed25519 and key IDs must be unique and scope-bound.
6. If the verifier cannot prove the activation schedule, current Witness state, or required key membership, it fails closed. It must not fall back to the old static key or accept an unbound new key.
7. A verifier restart must be able to reconstruct the same schedule from independently verifiable evidence. A process-local brand alone is not durable authority.
8. Once a verifier is operating under an activated schedule, it must reject legacy schema-v1 snapshots unless a separately specified, explicit migration policy authorizes them. No implicit schema downgrade is allowed.

## 3. Approved wire-format boundary — Option A controlled migration

Proposed schema version 2 adds a mandatory `root_key_id` field to the signed payload:

```json
{
  "schema_version": 2,
  "revision": 123,
  "generated_at": 1797260000,
  "root_key_id": "root-2026-b",
  "records": []
}
```

The example is illustrative only; it is not a production fixture.

The v2 signature domain should be distinct from v1, for example:

```text
MB-SECURITY-GATE-REGISTRY-SNAPSHOT-V2\0
```

The existing `mbreg1` protocol envelope prefix may remain, but the schema version and domain separator must be explicit and consistently checked in both languages. The verifier may parse the canonical payload to obtain `root_key_id`, but it must resolve that ID only against trusted, validator-issued key material and the verified activation schedule before verifying the signature.

**Approved migration rule (Option A):** schema v1 is accepted only by an explicitly configured legacy single-root verifier with no active rotation schedule. A verifier configured to consume an R3/R4 schedule MUST reject schema v1 before signature verification and MUST NOT fall back to the legacy pinned root. Schema v2 is the new path and requires signed `root_key_id`, the V2 domain separator, Trust Bundle key lookup, and the activation-revision fence. The decision and implementation sequence are recorded in `2026-12-14-mbreg1-r4-controlled-migration-decision.md`.

## 4. Activation-schedule provenance gap

The current R3 transaction result exposes a plain result object and a plain mapping for `activationSchedule`. Those values are not yet a durable, process-branded R4 authority object.

R4 needs a reconstruction/verification interface that establishes all of the following before a schedule can be consumed:

- process-verified R3 admin authorization and exact R2 proof;
- exact candidate bytes and deterministic request ID;
- Primary commit result;
- journal-confirmed `BOTH_COMMITTED` for the same candidate;
- signed `ROOT_KEY_ROTATED` checkpoint with all candidate fields;
- Witness signer and checkpoint-chain authenticity;
- proof that the rotation event remains in the verified Witness history and has not been rolled back by restore;
- old/new public-key material from the trusted key set;
- immutable schedule fields bound to protocol, registry, trust domain, policy, activation revision, event sequence, and checkpoint digest.

A one-time final-head check during R3 orchestration is not, by itself, proof that the event remains in the Witness history after a process restart or a later checkpoint. R4 must define how the verifier re-reads the event and establishes its inclusion/continuity against independently retained current Witness evidence.

## 5. Required cross-language conformance cases

- schema-v2 canonical bytes and digest are identical in Python and JavaScript;
- a valid old Root is accepted strictly below the activation revision;
- the old Root is rejected at and above the activation revision;
- a valid next Root is rejected below the activation revision;
- the next Root is accepted at and above the activation revision;
- unknown, untrusted, revoked, wrong-scope, or algorithm-substituted key IDs are rejected;
- changing `root_key_id` without re-signing is rejected;
- changing the signature while retaining the key ID is rejected;
- schema-v1 downgrade is rejected when an activation schedule is configured;
- a forged or stale activation-schedule object is rejected;
- a Witness restore below the independently retained rotation event fails closed;
- schedule reconstruction after process restart yields the same exact schedule or remains unauthorized;
- old/new root selection never changes the existing monotonic partition or revision floor.

## 6. Open architecture decisions / external evidence

The following cannot be solved by local unit tests alone:

- Which independently operated Witness service provides signed event retrieval, checkpoint-chain proofs, current-head reads, and durable restore-resistant evidence?
- What is the documented consistency/linearizability contract for Witness append and read?
- How is Witness administrative independence from Primary and the Root/Trust Bundle authorities evidenced?
- What retained evidence allows detection if both Primary and Witness are restored to an older common point?
- What explicit migration procedure handles legacy schema-v1 snapshots without creating a key-selection downgrade path?

No provider is selected in this document. Cloudflare Durable Objects, local SQLite, or a test callback must not be described as an independent anti-rollback Witness.

## 7. Gate

This document is a gap analysis and proposed R4 boundary only. Do not change the schema-v1 runtime, add a static new Root key, create live keys, activate the R3 schedule, provision a provider, deploy, merge, or modify Production until the R4 contract is reviewed and the provider/evidence boundary is specified.

**Current status:** R1/R2/R3 application-level test slices exist. R3 transaction orchestration is test-only. Option A is approved and recorded. R4 schedule reconstruction exists in Python/JS PRs #25/#698. Schema v2, root selection, V2 domain separation, v1 downgrade rejection in rotation-aware mode, branded no-rotation state, revision fence, and shared cross-language canonical vector are implemented in stacked PRs #26/#699; exact-head unit CI passed. Tests use deterministic fake providers only. Real provider qualification, independent Witness failure domain, crash/restore/PITR resistance, active-root pointer update, and end-to-end Production anti-rollback remain **NOT ESTABLISHED**.
