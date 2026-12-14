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
- end-to-end proof that every external transport ingress routes through the new strict raw-JSON parser; direct object validation remains available for trusted internal callers;
- live Trust Bundle signature authority or production key custody;
- monotonic persistence of bundle version across process restart or administrative restore;
- old/new root dual-signature Rotation Statement (R2);
- Witness rotation CAS (R3);
- Primary rootKeyId persistence (R4);
- activation/recovery orchestration (R5/R6);
- independent provider durability, administrative separation, or production anti-rollback.

R1 success establishes application-level validator behavior only. The five previously deferred MBREG1 transaction recovery vectors remain deferred and are not changed by this work.


## 7. Strict raw-JSON boundary follow-up

The original R1 validators accepted already-parsed mappings/objects. This follow-up adds explicit raw-input entry points so untrusted JSON can be rejected before schema validation if it contains duplicate object members.

### Security Engine A — Python

- Follow-up PR: #21, draft and unmerged.
- Branch: `test/mbreg1-strict-json-r1-a-20261214`
- Base: `fix/mbreg1-explicit-registry-scope-20261214`
- Exact tested HEAD: `bfb181e27c5b08cd4220a75621708960d4c8c1f7`
- CI run: `49249046164`, conclusion `success`.
- Python 3.11.18 and 3.13.17: 189 tests, 184 passed, 5 skipped on each interpreter.

New entry point: `parse_signed_trust_bundle_json`. It applies a 64 KiB raw-input bound, strict UTF-8 decoding, a configurable nesting bound, recursive duplicate-member rejection via `object_pairs_hook`, and rejection of non-standard non-finite JSON constants before calling the existing validator.

### Cloud Connector B — JavaScript

- Follow-up PR: #694, draft and unmerged.
- Branch: `test/mbreg1-strict-json-r1-b-20261214`
- Base: `fix/mbreg1-explicit-registry-scope-20261214`
- Exact tested HEAD: `198d50bde4c43f8ad9e29b6ebf8597bf7dd5bc35`
- Connector CI run: `49249155100`, conclusion `success`.
- Node suite: 339 tests, 334 passed, 5 skipped.
- Vitest suite: 214 passed.
- npm audit, JavaScript syntax checks, and Wrangler dry-run checks: passed.
- Staging post-deploy smoke: skipped because no deployment occurred.

New entry point: `parseSignedTrustBundleJson`. It uses a bounded recursive-descent parser that detects duplicate decoded member names recursively, including escaped-equivalent names; it also enforces a 64 KiB input bound, fatal UTF-8 decoding for byte input, nesting limits, and strict JSON number/literal syntax.

### Cross-language negative and positive vectors

Both implementations now test:
- duplicate members at the root and nested levels;
- duplicate names that become equal after JSON escape decoding;
- malformed UTF-8 byte input;
- oversized input;
- excessive nesting;
- valid signed payload acceptance;
- escaped quotes/brackets/backslashes inside string values;
- non-standard `NaN` JSON constants.

### Remaining security boundary

The raw-input parser exists and its unit tests pass on the exact CI heads above. However, this does not yet prove every real external caller uses it. Integration call-site inventory and enforcement remain required before R1 can be considered fully closed. The original parsed-object validator must only receive trusted parser output or trusted internal structures.

### Current full-history scan

Cloud Connector full-history scan run `49249155119` concluded `success`. Its PR diff scan, merge-resolution diff scan, fetched-ref/reachable-commit scan, orchestration checks, and read-only Git object audit all completed successfully. This applies to the scanned repository history at that exact run; it is not a claim about secrets outside the repository. No deployment, live key activation, private-key custody change, or provider resource provisioning occurred.

Master_Brain evidence-ledger CI run `49249313822` concluded `success`, including capabilities, secret scan, structure, contract checks, and CI Gate.


## 8. R2 dual-signed Rotation Statement — implementation in progress

The shared canonical statement vector is present in:
- Master_Brain: `docs/architecture/mbreg1-rotation-statement-v1-vectors.json`
- Security Engine: `tests/fixtures/mbreg1-rotation-statement-v1-vectors.json`
- Cloud Connector: `cloud-engineering-connector/test/fixtures/mbreg1-rotation-statement-v1-vectors.json`

