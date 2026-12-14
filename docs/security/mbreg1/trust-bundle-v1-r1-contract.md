# MBREG1 Trust Bundle v1 — R1 Contract

**Status:** R1 engineering contract proposal; documentation/test branch only.  
**Parent:** `security/mbreg1-root-key-rotation-contract-20261214` (R0).  
**Scope:** Versioned, signed, rollback-resistant distribution and verification of MBREG1 root-key trust material.  
**Non-goals:** Selecting the Trust Bundle owner, provisioning an authority service/HSM, choosing a cloud provider, deploying, merging, or activating Production trust.

## 1. Security objective and trust boundary

A Trust Bundle is an authenticated statement of which registry root public keys are trusted, for which immutable scopes, protocols, purposes, and revision intervals. It is not a registry snapshot, not a Witness checkpoint, and not an authority that may establish its own signer trust.

The verifier MUST begin with an independently provisioned Trust Authority Pin (TAP). The TAP is out-of-band verifier configuration and contains:
- Trust Authority identifier and immutable authority scope;
- one or more pinned Ed25519 public-key fingerprints and key IDs;
- an owner-approved signature threshold and allowed signature algorithms;
- the initial accepted bundle version and digest, or a separately authenticated bootstrap statement;
- the policy identifier governing bundle updates.

A bundle MUST NOT introduce, replace, or remove the Trust Authority Pin that authenticates that same bundle. Trust Authority rotation is a separate protocol and is out of scope for R1. No trust-on-first-use, request-supplied signer, unsigned fallback, or implicit bootstrap is permitted.

**Hard boundary:** the Trust Authority identity, threshold, custody, and bootstrap ceremony remain owner decisions. R1 defines the verifier interface and fail-closed behavior; it does not choose those owners or principals.

## 2. Canonical payload and signed envelope

The bundle is a two-part object: canonical payload plus detached authority signatures. The payload digest is computed over canonical payload bytes only; signatures and transport metadata are not included in that digest.

The v1 payload contains exactly:
- `schemaVersion`: integer `1`;
- `bundleId`: stable authority-assigned identifier;
- `authorityId`: exact Trust Authority identifier pinned in TAP;
- `bundleVersion`: positive safe integer, monotonically increasing by exactly one from the currently accepted version;
- `previousBundleDigest`: digest of the immediately preceding accepted payload; null only for the independently authenticated bootstrap bundle;
- `issuedAt`, `expiresAt`: UTC epoch seconds, with `expiresAt > issuedAt`;
- `policyId`: exact policy pinned in TAP;
- `keys`: entries sorted by bytewise `keyId`, with no duplicate IDs;
- `revocations`: append-only revocation records sorted by deterministic tuple order.

Each key entry contains exactly:
- `keyId`: unique within the authority namespace;
- `algorithm`: exact `Ed25519`;
- `publicKey`: canonical unpadded Base64URL encoding of 32 raw public-key bytes;
- `fingerprint`: lowercase SHA-256 hex of the decoded raw public key;
- `protocols`: non-empty sorted unique allowlist;
- `registryScopes`: non-empty sorted unique exact registry/trust-domain scope pairs; wildcard scope is forbidden in v1;
- `purposes`: sorted unique allowlist, including `MBREG1_REGISTRY_ROOT` only when authorized for that purpose;
- `status`: `ACTIVE`, `SUSPENDED`, or `REVOKED`;
- `notBeforeRevision`: non-negative safe integer;
- `notAfterRevision`: null or safe integer greater than or equal to `notBeforeRevision`.

A revocation record contains `keyId`, `fingerprint`, exact scope, `effectiveFromRevision`, `reasonCode`, and a stable `revocationId`. Revocations are append-only: a later bundle MUST NOT delete or weaken an earlier revocation. Reinstatement requires a new key ID and a new public key; the revoked key ID/fingerprint cannot be reactivated.

The signed envelope contains:
- `payloadDigest`: lowercase SHA-256 hex of canonical payload bytes;
- `signatures`: detached Ed25519 signatures over the exact domain-separated message below;
- optional transport metadata, which MUST NOT influence trust decisions.

