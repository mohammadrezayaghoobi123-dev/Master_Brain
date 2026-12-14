# MBREG1 Root-Key Rotation R1 Implementation Plan

> **For agentic workers:** Execute task-by-task. Every behavioral change follows a recorded red-green-refactor cycle. Use exact test branches only.

**Goal:** Implement a language-neutral, fail-closed Trust Bundle validator that proves a next root key was preauthorized by an independently pinned bundle authority before any MBREG1 root rotation can be prepared.

**Architecture:** R1 is a standalone trust-bundle boundary, separate from rotation orchestration. It accepts a bounded canonical bundle, verifies its Ed25519 signature against a verifier-pinned bundle-signing public key, enforces scope/version/key uniqueness/status rules, and returns an immutable validated bundle object. It does not activate keys, mutate Primary/Witness, or authorize snapshots.

**Tech Stack:** Python 3.11/3.13 existing Security Engine crypto helpers; JavaScript ES modules and Web Crypto Ed25519 in the Cloud Connector; shared canonical JSON test vectors.

**Spec:** `docs/architecture/2026-12-14-mbreg1-root-key-rotation-contract-v1.md`

## Global Constraints

- Partition key remains exactly `(protocol, registry_id, trust_domain)`.
- Ed25519 is the only accepted root and bundle-signature algorithm in v1; no request-driven algorithm negotiation.
- Bundle version is a positive safe integer and MUST NOT decrease.
- Same bundle version with a different digest is equivocation and MUST fail closed.
- A key ID is immutable and MUST bind one algorithm and one public-key digest.
- The next root key must be `PREAUTHORIZED`; `ACTIVE`, `RETIRED`, `REVOKED`, unknown, and malformed states are not interchangeable.
- Bundle scope, signer key, and policy are supplied by trusted verifier configuration, never by the untrusted candidate.
- R1 performs no Primary/Witness mutation and no live key or cloud-resource operation.
- Python and JavaScript must consume byte-identical canonical fixtures and produce identical canonical bytes/digests.

## Review Focus

- Duplicate key IDs with conflicting public-key bytes — reject before returning a validated bundle.
- Same version with a different bundle digest — detect equivocation, not idempotency.
- Lower bundle version — reject without mutating trusted verifier state.
- Valid signature over a different canonical byte representation — reject.
- Scope substitution or untrusted signer selection — reject before any downstream store call.

---

### Task 1: Canonical Trust Bundle Fixture

**Files:**
- Create: `docs/architecture/mbreg1-root-key-rotation-v1-vectors.json`
- Create: `tests/fixtures/mbreg1-root-key-rotation-v1-vectors.json` in Security Engine
- Create: `cloud-engineering-connector/test/fixtures/mbreg1-root-key-rotation-v1-vectors.json` in Cloud Connector

**Interfaces:**
- Contract identifier: `MBREG1-RootKeyRotation-v1`.
- Include fixed Ed25519 public keys, fixed test-only private seeds where signing is needed, literal canonical bundle bytes, expected SHA-256 digest, expected bundle signer verification result, and expected key lookup/status outcomes.
- The private test seeds are synthetic and MUST never be reused outside tests.

- [ ] **Step 1:** Write canonical fixture with positive and negative cases: valid bundle; wrong signature; wrong scope; duplicate key ID; same version/different digest; lower version; un-preauthorized new key; malformed/unsupported key encoding.
- [ ] **Step 2:** Independently compute expected canonical bytes and digest; record literal values, not helper-derived expectations.
- [ ] **Step 3:** Copy fixture byte-for-byte to A and B test paths and verify identical blob SHA.
- [ ] **Step 4:** Add fixture-level tests that compare canonical bytes and digest to literal expected values.

### Task 2: Python Trust Bundle Validator

**Files:**
- Create: `scripts/mbreg1_trust_bundle.py`
- Create: `tests/test_mbreg1_trust_bundle.py`

**Interfaces:**
- `TrustedBundlePolicy(protocol, registry_id, trust_domain, pinned_signer_key_id, pinned_signer_public_key)`
- `ValidatedTrustBundle(bundle_id, version, digest, protocol, registry_id, trust_domain, keys)`
- `validate_trust_bundle(raw_bundle, policy, minimum_version=None) -> ValidatedTrustBundle`
- Reuse the repository's existing Ed25519 verification and restricted JCS primitives only after confirming their byte-level behavior; do not duplicate or silently alter the existing MBTG1 envelope contract.

- [ ] **Step 1:** Add tests for a valid pinned-signer bundle and preauthorized next key; verify exact returned scope/version/digest and immutable key map.
- [ ] **Step 2:** Run focused Python test on the A test branch and capture the expected missing-module/API failure.
- [ ] **Step 3:** Implement only enough validation to pass the valid-bundle test.
- [ ] **Step 4:** Add and run negative tests for signature, scope, version rollback/equivocation, duplicate IDs, status, key encoding and size bounds.
- [ ] **Step 5:** Run the full Security Engine suite on Python 3.11 and 3.13; record exact SHA and CI run IDs.

### Task 3: JavaScript Trust Bundle Validator

**Files:**
- Create: `cloud-engineering-connector/security-gate-trust-bundle.js`
- Create: `cloud-engineering-connector/test/security-gate-trust-bundle.test.js`

**Interfaces:**
- Equivalent policy and validated result fields to Task 2 using camelCase.
- Use Web Crypto `Ed25519` `crypto.subtle.importKey/verify`; never fall back to a weaker or alternate algorithm on failure.
- Keep canonicalization restricted to the same schema and byte semantics as Python.

- [ ] **Step 1:** Add tests for valid pinned-signer bundle and preauthorized key; assert returned behavior and no mutation.
- [ ] **Step 2:** Run the focused Node test on the B test branch and capture the expected missing-module/API failure.
- [ ] **Step 3:** Implement only enough validation to pass the valid-bundle test.
- [ ] **Step 4:** Add and run matching negative tests from the shared fixture.
- [ ] **Step 5:** Run the full Cloud Connector Node suite, npm audit, syntax and Wrangler dry-run checks; record exact SHA and CI run IDs.

### Task 4: A/B Parity Gate

**Files:**
- Modify only the three fixture copies and their focused tests.

- [ ] **Step 1:** Assert both languages produce the same canonical bundle bytes, digest, key IDs, statuses and rejection classifications.
- [ ] **Step 2:** Run both full suites on exact branch heads.
- [ ] **Step 3:** Confirm no Primary, Witness, journal or verifier activation mutation occurs during bundle validation.
- [ ] **Step 4:** Record evidence in the cross-repository integration boundary document through a separate docs-only commit.

## Explicitly Deferred

- Canonical Rotation Statement and dual signatures (R2).
- Witness `ROOT_KEY_ROTATED` CAS (R3).
- Primary atomic `rootKeyId` persistence (R4).
- Activation and recovery orchestration (R5/R6).
- Live provider, key custody, deployment, merge and Production qualification.

## Completion Gate

R1 is complete only when both language implementations pass the same positive and negative fixture cases on exact verified heads, full repository CI is green, no unrelated tests regress, and the A/B canonical bytes/digests are identical. A passing in-memory or unit test does not establish provider durability or production anti-rollback.