All three files have identical Git blob SHA:

`eb9aae8db2002369c595d6e5c424c9fb3b9978c0`

Expected canonical statement SHA-256:

`6b165a102d7466b3a82be663141d354777e27449bb62124ba558636fdda2260d`

### R2 contract

- Old root must be `ACTIVE` in the validator-issued Trust Bundle and sign the canonical statement.
- New root must be `PREAUTHORIZED` in that same bundle and independently sign the same domain-separated canonical bytes, proving possession.
- Statement binds protocol, registry, trust domain, bundle ID, bundle version, bundle digest, old key ID, and new key ID.
- Both signature roles are mandatory and key IDs are role-bound.
- Raw JSON entry points reject duplicate members, malformed UTF-8, oversized input, and excessive nesting.
- Verifiers reject forged in-memory Trust Bundle objects; they accept only process-local validator-issued instances.
- Output is a proposed transition only. No activation or persistent state mutation occurs.

### Security Engine A — Python

- Draft PR: #22.
- Branch: `test/mbreg1-rotation-statement-r2-a-20261214`
- Current head: `700814e29818938ac866237a4fe35d647a9b2874`
- Exact-head CI run: `49250316581` — success.
- Python 3.11.18: 206 tests run, 201 passed, 5 skipped, 0 failed.
- Python 3.13.17: 206 tests run, 201 passed, 5 skipped, 0 failed.

### Cloud Connector B — JavaScript

- Draft PR: #695.
- Branch: `test/mbreg1-rotation-statement-r2-b-20261214`
- Exact tested head: `1df4dfc63be88dabcec7212773d99943e80fbc01`
- Connector CI run: `49250370414`, success.
- Node suite: 356 tests, 351 passed, 5 skipped, 0 failed.
- Vitest suite: 214 passed.
- npm audit, syntax checks, and Wrangler dry-run: passed.
- Staging post-deploy smoke: skipped because no deployment occurred.
- Full-history secret scan run `49250370444` — success.

### R2 explicit limits

R2 proves the dual-signature transition statement only. It does not implement monotonic Witness/Primary rotation records, CAS, persistence, replay prevention, active-root pointer changes, activation, recovery, or rollback. Those remain separate atomic stages and must not be inferred from R2 verifier success.


### R2 cross-repository fixture identity and verification closure

The three independently fetched fixture files (Security Engine, Cloud Connector, and Master_Brain) have identical Git blob SHA:

`eb9aae8db2002369c595d6e5c424c9fb3b9978c0`

This confirms byte-identical fixture distribution across the three repositories. The fixture's expected canonical statement SHA-256 is:

`6b165a102d7466b3a82be663141d354777e27449bb62124ba558636fdda2260d`

Exact-head CI closure:
- Security Engine R2 HEAD `700814e29818938ac866237a4fe35d647a9b2874`: run `49250316581`, success; Python 3.11 and 3.13 each ran 206 tests, 201 passed, 5 skipped.
- Cloud Connector R2 HEAD `1df4dfc63be88dabcec7212773d99943e80fbc01`: run `49250370414`, success; Node 356 tests (351 passed, 5 skipped), Vitest 214 passed; npm audit, syntax and Wrangler dry-run passed.
- Cloud Connector full-history secret scan: run `49250370444`, success.
- Master_Brain evidence ledger HEAD `44a16844c2abfe358e27077208fd0461cb4692c1`: CI run `49250595089`, success.

These are automated checks on the stated commits; they are not evidence of live-provider durability, production activation, or end-to-end root rotation.


### R2 parity correction — strict numeric typing and UTF-8 identifier bounds

A hostile review found a Python/JavaScript semantic mismatch: in Python, `True == 1`; the original Python scope comparison could therefore accept a boolean where the contract requires integer `bundle_version=1`. The Python verifier now checks both exact runtime type and value for each scope-bound field. A regression test proves boolean substitution is rejected.

