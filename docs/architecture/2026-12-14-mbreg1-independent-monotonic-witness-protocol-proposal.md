# MBREG1 Independent Monotonic Witness Protocol — Design Proposal

**Date:** 2026-12-14  
**Status:** Proposed protocol boundary; not approved for production and not implemented.  
**Applies to:** A-side Security Engine and B-side Cloud Connector MBREG1 verifier integration.

## 1. Problem statement

A provider-neutral compare-and-advance store prevents concurrent writers from accepting stale revisions while its authoritative state remains intact. It does not prevent an actor who can restore or replace that store from restoring an older revision floor.

Production anti-rollback therefore requires an independent monotonic witness whose state cannot be rolled back by the same principal, account, credential set, or recovery procedure that controls the primary registry store.

## 2. Security objectives

The witness protocol MUST:
1. Detect a previously accepted registry revision being presented again after a later revision was witnessed.
2. Detect two different payload digests claimed for the same registry identity and revision.
3. Bind each checkpoint to one immutable registry identity and trust domain.
4. Be idempotent under retry after an ambiguous response.
5. Fail closed when witness state is unavailable, ambiguous, malformed, or unverifiable.
6. Make restore, replacement, ownership transfer, and key rotation visible as explicit auditable authority events.
7. Prevent the primary store operator from independently rewriting or rolling back witness state.
8. Preserve evidence sufficient for independent verification and incident reconstruction.

The witness MUST NOT:
- accept a registry revision based only on caller-provided claims;
- trust a root public key or witness endpoint supplied by an untrusted request;
- silently reset state when a namespace, account, object, or tenant is recreated;
- return success before its monotonic state transition is durably committed;
- convert witness unavailability into a permissive or cached acceptance.

## 3. Threat model and trust separation

### Protected assets
- Registry identity and trust-domain binding.
- Highest accepted revision and its canonical payload digest.
- Witness signing identity and append-only history.
- Authority-change and restore audit trail.

### Adversaries in scope
- Network attacker replaying old signed MBREG1 snapshots.
- Compromised application worker or primary-store credential.
- Operator able to restore the primary database or Durable Object storage history.
- Concurrent or delayed requests racing to advance a revision.
- Tenant mix-up, object-ID substitution, or namespace recreation.
- A malicious or compromised deployment pipeline with primary-store write access.

### Explicit residual risks
- Simultaneous compromise of the independently administered witness and primary authority.
- Collusion between all witness administrators.
- Cryptographic primitive compromise.
- A malicious root authority signing a new, valid but harmful registry payload.
- Availability loss when the witness cannot be reached.

The witness is independent only if its administrative authority, credentials, recovery controls, and audit evidence are demonstrably outside the primary store's rollback domain. Different service names or two databases in one account do not establish independence.

## 4. Canonical identity and checkpoint

The witness monotonic partition key MUST be exactly:

- `protocol`: fixed value `MBREG1`.
- `registry_id`: immutable registry identifier.
- `trust_domain`: immutable tenant/security boundary.

The `root_key_id` is a signed checkpoint attribute, not part of the partition key. Root-key rotation MUST preserve the same revision floor and checkpoint chain; changing a root-key identifier MUST NOT create a fresh monotonic namespace.

A checkpoint MUST bind at least:

- canonical partition key;
- authorized `root_key_id` used for the registry payload signature (metadata only; never a partition key);
- witness signing-key identifier;
- monotonically increasing registry revision;
- SHA-256 digest of the exact canonical MBREG1 payload bytes;
- predecessor checkpoint digest (genesis sentinel only for initial enrollment);
- witness sequence number;
- witness policy/version identifier;
- witness timestamp or independently verifiable issuance metadata;
- witness signature over a domain-separated canonical encoding.

The canonical encoding and digest domain MUST be versioned and tested with shared cross-repository vectors before implementation. Do not silently reuse the MBREG1 payload signature domain for witness checkpoints.

