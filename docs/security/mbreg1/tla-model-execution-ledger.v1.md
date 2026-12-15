# MBREG1 TLA+ execution ledger

## Identity
- Original model branch: `security/mbreg1-tla-model-v1-20261215`
- Recovery-correction branch: `fix/mbreg1-tla-recovery-freeze-invariant-20261215`
- Current verified model/test HEAD: `7c10cc0f041107bf80e939fe9bffa99cde7b9781`
- Parent plan branch: `security/mbreg1-formal-spec-tla-tlc-v1-20261215`
- Parent plan HEAD at branch creation: `9383cde3c4f2e641e4efa47f5c99d192dc7d8fdd`
- Normative TBFW contract input: PR #45 HEAD `4f61da11de12a051ac3b8167c73956ce372b8d37`
- Formal plan input: PR #44 HEAD `9383cde3c4f2e641e4efa47f5c99d192dc7d8fdd`

## Ruling
- Safety and liveness are checked in separate TLC configurations. Safety includes adversarial restore/divergence transitions; liveness excludes those adversarial recovery transitions and assumes monitor/witness availability. This avoids unconditional progress claims during rollback or permanent outage. Liveness remains conditional on the stated fairness and availability assumptions.

## Recovery defect and TDD evidence
- Defect: a non-idempotent RECOVERY request whose candidate revision was lower than the current revision took the generic `VERSION_ROLLBACK` branch before the recovery-integrity guard. The request was rejected but the partition remained `OPEN`.
- RED: TLC run `49560078875` at commit `24f5c4e88c33ed8d0381e690112dc7f7018fee73` produced a counterexample for `recoveryDecrement`: final outcome `VERSION_ROLLBACK`, mutation count 0, but freeze remained `OPEN`. This directly demonstrated the bypass.
- Correction: exact same-version/same-digest requests are handled first as `IDEMPOTENT`; same-version/different-digest requests enter `FROZEN_EQUIVOCATION`; all other RECOVERY requests whose candidate revision differs from the current revision enter `FROZEN_RECOVERY_INTEGRITY` before the generic rollback branch. This covers both revision decrease and increase without freezing a benign exact replay.
- Added the bidirectional recovery configuration with `recoveryIncrease` and `recoveryDecrement`, plus `RecoveryVersionChangeFrozen`. It requires zero logical mutation and the recovery-integrity freeze when a version-changing recovery reaches the generic rollback or recovery-rejection outcome.
- The separate `recoveryIdempotent` TLC configuration checks exact replay: zero mutation, no recovery-integrity freeze, and only the permitted idempotent/divergence outcomes.
- The invariant was narrowed to distinguish a recovery decision from earlier independent fail-closed gates such as monitor/witness divergence. The counterexample above is specifically the generic `VERSION_ROLLBACK` path, not a pre-emptive divergence rejection.

## Final exact-head verification
- Verified PR HEAD: `7c10cc0f041107bf80e939fe9bffa99cde7b9781`.
- Root CI run `49560859654`: Lint & Test, Structure, Contracts, Capabilities, Secrets Scan and CI Gate passed. Branch Name, User Guide and Production Checklist were skipped by workflow conditions; Production Gate was skipped by design.
- TLC run `49560870072`: all seven configurations completed successfully; each reported no invariant/property error and zero states left on queue.
- Runtime Build and Contract CI run `49560859750`: locked dependency install, disposable PostgreSQL schema, runtime/PostgreSQL integration tests, dependency audit, Docker Compose validation, production container build and smoke test passed. This is CI validation only, not a production deployment.

### TLC state-space results
| Configuration | States generated | Distinct states | Result |
|---|---:|---:|---|
| CAS and idempotency safety | 14,348 | 5,062 | PASS |
| Validation and fail-closed safety | 185,653 | 32,076 | PASS |
| Equal-version safety | 87 | 44 | PASS |
| Root-rotation binding safety | 92 | 42 | PASS |
| Crash and restore / bidirectional recovery freeze | 76 | 38 | PASS |
| Exact recovery idempotency | 22 | 14 | PASS |
| Conditional liveness | 43 | 30 | PASS |

## Model boundary and limitations
- Cryptographic signature verification is abstracted as trusted boolean inputs; TBFW and monitor proof digests are deterministic mappings.
- TLC explores the finite configured state spaces. This is not a proof over unbounded domains or a proof that the implementation refines the model.
- The model does not prove Ed25519/SHA-256 correctness, provider CAS linearizability, cloud backup/restore behavior, real administrative independence, or operational independence of monitor providers.
- Monitor quorum parameters N=4, f=1, q=3 are finite exploration parameters, not an approved production topology.
- Partition p1 is available for liveness; p2 is intentionally unavailable to exercise fail-closed floor behavior.
- No provider resources, credentials, deployments, merges or Production mutations were performed.
