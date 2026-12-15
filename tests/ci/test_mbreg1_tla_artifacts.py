import hashlib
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
    MBREG1 / "tbfw-state-machine-recovery-increase.v1.cfg",
    MBREG1 / "tbfw-state-machine-recovery-idempotency.v1.cfg",
]
LIVENESS_CFG = MBREG1 / "tbfw-state-machine-liveness.v1.cfg"
ACTIVATION_CFG = MBREG1 / "tbfw-state-machine-activation.v1.cfg"
TOOLCHAIN = MBREG1 / "tla-toolchain.v1.json"

RESULTS = MBREG1 / "tbfw-tlc-results.v1.json"
EVIDENCE_MATRIX = MBREG1 / "tbfw-evidence-matrix.v1.json"
COUNTEREXAMPLES = MBREG1 / "tbfw-counterexample-catalog.v1.json"
RUNNER = ROOT / "scripts" / "ci" / "run_tbfw_tlc.sh"
WORKFLOW = ROOT / ".github" / "workflows" / "tbfw-formal-verification.yml"


def git_blob_sha(path):
    data = path.read_bytes()
    header = b"blob " + str(len(data)).encode("ascii") + bytes([0])
    return hashlib.sha1(header + data).hexdigest()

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
    "SupersededReceiptStable",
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
    "RootActivationRequiresExplicitAuthorization",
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

    def test_safety_config_checks_every_declared_invariant(self):
        for config in SAFETY_CFGS:
            text = config.read_text(encoding="utf-8")
            self.assertIn("SPECIFICATION SafetySpec", text)
            for invariant in INVARIANTS:
                self.assertIn(f"INVARIANT {invariant}", text)

    def test_core_config_checks_superseded_receipt_after_second_commit(self):
        model = SPEC.read_text(encoding="utf-8")
        config = (MBREG1 / "tbfw-state-machine.v1.cfg").read_text(encoding="utf-8")
        self.assertIn('IF op = "advance2" THEN 9', model)
        self.assertIn('predecessorEventDigest |-> "e0", eventDigest |-> "e1"', model)
        self.assertIn("INVARIANT SupersededReceiptStable", config)

    def test_recovery_increase_freezes_and_exact_replay_remains_idempotent(self):
        model = SPEC.read_text(encoding="utf-8")
        workflow = WORKFLOW.read_text(encoding="utf-8")
        increase = (MBREG1 / "tbfw-state-machine-recovery-increase.v1.cfg").read_text(encoding="utf-8")
        replay = (MBREG1 / "tbfw-state-machine-recovery-idempotency.v1.cfg").read_text(encoding="utf-8")
        self.assertIn("RecoveryExactReplaySafety ==", model)
        self.assertIn('OperationIds = {"recoveryIncrease"}', increase)
        self.assertIn("INVARIANT RecoveryNonDecrement", increase)
        self.assertIn('OperationIds = {"recoveryIdempotent"}', replay)
        self.assertIn("INVARIANT RecoveryExactReplaySafety", replay)
        self.assertIn('ActivationAuthorizedPartitions = {}', replay)
        self.assertIn("tbfw-state-machine-recovery-increase.v1.cfg", workflow)
        self.assertIn("tbfw-state-machine-recovery-idempotency.v1.cfg", workflow)

    def test_rotation_config_explores_publication_race(self):
        text = (MBREG1 / "tbfw-state-machine-rotation.v1.cfg").read_text(encoding="utf-8")
        self.assertIn('OperationIds = {"rotationBad", "rotationGood", "advance1"}', text)

    def test_liveness_config_uses_fair_spec_and_conditional_properties(self):
        text = LIVENESS_CFG.read_text(encoding="utf-8")
        self.assertIn("SPECIFICATION LivenessSpec", text)
        self.assertIn("PROPERTY EventuallyWitnessed", text)
        self.assertIn("PROPERTY EventuallyUnfrozen", text)
        self.assertIn("PROPERTY ExactRetryTerminates", text)
        self.assertIn("WF_vars(Submit(op))", SPEC.read_text(encoding="utf-8"))
        self.assertIn("OperationIds = {\"advance1\", \"retry1\"}", text)

    def test_activation_probe_requires_reachable_explicit_activation_path(self):
        model = SPEC.read_text(encoding="utf-8")
        config = ACTIVATION_CFG.read_text(encoding="utf-8")
        workflow = WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("ExplicitActivationPathReachable ==", model)
        self.assertIn("ActivationAuthorizedPartitions", model)
        self.assertIn("ActivateRoot(p)", model)
        self.assertIn('ActivationAuthorizedPartitions = {"p1"}', config)
        self.assertIn('OperationIds = {"rotationGood"}', config)
        self.assertIn("PROPERTY ExplicitActivationPathReachable", config)
        self.assertEqual(1, config.count("INVARIANT RootActivationRequiresExplicitAuthorization"))
        self.assertIn("tbfw-state-machine-activation.v1.cfg", workflow)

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
        self.assertIn("tbfw-state-machine-recovery-increase.v1.cfg", text)
        self.assertIn("tbfw-state-machine-recovery-idempotency.v1.cfg", text)
        self.assertIn("tbfw-state-machine-liveness.v1.cfg", text)
        self.assertIn("tbfw-state-machine-activation.v1.cfg", text)


    def test_tlc_results_manifest_pins_current_source_blobs_and_run(self):
        data = json.loads(RESULTS.read_text(encoding="utf-8"))
        self.assertEqual("PROVEN_WITHIN_MODEL", data["overall_status"])
        self.assertEqual("49543877677", data["execution"]["workflow_run_id"])
        self.assertEqual(
            "a7fedf29a08003584185d3b57e732829a87c1822",
            data["execution"]["verified_source_commit_sha"],
        )
        self.assertEqual(git_blob_sha(SPEC), data["model"]["git_blob_sha"])
        self.assertEqual(7, len(data["configurations"]))
        for config in data["configurations"]:
            self.assertEqual("PROVEN_WITHIN_MODEL", config["status"])
            self.assertEqual(0, config["states_left_on_queue"])
            self.assertGreater(config["states_generated"], 0)
            self.assertGreaterEqual(config["states_generated"], config["distinct_states"])
            self.assertEqual(git_blob_sha(ROOT / config["path"]), config["git_blob_sha"])

    def test_evidence_matrix_covers_all_safety_and_liveness_claims(self):
        data = json.loads(EVIDENCE_MATRIX.read_text(encoding="utf-8"))
        safety = [item for item in data["claims"] if item["id"].startswith("S-")]
        liveness = [item for item in data["claims"] if item["id"].startswith("L-")]
        self.assertEqual(22, len(safety))
        self.assertEqual(3, len(liveness))
        self.assertTrue(all(item["status"] == "PROVEN_WITHIN_MODEL" for item in data["claims"]))
        s19 = next(item for item in data["claims"] if item["id"] == "S-19")
        self.assertEqual("RootActivationRequiresExplicitAuthorization", s19["invariant"])
        self.assertEqual(["MC-ROOT-ACTIVATION"], s19["configurations"])

    def test_counterexample_catalog_retains_resolved_s09_trace(self):
        data = json.loads(COUNTEREXAMPLES.read_text(encoding="utf-8"))
        case = next(item for item in data["cases"] if item["id"] == "CE-S09-001")
        self.assertEqual("S-09", case["property_id"])
        self.assertEqual("RESOLVED_IN_MODEL", case["status"])
        self.assertGreaterEqual(len(case["minimized_trace"]), 4)
        superseded = next(item for item in data["cases"] if item["id"] == "CE-SUPERSEDED-001")
        self.assertEqual("RESOLVED_IN_MODEL", superseded["status"])
        fairness = next(item for item in data["cases"] if item["id"] == "CE-LIVENESS-001")
        self.assertEqual("RESOLVED_IN_MODEL", fairness["status"])


if __name__ == "__main__":
    unittest.main()
