# MBREG1 Witness Transaction State Machine and Recovery Protocol

**Date:** 2026-12-14  
**Status:** Engineering proposal for review; no provider selected and no runtime implementation.  
**Parent evidence:** Master_Brain PR #30; Security Engine PR #18; Cloud Connector PR #690.  
**Security posture:** Production anti-rollback remains **NOT ESTABLISHED**.

## 1. Purpose and non-goals

This document resolves the cross-store crash/retry ordering question at the protocol level. It defines how the existing primary monotonic store and a future independently administered witness can be composed without pretending that two remote stores provide a distributed atomic transaction.

It does not select an operator, cloud account, witness provider, quorum size, paid service, or production recovery authority. Those are explicit approval gates, not implementation defaults.

## 2. Normative authority model

The independent witness is the final anti-rollback authority. The primary store remains a mandatory local consistency gate and operational replica. The monotonic storage partition key is exactly:

`(protocol, registry_id, trust_domain)`

`root_key_id` and `policy_id` are authenticated checkpoint attributes, not partition-key components. In particular, rotating a root key MUST NOT create a new revision floor or reset the existing floor. A snapshot is authorized only when both stores have accepted or idempotently recognized the same candidate tuple:

`(protocol, registry_id, trust_domain, root_key_id, revision, payload_digest, policy_id)`

The witness checkpoint must additionally bind:

- the authorized `root_key_id` used to verify this snapshot (as signed metadata, not as a partition key);
- witness sequence number;
- predecessor checkpoint digest;
- witness signing-key identifier;
- domain-separated checkpoint format/version;
- witness signature.

The witness and primary store MUST use the same immutable `registry_id` and `trust_domain` from trusted verifier configuration. No identity, root key, policy, endpoint, or witness key may be selected from the untrusted snapshot/request.

## 3. Why no cross-store atomicity claim

A primary store and an independently administered witness cannot be assumed to share a transaction coordinator. The protocol therefore uses ordered, idempotent compare-and-advance operations and withholds authorization until both durable outcomes are verified.

The prescribed order is:

1. Strictly parse and canonicalize MBREG1.
2. Verify the MBREG1 root signature against locally trusted root configuration.
3. Enforce schema, freshness, registry identity, trust domain, and policy.
4. Compute SHA-256 over the exact canonical payload bytes.
5. Call the primary store's atomic compare-and-advance.
6. Verify and snapshot its typed result exactly once.
7. Call the independent witness's atomic `advance` with the same identity, revision, digest, policy, and expected predecessor checkpoint.
8. Verify the witness response signature and every bound field.
9. Authorize only if both results are `ACCEPTED/ADVANCED` or `IDEMPOTENT`, and the returned tuple and checkpoint agree exactly.

Any exception, timeout, malformed result, identity mismatch, signature failure, predecessor mismatch, or uncertain commit MUST fail closed. A primary-store success is never sufficient authorization. A witness success without a verified primary-store success is also never sufficient authorization.

## 4. Primary-store result model

The existing A/B result names may be mapped without changing their meaning:

| Primary result | Protocol meaning | Next action |
|---|---|---|
| `ACCEPTED` | Primary floor durably advanced | Attempt witness advance |
| `IDEMPOTENT` | Exact tuple already committed | Attempt witness advance |
| `ROLLBACK_REJECTED` | Candidate below primary floor | Reject; do not query witness as a bypass |
| `EQUIVOCATION_REJECTED` | Same revision, different digest | Reject and raise security event |
| Invalid result / exception / timeout | Primary state unknown | Fail closed; retry or reconcile |

A primary store must not return success before its own atomic write is committed under its documented durability contract.

## 5. Witness operation contract

Proposed request:

```text
advance(
  identity = { protocol, registryId, trustDomain, rootKeyId },
  revision,
  payloadDigest,
  policyId,
  expectedPreviousCheckpointDigest,
  requestId
)
```

All fields are bound into a canonical, domain-separated request digest. `requestId` is a stable idempotency key derived from the full canonical request digest, including identity, root key ID, revision, payload digest, policy, and expected predecessor; it is not a random new identifier on retry.

The cross-language derivation is normative:

`requestId = "mbreg1-" + lowercase_hex(SHA-256(UTF8(JCS(transaction_tuple))))`

where `transaction_tuple` contains exactly `protocol`, `registryId`, `trustDomain`, `revision`, `payloadDigest`, `predecessorCheckpointDigest`, `predecessorWitnessSequence`, `rootKeyId`, and `policyId`. The `protocol` value is the fixed domain discriminator `MBREG1`. JCS uses UTF-16 code-unit ordering for object keys, compact JSON with no insignificant whitespace, UTF-8 encoding, and interoperable safe integers only. `requestId` is excluded from its own preimage. Genesis uses a null predecessor digest and sequence zero. A retry MUST preserve every tuple field and therefore the same ID; a verified rebase to a new predecessor MUST produce a different ID. Caller-selected or random request IDs MUST be rejected before either store is mutated.

Witness state is keyed only by the immutable partition key `(protocol, registryId, trustDomain)`. Root key ID and policy ID are stored and verified as checkpoint attributes but MUST NOT partition the revision floor. A valid, explicitly authorized root-key rotation preserves the same floor and checkpoint chain. The comparison and update MUST occur in one serialized, durable transaction.

| Witness condition | Witness result | Overall verifier action |
|---|---|---|
| Higher revision and exact predecessor | `ADVANCED` with signed checkpoint | Continue exact response verification |
| Same revision and same digest, and it is still the current head | `IDEMPOTENT` with the same logical checkpoint | Continue exact response verification |
| Exact request was committed earlier but a higher checkpoint is now current | `SUPERSEDED` with current head proof | Reject this stale replay; never authorize from the old checkpoint |
| Lower revision | `ROLLBACK_REJECTED` | Reject |
| Same revision, different digest | `EQUIVOCATION_REJECTED` | Reject and raise incident |
| Wrong identity, root key, or policy | `IDENTITY_REJECTED` | Reject |
| Expected predecessor is behind the current head, while candidate revision is still higher | `PREDECESSOR_STALE` with signed current-head proof | Verify current head and retry the same candidate with the new predecessor and a new request ID |
| Predecessor is unknown, malformed, or not in the verified chain | `CHAIN_MISMATCH` | Reject and investigate |
| Concurrent unresolved operation | `RETRYABLE_CONFLICT` | Retry exact request; never authorize |
| Timeout, unavailable, malformed response | `WITNESS_UNAVAILABLE` | Fail closed; exact retry only |

The witness must persist the result before returning `ADVANCED`. An exact retry after a lost response must not allocate a second sequence transition. If the operation is still the current head, return the same logical checkpoint. If a later revision has superseded it, return `SUPERSEDED` plus the current head proof; never return an old checkpoint as if it were current. The verifier must not authorize a superseded checkpoint even if its request ID was previously committed.

## 6. Crash, timeout, and retry state machine

The verifier has these externally observable states:

- `UNSEEN`: no attempt has been made.
- `PRIMARY_COMMITTED_WITNESS_PENDING`: primary returned a valid committed outcome, but a valid witness checkpoint has not yet been observed.
- `BOTH_COMMITTED`: primary and witness outcomes and checkpoint fields have been verified and match.
- `REJECTED`: either authority returned a definitive rollback, equivocation, identity, or chain rejection.
- `UNKNOWN`: an operation may have committed but its result cannot be established.
- `RECONCILIATION_REQUIRED`: primary and witness floors/checkpoints disagree and exact replay cannot resolve the disagreement safely.

Only `BOTH_COMMITTED` is an authorization state.