## 5. Atomic witness operation

Proposed operation:

`advance(identity, revision, payload_digest, predecessor_checkpoint_digest, policy_id)`

The witness MUST perform one serialized, durable state transition. The result space is:

| Condition | Result | Caller action |
|---|---|---|
| Identity not enrolled and enrollment explicitly authorized | `ENROLLED` | Continue only with returned signed checkpoint |
| Higher revision with correct predecessor | `ADVANCED` | Continue only after verifying signed checkpoint |
| Same revision and same payload digest | `IDEMPOTENT` | Continue using the same checkpoint |
| Lower revision | `ROLLBACK_REJECTED` | Reject snapshot |
| Same revision, different digest | `EQUIVOCATION_REJECTED` | Reject and raise security incident |
| Wrong predecessor / sequence gap | `CHAIN_MISMATCH` | Reject and investigate |
| Identity, policy, or authority mismatch | `IDENTITY_REJECTED` | Reject |
| Store unavailable, timeout, malformed result, uncertain commit | `WITNESS_UNAVAILABLE` / error | Fail closed; retry idempotently |

A lost response after a successful commit MUST be recoverable by repeating the exact same request. The witness MUST return the same checkpoint for an exact retry, not create a second logical advance.

## 6. Enrollment and authority lifecycle

Enrollment is a privileged, separately audited ceremony. It MUST bind the registry identity, trust domain, initial root key ID, genesis revision/digest, policy version, and authorized principals.

The protocol MUST separately define:
- root-key rotation and revocation without floor reset;
- witness-key rotation and revocation;
- ownership transfer;
- tenant split/merge;
- disaster recovery and restore;
- registry retirement and re-enrollment;
- emergency override, if any.

No emergency override may silently lower a revision. Recovery from a corrupted witness requires a separately authorized re-enrollment epoch, a signed reason, independent approval, and permanent audit evidence. The exact epoch transition policy remains an open decision.

## 7. A/B verification order

1. Parse MBREG1 strictly and enforce canonical framing/schema.
2. Verify the MBREG1 root signature against locally trusted root configuration.
3. Enforce freshness and schema policy.
4. Compute the exact canonical payload digest.
5. Ask the primary monotonic store to compare-and-advance.
6. Ask the independent witness to compare-and-advance using the same registry identity, revision, digest, and prior witness checkpoint.
7. Verify the witness response signature, identity, policy, revision, digest, predecessor, and sequence.
8. Only then mark the snapshot as authenticated for downstream key resolution.
9. Any error or disagreement between primary store and witness is fail-closed and creates a security event.

The proposed default ordering is primary compare-and-advance first, then independent witness compare-and-advance. Authorization is withheld until both durable outcomes are verified and the exact identity, revision, digest, and policy match. This does not claim a distributed atomic transaction. A crash after primary commit leaves the candidate unauthorized; exact retry must return the primary's idempotent result and then retry the witness. A lost witness response is resolved by exact idempotent retry. If the stores diverge after restore or partial progress, the verifier enters a locked reconciliation state and may only move a floor forward.

The detailed protocol and recovery state machine are specified in [MBREG1 Witness Transaction State Machine and Recovery Protocol](2026-12-14-mbreg1-witness-transaction-state-machine.md). It defines externally observable states, the witness request contract, the failure matrix, reconciliation rules, and the adversarial acceptance suite. The ordering is an engineering proposal pending review, not a production-approved operational policy.

## 8. Required conformance and adversarial tests

- first enrollment and unauthorized enrollment rejection;
- strictly higher revision and correct predecessor;
- exact retry after response loss;
- lower revision after successful advance;
- same revision with changed digest;
- wrong registry identity or trust domain;
- predecessor mismatch and sequence gap;
- concurrent higher revisions in both arrival orders;
- primary store committed / witness failed;
- witness committed / response lost;
- witness restore to an earlier checkpoint;
- primary and witness restore independently and together;
- object/namespace deletion and recreation;
- ownership transfer and key rotation;
- cross-tenant access and confused-deputy attempts;
- witness timeout, malformed signature, stale checkpoint, and unavailable key;
- backup/restore and disaster-recovery exercise with independently checked audit records.