The signature input is:
`MBREG1-TRUST-BUNDLE-AUTH-V1\\0 || authorityId UTF-8 || 0x00 || payloadDigest raw 32 bytes`.

All signatures MUST verify against keys already pinned in TAP. The verifier MUST enforce the TAP threshold over distinct authorized signer key IDs; duplicate signatures by one key count once. Unknown envelope fields, duplicate JSON members, unknown payload fields, non-canonical encodings, invalid UTF-8, unsafe integers, unsorted arrays, duplicate entries, and unsupported algorithms MUST be rejected.

## 3. Digest, lineage, and anti-rollback rules

The canonicalization algorithm MUST be the exact cross-language MBREG1 canonical JSON profile. The digest MUST be computed locally; a supplied digest is only a claim to compare, never an input to trust.

For an already accepted bundle state `(V, D)`:
1. An incoming bundle with version `V` and digest `D` is an exact idempotent replay.
2. Version `V` with any digest other than `D` is authority equivocation and MUST be rejected and incident-classified.
3. Any version lower than `V` is a rollback attempt and MUST be rejected, even if its signature is valid.
4. Only version `V + 1` with `previousBundleDigest == D`, valid threshold signatures, and valid payload semantics may advance the accepted bundle.
5. A skipped version, wrong predecessor digest, or lineage fork MUST be rejected; there is no automatic gap fill or trust-on-first-use.
6. A bundle update MUST be committed by an atomic compare-and-swap against the exact current version and digest. Concurrent updates from the same predecessor can yield at most one accepted successor.

The accepted high-water mark MUST be held by an independently protected monotonic authority state, not solely in process memory, a local file, the transaction journal, or a restorable database. The R1 verifier API MUST consume a `TrustBundleStateStore` interface that supports atomic `compareAndAdvance(expectedVersion, expectedDigest, nextVersion, nextDigest)` and authenticated `readCurrent()`. A provider implementation and its administrative boundary are deferred until the Trust Authority owner and Witness topology are approved.

If the monotonic state is unavailable, restored behind the verifier's last independently verified checkpoint, or disagrees with a valid signed bundle, the verifier MUST freeze bundle advancement and all decisions dependent on the uncertain key state. It MUST NOT reset the high-water mark, accept an older bundle, or silently re-bootstrap.

## 4. Key authorization semantics

A key is eligible for a particular MBREG1 snapshot only if all of the following hold:
- the exact bundle digest/version is accepted and its lineage is verified;
- the key ID and fingerprint match the bundle entry exactly;
- algorithm, protocol, purpose, and exact registry/trust-domain scope match;
- status is `ACTIVE` at the applicable revision;
- snapshot revision is within the entry's inclusive revision interval;
- no matching append-only revocation is effective at or before that revision;
- the key is not blocked by a pending authority update, unresolved equivocation, or reconciliation state.

For a snapshot at revision `r`, the effective key status is determined by revision thresholds, not by the machine's wall clock. `SUSPENDED` means deny new authorization for the affected scope/revision range; it does not erase historical evidence. `REVOKED` means deny at and after the declared `effectiveFromRevision`. Historical verification below that threshold may be performed only under an explicit audit mode and MUST be labelled historical; it MUST NOT authorize current registry state.

Bundle `issuedAt` and `expiresAt` bound the bundle's operational validity. A verifier MUST use a trusted time source with a configured maximum skew. If trusted time is unavailable or outside the allowed skew, it MUST fail closed for new authorization; it MUST NOT substitute an untrusted request timestamp or local wall clock without validation. Time validity never overrides the monotonic bundle version or revision-based revocation threshold.

## 5. Root-key rotation integration (R0 binding)

An R0 rotation statement MUST reference one exact accepted Trust Bundle version and digest. The proposed new root key MUST already exist in that bundle with:
- exact new key ID and fingerprint;
- `ACTIVE` status;
- MBREG1 registry-root purpose;
- exact registry/trust-domain scope;
- Ed25519 algorithm;
- revision interval covering the proposed activation revision.

