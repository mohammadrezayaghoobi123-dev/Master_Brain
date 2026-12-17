# MBREG1 Production Monotonic Store — Provider Qualification ADR

**Date:** 2026-12-14  
**Status:** Candidate evaluation only; no provider approved, provisioned, or deployed.  
**Scope:** Production anti-rollback state for MBREG1 authenticated registry snapshots.

## Decision

Do not treat the current A-side SQLite adapter or B-side in-memory conformance store as production anti-rollback protection.

Cloudflare SQLite-backed Durable Objects are a technically plausible candidate for a strongly consistent, transactional compare-and-advance primitive, but they are **not approved as the sole anti-rollback authority** by this ADR. No namespace, binding, migration, Worker, secret, or account resource is created or changed.

## Evidence-based Cloudflare assessment

Cloudflare's official documentation states that:
- Durable Object attached storage is private to an object and provides transactional, strongly consistent storage.
- SQLite-backed Durable Objects support SQL and transaction APIs; storage operations are atomic/isolated and writes can be made in one transaction.
- SQLite-backed Durable Objects support point-in-time recovery to a point in the previous 30 days.
- New Durable Object namespaces should use the SQLite storage backend; Cloudflare's July 9, 2026 change says new namespaces must use SQLite-backed migrations.
- SQLite storage billing was scheduled to become enabled in January 2026.

Official references:
- https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/
- https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- https://developers.cloudflare.com/changelog/post/2026-07-09-restrict-new-kv-backed-namespaces/

## Security interpretation

The DO storage guarantees support an atomic per-object floor while the authoritative storage history remains intact. They do **not** by themselves establish protection against:
- a principal with sufficient Cloudflare account permissions restoring a previous PITR bookmark;
- deletion/recreation or namespace migration mistakes;
- compromise of the account, deployment credentials, or the authority that can select/restore storage history;
- correlated rollback of both the verifier and its only state store;
- cross-region disaster recovery that silently starts from an older state.

Therefore a DO-backed implementation can be a durable linearizable store candidate, but cannot be called an independent anti-rollback witness unless its restore/administrative threat model is separately bounded and an independent authority detects or prevents rollback.

## Mandatory acceptance criteria before implementation approval

1. **Authority separation:** identify the registry owner, service principal, account boundary, deployment principal, storage administrator, and emergency restore principal.
2. **Atomicity:** one serialized transaction must compare (revision, payload_digest) and update the floor. No split read/write path.
3. **Durability:** a response indicating ACCEPTED/IDEMPOTENT must not escape before the write is durably committed under the selected platform's documented guarantees.
4. **Restore resistance:** define who may invoke PITR/restore, whether restore is disabled or independently approved, and how the verifier detects a restored lower floor.
5. **Independent witness:** production must have an independently controlled monotonic checkpoint or equivalent mechanism outside the rollback authority of the primary store. Merely placing two copies in the same account is not automatically independent.
6. **Failover:** prove that failover, object recreation, namespace migration, account recovery, and disaster recovery cannot silently reset the floor.
7. **Adversarial tests:** concurrent updates, stale replica, crash during commit, post-commit response loss, restore to a pre-accept bookmark, object deletion/recreation, wrong object ID, and cross-tenant access.
8. **Operational controls:** backup/restore runbook, audit log, alerts on restore/namespace changes, retention, key rotation, and incident response.
9. **Cost approval:** obtain a current cost estimate for storage and request volume. Do not provision a paid resource without explicit owner approval.
10. **No production claim:** until all criteria have evidence, the result remains UNKNOWN / NOT ESTABLISHED.

## Current status

| Layer | Status |
|---|---|
| A-side provider-neutral interface | Implemented in Security Engine PR #17; exact-head tests passed |
| A-side SQLite local/dev adapter | Implemented and tested; not independent anti-rollback |
| B-side injected store boundary | Injected verifier boundary implemented in Cloud Connector PR #689; exact-head CI passed |
| B-side persistent store provider | Not implemented |
| Cloudflare DO SQLite as candidate | Documented, not approved/provisioned |
| Independent rollback witness | Not implemented |
| Production anti-rollback | NOT ESTABLISHED |

## Next safe action

Create a threat-model and ownership decision for the independent witness and restore authority before writing a Cloudflare-specific adapter. Keep all current PRs Draft/Open/Unmerged and do not deploy.


## Addendum — v2 registry/trust-domain binding evidence (2026-12-14)

The provider-neutral primary-store boundary now has a v2 scope-binding proposal in stacked Draft PRs:
- A-side Security Engine PR #18, head `8dfe26359c46e0f64ecbb2d57ae18746cea9dedf`; exact-head CI run `49176863483` passed on Python 3.11.18 and 3.13.17; Gitar approved, no open findings.
- B-side Cloud Connector PR #690, head `f24b46cbbb63646d0fc975146bed7d65189a71b3`; exact-head CI run `49176794488` passed, Gitar approved with 2 findings closed and no open findings. Full-history secret scan `49176794491`: PASS — 9,287 commits scanned, no leaks; merge-resolution 217/217 covered, 216 eligible, 0 unsupported, 0 unscanned. Allowlist necessity remains UNKNOWN / NECESSITY_NOT_RUN.