Tests MUST distinguish `REJECTED`, `UNKNOWN`, and `NOT_RUN`; missing evidence is never a pass.

## 9. Provider qualification gates

Before selecting any implementation:
1. Identify two distinct administrative trust domains: primary store and witness.
2. Prove that primary administrators cannot restore, delete, rewrite, or re-enroll witness state.
3. Prove that witness administrators cannot modify the primary registry root or deployment pipeline.
4. Document consistency, durability, idempotency, backup/restore, region failover, retention, and audit guarantees.
5. Obtain a cost estimate and explicit resource-owner approval before provisioning.
6. Run adversarial recovery tests in a non-production environment.
7. Define service ownership, on-call, incident handling, and key custody.
8. Publish shared A/B test vectors and verify byte-identical behavior.

A second storage service under the same account, credentials, organization administrator, or restore authority does not pass this gate without compensating controls and evidence.

## 10. Current decision and non-goals

- This document and the linked transaction-state-machine document define a proposed protocol boundary only.
- No provider, account, namespace, witness key, root authority, or ownership model is selected.
- No witness code, runtime wiring, permission, secret, database, or production resource is created.
- Current A-side SQLite remains local/dev only.
- Current B-side in-memory store remains a conformance test double only.
- Production anti-rollback remains **NOT ESTABLISHED**.
- MBTG1 Ledger claim binding, GitHub OIDC verification, and atomic one-time claim remain separate downstream gates.

## 11. Decision required before implementation

The system owner must approve:
1. The immutable registry identity and trust-domain model.
2. The independent witness administrative boundary and its accountable owner.
3. The enrollment, restore, emergency recovery, and key-rotation authority model.
4. The acceptable availability trade-off for fail-closed witness unavailability.
5. Whether production requires one independent witness or a multi-witness quorum.

Until these decisions have explicit evidence, implement no provider-specific witness and grant no production authorization.


## 12. Shared A/B monotonic-store conformance vectors

The repository now contains language-neutral sequential and validation vectors at:

`docs/architecture/mbreg1-monotonic-revision-store-v1-conformance-vectors.json`

The fixture covers first acceptance, exact idempotent replay, rollback, same-revision equivocation, higher-revision advancement, replay after advancement, stale revision after advancement, invalid inputs, and allowed linearizations for concurrent revisions 8 and 9.

Cross-language API spelling is intentionally idiomatic rather than byte-identical:
- Python A-side protocol method: `accept_revision(RevisionCandidate)`.
- JavaScript B-side adapter method: `acceptRevision({ revision, payloadDigest })`.
- Shared semantic field mapping: `revision` is the same positive safe integer; Python `payload_digest` and JavaScript `payloadDigest` are the same lowercase 64-character SHA-256 digest; outcome strings are identical and case-sensitive.

The current A-side SQLite table uses a singleton floor, so one database instance is scoped to exactly one registry identity. It MUST NOT be shared across registries or tenants. Any future multi-identity backend must key state by the full immutable identity tuple and enforce tenant isolation in the atomic transaction. B's injected store must be configured with the same scope; an adapter instance or hidden global singleton is not sufficient proof of isolation.

