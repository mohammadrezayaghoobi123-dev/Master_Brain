import hashlib
import json
import re
import unittest
import base64
import copy

from jsonschema import Draft202012Validator
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
MBREG1 = ROOT / "docs" / "security" / "mbreg1"
FIXTURE_PATH = MBREG1 / "tbfw-conformance-v1.json"
SCHEMA_PATH = MBREG1 / "tbfw-conformance-v1.schema.json"
CONTRACT_PATH = MBREG1 / "tbfw-provider-neutral-contract.v1.md"
R1_CORPUS_PATH = MBREG1 / "tbfw-r1-crypto-corpus.v1.json"


def load_artifacts():
    return (
        json.loads(FIXTURE_PATH.read_text(encoding="utf-8")),
        json.loads(SCHEMA_PATH.read_text(encoding="utf-8")),
        CONTRACT_PATH.read_text(encoding="utf-8"),
    )


class TbfwConformanceArtifactTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture, cls.schema, cls.contract = load_artifacts()
        cls.vectors = {vector["id"]: vector for vector in cls.fixture["vectors"]}

    def test_fixture_validates_and_execution_evidence_is_status_bound(self):
        Draft202012Validator.check_schema(self.schema)
        validator = Draft202012Validator(self.schema)
        self.assertEqual([], list(validator.iter_errors(self.fixture)))

        trailing_identifier = copy.deepcopy(self.fixture)
        trailing_identifier["vectors"][0]["input"]["partition"]["registryId"] = "registry-alpha\n"
        self.assertFalse(validator.is_valid(trailing_identifier))

        trailing_digest = copy.deepcopy(self.fixture)
        trailing_digest["vectors"][0]["input"]["expectedCheckpointProofDigest"] = "f" * 64 + "\n"
        self.assertFalse(validator.is_valid(trailing_digest))

        for status in ("SPECIFIED_NOT_EXECUTED", "PARTIALLY_EXECUTED"):
            candidate = copy.deepcopy(self.fixture)
            candidate["status"] = status
            candidate["executionEvidence"] = {
                "adapterCommit": "a" * 40,
                "pythonResultDigest": "b" * 64,
                "javascriptResultDigest": "c" * 64,
                "differentialResultDigest": "d" * 64,
                "executedVectorCount": 24,
            }
            self.assertFalse(validator.is_valid(candidate), status)

        executed_without_evidence = copy.deepcopy(self.fixture)
        executed_without_evidence["status"] = "EXECUTED"
        self.assertFalse(validator.is_valid(executed_without_evidence))

        evidence_schema = self.schema["properties"]["executionEvidence"]
        self.assertTrue({
            "referenceOracleCommit",
            "referenceOracleResultDigest",
            "oracleExecutedVectorCount",
        }.issubset(set(evidence_schema["required"])))

        complete_evidence = {
            "adapterCommit": "a" * 40,
            "pythonResultDigest": "b" * 64,
            "javascriptResultDigest": "c" * 64,
            "differentialResultDigest": "d" * 64,
            "executedVectorCount": 24,
            "referenceOracleCommit": "e" * 40,
            "referenceOracleResultDigest": "f" * 64,
            "oracleExecutedVectorCount": 24,
        }
        evidence_validator = Draft202012Validator(evidence_schema)
        self.assertTrue(evidence_validator.is_valid(complete_evidence))
        for field in ("referenceOracleCommit", "referenceOracleResultDigest",
                      "oracleExecutedVectorCount"):
            incomplete_evidence = copy.deepcopy(complete_evidence)
            del incomplete_evidence[field]
            self.assertFalse(evidence_validator.is_valid(incomplete_evidence), field)

        executed_without_envelopes = copy.deepcopy(self.fixture)
        executed_without_envelopes["status"] = "EXECUTED"
        executed_without_envelopes["executionEvidence"] = {
            "adapterCommit": "a" * 40,
            "pythonResultDigest": "b" * 64,
            "javascriptResultDigest": "c" * 64,
            "differentialResultDigest": "d" * 64,
            "executedVectorCount": 24,
        }
        self.assertFalse(validator.is_valid(executed_without_envelopes))

    def test_executed_schema_constraints_have_positive_and_negative_coverage(self):
        validator = Draft202012Validator(self.schema)
        candidate = copy.deepcopy(self.fixture)
        candidate["status"] = "EXECUTED"
        candidate["executionEvidence"] = {
            "adapterCommit": "a" * 40,
            "pythonResultDigest": "b" * 64,
            "javascriptResultDigest": "c" * 64,
            "differentialResultDigest": "d" * 64,
            "executedVectorCount": 24,
            "referenceOracleCommit": "e" * 40,
            "referenceOracleResultDigest": "f" * 64,
            "oracleExecutedVectorCount": 24,
        }
        for vector in candidate["vectors"]:
            request = vector["input"]
            request["candidateEnvelope"] = "{}"
            request["requestDigest"] = "1" * 64
            request["tbaSignature"] = "A" * 86
            request["expectedHeadProof"] = "TEST_ONLY_HEAD_PROOF"
            request["independentCheckpoint"] = "TEST_ONLY_CHECKPOINT"
            if vector["id"] == "ISO-006":
                request["competingCandidateEnvelope"] = "{}"
                request["competingCandidateRequestId"] = "iso-006-competing"
                request["competingCandidateRequestDigest"] = "2" * 64
            if vector["id"] == "ISO-007":
                request["retry"]["requestDigest"] = "3" * 64
            if vector["id"] in {"ISO-023", "ISO-024"}:
                request["priorRequest"]["requestDigest"] = "4" * 64

        self.assertTrue(validator.is_valid(candidate), list(validator.iter_errors(candidate)))

        mutations = []
        bad = copy.deepcopy(candidate)
        bad["vectors"][0]["input"]["expectedHeadProof"] = "SYMBOLIC_HEAD_PROOF"
        mutations.append(("symbolic expected head proof", bad))
        bad = copy.deepcopy(candidate)
        bad["vectors"][0]["input"]["independentCheckpoint"] = "SYMBOLIC_CHECKPOINT"
        mutations.append(("symbolic independent checkpoint", bad))
        bad = copy.deepcopy(candidate)
        bad["vectors"][5]["input"].pop("competingCandidateEnvelope")
        mutations.append(("missing ISO-006 competing envelope", bad))
        bad = copy.deepcopy(candidate)
        bad["vectors"][6]["input"].pop("retry")
        mutations.append(("missing ISO-007 retry", bad))
        bad = copy.deepcopy(candidate)
        bad["vectors"][22]["input"].pop("priorRequest")
        mutations.append(("missing ISO-023 prior request", bad))
        bad = copy.deepcopy(candidate)
        bad["vectors"][23]["input"].pop("priorRequest")
        mutations.append(("missing ISO-024 prior request", bad))
        bad = copy.deepcopy(candidate)
        bad["vectors"][6]["input"]["retry"]["requestDigest"] = "SYMBOLIC_RETRY_DIGEST"
        mutations.append(("symbolic retry digest", bad))
        bad = copy.deepcopy(candidate)
        bad["vectors"][22]["input"]["priorRequest"]["requestDigest"] = "SYMBOLIC_PRIOR_DIGEST"
        mutations.append(("symbolic prior request digest", bad))
        for label, mutated in mutations:
            with self.subTest(label=label):
                self.assertFalse(validator.is_valid(mutated), label)

    def test_execution_evidence_contract_requires_independent_reference_oracle(self):
        self.assertIn("## 10. Execution evidence qualification", self.contract)
        section = self.contract.split("## 10. Execution evidence qualification", 1)[1]
        for required_term in (
            "referenceOracleCommit",
            "referenceOracleResultDigest",
            "oracleExecutedVectorCount=24",
            "Python adapter",
            "JavaScript adapter",
            "MUST NOT import",
            "zero mismatches",
        ):
            with self.subTest(required_term=required_term):
                self.assertIn(required_term, section)

    def test_r1_crypto_corpus_recomputes_all_claimed_assertions(self):
        corpus = json.loads(R1_CORPUS_PATH.read_text(encoding="utf-8"))
        self.assertEqual("TEST_ONLY_NON_PRODUCTION", corpus["classification"])
        self.assertNotIn("privateSeedBase64Url_TEST_ONLY", corpus["testAuthority"])
        self.assertEqual(
            "SYNTHETIC_TEST_ONLY_NOT_CHAIN_DERIVED",
            corpus["expectedHeadEvidence"]["classification"],
        )
        synthetic_head = corpus["expectedHead"]
        self.assertEqual("a" * 64, synthetic_head["payloadDigest"])
        self.assertEqual("d" * 64, synthetic_head["predecessorEventDigest"])
        self.assertEqual("c" * 64, synthetic_head["eventDigest"])
        self.assertEqual(synthetic_head["eventDigest"],
                         corpus["expectedCheckpointProofStatement"]["eventDigest"])

        def decode_b64url(value):
            return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))

        envelope_bytes = corpus["candidateEnvelopeUtf8"].encode("utf-8")
        payload_bytes = corpus["payloadCanonicalUtf8"].encode("utf-8")
        envelope = json.loads(envelope_bytes)
        payload = json.loads(payload_bytes)
        self.assertEqual(payload, envelope["payload"])
        envelope_digest = hashlib.sha256(envelope_bytes).hexdigest()
        payload_digest = hashlib.sha256(payload_bytes).hexdigest()
        public_key_bytes = decode_b64url(corpus["testAuthority"]["publicKeyBase64Url"])
        fingerprint = hashlib.sha256(public_key_bytes).hexdigest()

        signature_preimage = corpus["signaturePreimage"]
        self.assertEqual("MBREG1-TRUST-BUNDLE-AUTH-V1", signature_preimage["domain"])
        self.assertEqual("00", signature_preimage["separatorByte"])
        self.assertEqual(corpus["payloadCanonicalUtf8"], signature_preimage["payloadCanonicalUtf8"])
        signed_message = signature_preimage["domain"].encode("ascii") + b"\x00" + payload_bytes
        signature_valid = True
        Ed25519PublicKey.from_public_bytes(public_key_bytes).verify(
            decode_b64url(envelope["signature"]), signed_message
        )

        checkpoint = corpus["expectedCheckpointProofStatement"]
        checkpoint_bytes = json.dumps(
            checkpoint, ensure_ascii=False, sort_keys=True,
            separators=(",", ":"), allow_nan=False
        ).encode("utf-8")
        checkpoint_digest = hashlib.sha256(checkpoint_bytes).hexdigest()

        request_preimage = corpus["requestDigestPreimage"]
        self.assertEqual("MBREG1-TBFW-REQUEST-V1", corpus["requestDigestDomain"])
        self.assertEqual("00", corpus["requestDigestSeparatorByte"])
        request_bytes = json.dumps(
            request_preimage, ensure_ascii=False, sort_keys=True,
            separators=(",", ":"), allow_nan=False
        ).encode("utf-8")
        request_digest = hashlib.sha256(
            corpus["requestDigestDomain"].encode("ascii") + b"\x00" + request_bytes
        ).hexdigest()

        computed = {
            "envelopeSignatureValid": signature_valid,
            "payloadDigestMatches": payload_digest == corpus["payloadDigestSha256"],
            "publicKeyFingerprintMatches": fingerprint == corpus["testAuthority"]["publicKeyFingerprintSha256"],
            "checkpointProofDigestMatches": checkpoint_digest == corpus["expectedCheckpointProofDigest"],
            "requestDigestMatches": request_digest == corpus["requestDigestSha256"],
            "productionAuthority": False,
        }
        self.assertEqual(envelope_digest, corpus["candidateEnvelopeSha256"])
        self.assertEqual(payload_digest, corpus["candidate"]["payloadDigest"])
        self.assertEqual(checkpoint_digest, corpus["expectedCheckpointProofDigest"])
        self.assertEqual(request_digest, corpus["requestDigestSha256"])
        self.assertEqual(computed, corpus["assertions"])

    def test_fixture_has_24_unique_ordered_vectors(self):
        self.assertEqual(24, self.fixture["vectorCount"])
        self.assertEqual(24, len(self.fixture["vectors"]))
        self.assertEqual(
            [f"ISO-{number:03d}" for number in range(1, 25)],
            [vector["id"] for vector in self.fixture["vectors"]],
        )
        self.assertEqual(24, len(self.vectors))

    def test_expected_outcomes_are_closed_and_documented(self):
        expected_schema = self.schema["$defs"]["vector"]["properties"]["expected"]
        outcome_schema = expected_schema["properties"]["outcome"]
        outcomes = self.schema["$defs"]["outcome"]["enum"] if outcome_schema.get("$ref") == "#/$defs/outcome" else outcome_schema["enum"]
        self.assertEqual(len(outcomes), len(set(outcomes)))
        self.assertTrue(all(vector["expected"]["outcome"] in outcomes
                            for vector in self.fixture["vectors"]))
        documented = set(re.findall(r"^\| `([A-Z_]+)` \|", self.contract, re.MULTILINE))
        self.assertTrue(set(outcomes).issubset(documented))

    def test_expected_head_binds_complete_head_and_checkpoint_proof(self):
        input_schema = self.schema["$defs"]["vector"]["properties"]["input"]
        self.assertIn("requestDigest", input_schema["required"])
        self.assertIn("expectedCheckpointProof", input_schema["required"])
        self.assertIn("expectedCheckpointProofDigest", input_schema["required"])
        self.assertEqual({"$ref": "#/$defs/head"}, input_schema["properties"]["expectedHead"])
        required_head_fields = set(self.schema["$defs"]["head"]["required"])
        for vector in self.fixture["vectors"]:
            self.assertEqual(required_head_fields, set(vector["input"]["expectedHead"]))
            head = vector["input"]["expectedHead"]
            if vector["id"] == "ISO-024":
                # A superseded retry is bound to the original request precondition,
                # while currentHead and its proof describe the separately observed newer head.
                original = self.vectors["ISO-007"]["input"]
                self.assertEqual(original["expectedHead"], head)
                self.assertEqual(original["expectedCheckpointProofDigest"],
                                 vector["input"]["expectedCheckpointProofDigest"])
                self.assertEqual(vector["input"]["requestDigest"],
                                 vector["input"]["priorRequest"]["requestDigest"])
                current = vector["input"]["currentHead"]
                observed = vector["input"]["observedCurrentCheckpointProof"]
                self.assertGreater(current["version"],
                                   vector["input"]["priorRequest"]["receipt"]["head"]["version"])
                self.assertEqual(current["sequence"], observed["sequence"])
                self.assertEqual(current["eventDigest"], observed["eventDigest"])
                self.assertEqual(observed["proofDigest"],
                                 hashlib.sha256(json.dumps(
                                     {key: value for key, value in observed.items()
                                      if key != "proofDigest"},
                                     ensure_ascii=False, sort_keys=True,
                                     separators=(",", ":"), allow_nan=False
                                 ).encode("utf-8")).hexdigest())
            else:
                self.assertEqual(vector["input"]["currentHead"], head)
            self.assertRegex(vector["input"]["expectedCheckpointProofDigest"], r"^[0-9a-f]{64}$")
            proof = vector["input"]["expectedCheckpointProof"]
            self.assertEqual(head["authorityId"], proof["partition"]["authorityId"])
            self.assertEqual(head["protocol"], proof["partition"]["protocol"])
            self.assertEqual(head["registryId"], proof["partition"]["registryId"])
            self.assertEqual(head["trustDomain"], proof["partition"]["trustDomain"])
            self.assertEqual(head["policyId"], proof["partition"]["policyId"])
            self.assertEqual(head["sequence"], proof["sequence"])
            self.assertEqual(head["eventDigest"], proof["eventDigest"])
            self.assertEqual(proof["proofDigest"], vector["input"]["expectedCheckpointProofDigest"])
            proof_material = {key: value for key, value in proof.items() if key != "proofDigest"}
            canonical_proof = json.dumps(
                proof_material, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
            ).encode("utf-8")
            self.assertEqual(hashlib.sha256(canonical_proof).hexdigest(), proof["proofDigest"])
            self.assertTrue(vector["input"]["requestDigest"])

    def test_observed_current_checkpoint_proof_binds_exact_newer_head(self):
        vector = self.vectors["ISO-024"]
        head = vector["input"]["currentHead"]
        proof = vector["input"]["observedCurrentCheckpointProof"]
        self.assertEqual(
            {key: head[key] for key in (
                "authorityId", "protocol", "registryId", "trustDomain", "policyId"
            )},
            proof["partition"],
        )
        self.assertEqual(head["sequence"], proof["sequence"])
        self.assertEqual(head["eventDigest"], proof["eventDigest"])
        proof_material = {key: value for key, value in proof.items() if key != "proofDigest"}
        canonical = json.dumps(
            proof_material, ensure_ascii=False, sort_keys=True,
            separators=(",", ":"), allow_nan=False
        ).encode("utf-8")
        self.assertEqual(hashlib.sha256(canonical).hexdigest(), proof["proofDigest"])

    def test_executed_status_requires_complete_independent_adapter_evidence(self):
        if self.fixture["status"] == "EXECUTED":
            evidence = self.fixture["executionEvidence"]
            self.assertRegex(evidence["adapterCommit"], r"^[0-9a-f]{40}$")
            for key in ("pythonResultDigest", "javascriptResultDigest",
                        "differentialResultDigest"):
                self.assertRegex(evidence[key], r"^[0-9a-f]{64}$")
            self.assertEqual(24, evidence["executedVectorCount"])
        else:
            self.assertNotIn("executionEvidence", self.fixture)

    def test_fixture_status_cannot_claim_execution_with_symbolic_vector_inputs(self):
        self.assertEqual(24, len(self.fixture["vectors"]))
        if self.fixture["status"] == "EXECUTED":
            self.assertIn("executionEvidence", self.fixture)
            self.assertEqual(24, self.fixture["executionEvidence"]["executedVectorCount"])
            for vector in self.fixture["vectors"]:
                with self.subTest(vector=vector["id"]):
                    self.assertTrue(vector["input"].get("candidateEnvelope"))
                    self.assertRegex(vector["input"]["requestDigest"], r"^[0-9a-f]{64}$")
                    self.assertRegex(vector["input"]["tbaSignature"], r"^[A-Za-z0-9_-]{86}$")
            return

        self.assertIn(self.fixture["status"], {"SPECIFIED_NOT_EXECUTED", "PARTIALLY_EXECUTED"})
        self.assertNotIn("executionEvidence", self.fixture)
        validator = Draft202012Validator(self.schema)
        for status in ("SPECIFIED_NOT_EXECUTED", "PARTIALLY_EXECUTED"):
            candidate = copy.deepcopy(self.fixture)
            candidate["status"] = status
            candidate["vectors"][0]["input"]["candidateEnvelope"] = "{}"
            self.assertTrue(validator.is_valid(candidate), status)
            candidate["executionEvidence"] = {
                "adapterCommit": "a" * 40,
                "pythonResultDigest": "b" * 64,
                "javascriptResultDigest": "c" * 64,
                "differentialResultDigest": "d" * 64,
                "executedVectorCount": 24,
            }
            self.assertFalse(validator.is_valid(candidate), status)

    def test_executed_vectors_have_materialized_envelopes_and_bound_request_digests(self):
        if self.fixture["status"] != "EXECUTED":
            return

        domain = b"MBREG1-TBFW-REQUEST-V1\x00"
        for vector in self.fixture["vectors"]:
            with self.subTest(vector=vector["id"]):
                request = vector["input"]
                envelope = request["candidateEnvelope"]
                self.assertIsInstance(envelope, str)
                self.assertTrue(envelope)
                self.assertRegex(request["requestDigest"], r"^[0-9a-f]{64}$")
                self.assertFalse(request["expectedHeadProof"].startswith("SYMBOLIC_"))
                self.assertFalse(request["independentCheckpoint"].startswith("SYMBOLIC_"))
                envelope_object = json.loads(envelope)
                self.assertEqual(envelope_object["signature"], request["tbaSignature"])
                if "retry" in request:
                    self.assertRegex(request["retry"]["requestDigest"], r"^[0-9a-f]{64}$")
                if "priorRequest" in request:
                    self.assertRegex(request["priorRequest"]["requestDigest"], r"^[0-9a-f]{64}$")
                if vector["id"] == "ISO-006":
                    self.assertTrue(request["competingCandidateEnvelope"])
                    self.assertRegex(request["competingCandidateRequestDigest"], r"^[0-9a-f]{64}$")
                preimage = {
                    "partition": request["partition"],
                    "candidateEnvelope": envelope,
                    "requestId": request["requestId"],
                    "expectedHead": request["expectedHead"],
                    "expectedCheckpointProofDigest": request["expectedCheckpointProofDigest"],
                }
                canonical = json.dumps(
                    preimage, ensure_ascii=False, sort_keys=True,
                    separators=(",", ":"), allow_nan=False
                ).encode("utf-8")
                actual = hashlib.sha256(domain + canonical).hexdigest()
                self.assertEqual(actual, request["requestDigest"])

    def test_exact_retry_reuses_same_request_id_and_digest(self):
        vector = self.vectors["ISO-007"]
        self.assertEqual(vector["input"]["requestId"], vector["input"]["retry"]["requestId"])
        self.assertEqual(vector["input"]["requestDigest"], vector["input"]["retry"]["requestDigest"])
        self.assertEqual("IDEMPOTENT_RETRY", vector["expected"]["outcome"])
        self.assertEqual(0, vector["expected"]["additionalRetryMutationCount"])
        self.assertTrue(vector["expected"]["sameReceipt"])

    def test_unwitnessed_local_commit_is_frozen_and_not_a_verified_head(self):
        vector = self.vectors["ISO-021"]
        self.assertEqual("COMMITTED_UNWITNESSED", vector["expected"]["outcome"])
        self.assertEqual("COMMITTED_UNWITNESSED", vector["expected"]["afterCommitStatus"])
        self.assertEqual(1, vector["expected"]["tbfwLogicalMutationCount"])
        self.assertTrue(vector["expected"]["partitionWriteFrozen"])
        self.assertFalse(vector["expected"]["verifiedCurrentHead"])
        self.assertFalse(vector["expected"]["authorizationAllowed"])

    def test_equal_version_equal_digest_is_read_only_idempotency(self):
        vector = self.vectors["ISO-022"]
        self.assertEqual(7, vector["input"]["candidate"]["version"])
        self.assertEqual(
            vector["input"]["currentHead"]["payloadDigest"],
            vector["input"]["candidate"]["payloadDigest"],
        )
        self.assertEqual("IDEMPOTENT", vector["expected"]["outcome"])
        self.assertEqual(0, vector["expected"]["tbfwLogicalMutationCount"])
        self.assertTrue(vector["expected"]["sameReceipt"])

    def test_request_id_collision_binds_changed_bytes_to_prior_receipt(self):
        vector = self.vectors["ISO-023"]
        prior = vector["input"]["priorRequest"]
        self.assertEqual(vector["input"]["requestId"], prior["requestId"])
        self.assertNotEqual(vector["input"]["requestDigest"], prior["requestDigest"])
        self.assertEqual("REQUEST_ID_COLLISION", vector["expected"]["outcome"])
        self.assertEqual(0, vector["expected"]["tbfwLogicalMutationCount"])

    def test_superseded_retry_returns_original_receipt_without_mutation(self):
        vector = self.vectors["ISO-024"]
        prior = vector["input"]["priorRequest"]
        self.assertEqual(vector["input"]["requestId"], prior["requestId"])
        self.assertEqual(vector["input"]["requestDigest"], prior["requestDigest"])
        self.assertLess(prior["receipt"]["head"]["version"], vector["input"]["currentHead"]["version"])
        self.assertEqual("COMMITTED_SUPERSEDED", vector["expected"]["outcome"])
        self.assertEqual(0, vector["expected"]["tbfwLogicalMutationCount"])
        self.assertTrue(vector["expected"]["sameReceipt"])
        self.assertTrue(vector["expected"]["originalReceiptPreserved"])

    def test_specialized_scenarios_use_stable_protocol_outcomes(self):
        self.assertEqual("CAS_CONFLICT_ONE_WINNER", self.vectors["ISO-006"]["expected"]["outcome"])
        self.assertEqual("DIVERGENCE", self.vectors["ISO-015"]["expected"]["outcome"])
        self.assertEqual("RECOVERY_DECREMENT_REJECTED", self.vectors["ISO-016"]["expected"]["outcome"])
        self.assertEqual("REVOKED_KEY_REJECTED", self.vectors["ISO-017"]["expected"]["outcome"])
        self.assertEqual("EXACT_HEAD_BINDING_REQUIRED", self.vectors["ISO-018"]["expected"]["outcome"])
        self.assertEqual("ROLLBACK_DETECTED", self.vectors["ISO-019"]["expected"]["outcome"])


if __name__ == "__main__":
    unittest.main()