Both implementations now define the statement identifier maximum as 128 UTF-8 bytes rather than language-specific string length. A 33-emoji identifier (132 UTF-8 bytes) is rejected in both languages. Tests were added to both suites.

Updated exact-head results:
- Security Engine Python HEAD `8f9a3e2722c00edc9532ec77ad26d92e761d46b2`: CI run `49252777531`, success; Python 3.11.18 and 3.13.17 each ran 208 tests, 203 passed, 5 skipped, 0 failed.
- Cloud Connector JavaScript HEAD `45f0cb43372cd4ebbe599e4a34230001620ab4d7`: CI run `49252799528`, success; Node 358 tests, 353 passed, 5 skipped, 0 failed; Vitest 214 passed; npm audit found 0 vulnerabilities; syntax and Wrangler checks passed.
- Full-history secret scan for this latest Connector HEAD: run `49252799572` — success; all fetched refs and reachable commits plus two-parent merge-resolution diffs completed.
- Staging smoke remains skipped because no deployment occurred.


### Evidence-ledger CI after R2 parity update

- Evidence ledger HEAD: `0fd6506f0352d4e4a6fb2d455ce875755e8c8bab`
- Master_Brain CI run `49253140147`: success.
- Core contract, capability, structure, secrets and CI-gate checks passed.
- Production checklist, user guide, branch-name and Production gate jobs were skipped by workflow conditions; they are not claimed as executed.


## 9. R3 pinned administrative authorization — verifier slice

**Decision:** The owner selected one independently pinned Ed25519 administrative key, scoped by trusted local policy. This is separate from both Root keys and the Trust Bundle signer. No M-of-N fallback is implied. No live key or private key was created.

**Shared canonical fixture**
- Master_Brain: `docs/architecture/mbreg1-r3-pinned-admin-authorization-v1-vectors.json`
- Security Engine: `tests/fixtures/mbreg1-r3-pinned-admin-authorization-v1-vectors.json`
- Cloud Connector: `cloud-engineering-connector/test/fixtures/mbreg1-r3-pinned-admin-authorization-v1-vectors.json`
- Independently fetched Git blob SHA in all three repositories: `e5344bed22d0ee3055ca843d7ec518575fe3014d`.
- Literal deterministic request ID: `9f990eaa7ab3158bdddc90975a150f91583a4fc8568c695847f1f9608ceb697a`.
- Request ID hashes canonical rotation intent only. The admin signature binds the derived request ID; its digest is recorded separately to avoid circularity.

**Security Engine A — Python**
- Draft PR: #23.
- Branch: `test/mbreg1-r3-admin-auth-a-20261214`.
- Latest exact tested HEAD: `73733f578cc296cb81f54bf93c6704ee2a06fe1c`.
- CI run: `49262215801`, success.
- Python 3.11.18: 220 tests, 215 passed, 5 skipped, 0 failed.
- Python 3.13.17: 220 tests, 215 passed, 5 skipped, 0 failed.
- Includes strict typed intent, pinned-policy scope/revocation, Ed25519 signature verification, activation-revision fence, duplicate-member raw JSON boundary, and process-branded Witness-head requirement.

**Cloud Connector B — JavaScript**
- Draft PR: #696.
- Branch: `test/mbreg1-r3-admin-auth-b-20261214`.
- Latest exact tested HEAD: `0e0c62ad5472b9840a18833cc1459174ff29e0b3`.
- Connector CI run: `49262254939`, success.
- Node suite: 373 tests, 368 passed, 5 skipped, 0 failed.
- Vitest: 27 test files passed.
- npm audit: 0 vulnerabilities.
- Syntax checks and Wrangler dry-runs: passed.
- Post-deploy staging smoke: skipped because no deployment occurred.
- Full-history secret scan for latest HEAD `0e0c62ad5472b9840a18833cc1459174ff29e0b3`, run `49262254948`: success. Gitleaks scanned 9,400 commits and reported no leaks; merge-resolution scan covered 217 merges (216 eligible, 0 unsupported, 0 unscanned). Full-history baseline passed. The separate legacy allowlist-necessity proof remains `UNKNOWN / NECESSITY_NOT_RUN` because its independent full-coordinate oracle and reviewed 16-scan matrix are not implemented; no allowlist-necessity PASS is claimed.

