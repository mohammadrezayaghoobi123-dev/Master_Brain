# MBREG1 TLA+ execution ledger

## Identity
- Work branch: security/mbreg1-formal-tla-integrated-v1-20261215
- Base branch: security/mbreg1-tbfw-contract-atomic-fix-20261215 (PR #45)
- Formal plan provenance: PR #44 HEAD 9383cde3c4f2e641e4efa47f5c99d192dc7d8fdd
- Normative TBFW contract input: PR #45 HEAD 4f61da11de12a051ac3b8167c73956ce372b8d37
- Formal plan input: PR #44 HEAD 9383cde3c4f2e641e4efa47f5c99d192dc7d8fdd

## Ruling
- Ruling: split safety and liveness into separate TLC configurations — safety includes adversarial restore/divergence transitions, while liveness excludes those adversarial recovery transitions and assumes monitor/witness availability. This avoids unconditional progress claims during rollback or permanent outage; cost if wrong: liveness may be narrower than intended, so assumptions remain explicit.

## TDD
- RED: test-only commit 782db1dc7c5b61bb28914142e3efcce386fcb1ab; CI run 49426534050 failed with six expected missing-artifact errors.
- GREEN: root CI run `49543872245` passed on verified source commit `a7fedf29a08003584185d3b57e732829a87c1822`; 66 tests, zero failures.
- First TLC safety attempt: S-09 counterexample after 1,186 distinct states. A later restore/fault could overwrite the partition freeze reason after equal-version equivocation.
- Correction: terminal freeze classification is preserved; restore/divergence injection is restricted to OPEN or FROZEN_UNWITNESSED states.
- The combined 16-operation model produced excessive state-space growth; split into five focused safety configurations, one conditional-liveness configuration, and one explicit root-activation reachability configuration.
- RED: TLC run `49430616250` exposed that the superseded-receipt invariant incorrectly compared a historical receipt with a mutable local head after restore. The model now classifies superseded retries only when monitor and Registry Witness heads agree and both retained monotonic floors exceed the immutable receipt sequence; the invariant uses those monotonic external histories so later restore divergence cannot rewrite a previously issued receipt.
- RED: activation reachability run `49543265998` found a stuttering behavior because request admission had no fairness assumption. Added weak fairness for `Submit(op)` in the conditional liveness spec; the activation path now includes submit, apply/rotation admission, then explicit activation.
- Review finding S-19: the former `NoRootActivation` invariant was vacuous. Replaced it with `RootActivationRequiresExplicitAuthorization`, added the only writer `ActivateRoot(p)`, finite trusted input `ActivationAuthorizedPartitions`, and an activation-evidence snapshot bound to the exact admitted bundle/checkpoint. A separate TLC configuration checks `ExplicitActivationPathReachable`.
- Exact source commit `a7fedf29a08003584185d3b57e732829a87c1822` passed TLC run `49543877677`: five safety configurations, three conditional liveness properties, and one root-activation reachability property. Root CI run `49543872245` passed 66 tests. All seven configurations ended with zero states on queue. Exact model/config Git blob IDs and state counts are in `tbfw-tlc-results.v1.json`; later evidence-only commits preserve those source blob IDs.

## Model boundary
- Cryptographic signature verification is abstracted as trusted boolean inputs; TBFW and monitor proof digests are deterministic mappings.
- The model does not prove Ed25519/SHA-256 correctness, provider CAS linearizability, cloud backup/restore behavior, or real administrative independence.
- Monitor quorum parameters N=4, f=1, q=3 are finite exploration parameters, not an approved production topology.
- Partition p1 is available for liveness; p2 is intentionally unavailable to exercise fail-closed floor behavior.
- Root activation authorization is an abstract trusted set input, not a real admin-principal, signature, HSM, or approval-quorum implementation.
