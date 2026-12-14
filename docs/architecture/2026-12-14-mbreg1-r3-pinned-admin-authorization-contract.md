# MBREG1 R3 Pinned Administrative Authorization Contract

**Date:** 2026-12-14  
**Status:** Approved design decision; implementation slice is non-production and fail-closed.  
**Decision:** One independently pinned Ed25519 administrative authorization key.  
**Scope:** Cryptographic authorization for a proposed MBREG1 root-key rotation.  
**Non-goals:** No real administrative key creation, custody provisioning, Primary/Witness writes, activation, deployment, merge, or Production mutation.

## 1. Decision and trust separation

The rotation authority is a single Ed25519 public key pinned in trusted local policy configuration, independent of both the old/new MBREG1 root keys and the Trust Bundle signer.

The admin key:
- authorizes only root-key rotation within one exact (protocol, registry_id, trust_domain) scope;
- is identified by a stable admin_key_id and bound to one trusted policy_id;
- is never selected from the request, Trust Bundle, R2 statement, or a caller-controlled endpoint;
- must be supplied by trusted configuration as a 32-byte Ed25519 public key;
- is accepted only while the trusted policy marks it enabled and not revoked;
- has independent custody, distribution, replacement, and revocation procedures outside this verifier.

A missing policy, disabled/revoked key, scope mismatch, key-ID mismatch, malformed key, or invalid signature MUST fail closed. There is no default key, development fallback, implicit trust, quorum fallback, or recovery bypass. Test suites generate ephemeral keys in memory; no test private key is shipped as a runtime default.

This choice does not imply a second human approver. The single pinned key is the selected administrative authority. Its real-world custody remains an operational approval gate.

## 2. R3 verifier boundary

R3 is a pure verifier/proposal builder. It accepts:
1. the R2 signed Rotation Statement and a validator-issued Trust Bundle;
2. a trusted pinned-admin policy object supplied by local configuration;
3. a process-branded VerifiedWitnessHead produced only after the configured Witness checkpoint-verification callback accepts the complete signed checkpoint;
4. the proposed activation revision and administrative signature.

It returns an immutable verified authorization proposal. It MUST NOT write Primary, Witness, journal, registry, key schedule, or active-root state. A successful R3 result is not a completed rotation.

The caller MUST obtain the current Witness head through an independently authenticated, signature-verified read path and pass immutable canonical checkpoint bytes to verify_witness_head / verifyWitnessHead. R3 accepts only a process-branded VerifiedWitnessHead and rejects ordinary mappings/objects. The branded head binds protocol, registry ID, trust domain, revision, payload digest, Witness sequence, checkpoint digest, and active rootKeyId. The injected callback receives immutable canonical checkpoint bytes and must verify the complete signed checkpoint, scope, sequence, predecessor chain, signer status, and trusted Witness source. The R2 oldRootKeyId must exactly match the active rootKeyId in that head. The current tests use an explicitly test-only callback; they do not establish provider-backed Witness verification or durability.

## 3. Canonical intent and deterministic request ID

The canonical intent has exactly these fields:

| Field | Rule |
|---|---|
| version | Integer exactly 1 |
| protocol, registry_id, trust_domain | Exact trusted partition identity |
| policy_id, admin_key_id | Exact values from trusted pinned-admin policy |
| old_root_key_id, new_root_key_id | Must match the verified R2 transition; distinct |
| activation_revision | Positive safe integer strictly greater than verified current Witness revision |
| bundle_digest | Exact validated Trust Bundle digest |
| rotation_statement_digest | Exact R2 statement digest |
| expected_previous_checkpoint_digest | Exact verified Witness head digest |

The deterministic request ID is:

~~~text
SHA-256(
  "MBREG1-ROOT-ROTATION-REQUEST-v1\0"
  || UTF8(JCS(intent))
)
~~~

The domain separator is the literal ASCII byte sequence ending in one NUL byte. JCS means the same restricted canonical JSON profile already used by R1/R2; integers must be safe integers, strings must be valid Unicode, and unknown/duplicate members are rejected.

