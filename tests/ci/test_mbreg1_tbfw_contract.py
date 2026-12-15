import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
MBREG1 = ROOT / "docs" / "security" / "mbreg1"
CONTRACT_PATH = MBREG1 / "tbfw-provider-neutral-contract.v1.md"
SCHEMA_PATH = MBREG1 / "tbfw-conformance-v1.schema.json"
FIXTURE_PATH = MBREG1 / "tbfw-conformance-v1.json"

EXPECTED_OUTCOMES = {
    "ACCEPTED",
    "IDEMPOTENT",
    "IDEMPOTENT_RETRY",
    "COMMITTED_UNWITNESSED",
    "COMMITTED_SUPERSEDED",
    "AUTHORITY_UNPINNED",
    "SIGNATURE_INVALID",
    "SCOPE_POLICY_MISMATCH",
    "VERSION_ROLLBACK",
    "VERSION_EQUIVOCATION",
    "CAS_CONFLICT",
    "REQUEST_ID_COLLISION",
    "FLOOR_UNAVAILABLE",
    "ROLLBACK_DETECTED",
    "DIVERGENCE",
    "REVOKED_KEY_REJECTED",
    "FRESHNESS_PROOF_UNAVAILABLE",
    "INDEPENDENCE_GATE_FAILED",
    "EXACT_HEAD_BINDING_REQUIRED",
    "RECOVERY_DECREMENT_REJECTED",
}
HEX_DIGEST = re.compile(r"^[0-9a-f]{64}$")


def load_inputs():
    contract = CONTRACT_PATH.read_text(encoding="utf-8")
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    return contract, schema, fixture


class TbfwContractConformanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.contract, cls.schema, cls.fixture = load_inputs()
        cls.vector_schema = cls.schema["$defs"]["vector"]
        cls.input_schema = cls.vector_schema["properties"]["input"]
        cls.expected_schema = cls.vector_schema["properties"]["expected"]

    def test_contract_and_schema_share_one_closed_outcome_vocabulary(self):
        classification_section = self.contract.split(
            "## 7. Stable outcome classifications", 1
        )[1].split("\n## ", 1)[0]
        contract_outcomes = set(
            re.findall(r"^\| `([A-Z_]+)` \|", classification_section, re.MULTILINE)
        )
        schema_outcomes = set(
            self.expected_schema["properties"]["outcome"]["enum"]
        )
        self.assertEqual(EXPECTED_OUTCOMES, contract_outcomes)
        self.assertEqual(EXPECTED_OUTCOMES, schema_outcomes)

    def test_cas_expectation_is_the_complete_head_and_checkpoint_digest(self):
        properties = self.input_schema["properties"]
        required = set(self.input_schema["required"])
        self.assertEqual({"$ref": "#/$defs/head"}, properties["expectedHead"])
        self.assertIn("expectedCheckpointProofDigest", required)
        self.assertEqual(
            {"$ref": "#/$defs/digest"},
            properties["expectedCheckpointProofDigest"],
        )
        self.assertIn("requestDigest", required)
        self.assertEqual({"$ref": "#/$defs/digest"}, properties["requestDigest"])

        for vector in self.fixture["vectors"]:
            with self.subTest(vector=vector["id"]):
                self.assertEqual(
                    vector["input"]["currentHead"], vector["input"]["expectedHead"]
                )
                self.assertRegex(
                    vector["input"]["expectedCheckpointProofDigest"], HEX_DIGEST
                )
                self.assertRegex(vector["input"]["requestDigest"], HEX_DIGEST)

    def test_fixture_cardinality_and_every_outcome_are_schema_constrained(self):
        self.assertEqual(24, self.fixture["vectorCount"])
        self.assertEqual(24, self.schema["properties"]["vectorCount"]["const"])
        self.assertEqual(24, self.schema["properties"]["vectors"]["minItems"])
        self.assertEqual(24, self.schema["properties"]["vectors"]["maxItems"])
        self.assertEqual(24, len(self.fixture["vectors"]))
        schema_outcomes = set(self.expected_schema["properties"]["outcome"]["enum"])
        for vector in self.fixture["vectors"]:
            with self.subTest(vector=vector["id"]):
                self.assertIn(vector["expected"]["outcome"], schema_outcomes)
                self.assertIsInstance(vector["expected"]["writeFrozen"], bool)

    def test_crash_boundary_vector_freezes_partition_without_authorization(self):
        vector = next(v for v in self.fixture["vectors"] if v["id"] == "ISO-021")
        self.assertEqual("COMMITTED_UNWITNESSED", vector["expected"]["outcome"])
        self.assertEqual("COMMITTED_UNWITNESSED", vector["expected"]["afterCommitStatus"])
        self.assertEqual(1, vector["expected"]["tbfwLogicalMutationCount"])
        self.assertTrue(vector["expected"]["writeFrozen"])
        self.assertFalse(vector["expected"]["authorizationAllowed"])

    def test_equal_version_equal_digest_is_idempotent_read(self):
        vector = next(v for v in self.fixture["vectors"] if v["id"] == "ISO-022")
        self.assertEqual("IDEMPOTENT", vector["expected"]["outcome"])
        self.assertEqual(vector["input"]["currentHead"]["version"], vector["input"]["candidate"]["version"])
        self.assertEqual(vector["input"]["currentHead"]["payloadDigest"], vector["input"]["candidate"]["payloadDigest"])
        self.assertEqual(0, vector["expected"]["tbfwLogicalMutationCount"])
        self.assertFalse(vector["expected"]["writeFrozen"])

    def test_same_request_id_with_changed_digest_is_collision_without_mutation(self):
        vector = next(v for v in self.fixture["vectors"] if v["id"] == "ISO-023")
        prior = vector["input"]["priorRequest"]
        self.assertEqual("REQUEST_ID_COLLISION", vector["expected"]["outcome"])
        self.assertEqual(vector["input"]["requestId"], prior["requestId"])
        self.assertNotEqual(vector["input"]["requestDigest"], prior["requestDigest"])
        self.assertEqual(0, vector["expected"]["tbfwLogicalMutationCount"])
        self.assertFalse(vector["expected"]["writeFrozen"])
        self.assertEqual(
            vector["input"]["currentHead"]["eventDigest"], prior["eventDigest"]
        )
        self.assertEqual(
            vector["input"]["currentHead"]["sequence"], prior["sequence"]
        )

    def test_superseded_exact_retry_returns_original_receipt_without_mutation(self):
        vector = next(v for v in self.fixture["vectors"] if v["id"] == "ISO-024")
        prior = vector["input"]["priorRequest"]
        self.assertEqual("COMMITTED_SUPERSEDED", vector["expected"]["outcome"])
        self.assertEqual(vector["input"]["requestId"], prior["requestId"])
        self.assertEqual(vector["input"]["requestDigest"], prior["requestDigest"])
        self.assertTrue(vector["expected"]["sameReceipt"])
        self.assertEqual(0, vector["expected"]["tbfwLogicalMutationCount"])
        self.assertEqual(0, vector["expected"]["additionalRetryMutationCount"])
        self.assertGreater(
            vector["input"]["currentHead"]["version"], prior["bundleVersion"]
        )
        self.assertEqual(
            vector["input"]["currentHead"]["predecessorEventDigest"],
            prior["eventDigest"],
        )

    def test_every_vector_has_explicit_executable_stimulus(self):
        missing = [
            vector["id"] for vector in self.fixture["vectors"]
            if "stimulus" not in vector
        ]
        self.assertEqual([], missing, "scenario labels are not executable input stimuli")

        stimulus_schema = self.schema["$defs"]["stimulus"]
        self.assertIn("stimulus", self.vector_schema["required"])
        self.assertFalse(stimulus_schema["additionalProperties"])
        self.assertFalse(stimulus_schema["properties"]["environment"]["additionalProperties"])
        required_environment = {
            "authorityPinned",
            "signatureValid",
            "tbfwAvailable",
            "monitorQuorumAvailable",
            "monitorQuorumIndependent",
            "monitorPublicationAvailable",
            "adminBoundaryIds",
            "credentialBoundaryIds",
            "tbfwHead",
            "registryWitnessHead",
            "independentCheckpointHead",
            "revokedKeyFingerprints",
        }
        for vector in self.fixture["vectors"]:
            with self.subTest(vector=vector["id"]):
                stimulus = vector["stimulus"]
                self.assertEqual(vector["scenario"], stimulus["kind"])
                expected_environment = required_environment | ({"raceWinner"} if vector["id"] == "ISO-006" else set())
                self.assertEqual(expected_environment, set(stimulus["environment"]))
                environment = stimulus["environment"]
                for name in (
                    "authorityPinned",
                    "signatureValid",
                    "tbfwAvailable",
                    "monitorQuorumAvailable",
                    "monitorQuorumIndependent",
                    "monitorPublicationAvailable",
                ):
                    self.assertIsInstance(environment[name], bool)
                for name in ("adminBoundaryIds", "credentialBoundaryIds"):
                    boundaries = environment[name]
                    self.assertEqual({"tbfw", "monitor"}, set(boundaries))
                    self.assertTrue(all(isinstance(value, str) and value.strip() for value in boundaries.values()))
                head_fields = set(self.schema["$defs"]["head"]["required"])
                for name in ("tbfwHead", "registryWitnessHead", "independentCheckpointHead"):
                    head = environment[name]
                    self.assertEqual(head_fields, set(head))
                    self.assertGreater(head["version"], 0)
                    self.assertGreaterEqual(head["sequence"], 0)
                    self.assertRegex(head["payloadDigest"], HEX_DIGEST)
                    self.assertRegex(head["eventDigest"], HEX_DIGEST)
                    self.assertRegex(head["predecessorEventDigest"], HEX_DIGEST)
                    for field in ("authorityId", "protocol", "registryId", "trustDomain", "policyId"):
                        self.assertTrue(isinstance(head[field], str) and head[field].strip())
                if vector["id"] not in {"ISO-007", "ISO-009", "ISO-019", "ISO-021"}:
                    self.assertEqual(vector["input"]["currentHead"], environment["tbfwHead"])
                if vector["id"] not in {"ISO-007", "ISO-008", "ISO-015", "ISO-019"}:
                    self.assertEqual(vector["input"]["currentHead"], environment["registryWitnessHead"])
                self.assertEqual(vector["input"]["currentHead"], environment["independentCheckpointHead"]) if vector["id"] != "ISO-007" else self.assertEqual(environment["tbfwHead"], environment["independentCheckpointHead"])
                self.assertIsInstance(environment["revokedKeyFingerprints"], list)
                self.assertTrue(all(HEX_DIGEST.fullmatch(x) for x in environment["revokedKeyFingerprints"]))
                if vector["id"] == "ISO-015":
                    self.assertIn(
                        environment["independentCheckpointHead"],
                        [environment["tbfwHead"], environment["registryWitnessHead"]],
                    )

    def test_high_risk_scenarios_encode_distinct_stimulus_values(self):
        vectors = {v["id"]: v for v in self.fixture["vectors"]}
        self.assertNotEqual(
            vectors["ISO-002"]["input"]["partition"]["authorityId"],
            vectors["ISO-002"]["input"]["candidate"]["authorityId"],
        )
        self.assertEqual("SYMBOLIC_INVALID_SIGNATURE", vectors["ISO-003"]["input"]["tbaSignature"])
        self.assertFalse(vectors["ISO-003"]["stimulus"]["environment"]["signatureValid"])
        self.assertEqual(
            vectors["ISO-010"]["stimulus"]["environment"]["adminBoundaryIds"]["tbfw"],
            vectors["ISO-010"]["stimulus"]["environment"]["adminBoundaryIds"]["monitor"],
        )
        self.assertEqual(
            vectors["ISO-011"]["stimulus"]["environment"]["credentialBoundaryIds"]["tbfw"],
            vectors["ISO-011"]["stimulus"]["environment"]["credentialBoundaryIds"]["monitor"],
        )
        self.assertNotEqual(
            vectors["ISO-014"]["input"]["partition"]["policyId"],
            vectors["ISO-014"]["input"]["candidate"]["policyId"],
        )
        self.assertNotEqual(
            vectors["ISO-015"]["stimulus"]["environment"]["tbfwHead"],
            vectors["ISO-015"]["stimulus"]["environment"]["registryWitnessHead"],
        )
        self.assertFalse(vectors["ISO-002"]["stimulus"]["environment"]["authorityPinned"])
        self.assertFalse(vectors["ISO-013"]["stimulus"]["environment"]["tbfwAvailable"])
        self.assertFalse(vectors["ISO-020"]["stimulus"]["environment"]["monitorQuorumAvailable"])
        self.assertFalse(vectors["ISO-021"]["stimulus"]["environment"]["monitorPublicationAvailable"])
        self.assertEqual("candidate", vectors["ISO-006"]["stimulus"]["environment"]["raceWinner"])
        retry = vectors["ISO-007"]
        self.assertEqual(retry["input"]["requestId"], retry["input"]["priorRequest"]["requestId"])
        self.assertEqual(retry["input"]["requestDigest"], retry["input"]["priorRequest"]["requestDigest"])
        self.assertEqual(retry["stimulus"]["environment"]["tbfwHead"], retry["stimulus"]["environment"]["registryWitnessHead"])
        crash = vectors["ISO-021"]
        self.assertEqual(crash["input"]["candidate"]["version"], crash["stimulus"]["environment"]["tbfwHead"]["version"])
        self.assertGreater(
            crash["stimulus"]["environment"]["tbfwHead"]["sequence"],
            crash["stimulus"]["environment"]["registryWitnessHead"]["sequence"],
        )
        self.assertIn(
            vectors["ISO-017"]["input"]["candidate"]["keyFingerprint"],
            vectors["ISO-017"]["stimulus"]["environment"]["revokedKeyFingerprints"],
        )
        self.assertEqual(
            vectors["ISO-012"]["input"]["observedCachedBundle"]["keyFingerprint"],
            vectors["ISO-012"]["input"]["knownCurrentBundle"]["keyFingerprint"],
        )

    def test_existing_fixture_outcomes_use_canonical_names(self):
        aliases = {
            "CAS_CONFLICT_ONE_WINNER": "CAS_CONFLICT",
            "CROSS_WITNESS_DIVERGENCE": "DIVERGENCE",
            "REVOKED_KEY_REINTRODUCTION": "REVOKED_KEY_REJECTED",
            "EXTERNAL_ROLLBACK_EVIDENCE_REQUIRED": "ROLLBACK_DETECTED",
        }
        actual = {v["id"]: v["expected"]["outcome"] for v in self.fixture["vectors"]}
        self.assertEqual("CAS_CONFLICT", actual["ISO-006"])
        self.assertEqual("DIVERGENCE", actual["ISO-015"])
        self.assertEqual("REVOKED_KEY_REJECTED", actual["ISO-017"])
        self.assertEqual("ROLLBACK_DETECTED", actual["ISO-019"])
        self.assertFalse(set(aliases).intersection(actual.values()))


if __name__ == "__main__":
    unittest.main()