**Master_Brain contract**
- Draft PR: #34.
- Latest PR #34 HEAD at this evidence snapshot: `a5939a49153e1f05e378a80cc82119d7649d6026`.
- Exact-head Master_Brain CI run `49294314147`: success for structure, capabilities, secrets, contracts, root CI workflow guardrails, and CI Gate. Root Node setup/lint/test, branch-name, Production checklist, user guide and Production Gate were skipped/not applicable. This is documentation/contract CI, not an application test-suite or Production Gate pass.

**Critical limits**
- The R3 code accepts only a process-branded VerifiedWitnessHead produced after an injected checkpoint-verification callback returns true over immutable canonical checkpoint bytes. The pinned admin public key is snapshotted before asynchronous verification. Tests use an explicitly test-only callback. No provider-backed independent Witness signature verifier/read adapter has been integrated or proven.
- The R3 administrative verifier remains proof-only. A separate test-only transaction orchestrator now builds and submits a ROOT_KEY_ROTATED candidate through injected Primary/Witness/journal adapters, but all adapters and checkpoint verification used by tests are fakes/test callbacks. No provider-backed Primary/Witness transaction or independent Witness durability is established.
- No real admin key custody, provisioning, production revocation service, active-root pointer update, deployment, merge, or Production mutation is established.


## 10. R3 ROOT_KEY_ROTATED transaction orchestration — test-only A/B implementation

**Shared event fixture identity**
- Master_Brain: `docs/architecture/mbreg1-r3-root-rotation-event-v1-vectors.json`
- Security Engine: `tests/fixtures/mbreg1-r3-root-rotation-event-v1-vectors.json`
- Cloud Connector: `cloud-engineering-connector/test/fixtures/mbreg1-r3-root-rotation-event-v1-vectors.json`
- Independently fetched Git blob SHA in all three repositories: `ff7bfd7e45143a6a5510f0ad4b1c9027021848df`.
- Fixture is explicitly `test-vector-only`; it contains symbolic digests and no private key or real Witness signature.

