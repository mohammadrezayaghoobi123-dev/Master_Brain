# MBREG1 Rekor Checkpoint Monitor — Qualification Plan

**Date:** 2026-12-14  
**Status:** Design and test plan only; not qualified, provisioned, or deployed.  
**Parent:** MBREG1 Witness Transaction State Machine and Provider Qualification ADR.  
**Security claim:** Rekor is an append-only audit/checkpoint archive candidate, not an atomic compare-and-advance service.

## 1. Objective

Qualify whether a separately administered monitor can use Sigstore Rekor as an independent, tamper-evident history for checkpoints emitted by the MBREG1 monotonic witness.

The monitor must detect a rollback of the Cloudflare SQLite Durable Object (DO) witness to an earlier PITR bookmark, as well as duplicate, stale, out-of-order, equivocated, missing, or inconsistent checkpoint records.

This plan does not assume that Rekor itself performs per-registry serialization. The DO remains the serialized CAS candidate. Rekor contributes independently operated append-only evidence. The monitor is a separate security-critical component and must have its own administrative, credential, and recovery boundary.

## 2. Trust boundaries and required data flow

Candidate flow:

1. The local A/B verifier authenticates and validates the MBREG1 snapshot.
2. The DO witness performs one serialized compare-and-advance operation over the tuple (protocol, registry_id, trust_domain) and emits a signed checkpoint containing the exact revision, payload digest, policy ID, root-key ID, sequence, predecessor digest, and witness key ID.
3. The checkpoint is encoded as a canonical, domain-separated Rekor entry. The publisher submits it to the pinned Rekor endpoint and retains the returned entry identity and complete proof bundle.
4. The independent monitor verifies the entry and Merkle inclusion proof locally, advances its retained Rekor tree cursor only after consistency verification, and evaluates the checkpoint against its own per-scope monotonic head.
5. The authorization path may return success only after it has verified the exact DO checkpoint and received an authenticated monitor confirmation that the same tuple is the monitor's current accepted head.
6. If Rekor submission, inclusion proof retrieval, monitor processing, consistency verification, or current-head confirmation is unavailable or ambiguous, authorization remains blocked.

The monitor must not share the DO account administrator, DO deployment credentials, primary verifier credentials, or DO restore authority. Its own state and cursor must be recoverable from the public log and/or independently retained signed checkpoints. The monitor's host, operator, credentials, signing keys, and recovery principals remain owner-controlled decisions.

## 3. Rekor API generation pinning

Before any client implementation, record and test:
- exact public endpoint and deployed API generation;
- supported entry type and canonical entry schema;
- log ID and trusted checkpoint-signing-key distribution;
- write response fields and bundle format;
- supported method to obtain inclusion evidence;
- tile/checkpoint retrieval semantics and rate limits;
- whether the public deployment supports the v1 entry APIs, the v2 tile-backed log APIs, or a transition configuration.

Do not infer the deployed public instance version from a repository's main branch documentation.

Do not use Rekor v2's experimental identity-log service as a production dependency. Do not rely on the v1 experimental/best-effort index retrieval endpoint for completeness or non-inclusion. Search/index results are advisory only and cannot establish that no conflicting entry exists.

If the public endpoint does not expose a stable, documented, locally verifiable path to retain inclusion evidence and advance a consistency cursor, Rekor is rejected for the required monitoring role.

## 4. Proof custody and verification rules

At initial submission, persist an independently retained bundle containing:
- canonical checkpoint entry bytes and their SHA-256 digest;
- Rekor log ID and entry UUID/index;
- signed entry timestamp or equivalent signed write receipt, where provided;
- complete inclusion proof and signed checkpoint/tree head;
- trusted log-key identifier and key fingerprint;
- previous verified tree size and root hash;
- current verified tree size and root hash;
- monitor observation time and monitor software/version digest.

The client and monitor must verify inclusion and consistency proofs locally against an out-of-band trusted log key. A response from a search/index endpoint is never proof of inclusion or non-inclusion. A checkpoint tree-size regression, invalid signature, invalid inclusion proof, failed consistency proof, unapproved log-key change, or fork signal causes a fail-closed incident.

For a tile-backed API, the monitor scans every required tile from its last retained verified cursor and computes the required proofs locally. It filters relevant MBREG1 entries only after verifying the tile/log structure. It must not depend on identity search completeness.

