# MBREG1 Trust Bundle — R1 Contract v1

**Status:** R1 design contract; documentation/test branch only.  
**Parent:** R0 atomic root-key rotation contract.  
**Branch:** `security/mbreg1-trust-bundle-r1-20261215`  
**Purpose:** Define the exact, provider-neutral Trust Bundle payload and verification boundary consumed by MBREG1 root-key rotation.  
**Non-goals:** Selecting/provisioning a Trust Bundle authority, implementing key custody, publishing bundles, changing runtime verifiers, or activating any key in Production.

## 1. Security boundary

A Trust Bundle is a signed, versioned declaration of keys that may be considered for a precisely scoped MBREG1 authority role. It is not self-authenticating.

A verifier MUST obtain its Trust Bundle signing-authority trust anchor from configuration established independently of the bundle being verified. A bundle MUST NOT introduce, replace, or authorize its own signing authority. The authority identity, public key fingerprint, permitted signature algorithm, and allowed scope are pinned outside the bundle.

A Trust Bundle MUST NOT be accepted merely because:
- its JSON parses;
- its signature is internally consistent with a key included in that same bundle;
- its version is greater than a value supplied by the request;
- its key record names the expected `rootKeyId`; or
- a rotation statement refers to its digest.

If the pinned authority or its policy is absent, ambiguous, expired, revoked, or outside the requested scope, validation fails closed.

## 2. Version 1 envelope and payload

The signed envelope consists of:
1. `payload`: the exact Trust Bundle object defined below;
2. `signature`: detached signature over the domain-separated canonical payload bytes.

The payload has exactly these top-level fields:

| Field | Type | Rule |
|---|---|---|
| `schemaVersion` | integer | Exactly `1` |
| `bundleId` | string | Stable authority-assigned identifier; ASCII, 1–128 chars |
| `version` | integer | Positive safe integer; strictly monotonic within the pinned authority and scope |
| `authorityId` | string | Must equal the independently pinned authority ID |
| `scope` | object | Exact `protocol`, `registryId`, and `trustDomain`; no wildcards |
| `issuedAt` | integer | UTC epoch seconds |
| `expiresAt` | integer | UTC epoch seconds, strictly greater than `issuedAt` |
| `keys` | array | Non-empty, unique `keyId` entries |
| `policyId` | string | Exact policy identifier pinned by verifier configuration |

Unknown fields, duplicate JSON object members, missing fields, null values, non-finite numbers, unsafe integers, and non-canonical encodings MUST be rejected. The canonicalization algorithm MUST be the MBREG1 cross-language canonical JSON profile; implementations MUST NOT silently normalize ambiguous Unicode or accept multiple byte encodings for the same logical payload.

## 3. Key record

Each key record has exactly:

| Field | Type | Rule |
|---|---|---|
| `keyId` | string | Unique within the bundle; ASCII, 1–128 chars |
| `algorithm` | string | Version 1 permits exactly `Ed25519` |
| `publicKey` | string | Canonical unpadded Base64URL encoding of exactly 32 raw public-key bytes |
| `fingerprint` | string | Lowercase hex SHA-256 of the decoded raw public-key bytes |
| `role` | string | Version 1 permits exactly `MBREG1_ROOT` |
| `status` | string | `PREAUTHORIZED`, `ACTIVE`, or `REVOKED` |
| `notBefore` | integer | UTC epoch seconds |
| `notAfter` | integer | UTC epoch seconds, strictly greater than `notBefore` |
| `scopes` | array | One or more exact registry/trust-domain scope pairs |

A key record MUST NOT contain private key material, secret references, inline certificates, arbitrary algorithm parameters, or executable policy.

The same `keyId` MUST NOT identify different public-key bytes within one bundle. A fingerprint MUST be recomputed from decoded bytes; a supplied fingerprint is never trusted by itself. Two different key IDs with the same public-key fingerprint MUST be rejected unless a future version explicitly defines a safe alias model.

For root-key rotation, the new key MUST have role `MBREG1_ROOT`, status `PREAUTHORIZED`, and be valid at the `issuedAt` timestamp in the R0 rotation statement (`notBefore <= issuedAt < notAfter`). Its scope MUST match the exact statement scope. The `activationRevision` is the registry revision carried by the R0 rotation statement and MUST be greater than the current registry revision floor, as required by R0. It is not a timestamp and MUST NOT be compared with key validity timestamps. A `REVOKED` key is never eligible. An `ACTIVE` key is eligible only when it matches the currently verified active-root state; status alone cannot activate it.

