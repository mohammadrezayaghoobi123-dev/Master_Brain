# MBREG1 R4 Controlled Migration Decision

**Date:** 2026-12-14  
**Decision:** Option A — controlled compatibility migration  
**Authority:** User-approved execution direction in the active project conversation  
**Status:** Contract decision recorded; runtime implementation remains gated on independently verifiable Witness schedule reconstruction.

## 1. Normative migration policy

1. Schema v1 remains accepted only by an explicitly configured legacy single-root verifier when no active R4 rotation schedule is configured or discoverable.
2. Any verifier configured to consume an R4 activation schedule MUST reject schema v1 before attempting signature verification. It MUST NOT fall back to the legacy pinned root.
3. Schema v2 MUST include `root_key_id` as a mandatory member of the signed canonical payload.
4. Schema v2 uses the independent signature domain separator:
   `MB-SECURITY-GATE-REGISTRY-SNAPSHOT-V2\0`.
5. The payload's `root_key_id` is an untrusted selector only. Public-key bytes MUST be resolved from a validator-issued Trust Bundle (or another explicitly trusted key set); payload/request-supplied key material is forbidden.
6. With a verified schedule oldRootKeyId -> newRootKeyId at activationRevision:
   - revision < activationRevision: only oldRootKeyId is eligible;
   - revision >= activationRevision: only newRootKeyId is eligible.
7. The existing monotonic partition remains exactly (protocol, registryId, trustDomain). Root ID, policy ID, and Witness metadata MUST NOT become partition dimensions.
8. Unknown, stale, forged, scope-mismatched, or unverifiable schedule state MUST fail closed.

## 2. Required verifier API boundary

The snapshot verifier MUST consume a provider-issued result that is reconstructed from independently verifiable evidence. A plain mapping, callback return, R3 orchestration result, process-local WeakSet/weak-reference brand, or cached activationSchedule MUST NOT by itself establish durable authority.

Before returning a schedule as verified, the provider contract must prove:
- exact ROOT_KEY_ROTATED event bytes and deterministic request ID;
- R3 admin authorization and the corresponding verified R2 transition;
- Primary commit and journal BOTH_COMMITTED for the same request ID;
- signed Witness checkpoint authenticity and chain continuity;
- event inclusion in the current Witness history, with current-head/restore evidence;
- scope, policy, activation revision, event sequence, checkpoint digest, and Trust Bundle digest binding;
- restart reconstruction yields the same schedule or fails closed.

The verifier must validate the provider result on every process start and whenever the provider's current head may have changed. Process-local object branding may be used as an additional in-process guard, never as the durable source of authority.

## 3. Explicit non-goals and safety boundary

This decision does not select or provision a Witness provider, claim cross-store atomicity, authorize key custody, create live keys, activate a Root, deploy, merge, or modify Production. SQLite, a test callback, or a Cloudflare object must not be called an independent anti-rollback Witness without separately established operational and cryptographic evidence.

## 4. Implementation sequence

1. Add cross-language schema-v2 canonical parsing and signature-domain separation.
2. Add root-key selection against a validated Trust Bundle and provider-verified activation schedule.
3. Add Option-A downgrade tests: v1 accepted only in the explicit legacy/no-schedule path; v1 rejected whenever schedule mode is enabled.
4. Add revision-fence, unknown/revoked key, wrong-scope, tampering, stale/forged schedule, and restart-reconstruction tests.
5. Add shared Python/JavaScript conformance vectors and verify identical canonical bytes/digests.
6. Run exact-HEAD CI independently in both repositories.
7. Keep provider-backed Witness continuity, crash/restore/PITR, and Production anti-rollback claims UNKNOWN until real provider evidence exists.

## 5. Release gate

R4 application-level verifier tests passing is not equivalent to provider-backed schedule authority. No merge or deployment follows from this decision. The runtime R4 implementation may be considered provisionally supported only after the provider contract above is implemented and independently tested; end-to-end anti-rollback remains NOT ESTABLISHED until restore-resistant Witness evidence is demonstrated.
