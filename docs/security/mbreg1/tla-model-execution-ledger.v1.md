# MBREG1 TLA+ execution ledger

## Identity
- Work branch: security/mbreg1-tla-model-v1-20261215
- Parent branch: security/mbreg1-formal-spec-tla-tlc-v1-20261215
- Parent plan HEAD at branch creation: 9383cde3c4f2e641e4efa47f5c99d192dc7d8fdd
- Normative TBFW contract input: PR #45 HEAD 4f61da11de12a051ac3b8167c73956ce372b8d37
- Formal plan input: PR #44 HEAD 9383cde3c4f2e641e4efa47f5c99d192dc7d8fdd

## Ruling
- Ruling: split safety and liveness into separate TLC configurations — safety includes adversarial restore/divergence transitions, while liveness excludes those adversarial recovery transitions and assumes monitor/witness availability. This avoids unconditional progress claims during rollback or permanent outage; cost if wrong: liveness may be narrower than intended, so assumptions remain explicit.

## TDD
- RED: test-only commit 782db1dc7c5b61bb28914142e3efcce386fcb1ab; CI run 49426534050 failed with six expected missing-artifact errors.
- GREEN: NOT EXECUTED.
- First TLC safety attempt: S-09 counterexample after 1,186 distinct states. A later restore/fault could overwrite the partition freeze reason after equal-version equivocation.
- Correction: terminal freeze classification is preserved; restore/divergence injection is restricted to OPEN or FROZEN_UNWITNESSED states.
- The combined 16-operation model produced excessive state-space growth; split into five focused safety configurations plus one conditional-liveness configuration.
- TLC safety: IN PROGRESS on split configurations.
- TLC liveness: NOT EXECUTED.

## Model boundary
- Cryptographic signature verification is abstracted as trusted boolean inputs; TBFW and monitor proof digests are deterministic mappings.
- The model does not prove Ed25519/SHA-256 correctness, provider CAS linearizability, cloud backup/restore behavior, or real administrative independence.
- Monitor quorum parameters N=4, f=1, q=3 are finite exploration parameters, not an approved production topology.
- Partition p1 is available for liveness; p2 is intentionally unavailable to exercise fail-closed floor behavior.
