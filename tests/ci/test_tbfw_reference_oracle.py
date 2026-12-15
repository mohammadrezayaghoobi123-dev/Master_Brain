from __future__ import annotations

import ast
import copy
import importlib.util
import inspect
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "docs" / "security" / "mbreg1" / "tbfw-conformance-v1.json"
REFERENCE_DIR = ROOT / "tests" / "reference"
class TbfwReferenceOracleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        module_path = REFERENCE_DIR / "tbfw_oracle.py"
        if not module_path.is_file():
            raise AssertionError(f"independent oracle not implemented: {module_path}")
        spec = importlib.util.spec_from_file_location("tbfw_oracle_reference", module_path)
        if spec is None or spec.loader is None:
            raise AssertionError(f"cannot load independent oracle: {module_path}")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        cls.evaluate = staticmethod(module.evaluate)
        cls.oracle_module_path = module_path
        cls.fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
        cls.vectors = {v["id"]: v for v in cls.fixture["vectors"]}

    def test_all_canonical_vectors_match_independent_reference_oracle(self):
        self.assertEqual(24, len(self.vectors))
        for vector in self.fixture["vectors"]:
            with self.subTest(vector=vector["id"]):
                actual = self.evaluate(vector["input"], vector["stimulus"])
                self.assertEqual(vector["expected"], actual)

    def test_oracle_interface_accepts_only_protocol_input_and_stimulus(self):
        parameters = list(inspect.signature(self.evaluate).parameters)
        self.assertEqual(["input_data", "stimulus"], parameters)

    def test_oracle_isolated_from_runtime_adapter_modules(self):
        self.assertTrue(self.oracle_module_path.is_relative_to(REFERENCE_DIR))
        tree = ast.parse(self.oracle_module_path.read_text(encoding="utf-8"))
        imported = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                imported.update(alias.name for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported.add(node.module)
        for name in imported:
            self.assertFalse(
                name.startswith(("scripts", "cloud_engineering_connector", "master_brain")),
                name,
            )

    def test_authority_signature_scope_and_independence_failures_are_stimulus_sensitive(self):
        cases = [
            ("ISO-002", lambda x: (
                x["stimulus"]["environment"].update(authorityPinned=True),
                x["input"]["candidate"].update(authorityId=x["input"]["partition"]["authorityId"]),
            )),
            ("ISO-003", lambda x: (
                x["stimulus"]["environment"].update(signatureValid=True),
                x["input"].update(tbaSignature="SYMBOLIC_VALID_SIGNATURE"),
            )),
            ("ISO-010", lambda x: x["stimulus"]["environment"].update(
                adminBoundaryIds={"tbfw":"admin-a","monitor":"admin-b"})),
            ("ISO-011", lambda x: x["stimulus"]["environment"].update(
                credentialBoundaryIds={"tbfw":"credential-a","monitor":"credential-b"})),
            ("ISO-014", lambda x: x["input"]["candidate"].update(
                policyId=x["input"]["partition"]["policyId"])),
            ("ISO-015", lambda x: x["stimulus"]["environment"].update(
                registryWitnessHead=copy.deepcopy(x["stimulus"]["environment"]["tbfwHead"]))),
            ("ISO-020", lambda x: x["stimulus"]["environment"].update(
                monitorQuorumAvailable=True, monitorQuorumIndependent=True)),
            ("ISO-013", lambda x: x["stimulus"]["environment"].update(tbfwAvailable=True)),
        ]
        for vector_id, repair in cases:
            with self.subTest(vector=vector_id):
                case = copy.deepcopy(self.vectors[vector_id])
                repair(case)
                actual = self.evaluate(case["input"], case["stimulus"])
                self.assertEqual("ACCEPTED", actual["outcome"])

    def test_exact_retry_requires_matching_receipt_and_all_three_heads(self):
        exact = copy.deepcopy(self.vectors["ISO-007"])
        self.assertEqual("IDEMPOTENT_RETRY", self.evaluate(exact["input"], exact["stimulus"])["outcome"])

        missing_receipt = copy.deepcopy(exact)
        missing_receipt["input"].pop("priorRequest")
        self.assertEqual(
            "FRESHNESS_PROOF_UNAVAILABLE",
            self.evaluate(missing_receipt["input"], missing_receipt["stimulus"])["outcome"],
        )

        changed_digest = copy.deepcopy(exact)
        changed_digest["input"]["retry"]["requestDigest"] = "9999999999999999999999999999999999999999999999999999999999999999"
        self.assertEqual(
            "REQUEST_ID_COLLISION",
            self.evaluate(changed_digest["input"], changed_digest["stimulus"])["outcome"],
        )

        wrong_receipt_event = copy.deepcopy(exact)
        wrong_receipt_event["input"]["priorRequest"]["eventDigest"] = "9999999999999999999999999999999999999999999999999999999999999999"
        self.assertEqual(
            "FRESHNESS_PROOF_UNAVAILABLE",
            self.evaluate(wrong_receipt_event["input"], wrong_receipt_event["stimulus"])["outcome"],
        )

        divergent_witness = copy.deepcopy(exact)
        divergent_witness["stimulus"]["environment"]["registryWitnessHead"]["eventDigest"] = "9999999999999999999999999999999999999999999999999999999999999999"
        self.assertEqual(
            "DIVERGENCE",
            self.evaluate(divergent_witness["input"], divergent_witness["stimulus"])["outcome"],
        )

    def test_restore_scenarios_recover_only_when_all_stores_match_checkpoint(self):
        for vector_id, store_names in (
            ("ISO-008", ("registryWitnessHead",)),
            ("ISO-009", ("tbfwHead",)),
            ("ISO-019", ("tbfwHead", "registryWitnessHead")),
        ):
            with self.subTest(vector=vector_id):
                case = copy.deepcopy(self.vectors[vector_id])
                env = case["stimulus"]["environment"]
                for name in store_names:
                    env[name] = copy.deepcopy(env["independentCheckpointHead"])
                actual = self.evaluate(case["input"], case["stimulus"])
                self.assertEqual("ACCEPTED", actual["outcome"])

    def test_partial_restore_is_rejected_until_every_ordinary_store_matches_checkpoint(self):
        case = copy.deepcopy(self.vectors["ISO-019"])
        env = case["stimulus"]["environment"]

        # Restore only TBFW; Registry Witness remains behind the independent floor.
        env["tbfwHead"] = copy.deepcopy(env["independentCheckpointHead"])

        actual = self.evaluate(case["input"], case["stimulus"])
        self.assertEqual("ROLLBACK_DETECTED", actual["outcome"])
        self.assertEqual("TRUST_WITNESS_ROLLBACK_DETECTED", actual["incidentClassification"])
        self.assertTrue(actual["failClosed"])
        self.assertTrue(actual["writeFrozen"])
        self.assertEqual(0, actual["tbfwLogicalMutationCount"])

    def test_oracle_result_is_independent_of_expected_assertion_payload(self):
        vector = copy.deepcopy(self.vectors["ISO-001"])
        first = self.evaluate(vector["input"], vector["stimulus"])
        vector["expected"] = {"outcome":"FORGED_EXPECTED_VALUE"}
        vector["scenario"] = "misleading-scenario-label"
        second = self.evaluate(vector["input"], vector["stimulus"])
        self.assertEqual(first, second)


if __name__ == "__main__":
    unittest.main()
