from __future__ import annotations

import copy
import inspect
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "docs" / "security" / "mbreg1" / "tbfw-conformance-v1.json"
REFERENCE_DIR = ROOT / "tests" / "reference"
sys.path.insert(0, str(REFERENCE_DIR))

from tbfw_oracle import evaluate  # noqa: E402


class TbfwReferenceOracleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
        cls.vectors = {v["id"]: v for v in cls.fixture["vectors"]}

    def test_all_canonical_vectors_match_independent_reference_oracle(self):
        self.assertEqual(24, len(self.vectors))
        for vector in self.fixture["vectors"]:
            with self.subTest(vector=vector["id"]):
                actual = evaluate(vector["input"], vector["stimulus"])
                self.assertEqual(vector["expected"], actual)

    def test_oracle_interface_accepts_only_protocol_input_and_stimulus(self):
        parameters = list(inspect.signature(evaluate).parameters)
        self.assertEqual(["input_data", "stimulus"], parameters)

    def test_oracle_isolated_from_runtime_adapter_modules(self):
        source = inspect.getsource(evaluate)
        self.assertNotIn('["expected"]', source)
        self.assertNotIn("expected_result", source)
        self.assertNotIn("scenario", source)
        self.assertNotIn("scripts.", source)
        self.assertNotIn("cloud_engineering_connector", source)
        self.assertTrue(Path(inspect.getsourcefile(evaluate)).is_relative_to(REFERENCE_DIR))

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
                actual = evaluate(case["input"], case["stimulus"])
                self.assertEqual("ACCEPTED", actual["outcome"])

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
                actual = evaluate(case["input"], case["stimulus"])
                self.assertEqual("ACCEPTED", actual["outcome"])

    def test_oracle_result_is_independent_of_expected_assertion_payload(self):
        vector = copy.deepcopy(self.vectors["ISO-001"])
        first = evaluate(vector["input"], vector["stimulus"])
        vector["expected"] = {"outcome":"FORGED_EXPECTED_VALUE"}
        vector["scenario"] = "misleading-scenario-label"
        second = evaluate(vector["input"], vector["stimulus"])
        self.assertEqual(first, second)


if __name__ == "__main__":
    unittest.main()