A binds the SQLite floor database to one persisted `(registry_id, trust_domain)` pair and fails closed if a populated legacy v1 database has no scope metadata. B requires the trusted pair at verifier construction and forwards it to the store operation; its current test double isolates per pair, but B still has no persistent provider.

These changes do not alter the provider qualification decision: Cloudflare DO remains a candidate only, no resources are provisioned, the independent witness is not implemented, and production anti-rollback remains NOT ESTABLISHED. v1 shared vectors cover outcome semantics, not scope isolation.


## Addendum — witness transaction/recovery protocol design (2026-12-14)

A provider-neutral transaction state machine is now proposed in [MBREG1 Witness Transaction State Machine and Recovery Protocol](2026-12-14-mbreg1-witness-transaction-state-machine.md).

The design prescribes primary compare-and-advance followed by independent witness compare-and-advance, with authorization withheld until both durable outcomes match the exact trusted identity, revision, digest, and policy. It explicitly does not claim distributed atomicity. It defines exact retries after uncertain commits, locked reconciliation after restore/divergence, and adversarial tests for both primary-below-witness and witness-below-primary cases.

This remains a protocol proposal only. No provider, witness owner, topology, budget, key, account, namespace, or runtime is selected. Owner approval is still required for the independent administrative boundary, single witness versus quorum, outage policy, and emergency recovery authority. Production anti-rollback remains NOT ESTABLISHED.


## Addendum — external transparency-log candidate assessment (2026-12-14)

A limited provider scan was performed to avoid assuming that a second database alone is an independent witness.

### Candidate 1: Cloudflare SQLite Durable Objects — atomic CAS layer only

The current Cloudflare pricing documentation says SQLite-backed Durable Objects are available on Workers Free. The published free limits include 100,000 requests/day, 13,000 GB-s/day, 5 million row reads/day, 100,000 row writes/day, and 5 GB total SQLite storage. On the Free plan, exceeding a free-tier limit causes further operations of that type to fail rather than silently continuing as paid usage. These limits are finite; they are not a production availability guarantee. A spending limit is not a complete invoice cap because stored-data charges and some in-flight work can continue.

Official sources:
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/durable-objects/platform/spend-management/
- https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/

Assessment: plausible atomic compare-and-advance provider for a low-volume prototype under a separately administered Cloudflare account. It is not an independent witness if it shares the primary store's account administrator, credentials, or restore authority. SQLite DO point-in-time recovery remains a rollback path that must be detected externally. No account, namespace, binding, Worker, or paid resource is created.

### Candidate 2: Sigstore Rekor public transparency log — external audit/checkpoint layer

Sigstore documents Rekor as an append-only, tamper-resistant transparency log with inclusion proofs, consistency proofs, and public-log auditing. The public instance is documented with a 99.5% SLO and an on-call team. Its Merkle log and monitoring can provide independently operated evidence that a checkpoint existed and that the observed log history remains consistent.

Official sources:
- https://docs.sigstore.dev/logging/overview/
- https://github.com/sigstore/architecture-docs/blob/main/rekor-spec.md
- https://docs.sigstore.dev/about/security/

Important limitation: Rekor is not a per-registry atomic compare-and-advance API. It can record contradictory or out-of-order claims as separate append-only entries; the client/monitor must detect duplicate revisions, equivocation, stale sequence claims, and log inconsistency. Therefore Rekor is not approved as the sole monotonic CAS witness. It is a candidate independent checkpoint archive/monitoring layer only, subject to validating identity-indexed retrieval completeness, API limits, inclusion proof verification, and monitoring latency.

### Candidate 3: immudb — self-hosted verifiable history

immudb documentation describes an append-only database with client-verifiable cryptographic proofs and a server that can be run standalone or embedded. It may be evaluated as a self-hosted witness implementation, but it does not by itself provide administrative independence: the hosting account, operator credentials, backup/restore controls, and signing-key custody must be separated from the primary domain.

Official sources:
- https://immudb.io/docs/immudb/
- https://immudb.io/docs/develop/queries-history/

No hosted free tier, no-card guarantee, production atomicity qualification, or separate administrative owner is inferred from these pages.

### Recommended candidate architecture — not approved

For a low-volume prototype, evaluate (A) a SQLite Durable Object in a distinct Cloudflare account/admin boundary as the serialized compare-and-advance state machine, plus (B) Sigstore Rekor as an independently operated append-only checkpoint archive with an automated consistency/identity monitor. The DO remains subject to restore detection; Rekor supplies independent historical evidence but does not replace the per-registry CAS operation.

This candidate must pass:
1. prove the application/primary Cloudflare credentials cannot administer or restore the witness account;
2. prove the witness account's administrators cannot alter the primary registry or its deployment pipeline;
3. verify Rekor entry schema, lookup completeness for a stable witness identity, inclusion proofs, consistency proofs, rate limits, and outage behavior;
4. prove the monitor detects duplicate revision, same-revision equivocation, stale checkpoint, and a DO restore to an earlier revision;
5. run crash/retry, concurrent writer, and restore adversarial tests;
6. estimate actual usage against Free-plan limits and obtain explicit owner approval.

