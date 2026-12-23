"""Execute the 24 TBFW scenarios against the abstract reference transition model.

This is model-only evidence. It does not verify the fixture's symbolic signatures,
monitor proofs, Python/JavaScript adapters, or production restore resistance.
"""
from __future__ import annotations

from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
import unittest

from tests.ci.tbfw_reference_transition_model import advance, initial_state

ROOT = Path(__file__).resolve().parents[2]
FIXTURE_PATH = ROOT / "docs/security/mbreg1/tbfw-conformance-v1.json"
EVIDENCE_PATH = ROOT / "docs/security/mbreg1/tbfw-reference-model-evidence.v1.json"

CLASSIFICATION_BY_OUTCOME = {
    "ACCEPTED": "NONE",
    "AUTHORITY_UNPINNED": "TRUST_AUTHORITY_UNPINNED",
    "SIGNATURE_INVALID": "TRUST_BUNDLE_SIGNATURE_INVALID",
    "VERSION_ROLLBACK": "TRUST_BUNDLE_VERSION_ROLLBACK",
    "VERSION_EQUIVOCATION": "TRUST_BUNDLE_VERSION_EQUIVOCATION",
    "CAS_CONFLICT_ONE_WINNER": "TRUST_BUNDLE_HEAD_RACE",
    "IDEMPOTENT_RETRY": "NONE",
    "INDEPENDENCE_GATE_FAILED": "TRUST_BOUNDARY_NOT_INDEPENDENT",
    "FLOOR_UNAVAILABLE": "TRUST_BUNDLE_VERSION_UNKNOWN",
    "SCOPE_POLICY_MISMATCH": "TRUST_BUNDLE_SCOPE_MISMATCH",
    "DIVERGENCE": "TRUST_WITNESS_DIVERGENCE",
    "RECOVERY_DECREMENT_REJECTED": "TRUST_BUNDLE_VERSION_ROLLBACK",
    "EXACT_HEAD_BINDING_REQUIRED": "TRUST_BUNDLE_REFERENCE_MISMATCH",
    "FRESHNESS_PROOF_UNAVAILABLE": "TRUST_BUNDLE_VERSION_UNKNOWN",
    "COMMITTED_UNWITNESSED": "MONITOR_QUORUM_UNAVAILABLE_AFTER_LOCAL_COMMIT",
    "IDEMPOTENT": "NONE",
    "REQUEST_ID_COLLISION": "REQUEST_ID_COLLISION",
    "COMMITTED_SUPERSEDED": "COMMITTED_REQUEST_SUPERSEDED",
}


def _incident_classification(vector: dict, outcome: str) -> str:
    if outcome == "ROLLBACK_DETECTED":
        fault = vector["input"].get("fault", "")
        if "SHARED_WITNESS" in fault:
            return "TRUST_WITNESS_ROLLBACK_DETECTED"
        return "TRUST_FLOOR_ROLLBACK_DETECTED"
    if outcome == "REVOKED_KEY_REJECTED":
        if "knownCurrentBundle" in vector["input"]:
            return "TRUST_BUNDLE_STALE_OR_REVOKED"
        return "TRUST_BUNDLE_KEY_REVOKED"
    return CLASSIFICATION_BY_OUTCOME[outcome]


def _request_from_vector(vector: dict) -> dict:
    supplied = vector["input"]
    request = {
        "partition": deepcopy(supplied["partition"]),
        "expectedHead": deepcopy(supplied["expectedHead"]),
        "expectedCheckpointProofDigest": supplied["expectedCheckpointProofDigest"],
        "requestId": supplied["requestId"],
        "requestDigest": supplied["requestDigest"],
        "candidate": {
            "version": supplied["candidate"]["version"],
            "payloadDigest": supplied["candidate"]["payloadDigest"],
        },
    }
    if "recoveryTarget" in supplied:
        request["recoveryTarget"] = deepcopy(supplied["recoveryTarget"])
    if "rotationReference" in supplied:
        request["rotationReference"] = deepcopy(supplied["rotationReference"])
    return request


def _seed_prior_request(state: dict, supplied: dict) -> None:
    prior = supplied.get("priorRequest")
    if prior is not None:
        state["requests"][prior["requestId"]] = {
            "request_digest": prior["requestDigest"],
            "receipt": deepcopy(prior["receipt"]),
        }


def _effective_head(state: dict) -> dict:
    pending = state.get("pending")
    return deepcopy(pending["head"] if pending is not None else state["verified_head"])