## 4. Scope and applicability

The bundle scope MUST exactly match the trusted verifier partition:
`(protocol, registryId, trustDomain)`.

Every key's scope list MUST contain the exact `(registryId, trustDomain)` pair being verified. Wildcards, prefix matching, case folding, implicit aliases, and fallback to another trust domain are forbidden.

The bundle's `policyId` MUST equal the policy identifier from trusted verifier configuration and the rotation statement. The request MUST NOT select a weaker policy or broaden scope.

## 5. Signature profile

The pinned authority signs the canonical payload bytes using the authority signature algorithm pinned in verifier configuration. Version 1 implementations MUST support Ed25519 authority signatures; a verifier MAY support no other algorithm unless explicitly enabled by separately pinned policy.

The signed message is:

`MBREG1-TRUST-BUNDLE-AUTH-V1\0 || canonicalPayloadBytes`

The envelope signature is detached and encoded as canonical unpadded Base64URL. Verification MUST use the independently pinned authority public key, never a key selected from the payload.

The digest referenced by an R0 rotation statement is SHA-256 over the exact canonical payload bytes, not the envelope bytes, transport representation, or signature bytes. The signature is verified separately. This keeps the payload identity stable if an authority re-signs the same payload under an allowed key.

## 6. Version and rollback rules

The verifier MUST compare the candidate bundle version with a trusted, durable version floor associated with the pinned authority and exact scope.

- Candidate version lower than the verified floor: reject as rollback.
- Candidate version equal to the floor and identical payload digest: idempotent acceptance, subject to validity and revocation checks.
- Candidate version equal to the floor with a different digest: reject as equivocation.
- Candidate version greater than the floor: accept only after authority signature, scope, policy, validity, schema, key uniqueness, and key material checks pass; then advance the authoritative version floor atomically.
- Missing or uncertain version-floor evidence: fail closed; do not initialize a new floor from the candidate bundle.

The bundle itself, local cache, journal, object-store timestamp, or transport ETag is not an anti-rollback authority. The exact owner/provider of the independent monotonic version floor remains an R1 exit gate and is not selected by this document.

## 7. Rotation admission rules

Before R0 rotation admission, the verifier MUST establish all of the following from trusted state:

1. The bundle signature is valid under the independently pinned Trust Bundle authority.
2. The bundle payload digest and version match the verified bundle head.
3. The bundle scope and policy exactly match verifier configuration.
4. The old key ID and fingerprint match the current active-root state.
5. The new key ID and fingerprint match exactly one `PREAUTHORIZED` record.
6. Both keys are valid at the R0 rotation statement's `issuedAt` timestamp (`notBefore <= issuedAt < notAfter`); the `activationRevision` is evaluated only against the registry revision floor, never against timestamps. Both keys authorize the exact statement scope.
7. The new key algorithm is permitted by the pinned policy.
8. Neither key is revoked at the verified bundle head.
9. The R0 rotation statement binds the exact bundle version and payload digest.

A rotation request MUST NOT cause the bundle version floor to advance, alter key status, add a key, revoke a key, or change the pinned authority. Bundle publication and root-key rotation are separate authority operations.

## 8. Revocation and expiry behavior

A verifier MUST reject an expired bundle and MUST reject a bundle that is not yet valid. It MUST NOT fall back to a cached older bundle when the latest verified head is revoked, expired, unavailable, or ambiguous.

A revoked key MUST NOT be used for new signatures or new rotations. Historical signature verification is a separate policy decision: retaining historical public key bytes does not make a revoked key active. The verifier MUST distinguish historical verification from authorization of new snapshots.

Emergency revocation semantics, propagation SLO, and recovery authority remain unresolved owner decisions. Until those are approved, the implementation MUST freeze authorization when it cannot establish current revocation state.

### Semantic constraints not expressible by JSON Schema alone

The structural schema is a first-pass shape check, not the acceptance oracle. Before any version-floor mutation, the verifier MUST additionally enforce:

- `issuedAt < expiresAt`; the bundle is valid at verification time and at the rotation statement's `issuedAt`. A statement issued outside the bundle validity interval is rejected.
- For every key, `notBefore < notAfter`; the key is valid at the statement's `issuedAt`. The activation threshold is a registry revision and MUST NOT be compared with epoch timestamps.
- `keyId` values are unique across the complete key array; decoded public-key fingerprints are also unique. JSON Schema `uniqueItems` is insufficient for these semantic uniqueness rules.
- Every key scope is an exact member of the bundle's declared scope. The requested partition must equal the bundle scope exactly; no wildcard or fallback is permitted.
- The old active key record must match the authoritative active-root ID and fingerprint. A replacement key must be exactly one `PREAUTHORIZED` record; its record cannot itself change the active-root state.
- The detached signature is exactly 64 decoded bytes; each public key is exactly 32 decoded bytes; both encodings must round-trip to the same canonical unpadded Base64URL string.
- Duplicate JSON object members MUST be detected from the raw input bytes before parsing into a map/object. A conventional JSON parser that silently keeps the last duplicate member is non-conforming.
- The payload digest is SHA-256 over the exact canonical payload bytes. Re-serialization after lossy parsing MUST NOT be used to manufacture the signed bytes.

A failed semantic check MUST leave the durable Trust Bundle version floor unchanged.

## 9. Error classification

Implementations MUST return stable, non-secret classifications at minimum:

- `TRUST_BUNDLE_MISSING`
- `TRUST_BUNDLE_AUTHORITY_UNPINNED`
- `TRUST_BUNDLE_SIGNATURE_INVALID`
- `TRUST_BUNDLE_SCOPE_MISMATCH`
- `TRUST_BUNDLE_POLICY_MISMATCH`
- `TRUST_BUNDLE_EXPIRED`
- `TRUST_BUNDLE_NOT_YET_VALID`
- `TRUST_BUNDLE_VERSION_ROLLBACK`
- `TRUST_BUNDLE_VERSION_EQUIVOCATION`
- `TRUST_BUNDLE_VERSION_UNKNOWN`
- `TRUST_BUNDLE_SCHEMA_INVALID`
- `TRUST_BUNDLE_KEY_DUPLICATE`
- `TRUST_BUNDLE_KEY_FINGERPRINT_MISMATCH`
- `TRUST_BUNDLE_KEY_NOT_PREAUTHORIZED`
- `TRUST_BUNDLE_KEY_REVOKED`
- `TRUST_BUNDLE_KEY_OUT_OF_SCOPE`
- `TRUST_BUNDLE_REFERENCE_MISMATCH`

Errors MUST NOT expose private key material, bearer credentials, secret store paths, or raw authorization tokens.

## 10. Required R1 conformance vectors

The shared A/B fixture MUST eventually cover:

1. valid authority signature and exact pinned authority;
2. self-signed bundle with unpinned embedded authority;
3. authority signature tampering;
4. payload changed after signing;
5. unknown or duplicate top-level field;
6. duplicate JSON member;
7. non-canonical Base64URL public key;
8. public key length not equal to 32 bytes;
9. fingerprint mismatch;
10. duplicate key ID;
11. duplicate public-key fingerprint under different IDs;
12. wildcard or wrong key scope;
13. wrong registry/trust domain/policy;
14. unsupported algorithm or role;
15. PREAUTHORIZED new key accepted for rotation admission;
16. ACTIVE key not accepted as a replacement absent active-state match;
17. REVOKED key rejected;
18. not-yet-valid and expired bundle/key;
19. version lower than floor;
20. equal version/equal digest idempotency;
21. equal version/different digest equivocation;
22. higher valid version advances floor exactly once;
23. higher version with invalid signature does not mutate floor;
24. missing/uncertain floor fails closed;
25. cache rollback after a newer verified head;
26. R0 statement references wrong bundle digest/version;
27. exact retry after authority re-signs an identical payload.

Every vector MUST assert validation classification, selected active/preauthorized key, trusted version floor before/after, bundle digest, verifier authorization, and whether any durable mutation occurred. Deferred vectors remain `NOT_RUN`, never passes.

### Exact vector-to-classification mapping

Every declarative vector maps to exactly one expected result. Rejections use the stable classification codes above; `VALID`, `IDEMPOTENT`, and `ACCEPT_AND_ADVANCE_FLOOR` are non-error outcomes and do not authorize snapshots or root-key activation.