The old key MUST also be authorized by the accepted bundle for the current floor and rotation purpose. A rotation request MUST NOT carry a bundle that is newer than the verifier's accepted bundle state and use it immediately as an implicit update. Bundle advancement is a distinct authenticated operation; only after it is committed to the monotonic state may a rotation reference it.

If the referenced bundle is superseded after the rotation is prepared but before R0 reaches `BOTH_COMMITTED`, the rotation MUST remain frozen until an explicit reconciliation policy proves that the same key authorization remains valid. A bundle update MUST NOT silently rewrite an in-flight rotation statement or change its digest.

## 6. Required verifier interfaces

The implementation-facing contract is provider-neutral:

- `parseCanonicalTrustBundle(bytes)` — strict parser; no duplicate members or unknown fields.
- `computeTrustBundleDigest(canonicalPayloadBytes)` — local SHA-256 calculation.
- `verifyTrustBundleSignatures(envelope, pinnedAuthorityConfig)` — threshold verification against TAP only.
- `validateTrustBundleSemantics(payload, acceptedState, policy)` — schema, key, scope, status, revocation, validity, and lineage validation.
- `advanceTrustBundleState(candidate, expectedState, stateStore)` — atomic CAS; exact retry is idempotent.
- `resolveRegistryRootKey(bundleState, registryScope, revision, keyId, fingerprint)` — returns an authorized key or a typed fail-closed result.

The result vocabulary MUST distinguish at least: `ACCEPTED`, `IDEMPOTENT`, `ROLLBACK_REJECTED`, `EQUIVOCATION_REJECTED`, `LINEAGE_REJECTED`, `SIGNATURE_REJECTED`, `SCOPE_REJECTED`, `KEY_STATUS_REJECTED`, `EXPIRED`, `TIME_UNTRUSTED`, `STATE_UNAVAILABLE`, and `RECONCILIATION_REQUIRED`. An exception, timeout, malformed response, or unknown result MUST NOT be interpreted as acceptance.

The resolver MUST return the exact bundle version/digest and key fingerprint used, so the caller can bind them into the R0 rotation statement and audit record. It MUST NOT return a key based only on `keyId`.

## 7. Atomic update and recovery protocol

1. Read the accepted monotonic state and independently verify its checkpoint.
2. Strictly parse the candidate and compute its canonical payload digest.
3. Verify authority threshold signatures using the out-of-band TAP.
4. Validate exact version, predecessor digest, policy, key semantics, scope, revocation append-only property, and trusted-time validity.
5. Persist a prepared audit record containing exact candidate digest and expected predecessor; this record is not authority.
6. Execute atomic state-store CAS from `(V,D)` to `(V+1,Dnext)`.
7. Independently read and verify the committed high-water mark and exact digest.
8. Only then expose the new bundle state to registry-root resolution.

If the CAS response is lost, retry the exact candidate and query the authoritative state. Exact committed state is `IDEMPOTENT`; unchanged predecessor permits exact retry; any other head is `RECONCILIATION_REQUIRED`. Never mint a second version or rewrite the predecessor to fit a live state.

A restore below the last independently retained checkpoint freezes the resolver. Recovery requires a separately authorized, evidence-backed forward reconciliation. No automatic reset, downgrade, deletion of revocations, or key reactivation is allowed.

## 8. Required R1 conformance vectors