| Failure point | Durable state that may exist | Safe recovery |
|---|---|---|
| Before primary call | Neither store changed | Start normally |
| Primary call times out | Primary may or may not have committed | Retry exact candidate against primary; rely on idempotent result |
| Primary commits; process stops before witness call | Primary advanced, witness unchanged | Retry exact candidate; primary returns idempotent, then call witness |
| Witness commits; response is lost, and no later revision has advanced | Both may be advanced | Retry exact candidate; primary returns idempotent and witness returns the same current logical checkpoint |
| Witness commits; response is lost, then a higher revision advances | Witness floor is now higher | Retry old candidate; witness returns `SUPERSEDED`; reject old candidate and reconcile using the current head |
| Witness unavailable after primary commit | Primary advanced, witness state unknown/unchanged | Keep candidate unauthorized; retry exact candidate when available |
| Higher candidate arrives while older candidate is witness-pending | Primary may advance further | Only the higher candidate can become authorized after both stores accept it; older pending candidate may become rollback-rejected and remains unauthorized |
| Primary restored below witness | Witness retains higher floor | Reject stale candidate at witness; reconcile primary upward using the exact witnessed payload/checkpoint |
| Witness restored below primary | Primary retains higher floor | Freeze authorization; validate the primary's highest signed snapshot and advance witness forward; never lower primary |
| Same revision has different digests | At least one authority has conflicting history | Reject, preserve evidence, and raise incident |
| Either store cannot prove its floor | State cannot be established | `UNKNOWN`; no cached acceptance or automatic reset |

A retry MUST preserve the exact registry identity, trust domain, root key identifier, revision, payload digest, policy identifier, expected predecessor, and request id. A root-key rotation changes the authorized signer metadata only; it MUST preserve the same monotonic partition key and current floor. A retry with any changed field is a new candidate and must pass all monotonic checks independently. A previously committed request ID is not a permanent authorization token: the checkpoint must still be the current witness head at its linearization point. Downstream consumers that retain authorization state must enforce monotonically increasing witness sequence numbers so a delayed older result cannot overwrite a newer accepted checkpoint.

## 7. Divergence reconciliation rules

The protocol never repairs divergence by decreasing a floor, deleting a witness record, resetting a sequence, or silently re-enrolling an identity.

- **Primary lower than witness:** primary must be advanced to the witnessed tuple using the exact payload whose digest matches the checkpoint. If the payload is unavailable, remain `RECONCILIATION_REQUIRED`.
- **Witness lower than primary:** enter `RECONCILIATION_REQUIRED` and lock normal witness advances. Validate the highest primary snapshot with the configured root key and policy, compare it with independently retained witness checkpoint/audit evidence, and require the separately authorized recovery procedure to establish a new recovery checkpoint that preserves the highest proven floor. Do not treat an ordinary `ADVANCED` call as recovery. If independent evidence or recovery authority is unavailable, remain locked.
- **Equal revision and equal digest:** verify checkpoint chain and policy; exact idempotent replay may restore normal operation.
- **Both stores restored to the same older point:** if independently retained checkpoint or audit evidence proves a later head, enter `RECONCILIATION_REQUIRED`; if no independent evidence can establish the true floor, remain `UNKNOWN` and do not authorize or re-enroll.
- **Equal revision and different digest:** permanent security conflict pending incident response; never choose one digest by timestamp or arrival order.
- **Different registry or trust domain:** treat as separate state keys; a cross-scope response is an identity failure, not a reconciliation case.

Reconciliation is a privileged, auditable operation. It MUST NOT be an unauthenticated endpoint or an automatic side effect of startup.

## 8. Enrollment, restore, and key lifecycle

Before first use, the witness must have an independently authorized enrollment record binding:

- immutable registry ID and trust domain;
- root key ID and public-key fingerprint;
- genesis revision and payload digest;
- witness policy/version;
- authorized enrollment principals;
- witness signing-key ID;
- an enrollment epoch and immutable audit reference.

Restore, ownership transfer, re-enrollment, key rotation/revocation, tenant split/merge, retirement, and emergency recovery are separate authority events. No restore path may lower the witnessed revision or reuse a retired enrollment epoch.

### Root-key rotation transition

A root-key rotation MUST NOT create a new partition key or genesis floor. The proposed rotation operation is an append-only authority event:

```text
rotateRootKey(
  identity = { protocol, registryId, trustDomain },
  currentRootKeyId,
  nextRootKeyId,
  activationRevision,
  rotationProof,
  policyId,
  requestId
)
```

The witness validates authorization by the currently active root key, proof of possession for the next key, and the separately approved administrative rotation authority. It appends a signed `ROOT_KEY_ROTATED` checkpoint event that preserves the current registry revision and payload digest while advancing the witness sequence and checkpoint chain. `activationRevision` must be greater than the current registry revision. The new key may sign registry snapshots only at or above that activation revision; the old key remains the active signer below it. A rotation retry is idempotent and a conflicting rotation is rejected. Exact proof formats and dual-control principals remain owner-approved policy details.

