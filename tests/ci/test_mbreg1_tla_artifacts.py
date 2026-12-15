import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
MBREG1 = ROOT / "docs" / "security" / "mbreg1"
SPEC = MBREG1 / "TBFWStateMachine.tla"
SAFETY_CFGS = [
    MBREG1 / "tbfw-state-machine.v1.cfg",
    MBREG1 / "tbfw-state-machine-validation.v1.cfg",
    MBREG1 / "tbfw-state-machine-equivalence.v1.cfg",
    MBREG1 / "tbfw-state-machine-rotation.v1.cfg",
    MBREG1 / "tbfw-state-machine-recovery.v1.cfg",
    MBREG1 / "tbfw-state-machine-recovery-idempotency.v1.cfg",
]
LIVENESS_CFG = MBREG1 / "tbfw-state-machine-liveness.v1.cfg"
TOOLCHAIN = MBREG1 / "tla-toolchain.v1.json"
RUNNER = ROOT / "scripts" / "ci" / "run_tbfw_tlc.sh"
WORKFLOW = ROOT / ".github" / "workflows" / "tbfw-formal-verification.yml"

INVARIANTS = [
    "TypeOK",
    "QuorumIntersection",
    "QuorumAvailability",
    "ChosenQuorumValid",
    "PartitionConfinement",
    "ExternalFloorsMonotonic",
    "EventChainIntegrity",
    "NoDuplicatePredecessor",
    "SingleWinnerCAS",
    "CompleteHeadCAS",
    "RequestReceiptMatchesEvent",
    "LocalHeadHistoryConsistent",
    "UnwitnessedImpliesFrozen",
    "NoFalseFreshness",
    "RollbackFreeze",
    "DivergenceFreeze",
    "OutcomeDomain",
    "RejectedNoMutation",
    "RetryNoMutation",
    "RevokedKeyNoMutation",
    "NoImplicitTrustEnrollment",
    "NoRootActivation",
    "RotationBindingExact",
    "MonitorProofBinding",
]

class TbfwTlaArtifactTests(unittest.TestCase):
    def test_model_declares_all_22_requirement_mappings_and_invariants(self):
        text = SPEC.read_text(encoding="utf-8")
        self.assertIn("MODULE TBFWStateMachine", text)
        for number in range(1, 23):
            self.assertIn(f"S-{number:02d}", text)
        for invariant in INVARIANTS:
            self.assertIn(f"{invariant} ==", text)

    def test_recovery_rejection_always_enters_integrity_freeze(self):
        lines = SPEC.read_text(encoding="utf-8").splitlines()
        guard = '  ELSE IF OperationKind[op] = "RECOVERY" /\\ CandidateVersionFor[op] # head[p].version'
        self.assertIn(guard, lines)
        guard_index = lines.index(guard)
        self.assertEqual(
            '       THEN FreezeReject(op, "RECOVERY_DECREMENT_REJECTED", "FROZEN_RECOVERY_INTEGRITY")',
            lines[guard_index + 1],
        )
        self.assertIn('recoveryIncrease', "\\n".join(lines))
        recovery_cfg = (MBREG1 / "tbfw-state-machine-recovery.v1.cfg").read_text(encoding="utf-8")
        self.assertIn('OperationIds = {"recoveryIncrease", "recoveryDecrement"}', recovery_cfg)
        self.assertIn("INVARIANT RecoveryVersionChangeFrozen", recovery_cfg)

    def test_recovery_exact_replay_has_dedicated_safety_model(self):
        model = SPEC.read_text(encoding="utf-8")
        config = (MBREG1 / "tbfw-state-machine-recovery-idempotency.v1.cfg").read_text(encoding="utf-8")
        self.assertIn("RecoveryExactReplaySafety ==", model)
        self.assertIn("INVARIANT RecoveryExactReplaySafety", config)
        self.assertIn('OperationIds = {"recoveryIdempotent"}', config)

    def test_safety_config_checks_every_declared_invariant(self):
        for config in SAFETY_CFGS:
            text = config.read_text(encoding="utf-8")
            self.assertIn("SPECIFICATION SafetySpec", text)
            for invariant in INVARIANTS:
                self.assertIn(f"INVARIANT {invariant}", text)

    def test_liveness_config_uses_fair_spec_and_conditional_properties(self):
        text = LIVENESS_CFG.read_text(encoding="utf-8")
        self.assertIn("SPECIFICATION LivenessSpec", text)
        self.assertIn("PROPERTY EventuallyWitnessed", text)
        self.assertIn("PROPERTY ExactRetryTerminates", text)
        self.assertIn("OperationIds = {\"advance1\", \"retry1\"}", text)

    def test_toolchain_is_content_pinned_to_official_stable_release(self):
        data = json.loads(TOOLCHAIN.read_text(encoding="utf-8"))
        self.assertEqual("1.7.4", data["version"])
        self.assertEqual(
            "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88",
            data["sha256"],
        )
        self.assertEqual(
            "bee4a54f3ee3d4afc347c3240ec2d9e93b075104", data["official_sha1"]
        )
        self.assertEqual(11, data["java_min_major"])

    def test_runner_verifies_both_hashes_and_runs_single_worker(self):
        text = RUNNER.read_text(encoding="utf-8")
        self.assertIn("sha256sum", text)
        self.assertIn("sha1sum", text)
        self.assertIn("-workers 1", text)
        self.assertIn("tla2tools.jar", text)

    def test_ci_workflow_runs_safety_and_liveness_configs(self):
        text = WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("run_tbfw_tlc.sh", text)
        self.assertIn("tbfw-state-machine.v1.cfg", text)
        self.assertIn("tbfw-state-machine-validation.v1.cfg", text)
        self.assertIn("tbfw-state-machine-equivalence.v1.cfg", text)
        self.assertIn("tbfw-state-machine-rotation.v1.cfg", text)
        self.assertIn("tbfw-state-machine-recovery.v1.cfg", text)
        self.assertIn("tbfw-state-machine-liveness.v1.cfg", text)


if __name__ == "__main__":
    unittest.main()
