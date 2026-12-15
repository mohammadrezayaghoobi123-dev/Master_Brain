# MBREG1 TLA+ execution ledger

## Identity
- Original model branch: `security/mbreg1-tla-model-v1-20261215`
- Recovery-correction branch: `fix/mbreg1-tla-recovery-freeze-invariant-20261215`
- Current verified model/test HEAD: `b8afa2bdfa4d68665b4bcdcc9591ec7c8d6164cd`
- Parent plan branch: `security/mbreg1-formal-spec-tla-tlc-v1-20261215`
- Parent plan HEAD at branch creation: `9383cde3c4f2e641e4efa47f5c99d192dc7d8fdd`
- Normative TBFW contract input: PR #45 HEAD `4f61da11de12a051ac3b8167c73956ce372b8d37`
- Formal plan input: PR #44 HEAD `9383cde3c4f2e641e4efa47f5c99d192dc7d8fdd`

## Ruling
- Safety and liveness are checked in separate TLC configurations. Safety includes adversarial restore/divergence transitions; liveness excludes those adversarial recovery transitions and assumes monitor/witness availability. This avoids unconditional progress claims during rollback or permanent outage. Liveness remains conditional on the stated fairness and availability assumptions.

## Recovery defect and TDD evidence
- Earlier model defect: a higher-version RECOVERY operation could reach a generic rejection path without setting `FROZEN_RECOVERY_INTEGRITY`.
- Recovery-increase RED: CI run `49555649035` on test commit `dea5fb116c56ef8c4498fc4585c39a41bcfb75a8`; the behavioral assertion failed because the explicit recovery freeze guard was absent.
- Exact-replay RED: TLC run `49556656411` on commit `240128e2a3079dac0ad8f5c14c4e711fdf66f174`; the dedicated `RecoveryExactReplaySafety` model produced a counterexample. State 3 showed a byte-identical same-version recovery request incorrectly returning `RECOVERY_DECREMENT_REJECTED` and setting `FROZEN_RECOVERY_INTEGRITY`.
- Corrected transition ordering: same-version/same-digest requests return `IDEMPOTENT`; same-version/different-digest requests freeze as `VERSION_EQUIVOCATION`; only recovery operations whose candidate revision differs from the current revision take the recovery-integrity freeze path.
- Added `recoveryIncrease` to the recovery model and an isolated `recoveryIdempotent` configuration. `RecoveryExactReplaySafety` checks zero logical mutation, excludes recovery-integrity freeze, and constrains the exact-replay outcome while allowing independent divergence classification.
- RED-GREEN is now recorded for both the missing recovery guard and the exact-replay regression. The tests and model were not weakened to obtain green.

## Final exact-head verification
- Verified HEAD: `b8afa2bdfa4d68665b4bcdcc9591ec7c8d6164cd`.
- Root CI run `49557515190`: Lint & Test, Structure, Contracts, Capabilities, Secrets Scan and CI Gate passed. Production Gate was skipped by design.
- TLC run `49557524642`: all seven configurations completed successfully; every run reported no error and zero states left on queue.
- Runtime Build and Contract CI run `49557515094`: locked dependency install, disposable PostgreSQL schema, runtime/PostgreSQL integration tests, dependency audit, Docker Compose validation, production container build and smoke test all passed.

### TLC state-space results
| Configuration | States generated | Distinct states | Result |
|---|---:|---:|---|
| CAS and idempotency safety | 14,348 | 5,062 | PASS |
| Validation and fail-closed safety | 211,897 | 36,450 | PASS |
| Equal-version safety | 87 | 44 | PASS |
| Root-rotation binding safety | 92 | 42 | PASS |
| Crash and restore safety | 2,011 | 900 | PASS |
| Exact recovery idempotency safety | 22 | 14 | PASS |
| Conditional liveness | 43 | 30 | PASS |

## Model boundary and limitations
- Cryptographic signature verification is abstracted as trusted boolean inputs; TBFW and monitor proof digests are deterministic mappings.
- TLC explores the finite configured state spaces. This is not a proof over unbounded domains or a proof that the implementation refines the model.
- The model does not prove Ed25519/SHA-256 correctness, provider CAS linearizability, cloud backup/restore behavior, real administrative independence, or operational independence of monitor providers.
- Monitor quorum parameters N=4, f=1, q=3 are finite exploration parameters, not an approved production topology.
- Partition p1 is available for liveness; p2 is intentionally unavailable to exercise fail-closed floor behavior.
- No provider resources, credentials, deployments, merges or Production mutations were performed.
