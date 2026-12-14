# MBREG1 Root-Key Rotation R1 Evidence Ledger

**Snapshot date:** 2026-12-14  
**Scope:** R1 Trust Bundle validation only.  
**Status:** Implemented in A and B; application CI passed on the exact heads below; B full-history secret scan remains pending at this evidence snapshot.

## 1. Canonical fixture identity

The canonical fixture is present in:
- Master_Brain: `docs/architecture/mbreg1-root-key-rotation-v1-vectors.json`
- Security Engine: `tests/fixtures/mbreg1-root-key-rotation-v1-vectors.json`
- Cloud Connector: `cloud-engineering-connector/test/fixtures/mbreg1-root-key-rotation-v1-vectors.json`

All three files were fetched independently. Their Git blob SHA is identical:

`b36c4997a1e6596f37004bf4962fcde69aaf7d9a`

The expected canonical bundle SHA-256 is:

`5c13845dc984e84c25b4bfe3b4860917cfa22b60aa1c864e543e629206ceb493`

Both language tests assert the canonical bytes and digest against literal fixture values.

## 2. Security Engine A — Python

- PR: #20, draft and unmerged.
- Branch: `test/mbreg1-trust-bundle-r1-a-20261214`
- Exact tested HEAD: `3b41148190e4f80b42a68bfc9ab6f6f906aa7982`
- CI run: `49247719346`, conclusion `success`.
- Python 3.11.18: 180 tests, 175 passed, 5 skipped.
- Python 3.13.17: 180 tests, 175 passed, 5 skipped.

Implementation validates the locally pinned bundle signer, exact scope, monotonic version floor, same-version digest consistency, bounded key set, unique key IDs, Ed25519-only key algorithm, key statuses, and preauthorization of the requested next root key. It uses the existing restricted JCS and Ed25519 verifier primitives.

Validated output uses immutable mappings and immutable byte strings. The function has no Primary, Witness, journal, or activation interface.

## 3. Cloud Connector B — JavaScript

- PR: #692, draft and unmerged.
- Branch: `test/mbreg1-trust-bundle-r1-b-20261214`
- Exact tested HEAD: `191cd9e3c2b7f10653e669a0368f922638010225`
- Connector CI run: `49247752117`, conclusion `success`.
- Node suite: 330 tests, 325 passed, 5 skipped.
- npm audit step: passed.
- JavaScript syntax and Wrangler dry-run checks: passed.
- Staging post-deploy smoke: skipped because no deployment occurred.

The validator uses Web Crypto Ed25519. The returned public-key representation is canonical Base64URL text rather than a mutable Uint8Array, preventing mutation of key bytes after validation. The returned bundle and key records are frozen.

## 4. Security scan status

Full-history secret scan run `49247752127` was still in progress at the time this ledger was written. It is not represented as passed. No live credentials, private keys, provider resources, or deployment were created by R1.

## 5. R1 test coverage

Positive and negative behavior includes:
- literal canonical bytes and SHA-256 parity;
- valid signature under a locally pinned signer;
- wrong signer rejection;
- scope substitution rejection;
- bundle version rollback rejection;
- same-version digest equivocation rejection;
- duplicate key ID rejection;
- non-preauthorized next-key rejection;
- invalid signature rejection;
- malformed pinned digest policy rejection in Python;
- malformed Unicode rejection in JavaScript.

## 6. Explicit limits

R1 does not implement or prove:
- parsing raw JSON with duplicate-member detection at an external transport boundary;
- live Trust Bundle signature authority or production key custody;
- monotonic persistence of bundle version across process restart or administrative restore;
- old/new root dual-signature Rotation Statement (R2);
- Witness rotation CAS (R3);
- Primary rootKeyId persistence (R4);
- activation/recovery orchestration (R5/R6);
- independent provider durability, administrative separation, or production anti-rollback.

R1 success establishes application-level validator behavior only. The five previously deferred MBREG1 transaction recovery vectors remain deferred and are not changed by this work.