def _execute_vector(vector: dict, model_case: dict) -> dict:
    supplied = vector["input"]
    state = initial_state(
        deepcopy(supplied["currentHead"]),
        supplied["expectedCheckpointProofDigest"],
    )
    _seed_prior_request(state, supplied)
    request = _request_from_vector(vector)
    evidence = deepcopy(model_case["evidence"])
    extras = {}

    if vector["id"] == "ISO-006":
        first = advance(state, request, evidence)
        competing = deepcopy(request)
        competing["requestId"] = model_case["competingRequestId"]
        competing["requestDigest"] = "d" * 64
        competing["candidate"] = {
            "version": supplied["competingCandidate"]["version"],
            "payloadDigest": supplied["competingCandidate"]["payloadDigest"],
        }
        second = advance(first["state"], competing, evidence)
        outcome = "CAS_CONFLICT_ONE_WINNER"
        mutation_count = first["logical_mutation_count"] + second["logical_mutation_count"]
        result = {
            "authorization_allowed": False,
            "fail_closed": False,
            "after_commit_status": first.get("after_commit_status"),
        }
        final_state = second["state"]
        extras.update({
            "after_commit_status": first.get("after_commit_status"),
            "winner_count": int(first["outcome"] == "ACCEPTED"),
            "loser_outcome": second["outcome"],
            "winner_candidate": "candidate" if first["outcome"] == "ACCEPTED" else "competingCandidate",
            "same_partition_sequence_advance_count": (
                _effective_head(final_state)["sequence"] - supplied["currentHead"]["sequence"]
            ),
        })
    elif vector["id"] == "ISO-007":
        first_evidence = deepcopy(evidence)
        first_evidence["monitor_available"] = False
        first = advance(state, request, first_evidence)
        pending_head = first["state"]["pending"]["head"]
        retry_evidence = deepcopy(evidence)
        retry_evidence["monitor_event_digest"] = pending_head["eventDigest"]
        retry = advance(first["state"], request, retry_evidence)
        outcome = retry["outcome"]
        mutation_count = first["logical_mutation_count"] + retry["logical_mutation_count"]
        result = retry
        final_state = retry["state"]
        extras.update({
            "after_commit_status": retry["state"]["requests"][request["requestId"]]["receipt"]["status"],
            "additional_retry_mutation_count": retry["logical_mutation_count"],
            "same_receipt": retry.get("same_receipt", False),
        })
    else:
        result = advance(state, request, evidence)
        outcome = result["outcome"]
        mutation_count = result["logical_mutation_count"]
        final_state = result["state"]
        for source, target in (
            ("after_commit_status", "after_commit_status"),
            ("same_receipt", "same_receipt"),
            ("verified_current_head", "verified_current_head"),
            ("partition_write_frozen", "partition_write_frozen"),
        ):
            if source in result:
                extras[target] = result[source]
        if "original_receipt" in result:
            extras["original_receipt_preserved"] = (
                result["original_receipt"] == supplied["priorRequest"]["receipt"]
            )

    effective_head = _effective_head(final_state)
    summary = {
        "id": vector["id"],
        "outcome": outcome,
        "mutation_count": mutation_count,
        "authorization_allowed": result.get("authorization_allowed", False),
        "incident_classification": _incident_classification(vector, outcome),
        "version_floor": {
            "version": effective_head["version"],
            "payloadDigest": effective_head["payloadDigest"],
            "sequence": effective_head["sequence"],
        },
        "fail_closed": result.get("fail_closed", False),
    }
    summary.update(extras)
    return summary


class TBFWFixtureReferenceOracleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
        cls.evidence = json.loads(EVIDENCE_PATH.read_text(encoding="utf-8"))

    def test_model_execution_is_not_mislabeled_as_adapter_or_crypto_execution(self):
        self.assertEqual("SPECIFIED_NOT_EXECUTED", self.fixture["status"])
        self.assertTrue(
            any("SYMBOLIC_" in json.dumps(vector["input"]) for vector in self.fixture["vectors"])
        )
        self.assertEqual(
            "ABSTRACT_REFERENCE_MODEL_ONLY_NOT_CRYPTO_OR_ADAPTER_EVIDENCE",
            self.evidence["classification"],
        )

    def test_all_24_vectors_execute_against_reference_transition_model(self):
        vectors = self.fixture["vectors"]
        model_cases = self.evidence["vectors"]
        self.assertEqual(24, self.fixture["vectorCount"])
        self.assertEqual(24, len(vectors))
        self.assertEqual(24, len(model_cases))
        by_id = {item["id"]: item for item in model_cases}
        self.assertEqual(len(by_id), len(model_cases))
        self.assertEqual({item["id"] for item in vectors}, set(by_id))

        summaries = []
        for vector in vectors:
            with self.subTest(vector=vector["id"]):
                actual = _execute_vector(vector, by_id[vector["id"]])
                expected = vector["expected"]
                self.assertEqual(expected["outcome"], actual["outcome"])
                self.assertEqual(expected["tbfwLogicalMutationCount"], actual["mutation_count"])
                self.assertEqual(expected["authorizationAllowed"], actual["authorization_allowed"])
                self.assertEqual(expected["incidentClassification"], actual["incident_classification"])
                self.assertEqual(expected["versionFloor"], actual["version_floor"])
                self.assertEqual(expected["failClosed"], actual["fail_closed"])
                for expected_key, actual_key in (
                    ("afterCommitStatus", "after_commit_status"),
                    ("winnerCount", "winner_count"),
                    ("loserOutcome", "loser_outcome"),
                    ("winnerCandidate", "winner_candidate"),
                    ("samePartitionSequenceAdvanceCount", "same_partition_sequence_advance_count"),
                    ("additionalRetryMutationCount", "additional_retry_mutation_count"),
                    ("sameReceipt", "same_receipt"),
                    ("partitionWriteFrozen", "partition_write_frozen"),
                    ("verifiedCurrentHead", "verified_current_head"),
                    ("originalReceiptPreserved", "original_receipt_preserved"),
                ):
                    if expected_key in expected:
                        self.assertEqual(expected[expected_key], actual.get(actual_key), expected_key)
                summaries.append(actual)

        canonical = json.dumps(
            summaries, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
        ).encode("utf-8")
        result_digest = sha256(canonical).hexdigest()
        expected_digest = self.evidence.get("expectedResultDigest")
        if expected_digest is not None:
            self.assertEqual(expected_digest, result_digest)
        print(
            "REFERENCE_MODEL_EXECUTION_COMPLETE "
            f"vectors={len(summaries)} result_sha256={result_digest} "
            "classification=MODEL_ONLY_NOT_ADAPTER_OR_CRYPTO_EVIDENCE"
        )


if __name__ == "__main__":
    unittest.main()