| Vector ID | Expected result |
|---|---|
| `valid-pinned-authority` | `VALID` |
| `self-signed-unpinned-authority` | `TRUST_BUNDLE_AUTHORITY_UNPINNED` |
| `authority-signature-tamper` | `TRUST_BUNDLE_SIGNATURE_INVALID` |
| `payload-mutated-after-signing` | `TRUST_BUNDLE_SIGNATURE_INVALID` |
| `unknown-top-level-field` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `missing-required-field` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `null-required-field` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `non-finite-number` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `unsafe-integer` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `duplicate-json-member` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `noncanonical-base64url-public-key` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `public-key-length-not-32-bytes` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `fingerprint-mismatch` | `TRUST_BUNDLE_KEY_FINGERPRINT_MISMATCH` |
| `duplicate-key-id` | `TRUST_BUNDLE_KEY_DUPLICATE` |
| `duplicate-key-fingerprint` | `TRUST_BUNDLE_KEY_DUPLICATE` |
| `wildcard-or-wrong-key-scope` | `TRUST_BUNDLE_KEY_OUT_OF_SCOPE` |
| `wrong-bundle-scope` | `TRUST_BUNDLE_SCOPE_MISMATCH` |
| `wrong-bundle-policy` | `TRUST_BUNDLE_POLICY_MISMATCH` |
| `unsupported-algorithm` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `unsupported-key-role` | `TRUST_BUNDLE_SCHEMA_INVALID` |
| `preauthorized-new-key` | `VALID` |
| `active-key-not-current-active-root` | `TRUST_BUNDLE_KEY_NOT_PREAUTHORIZED` |
| `revoked-key` | `TRUST_BUNDLE_KEY_REVOKED` |
| `bundle-or-key-not-yet-valid` | `TRUST_BUNDLE_NOT_YET_VALID` |
| `bundle-or-key-expired` | `TRUST_BUNDLE_EXPIRED` |
| `version-below-floor` | `TRUST_BUNDLE_VERSION_ROLLBACK` |
| `equal-version-equal-digest` | `IDEMPOTENT` |
| `equal-version-different-digest` | `TRUST_BUNDLE_VERSION_EQUIVOCATION` |
| `higher-valid-version` | `ACCEPT_AND_ADVANCE_FLOOR` |
| `higher-version-invalid-signature` | `TRUST_BUNDLE_SIGNATURE_INVALID` |
| `missing-or-uncertain-floor` | `TRUST_BUNDLE_VERSION_UNKNOWN` |
| `stale-cache-after-newer-head` | `TRUST_BUNDLE_VERSION_ROLLBACK` |
| `rotation-references-wrong-bundle-digest` | `TRUST_BUNDLE_REFERENCE_MISMATCH` |
| `rotation-references-wrong-bundle-version` | `TRUST_BUNDLE_REFERENCE_MISMATCH` |
| `identical-payload-authority-resigned` | `IDEMPOTENT` |
| `bundle-missing` | `TRUST_BUNDLE_MISSING` |

## 11. Unresolved owner decisions and R1 exit gates

The following remain explicit hard gates:
- identity and custody of the Trust Bundle authority signing key;
- independent monotonic version-floor provider and administrative boundary;
- authority key rotation and emergency revocation process;
- bundle distribution, availability, caching, and freshness SLO;
- administrative approval principals/threshold binding into R0;
- key custody/HSM and audit retention requirements.

R1 is a contract milestone only. It does not authorize runtime implementation until the owner decisions that affect trust establishment and rollback protection are resolved. No provider, account, namespace, credential, deployment, merge, or Production state is selected or changed by this document.

## 12. R1 acceptance checklist

- [ ] Bundle is not self-authenticating; authority is independently pinned.
- [ ] Exact scope and policy are mandatory; no wildcard/fallback.
- [ ] Payload schema and key record fields are closed and versioned.
- [ ] Authority signature is domain-separated and detached.
- [ ] Payload digest semantics are unambiguous.
- [ ] Version rollback/equivocation behavior is fail-closed.
- [ ] Root-key rotation only consumes a preauthorized key.
- [ ] Revocation/expiry do not fall back to stale cache.
- [ ] A/B conformance vectors are specified before implementation.
- [ ] Independent version-floor authority remains an explicit owner gate.

**R1 result:** contract authored for review. No runtime code, executable schema, shared fixture, provider, credential, cloud resource, deployment, merge, or Production change.