A restored witness with a lower sequence/checkpoint than independently retained evidence MUST enter a locked recovery state. It must not issue normal `ADVANCED` or `IDEMPOTENT` responses until an independently authorized recovery procedure proves and restores the latest checkpoint.

## 9. Required adversarial conformance suite

As the shared JSON fixture is expanded and consumed by the A/B implementations, it MUST cover at minimum:

1. initial enrollment accepted only with authorized enrollment proof;
2. first advance and exact idempotent retry;
3. response loss after primary commit;
4. response loss after witness commit;
5. witness unavailable after primary commit;
6. two concurrent higher revisions in both arrival orders;
7. lower revision after a witnessed higher revision;
8. same revision with changed digest;
9. changed registry ID, trust domain, root key ID, or policy ID;
10. wrong predecessor digest and sequence gap;
11. primary restore below witness;
12. witness restore below primary;
13. both stores restored to an older common point;
14. object/namespace deletion and recreation;
15. exact retry after recovery and duplicate request delivery;
16. malformed, unsigned, stale, or cross-scope witness response;
17. primary or witness state unavailable / unreadable;
18. inability to retrieve the exact payload needed for forward reconciliation;
19. root-key rotation with same-floor preservation, old-key/new-key authorization, proof-of-possession, activation revision, lost response, and duplicate rotation request.

Every vector MUST provide `expectedPrimaryState` and `expectedWitnessState` as separate post-operation state oracles, plus verifier state, authorization boolean, and incident classification. Every candidate MUST bind `rootKeyId` and `policyId` as authenticated checkpoint attributes. A policy mismatch MUST be rejected before either store mutates. Outcomes must distinguish `REJECTED`, `UNKNOWN`, and `NOT_RUN`; absence of evidence is not a pass.

## 10. Mandatory independent-administration proof

A witness is not independent merely because it is a separate service, database, Durable Object, namespace, or cloud product.

Provider qualification must prove, with explicit principals and tested permissions:

- primary-store administrators cannot write, delete, restore, re-enroll, or rotate witness state;
- witness administrators cannot rewrite the primary registry root, primary database, or deployment pipeline;
- application runtime credentials cannot administer either control plane;
- recovery credentials are separately held, time-bounded, audited, and tested;
- audit evidence survives restore of either data plane;
- backup retention and restore operations cannot silently rewind the witness checkpoint;
- cross-account or cross-organization independence is documented, or compensating controls are tested.

No implementation may claim independent anti-rollback until these controls are demonstrated in a non-production adversarial exercise.

## 11. Decisions that remain owner-controlled

These decisions materially change the trust model and therefore remain unresolved:

1. **Witness owner and administrative boundary:** which separately accountable owner and organization control witness administration and recovery.
2. **Witness topology:** one independently administered witness or a quorum of independent witnesses.
3. **Availability policy:** whether every witness outage blocks all new snapshot authorization (recommended fail-closed default) and what recovery-time objective is acceptable.
4. **Emergency recovery:** which principals can authorize re-enrollment after witness corruption, and whether two-person approval is mandatory.
5. **Cost ceiling and provider:** approved provider, region, retention, expected request volume, and budget.

These are not silently selected by this design. Until approved and evidenced, no provider-specific implementation or production resource is permitted.

## 12. Acceptance gate

The protocol is ready for implementation planning only after the owner-controlled decisions above are recorded and the shared A/B conformance fixture is reviewed. Production activation additionally requires:

- persistent A and B provider implementations;
- independent witness implementation and key custody;
- exact-head CI and independent red-team review;
- crash/retry and restore adversarial tests;
- independently retained audit evidence;
- cross-repository end-to-end verification;
- explicit production authorization.

**Current decision:** design-only. No production anti-rollback claim, no provider approval, no deployment, and no authority change.


## 13. Shared A/B witness transaction vectors

The language-neutral fixture (fixture schema version 2; protocol version remains MBREG1 witness transaction v1) is:

`docs/architecture/mbreg1-witness-transaction-v1-conformance-vectors.json`

It contains twelve symbolic scenarios: first advance, exact current-head idempotency, superseded replay after restore, primary-commit/witness-outage exact retry, rollback, same-revision equivocation, stale-predecessor rebase, root-key rotation without floor reset, primary restore below witness, witness restore below primary, correlated restore below independent evidence, and policy mismatch rejected before store mutation.

The fixture is schema version 2 and remains **PROPOSED / NOT YET CONSUMED BY A OR B**. Digest, checkpoint, and proof labels are symbolic and must be replaced with real cryptographic test material by executable A/B suites. A JSON parse check passed and scenario IDs are unique. This is structural validation only, not behavioral conformance evidence.


## 14. Vector-oracle hardening and policy binding

The shared fixture now provides an explicit post-operation oracle for both stores in every scenario:
- `expectedPrimaryState`: exact primary revision and payload digest, plus restore metadata where relevant.
- `expectedWitnessState`: exact witness revision, payload digest, sequence, checkpoint digest, and active-root metadata where relevant.
- Every candidate binds `rootKeyId` and `policyId`; these remain checkpoint attributes and do not alter the partition key.
- A negative `policy-mismatch-rejected-before-store-mutation` scenario requires `IDENTITY_REJECTED`, authorization false, and byte-for-byte unchanged primary/witness logical state.

These additions address the independent review gaps in the initial symbolic fixture. They improve the test oracle but do not convert symbolic values into cryptographic material and do not establish A/B behavioral conformance. The fixture remains proposed until executable consumers validate every state transition.

## 15. A/B implementation gap confirmed by exact-head source inspection

A source inspection of Security Engine PR #18 (8dfe26359c46e0f64ecbb2d57ae18746cea9dedf) and Cloud Connector PR #690 (f24b46cbbb63646d0fc975146bed7d65189a71b3) confirms:

- A's AuthenticatedRegistryAdapter currently accepts and verifies the primary MonotonicRevisionStore; it has no injected witness interface, witness checkpoint verifier, transaction journal, or BOTH_COMMITTED authorization gate.
- B's createAuthenticatedRegistryVerifier currently accepts and verifies the primary revisionStore; it has no injected witness interface, witness checkpoint verifier, transaction journal, or BOTH_COMMITTED authorization gate.
- B's scope-isolation conformance double models only per-scope primary revision floors. It is not a witness implementation.
- The existing mbreg1-monotonic-revision-store-v1 fixture consumed by A and B validates primary CAS semantics only. It does not consume the separate witness transaction fixture.

Consequently, a passing A/B primary-store test suite MUST NOT be reported as witness transaction conformance. The twelve witness vectors remain specification oracles, not implementation tests.

### Required implementation sequence

1. Define one language-neutral witness request/checkpoint schema with canonical byte encoding, domain separation, stable request-ID derivation, exact scope binding, and signed response verification.
2. Add an injected witness interface and a verifier orchestration boundary in A and B. Missing witness configuration must not be silently treated as a successful BOTH_COMMITTED result.
3. Add a durable transaction/retry record or an equally strong recoverable mechanism for PRIMARY_COMMITTED_WITNESS_PENDING, UNKNOWN, and RECONCILIATION_REQUIRED; define crash behavior before implementation.
4. Implement exact retry, SUPERSEDED, PREDECESSOR_STALE, and sequence-fencing behavior.
5. Consume the same witness transaction vectors in both languages against the actual orchestration code. Replace symbolic digest/checkpoint/proof labels with real cryptographic fixtures where signature verification is exercised.
6. Run exact-head A/B CI and independent hostile review; test the provider only after provider qualification and explicit provisioning approval.

**Security consequence:** current A/B verifier success proves root signature, freshness, identity/policy checks as implemented, and primary-store acceptance. It does not prove an independent witness accepted the same checkpoint. Production anti-rollback remains **NOT ESTABLISHED**.

## 16. Implementation checkpoint — 2026-12-14 (supersedes the source-presence claims in §15)

The exact-head source audit has advanced beyond the earlier baseline recorded in §15. The historical SHA values in §15 describe the pre-orchestration audit and MUST NOT be used as current source references.