**Circularity rule:** The request ID is computed from the intent only. It MUST NOT include the administrative signature or a digest of the signed authorization, because the administrative signature itself signs the request ID. The signature is verified after deriving the ID. The authorization signature digest is separately recorded in the eventual authority event/audit record.

## 4. Administrative authorization envelope

The exact envelope is:

~~~json
{
  "authorization": {
    "version": 1,
    "policy_id": "admin-policy-v1",
    "admin_key_id": "rotation-admin-1",
    "protocol": "MBREG1",
    "registry_id": "registry-a",
    "trust_domain": "security-gate",
    "old_root_key_id": "root-old",
    "new_root_key_id": "root-new",
    "activation_revision": 12,
    "bundle_digest": "<64 lowercase hex>",
    "rotation_statement_digest": "<64 lowercase hex>",
    "expected_previous_checkpoint_digest": "<64 lowercase hex>",
    "request_id": "<64 lowercase hex>"
  },
  "signature": "<canonical unpadded Base64URL Ed25519 signature>"
}
~~~

The authorization object must have exactly the fields shown. Its values must equal the locally reconstructed intent plus the derived request ID. The signed message is:

~~~text
"MBREG1-ROOT-ROTATION-ADMIN-AUTH-v1\0" || UTF8(JCS(authorization))
~~~

The signature must verify under the exact 32-byte public key pinned by trusted policy. The signature is 64 bytes, encoded as canonical unpadded Base64URL. The request cannot select or replace the policy or public key.

## 5. Trusted policy model

The verifier's trusted policy contains:
- policy_id;
- admin_key_id;
- raw 32-byte Ed25519 public key;
- exact protocol, registry ID, and trust domain;
- an explicit enabled/not-revoked state.

Policy configuration is out-of-band trusted input. The request cannot provide or override it. A policy update or key replacement is a separate administrative operation and must not be smuggled into a rotation request. Real custody, distribution, backup, and revocation are not implemented by this code slice.

## 6. R3 output and transaction boundary

A successful verifier result binds:
- verified R2 statement digest and Trust Bundle digest;
- old and next root key IDs;
- activation revision;
- trusted policy and admin key IDs;
- deterministic request ID;
- expected previous Witness checkpoint digest;
- administrative authorization signature digest.

The result means **administrative authorization verified**, not **root rotated**. The later AT12 transaction must append ROOT_KEY_ROTATED through the existing Primary-first, Witness-second journaled idempotent flow. It must preserve partition key (protocol, registry_id, trust_domain), revision floor, payload digest, witness sequence, and predecessor checkpoint chain. The new root becomes eligible only after verified BOTH_COMMITTED and the sequence fence.

No cross-store distributed atomicity claim is allowed. The journal is recovery metadata, not authority.

## 7. Required negative and adversarial tests

- absent, disabled, revoked, wrong-scope, wrong-policy, or wrong-key-ID admin policy;
- malformed or non-Ed25519 public key; invalid, non-canonical, or wrong-length signature;
- altered admin authorization field, signature, request ID, or domain separator;
- wrong old/new root IDs, bundle digest, R2 statement digest, or predecessor checkpoint;
- activation revision equal to or below current Witness revision;
- boolean, float, unsafe integer, negative, or zero activation revision;
- unknown/duplicate JSON members, malformed UTF-8, oversized input, excessive nesting;
- Unicode normalization/encoding and Base64URL canonicality edge cases;
- exact retry produces the same request ID;
- changed intent produces a different request ID;
- signature changes do not change request ID but must independently verify;
- no Primary/Witness/journal mutation on success or failure.

## 8. Integration and release status

- R1 and R2 remain separate, exact-head tested verifiers.
- This R3 slice adds only a pure admin-authorization verifier and shared conformance material.
- The verified Witness-head read adapter and Primary/Witness transaction are not implemented by this slice.
- No live admin public key is configured.
- No private key, provider resource, secret, or credential is created.
- No root activation, deployment, merge, or Production mutation is authorized.