## 5. Per-scope monitor state machine

The monitor maintains a monotonic state keyed by (protocol, registry_id, trust_domain):
- UNSEEN: no accepted checkpoint for this scope.
- CURRENT: exact checkpoint tuple and sequence are accepted and consistent with the retained log cursor.
- DUPLICATE: same sequence and exact same tuple; idempotent observation.
- EQUIVOCATION: same sequence with a different digest or conflicting signed tuple; permanent incident until authorized recovery.
- STALE: sequence/revision lower than the retained head; reject.
- GAP: sequence or predecessor chain is incomplete; block and investigate.
- LOG_INCONSISTENT: checkpoint signature, inclusion, consistency, tree-size, or key validation fails.
- LAGGING: monitor has not consumed the latest verified log checkpoint within the approved lag bound.
- UNKNOWN: monitor cannot establish the latest accepted state.

Only CURRENT can confirm the exact witness checkpoint. All other states block authorization. A monitor response must be authenticated, bound to the exact candidate tuple and current Rekor tree checkpoint, and protected against replay by a nonce/request binding and monotonic monitor sequence.

## 6. Required adversarial tests

| Test | Stimulus | Required result |
|---|---|---|
| First checkpoint | Valid signed DO checkpoint | Inclusion and consistency verified; CURRENT |
| Exact duplicate | Same sequence and exact same tuple | DUPLICATE; idempotent, no sequence advance |
| Same-sequence equivocation | Same sequence, different digest | EQUIVOCATION; block |
| Stale checkpoint | Lower sequence or revision | STALE; block |
| Sequence gap | Missing predecessor or skipped sequence | GAP; block |
| DO PITR rollback | Restore DO to a lower bookmark after higher checkpoint was logged | Monitor retains higher head; DO mismatch detected; RECONCILIATION_REQUIRED |
| Rekor API outage | Submission or tile retrieval unavailable | LAGGING/UNKNOWN; block |
| Index omission | Search/index omits a known entry | No security decision may rely on the index; full tile/entry scan must still find it |
| Invalid inclusion proof | Corrupt proof hash or index | LOG_INCONSISTENT; block |
| Rekor fork/rollback | New checkpoint inconsistent with retained tree root | LOG_INCONSISTENT; block and preserve evidence |
| Monitor restart | Restart from retained cursor and bundles | Reconstruct exact head; no floor reset |
| Monitor cursor loss | Delete local cursor | Rebuild from independently retained signed checkpoint or scan from genesis; remain blocked until complete |
| Key rotation | Rekor log key changes | Require out-of-band verified key transition; otherwise block |
| Delayed old response | Older monitor response arrives after newer one | Downstream sequence fencing rejects stale response |
| Cross-scope entry | Entry has another registry or trust domain | Separate partition; never authorize this scope |

The test harness must preserve raw request/response fixtures, timestamps, log IDs, tree sizes, root hashes, proof bytes, and expected per-scope states. A successful write alone is not a pass.

## 7. Operational and independence gates

Before the monitor can be considered independent:
1. Identify a separate operator and administrative organization for the monitor.
2. Prove neither the primary verifier nor DO administrators can alter monitor state, credentials, deployment, or retained evidence.
3. Prove monitor administrators cannot administer or restore the DO or primary registry.
4. Keep monitor credentials read-only against Rekor except for a separately controlled publisher identity.
5. Retain monitor checkpoints and incident evidence outside both the DO account and primary host.
6. Define maximum monitor lag, alert delivery, outage policy, RTO/RPO, retention, and recovery authority.
7. Test a DO restore while the monitor remains intact, and a monitor restore/cursor loss while the Rekor public log remains intact.
8. Obtain cost and rate-limit approval for the actual expected entry volume and tile scan frequency.

A separate process or database is not independent if the same administrator can rewrite both sides.

## 8. Qualification decision criteria

**Qualified for audit/monitoring** only if:
- deployed API generation is pinned;
- complete proof bundles are retained at write time;
- local inclusion and consistency verification passes;
- monitor scans a complete verifiable log stream without relying on search completeness;
- all adversarial tests pass;
- monitor administration and retained evidence are independently protected.