**Security Engine A — Python**
- Draft PR: [#24](https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/24).
- Branch: `test/mbreg1-r3-rotation-event-a3-20261214`.
- Latest exact tested HEAD: `f8c958892f01e8f6d42f56fe8a523ed3ef50a72e`.
- CI run `49293067292`: success.
- Python 3.11.18: 243 tests, 238 passed, 5 skipped, 0 failed.
- Python 3.13.17: 243 tests, 238 passed, 5 skipped, 0 failed.
- Initial CI run `49263905239` failed because the negative-test harness changed its checkpoint mutation after constructing the checkpoint. The harness now rebuilds the checkpoint after mutation; the regression test therefore exercises the intended altered checkpoint bytes.

**Cloud Connector B — JavaScript**
- Draft PR: [#697](https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/697).
- Branch: `test/mbreg1-r3-rotation-event-b3-20261214`.
- Latest exact tested HEAD: `d9073c66195c32ac81e6c9e6434b93609f7ac8d9`.
- Connector CI run `49293083053`: success.
- Node suite: 383 tests, 378 passed, 5 skipped, 0 failed.
- Vitest: 27 test files passed.
- `npm audit`: 0 vulnerabilities; syntax and Wrangler checks passed.
- Initial CI run `49263913581` failed because `ROOT_ROTATION_FIELDS` was declared twice in the journal module. The duplicate declaration was removed.
- Full-history secret scan for latest HEAD: run `49293083030` completed successfully; Gitleaks scanned 9,411 commits with no leaks; merge-resolution scan covered 217 merges (216 eligible, 0 unsupported, 0 unscanned). Full-history baseline passed. Legacy allowlist-necessity proof remains UNKNOWN / NECESSITY_NOT_RUN.
- Staging post-deploy smoke is skipped because no deployment occurred.

**Cross-language journal identity hardening**
- Both languages now explicitly reject reuse of the same request ID for different transaction event types when the canonical candidate bytes differ.
- Python regression is included in the exact-head CI above.
- JavaScript journal key no longer partitions the same request ID by event type; a matching negative regression test is included in the exact-head CI above.
- This is an idempotency/conflict rule only; it does not change the immutable monotonic partition key `(protocol, registryId, trustDomain)`.

**Implemented test-only transaction properties**
- Candidate construction requires validator-issued Trust Bundle, process-branded R3 admin authorization, and process-branded verified Witness head.
- The active Witness root must equal the R2 old Root key; revision and payload digest are preserved; Witness sequence advances by exactly one.
- Primary is called before Witness; Primary rejection prevents Witness and no activation schedule is returned.
- Witness failure or checkpoint mismatch leaves the journal pending and unauthorized.
- Exact retry reuses the same candidate; the Primary call is not repeated after the journal records Primary commit.
- Only exact journal `BOTH_COMMITTED` plus a newly verified current Witness head with matching sequence and checkpoint digest can return a proposed activation schedule.
- A superseded current head returns `SUPERSEDED` and no activation schedule.

**Still unproven / not release-ready**
- These are injected-adapter orchestration tests, not live provider tests. The JavaScript Durable Object journal test uses fake storage; the Python SQLite journal is local/dev recovery metadata and is not an independent anti-rollback authority.
- No provider-backed signed Witness checkpoint verifier/read adapter, independent Witness operator or failure domain, Primary CAS adapter, live Durable Object namespace, crash/restore/PITR qualification, or cross-store linearizability is proven.
- The orchestrator returns a proposed activation schedule only. It does not mutate an active-root pointer or prove downstream snapshot verifiers enforce old/new root eligibility at the activation revision.
- The five existing deferred AT12 shared-vector scenarios remain deferred: primary restore below Witness, Witness restore below Primary, both stores restored below independent evidence, root-key rotation floor preservation in the legacy recovery matrix, and policy mismatch. They are not counted as passes by the R3 event fixture.
- No deployment, merge, live key provisioning, activation, or Production mutation occurred.


## 11. R3 transaction exact-head verification and R4 snapshot integration gap

**Final R3 transaction exact-head evidence**

- Security Engine A / Python PR #24: HEAD `f8c958892f01e8f6d42f56fe8a523ed3ef50a72e`; CI run `49293067292`, success. Python 3.11.18 and 3.13.17 each ran 243 tests: 238 passed, 5 skipped, 0 failed.
- Cloud Connector B / JavaScript PR #697: HEAD `d9073c66195c32ac81e6c9e6434b93609f7ac8d9`; CI run `49293083053`, success. Node suite: 383 tests, 378 passed, 5 skipped, 0 failed. Vitest: 27 test files passed. npm audit: 0 vulnerabilities. Syntax and Wrangler checks passed. Staging post-deploy smoke skipped because no deployment occurred.
- Cloud Connector full-history scan run `49293083030`: success. Gitleaks scanned 9,411 commits and reported no leaks. Merge-resolution scan: 217 covered, 216 eligible, 0 unsupported, 0 unscanned. Full-history baseline passed. The separate legacy allowlist-necessity proof remains `UNKNOWN / NECESSITY_NOT_RUN`; no necessity PASS is claimed.
- Both implementation PRs remain Draft and unmerged.

**Master_Brain documentation evidence**
- Earlier evidence-ledger HEAD `befcc92be9f8fc91269aff490f8bb18cded70882`; CI run `49293383912` succeeded for capabilities, structure, contracts, secrets, root CI workflow guardrails, and CI Gate. Root Node setup/lint/test, Production checklist, branch name, user guide and Production Gate were skipped/not applicable.
- R4 gap-analysis document: `docs/architecture/2026-12-14-mbreg1-r4-snapshot-root-selection-gap-analysis.md`.
- Exact-head documentation CI on the combined evidence-ledger + R4-document HEAD `f2775afbffc0d911fa215e5f5f5b8ec328cadf06`, run `49294037921`: success for structure, capabilities, secrets, contracts, root CI workflow guardrails, and CI Gate. Root Node setup/lint/test, branch name, Production checklist, user guide and Production Gate were skipped/not applicable. This is documentation/contract CI, not an application test-suite or Production Gate pass.

**R4 integration blocker confirmed by source inspection**
- Python `scripts/registry_snapshot_adapter.py` stores one configured `root_public_key_raw` and verifies every schema-v1 snapshot with that fixed key. Schema v1 has no signed `root_key_id`.
- JavaScript `cloud-engineering-connector/security-gate-registry-snapshot.js` snapshots one `pinnedRootKey` and verifies every schema-v1 snapshot with that fixed key. Schema v1 has no signed `root_key_id`.
- The optional R1/R2 `witness_transaction.root_key_id` / `witnessTransaction.rootKeyId` is used as candidate metadata, not as the snapshot signature-key selector.
- Consequently, the current R3 proposed activation schedule cannot yet drive secure old/new Root selection. End-to-end root rotation remains **NOT ESTABLISHED**.
- R4 proposes a versioned signed snapshot schema with a `root_key_id`, a distinct v2 signature domain, a process-verified and restart-reconstructable activation schedule, and strict old/new Root eligibility around `activationRevision`. It also requires schema-v1 downgrade protection when a rotation schedule is active.
- R4 remains a gap analysis only. No schema-v1 runtime change, new Root key, schedule activation, provider, deployment, merge or Production mutation was made.


## 12. R3 Primary journal confirmation hardening — TDD red/green evidence

**Root cause**
The R3 orchestrator called `mark_primary_committed` / `markPrimaryCommitted` after Primary accepted the event but ignored the returned journal record. A malformed or stale journal response could therefore be followed by a Witness append without proof that the journal confirmed `PRIMARY_COMMITTED_WITNESS_PENDING`.

**TDD red**
- Python test-only commit HEAD: `6ecb513c601843e6efe379714bef8a4ed0ecc51d`; CI run `49294480440` failed at `test_unconfirmed_primary_journal_state_prevents_witness_append` with `RuntimeError not raised`.
- JavaScript test-only commit HEAD: `50c60aa6185933d3839a438781b60456be9e83d4`; CI run `49294489157` failed at `unconfirmed Primary journal state prevents Witness append` with `Missing expected rejection`.
- Both failures were the expected behavioral red: the orchestrator proceeded when the journal returned stale `NEW` state.

**TDD green**
- Security Engine Python PR #24 HEAD: `c2bc4dbfeb50081bb9623b6a70575038b19f5057`; CI run `49294649029`, success. Python 3.11.18 and 3.13.17 each ran 244 tests: 239 passed, 5 skipped, 0 failed.
- Cloud Connector JavaScript PR #697 HEAD: `980c220623ff0539cdd8ae68503780504d0f0ad4`; CI run `49294658938`, success. Node suite: 384 tests, 379 passed, 5 skipped, 0 failed. Vitest: 27 test files passed. npm audit: 0 vulnerabilities. Syntax and Wrangler checks passed. Staging post-deploy smoke skipped because no deployment occurred.
- Connector full-history scan run `49294659239`: success. Gitleaks scanned 9,416 commits and reported no leaks. Merge-resolution scan covered 217 merges (216 eligible, 0 unsupported, 0 unscanned). Full-history baseline passed. Legacy allowlist-necessity proof remains `UNKNOWN / NECESSITY_NOT_RUN`.

**Behavior now enforced**
- After Primary returns `ACCEPTED` or `IDEMPOTENT`, the orchestrator must receive a journal record whose state is exactly `PRIMARY_COMMITTED_WITNESS_PENDING` and whose request ID exactly matches the candidate before it may call Witness.
- Missing, stale, malformed, or mismatched journal confirmation fails closed and prevents the Witness call.
- Regression tests assert the Primary call occurred once, the Witness call did not occur, and no authorization/activation schedule is returned.

**Limit**
The test uses injected fake journals to test orchestration. The return-value check does not itself prove a provider adapter's durability; any production adapter must guarantee commit-before-return and pass crash/restore/PITR qualification. No provider-backed Witness, deployment, merge or Production activation is established.