Python and JavaScript MUST execute the same language-neutral fixture against their actual parser, signature verifier, state-store adapter, and resolver. At minimum:
1. valid threshold-signed bootstrap bundle anchored by TAP;
2. missing authority signature;
3. invalid signature;
4. signature by an unpinned key;
5. duplicate signer counted once;
6. threshold not met;
7. exact same-version/same-digest replay;
8. same-version/different-digest equivocation;
9. lower-version signed rollback;
10. skipped version;
11. wrong predecessor digest;
12. two concurrent successors from one predecessor;
13. unknown payload field and duplicate JSON member;
14. non-canonical Base64URL and fingerprint mismatch;
15. duplicate key ID and unsorted entries;
16. wildcard or mismatched registry scope;
17. unsupported algorithm or purpose;
18. suspended key;
19. revoked key below and at/above effective revision;
20. attempted removal/weakening of an earlier revocation;
21. key validity interval excludes activation revision;
22. exact R0 new-key reference to accepted bundle version/digest;
23. R0 request attempts to smuggle a newer uncommitted bundle;
24. CAS response lost followed by exact retry;
25. state-store unavailable;
26. monotonic state restored below independent checkpoint;
27. bundle expires or trusted time is unavailable/out of skew;
28. Trust Authority rotation attempted inside a bundle;
29. malformed/unknown adapter response;
30. ensure every rejection leaves accepted version/digest and registry revision floor unchanged.

Every vector MUST assert parser result, signature threshold, bundle state, key resolution, state-store calls/mutations, R0 eligibility, authorization boolean, and incident classification. Unimplemented vectors MUST be explicitly marked `NOT_RUN`; skips are not passes.

## 9. R1 implementation gates and owner decisions

Before a production-capable implementation, the owner must decide and document:
- Trust Authority ownership, signer principals, threshold, key custody, offline/HSM requirements, and bootstrap ceremony;
- independent monotonic-state provider, administrative boundary, checkpoint retention, quorum, and restore/recovery authority;
- trusted time source and maximum skew;
- emergency suspension/revocation authority, evidence requirements, and operational response;
- retention and distribution of historical bundles for audit verification.

Until those decisions are approved, R1 may implement only pure parsing/validation, deterministic test fixtures, injected interfaces, and stateful test doubles on isolated branches. It MUST NOT provision or connect real authority keys, credentials, cloud resources, or Production stores.

## 10. R1 acceptance checklist

- [ ] Trust Authority is pinned out-of-band; bundle cannot self-authorize its signer.
- [ ] Canonical payload digest and threshold signatures are independently verified.
- [ ] Version, predecessor digest, and anti-rollback state are enforced atomically.
- [ ] Same-version equivocation, lower-version rollback, gaps, and forks fail closed.
- [ ] Key scope, purpose, fingerprint, status, and revision thresholds are enforced.
- [ ] Revocations are append-only and cannot be removed or weakened.
- [ ] R0 references an exact already-accepted bundle digest/version.
- [ ] Restore, unavailable time, unknown results, and state divergence freeze authorization.
- [ ] Python/JavaScript share one fixture and actual resolver/orchestrator tests.
- [ ] Provider, authority, and Production decisions remain explicitly gated.

**R1 result:** specification only until code, fixture, and exact-head CI evidence are added. No runtime implementation or trust material is changed by this document.

## 11. Current A/B implementation gap — explicit conformance boundary

The existing Python and JavaScript Trust Bundle validators are an earlier, read-only validation slice. They currently use a compact payload shape (`bundle_id`, `version`, `protocol`, `registry_id`, `trust_domain`, and `keys`) with one locally pinned signer. They do not yet implement the complete R1 v1 payload and update protocol specified above.

Until separately implemented and tested, the following are **NOT IMPLEMENTED / NOT ESTABLISHED**:
- threshold signatures by multiple Trust Authority signers;
- bundle predecessor digest and sequential lineage enforcement;
- issued/expiry metadata plus trusted-time enforcement for bundles;
- append-only revocation records and immutable revocation history;
- an atomic persistent `TrustBundleStateStore` CAS and independently protected high-water mark;
- authenticated current-head proof, restore detection, and forward-only reconciliation.

The static `minimumVersion` / `currentVersion` / `currentDigest` checks added by the hostile-review follow-up are verifier configuration pins only. They are not a persistent monotonic store, do not prove sequential advancement, and do not qualify anti-rollback against restore. A validator success MUST NOT be represented as full R1 acceptance or permission to activate a root key.

The R1 conformance gate remains closed until both languages implement the same fixture-driven update protocol, execute the relevant vectors against their actual state-store adapters, and pass exact-head CI. No test double can qualify a real independent authority or persistence boundary.