**Qualified to gate authorization** only if, in addition:
- the authorization path obtains a fresh authenticated CURRENT confirmation for the exact checkpoint;
- monitor lag and outage always fail closed;
- delayed responses are fenced;
- monitor recovery cannot silently lower its retained head;
- exact-head cross-repository tests demonstrate the full primary → DO → Rekor → monitor → verifier path.

Otherwise, Rekor remains an audit archive only and cannot be called the independent witness authority.

## 9. Current result and prohibited claims

Current result: **NOT QUALIFIED**.

No live public-instance adversarial test, API compatibility test, proof-custody test, monitor implementation, independent operator, resource provisioning, or cost approval has been completed.

Do not claim:
- Rekor provides per-registry compare-and-advance;
- an index/search result proves completeness or non-inclusion;
- append-only logging alone prevents an authorization based on a stale DO state;
- a monitor in the same administrative boundary is independent;
- production anti-rollback is established.

No Worker, Durable Object namespace, account, secret, paid resource, or deployment is created by this plan.


## 10. Rekor v2 compatibility details to verify

The current Rekor v2 client migration material adds compatibility requirements that must be tested rather than assumed:

- Rekor v2 write requests use the v2 log-entry endpoint and return a TransparencyLogEntry that should be persisted in a verification bundle.
- The documented v2 entry type is hashedrekord version 0.0.2. Older entry types, including DSSE, are not supported by the v2 interface described there. If the MBREG1 checkpoint is signed metadata, the adapter must encode the checkpoint digest and signature using a supported public-key verifier form; if the checkpoint originates in a DSSE envelope, the required PAE digest/signature extraction must be implemented and tested.
- The v2 response does not provide the old Signed Entry Timestamp or meaningful integrated time. A trusted RFC 3161 timestamp must be obtained and stored in the bundle if timestamp evidence is required.
- The v2 client configuration may advertise multiple active Rekor log URLs and API versions through SigningConfig. The client must select a valid supported endpoint and verify the corresponding checkpoint key through the trusted root; hard-coding the legacy rekor.sigstore.dev URL is not sufficient.
- A v2 monitor obtains tiles and computes inclusion/consistency proofs locally; it must not expect the old online proof/search endpoints.
- Rekor v2's own public-log witness signatures are a separate feature from the MBREG1 monotonic witness. The v2 migration material states that initial v2 checkpoints are not witnessed while the public witness network is being launched. Do not treat an unwitnessed Rekor checkpoint as independently witnessed merely because it is signed by the log.

These requirements are based on the Rekor v2 client migration specification and must be revalidated against the actual deployed SigningConfig and endpoint at test time. Any incompatible or unsupported format is a fail-closed qualification failure.


## 11. Split-view and Rekor checkpoint-witness gap

A single monitor that reads one Rekor view is not sufficient evidence against a split-view log attack. The Rekor v2 client migration material states that checkpoints were not witnessed at initial v2 launch while a public witness network was pending. Therefore, a Rekor-signed checkpoint must not be described as independently co-witnessed by default.

Before authorization gating can be qualified, the design must choose and test one of these explicit trust models:

- **Public checkpoint witness threshold:** require a documented, active M-of-N witness policy distributed through the trusted root, verify every required co-signature, and fail closed if the threshold is not met; or
- **Independent monitor quorum:** require confirmations from at least two independently operated monitors with separate administrators, credentials, hosts, retained cursors, and recovery paths. Monitors must compare signed tree checkpoints and consistency proofs, detect divergent roots/tree sizes, and issue a quorum-bound confirmation for the exact MBREG1 checkpoint.

One monitor may be used for a prototype audit feed, but it does not qualify as a split-view-resistant authorization witness. The owner must approve the quorum and outage policy before it becomes an authorization dependency.

Required split-view tests:
1. present two different signed tree roots at the same tree size to independent monitors;
2. present two individually consistent but divergent tree histories to different clients;
3. restart one monitor from an older cursor while another retains the higher checkpoint;
4. suppress a checkpoint or tile from one monitor's feed;
5. rotate the Rekor checkpoint key without an authorized trusted-root transition.

Every case must result in quorum disagreement or an explicit UNKNOWN/LOG_INCONSISTENT state and block authorization. A monitor quorum must not silently elect the first or newest-arriving view.

**Current result remains NOT QUALIFIED:** no public Rekor witness threshold or independent monitor quorum has been selected or tested.