This is a research-backed candidate only. No account or resource has been provisioned; no no-card guarantee is made; production anti-rollback remains NOT ESTABLISHED.


## Addendum — Rekor API-generation and proof-custody qualification gate (2026-12-14)

The public transparency-log candidate must be qualified against the exact deployed API generation before any adapter is selected. Do not infer the public instance's API version from repository documentation alone.

Current official documentation/repository material exposes material compatibility risks:
- Rekor v2 documents a standard log API and a separate identity-log mode; the identity-log service is explicitly described as unstable/experimental and not for production use.
- The Rekor v2 client migration notes state that online verification/search and proof retrieval by identity/artifact are no longer provided by the log API; clients must retain the inclusion proof and checkpoint in a bundle. Monitoring moves toward tile retrieval and local proof computation.
- Rekor v1 OpenAPI describes `/api/v1/index/retrieve` as experimental/best-effort and warns that results may be incomplete. An index result therefore cannot prove non-inclusion or completeness.
- Sigstore's overview describes the public Rekor instance and its audit/monitoring model, but availability/SLO does not establish identity-index completeness or anti-rollback CAS semantics.

Qualification consequences:
1. Pin the exact public endpoint, API generation, entry schema, log ID, checkpoint signing-key distribution, and supported proof format before writing a client.
2. Persist the complete signed checkpoint, entry UUID/index, canonical entry, inclusion proof, and consistency-verification cursor in an independently retained bundle at submission time. Do not rely on a later identity search to reconstruct evidence.
3. Verify inclusion proofs locally against an out-of-band trusted log key. Verify each new signed checkpoint and consistency proof against the previously retained tree size/root; reject tree rollback, fork, invalid proof, or key change without an independently authorized rotation.
4. Treat any index/search API as an optimization only. It must not be used to establish absence, complete identity coverage, or the authoritative current head.
5. Build an independent monitor that scans the supported tile/entry stream from a retained cursor, checks every relevant checkpoint identity and sequence, and raises an incident for duplicate sequence, same-sequence/different-digest equivocation, stale/out-of-order claims, missing expected entries, log inconsistency, or monitor lag beyond the approved bound.
6. Test the actual public service with duplicate submissions, same-revision equivocation, out-of-order revisions, API outage, rate limiting, proof retrieval, checkpoint-key rotation, monitor restart, cursor loss, and log checkpoint consistency. Record exact request/response fixtures and timestamps.
7. If the deployed public instance cannot provide a stable, complete, independently verifiable retrieval path for the required monitoring property, Rekor is rejected for that role. Keep it as an optional audit log only; do not silently substitute best-effort search.

Official references for this gate:
- https://github.com/sigstore/rekor-tiles/blob/main/CLIENTS.md
- https://github.com/sigstore/rekor/blob/main/openapi.yaml
- https://docs.sigstore.dev/logging/overview/

**Current qualification result:** NOT QUALIFIED. The API-generation, deployed endpoint compatibility, bundle custody, completeness monitor, and adversarial behavior have not been tested against the actual public instance. No Rekor adapter or account/resource has been provisioned.


## Addendum — Rekor v2 client compatibility constraints (2026-12-14)

The Rekor v2 client migration material documents additional constraints relevant to MBREG1:
- The documented v2 write response is a TransparencyLogEntry that must be persisted in a verification bundle.
- The documented v2 entry type is hashedrekord 0.0.2; legacy DSSE entry support is removed from this interface. The MBREG1 adapter must use a supported public-key verifier representation and must fail closed on unknown kind/version.
- Rekor v2 no longer returns Signed Entry Timestamps or meaningful integrated time; use a trusted RFC 3161 timestamp if time evidence is needed.
- SigningConfig may advertise multiple active log URLs and API versions during migration/sharding. The client must select a valid supported endpoint and resolve the checkpoint key from the trusted root. A hard-coded legacy endpoint is not a sufficient compatibility strategy.
- Inclusion and consistency proofs are computed from tiles by the monitor; the old online search/proof endpoints are not available in the v2 model.
- Rekor v2 log checkpoint witnessing is distinct from the MBREG1 witness and was not available at initial v2 launch according to the client migration material.

This strengthens the NOT QUALIFIED result. The actual public SigningConfig, active endpoint, supported entry format, bundle, timestamp authority, and tile monitor must be tested before selecting Rekor for any security role.


## Addendum — Rekor split-view resistance remains unqualified

The Rekor v2 client migration material states that initial v2 checkpoints were not witnessed while a public witness network was pending. A signed log checkpoint alone is therefore not evidence of an independently witnessed log view.

A single MBREG1 monitor that reads one log view is insufficient for split-view resistance. Authorization gating requires either a verified, trusted M-of-N Rekor checkpoint-witness policy or an owner-approved quorum of at least two independently operated monitors that compare signed tree roots and consistency proofs. The quorum must fail closed on disagreement, missing tiles/checkpoints, cursor rollback, or unapproved key transition.

No quorum, operator, witness policy, or monitor infrastructure has been selected. Rekor remains NOT QUALIFIED for authorization gating.