Both implementation PRs now consume byte-identical copies of this fixture (Git blob SHA `90385da1099e1c0981b97e2d6c5b9dc65e502a37`):
- A-side Security Engine PR #17, exact head `ab7bd3e7a99684c2d7c6e27c2851502f6db13b86`: CI run `49174351818` passed 135 tests on Python 3.11.18 and 135 on Python 3.13.17. Gitar approved High risk; 3 findings closed / 3 total, no open findings.
- B-side Cloud Connector PR #689, exact head `5fa25c104399b3dea996099509da7bd8ff9f4721`: CI run `49174224125` passed 273 Node tests and 214 Cloudflare/Vitest tests across 27 files, with syntax checks and Wrangler dry-runs passing. Staging post-deploy smoke was skipped.
- B full-history secret scan `49174224102`: PASS; 9,277 commits scanned, no leaks; merge-resolution 217/217 covered, 216 eligible, 0 unsupported, 0 unscanned. Allowlist necessity remains `NECESSITY_NOT_RUN / UNKNOWN`.

The fixture's two allowed linearizations are replayed sequentially to validate ordering semantics; they are not represented as a race test. Separate A-side threaded and B-side concurrent-request tests exercise contention against their respective test implementations. This establishes shared-vector conformance for the tested implementations, not production-store conformance or independent anti-rollback.


## 11. v2 primary-store scope binding status (2026-12-14)

The primary-store contract has been advanced to v2 in stacked implementation PRs:
- Security Engine [PR #18](https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/18), exact head `8dfe26359c46e0f64ecbb2d57ae18746cea9dedf`, CI `49176863483` passed on Python 3.11.18 and 3.13.17; Gitar approved with no open findings.
- Cloud Connector [PR #690](https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/690), exact head `f24b46cbbb63646d0fc975146bed7d65189a71b3`, CI `49176794488` passed; Gitar approved with 2/2 findings closed and no open findings. Full-history secret scan `49176794491`: PASS — 9,287 commits scanned, no leaks; merge-resolution 217/217 covered, 216 eligible, 0 unsupported, 0 unscanned. Allowlist necessity remains UNKNOWN / NECESSITY_NOT_RUN.

The v2 primary-store call binds `registry_id/registryId` and `trust_domain/trustDomain` from trusted local verifier configuration. The A-side SQLite database persists a single-scope binding, rejects cross-scope reuse, and refuses to auto-bind a legacy unscoped database that already contains a revision floor. B forwards the trusted pair to the atomic store contract and tests independent floors for distinct pairs; no persistent B provider is included.

The v1 shared fixture continues to define revision/digest outcome semantics only. Cross-scope isolation is separately tested; v1 fixture success must not be described as proof of multi-tenant isolation.

This v2 primary-store binding is a prerequisite hardening step, **not** the independent witness described in this proposal. The witness, its separate administrative authority, restore policy, signed checkpoint chain, enrollment ceremony, and crash/retry reconciliation remain unimplemented and production anti-rollback remains NOT ESTABLISHED.


## 13. Root-key rotation cannot reset monotonic state

A hostile review identified a namespace-reset hazard if `root_key_id` were included in the witness storage partition key. The monotonic partition key is therefore restricted to `(protocol, registry_id, trust_domain)`. `root_key_id` remains bound into the signed checkpoint and policy decision, but it is not a storage-key dimension. An authorized key rotation must preserve the current revision, digest history, and checkpoint predecessor chain. A new key ID alone is never sufficient to enroll a new genesis floor.


## 14. Root-key rotation and concurrent predecessor handling

The linked transaction-state-machine design now specifies an append-only `ROOT_KEY_ROTATED` witness event. It preserves the registry revision floor and advances only the witness sequence/checkpoint chain. The new key has an explicit activation revision; the key ID is never a partition-key dimension. It also distinguishes a stale predecessor caused by a concurrent valid advance (`PREDECESSOR_STALE`, eligible for verified rebase) from an unknown chain predecessor (`CHAIN_MISMATCH`, reject).


## 15. Shared witness transaction vectors

The initial language-neutral scenario fixture is `mbreg1-witness-transaction-v1-conformance-vectors.json`. It covers eleven crash/retry, concurrency, root-key rotation, superseded replay, and restore-divergence scenarios. It is symbolic and **not yet consumed by either A or B implementation**; JSON parsing and unique scenario IDs were checked, but no behavioral conformance is claimed.