### Current implementation evidence

- Security Engine PR #18, exact head `47e5923d7f79dbf3a1d800de0626e828fe4c4177`, adds `scripts/witness_transaction.py` and `scripts/witness_transaction_journal.py`. The authenticated adapter now supports an injected witness transaction, checkpoint-verification dependency, and journal. Independent witness is required by default; the explicit primary-only opt-out is limited to local/dev mode. Snapshot authorization is returned only after the journal confirms `BOTH_COMMITTED`.
- A's `SQLiteWitnessTransactionJournal` provides local/dev durable transaction records, atomic transitions, exact request/candidate binding, idempotent finalization, and recovery after process/journal reconstruction. It is not an independent anti-rollback authority and remains vulnerable to host/database restore.
- Cloud Connector PR #690, exact head `e15b0e0acf56ea6be77e66b01e43ef7fcc9ad5ee`, adds `security-gate-witness-transaction.js` and `security-gate-witness-transaction-journal.js`. The authenticated verifier now requires injected witness transaction configuration by default and returns a snapshot only after exact `BOTH_COMMITTED` journal finalization.
- B's journal adapter includes a SQLite-backed Durable Object `transactionSync()` path and an asynchronous KV transaction fallback. Tests exercise fake storage implementations; no live Durable Object namespace, binding, deployment, or Cloudflare runtime qualification exists.
- Both implementations require exact request identity on retry, preserve the primary-committed/witness-pending state on witness/checkpoint failure, and prevent a pending transaction from authorizing. The current implemented journal/orchestrator state subset is `NEW`, `PRIMARY_COMMITTED_WITNESS_PENDING`, and `BOTH_COMMITTED`; the full protocol's `UNKNOWN` and `RECONCILIATION_REQUIRED` operational recovery state machines are not yet established end-to-end.
- Security Engine CI run `49183383986`: Python 3.11.18 and 3.13.17 unit-test jobs passed on the exact A head.
- Cloud Connector CI run `49184197237`: Node tests, npm dependency audit, JavaScript syntax, and Wrangler configuration checks passed on the exact B head. Staging post-deploy smoke was skipped because no deployment occurred.
- Cloud Connector full-history secret scan run `49184197304`: Gitleaks scanned 9,321 commits / approximately 27.68 MB and reported no leaks. Merge-resolution coverage reported 217 covered, 216 eligible, 0 unsupported, and 0 unscanned. Allowlist necessity remains `UNKNOWN / NECESSITY_NOT_RUN`.
- Cloud Connector SonarCloud Quality Gate passed with zero new/open issues in the latest analysis. Reported new-code coverage was 0.0%; CI tests passed separately, but coverage ingestion is not integrated. Gitar's latest review had no open findings.

### Remaining conformance and trust gaps

1. The shared schema-v2 twelve-scenario fixture remains `PROPOSED_CONFORMANCE_VECTORS_NOT_YET_CONSUMED_BY_A_OR_B`. Passing local A/B tests do not establish shared fixture conformance.
2. Witness and checkpoint verifier remain injected interfaces. There is no qualified live independent witness provider, no real signed-checkpoint verification against a deployed trust root, and no operational witness key custody.
3. B's Durable Object journal path has only fake-storage tests. Live Cloudflare runtime semantics, binding configuration, deployment, and PITR restore behavior are unqualified. A's SQLite journal is local/dev only.
4. No separate administrative account/organization boundary has been proven; no M-of-N witness or independently operated monitor quorum is deployed.
5. The MBTG1 envelope identifier versus MBREG1 witness-transaction identifier boundary remains a compatibility issue requiring explicit tests; no wire-level rename is authorized.
6. Restore divergence, correlated restore, namespace deletion/recreation, recovery authority, sequence fencing across downstream consumers, and the complete `UNKNOWN` / `RECONCILIATION_REQUIRED` workflow remain incomplete.

### Current decision

The A/B orchestration slice is implemented and exact-head CI-verified, but shared conformance and production anti-rollback are **NOT ESTABLISHED**. Both PRs remain draft/open/unmerged. No cloud resources, secrets, accounts, namespaces, spend, deployment, merge, or Main/Production mutation were performed.

## 17. Cross-runtime journal and SQLite Durable Object hardening — 2026-12-24

A new exact-source review found two concrete integration defects in the B-side journal implementation and one cross-language serialization mismatch.

### Canonical transaction bytes

- A-side Python journal serializes the complete transaction candidate with the shared canonical JSON routine, sorting object keys by UTF-16 code-unit order.
- B-side JavaScript journal previously used insertion-order `JSON.stringify(candidate)`. The same logical candidate therefore produced different stored bytes across A and B.
- Security Engine PR #18 adds an exact candidate-byte regression assertion in commit `b9ee345f5f208aa95251d4665af28ccddaa8ba4f`. Unit tests passed on Python 3.11.18 and 3.13.17 in run `51448178885`.
- Cloud Connector PR #690 now canonicalizes candidate bytes before journal binding, using an explicit UTF-16 code-unit comparator. The comparator is intentionally not `localeCompare`: locale-sensitive collation is not a deterministic cross-runtime canonical encoding.
- B-side exact-byte regression test verifies the serialized candidate matches the Python journal's canonical field order.

### SQLite-backed Durable Object API correction

- The previous `transactionSync()` branch detected and called top-level `storage.get/put`, which are asynchronous APIs. This is not valid inside a synchronous transaction callback.
- The branch now requires and calls `storage.kv.get/put`, the synchronous KV API documented for SQLite-backed Durable Objects.
- The revised fake deliberately exposes both synchronous `storage.kv` and asynchronous top-level `storage.get/put`. It therefore detects accidental use of the asynchronous methods rather than reproducing the old implementation mistake.
- The regression was observed before the implementation fix: run `51448692081` failed with `requestId is already bound to a different candidate` on the SQLite-backed fake.
- The fix is in Cloud Connector PR #690 commit `f1fbbd9e6b783acf2fb7e9fd07b1a1d40fad106e`. The follow-up test refactor is commit `bcb6dbf4af70f75e5c186c5994c4d95295360058`.
- Exact-head test run `51449099373`: 305 tests passed, zero failed; npm audit reported zero vulnerabilities; JavaScript syntax and Wrangler configuration checks passed.
- SonarCloud check `158986074398`: Quality Gate passed, zero new issues, zero accepted issues, zero Security Hotspots, and zero duplicated lines on new code. Reported new-code coverage remains 0.0%; this is a measurement-ingestion gap and must not be interpreted as test coverage evidence.
- The staging post-deploy smoke was skipped. No deployment or live Durable Object runtime qualification occurred.

### Dependency security

The transitive `semver` dependency was updated from 7.8.5 to 7.8.6 in the Cloud Connector lockfile and pinned by an override. The change addresses GHSA-rfgr-cjwv-66j6 / CVE-2026-137201. The exact-head npm audit in run `51449099373` reported zero vulnerabilities.

### Remaining limits

- These changes establish canonical local journal bytes and correct API selection in the tested fake. They do not prove live Cloudflare Durable Object behavior, PITR/restore resistance, or independent administrative authority.
- The twelve-scenario shared witness transaction fixture remains not fully consumed by both A and B as an executable cross-repository conformance suite. These exact-byte and journal API tests do not close that gap.
- No independent witness provider, witness key custody, separate administrator domain, monitor quorum, or production anti-rollback authority has been qualified.
- The witness protocol's production anti-rollback status therefore remains **NOT ESTABLISHED**.

All implementation changes described above remain on Draft/Open/Unmerged PRs. No production resource, secret, namespace, deployment, merge, or Main mutation was performed.


### Supply-chain scan disposition

Cloud Connector PR #690 Gitleaks run `51449099259` passed the PR change-range scan and merge-resolution scan, but the full-history fetched-ref scan failed because five historical `generic-api-key` findings were reported in older commits. Initial inspection found commit-hash strings in a historical execution ledger and scanner/test fixture material in the other findings. These have not yet been formally dispositioned as false positives; no allowlist or scanner-policy relaxation was made. Treat the full-history secret-scan gate as **FAILED / UNRESOLVED**, not as clean. The current PR diff scan itself passed.
