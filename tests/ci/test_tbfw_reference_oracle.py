"""Adversarial tests for the independent TBFW transition model."""
import copy
import unittest

from tests.ci.tbfw_reference_transition_model import advance, initial_state


PARTITION = {
    "authorityId": "fixture-tba",
    "protocol": "MBREG1",
    "registryId": "registry-a",
    "trustDomain": "trust-a",
    "policyId": "policy-v1",
}
HEAD = {
    **PARTITION, "version": 7, "payloadDigest": "a" * 64,
    "sequence": 12, "predecessorEventDigest": "d" * 64,
    "eventDigest": "c" * 64,
}
PROOF = "f" * 64
NEW_PROOF = "e" * 64


def request(request_id="r-1", digest="1" * 64, version=8, payload="b" * 64):
    return {
        "partition": copy.deepcopy(PARTITION),
        "expectedHead": copy.deepcopy(HEAD),
        "expectedCheckpointProofDigest": PROOF,
        "requestId": request_id,
        "requestDigest": digest,
        "candidate": {"version": version, "payloadDigest": payload},
    }


def evidence(**overrides):
    result = {
        "independence_ok": True, "authority_pinned": True,
        "signature_valid": True, "scope_policy_match": True,
        "floor_available": True, "freshness_proven": True,
        "monitor_available": True, "monitor_proof_valid": True, "monitor_proof_digest": NEW_PROOF,
    }
    result.update(overrides)
    return result


class ReferenceTransitionModelTests(unittest.TestCase):
    def setUp(self):
        self.state = initial_state(HEAD, PROOF)

    def test_higher_version_advances_exactly_once(self):
        result = advance(self.state, request(), evidence())
        self.assertEqual("ACCEPTED", result["outcome"])
        self.assertEqual(1, result["logical_mutation_count"])
        self.assertEqual(13, result["state"]["verified_head"]["sequence"])
        self.assertEqual("b" * 64, result["state"]["verified_head"]["payloadDigest"])

    def test_invalid_authority_or_signature_never_mutates(self):
        for supplied, expected in (
            ({"authority_pinned": False}, "AUTHORITY_UNPINNED"),
            ({"signature_valid": False}, "SIGNATURE_INVALID"),
            ({"independence_ok": False}, "INDEPENDENCE_GATE_FAILED"),
        ):
            with self.subTest(expected=expected):
                result = advance(self.state, request(), evidence(**supplied))
                self.assertEqual(expected, result["outcome"])
                self.assertEqual(0, result["logical_mutation_count"])
                self.assertEqual(HEAD, result["state"]["verified_head"])

    def test_lower_version_and_equivocation_fail_closed(self):
        lower = advance(self.state, request(version=6), evidence())
        self.assertEqual("VERSION_ROLLBACK", lower["outcome"])
        equivocation = advance(self.state, request(version=7, payload="b" * 64), evidence())
        self.assertEqual("VERSION_EQUIVOCATION", equivocation["outcome"])
        self.assertTrue(equivocation["state"]["write_frozen"])

    def test_expected_head_or_checkpoint_mismatch_is_cas_conflict(self):
        bad = request()
        bad["expectedCheckpointProofDigest"] = "0" * 64
        result = advance(self.state, bad, evidence())
        self.assertEqual("CAS_CONFLICT", result["outcome"])
        self.assertEqual(0, result["logical_mutation_count"])

    def test_same_version_same_payload_with_new_request_has_no_receipt(self):
        result = advance(
            self.state,
            request(request_id="never-committed", version=7, payload=HEAD["payloadDigest"]),
            evidence(),
        )
        self.assertEqual("IDEMPOTENT_NO_RECEIPT", result["outcome"])
        self.assertFalse(result["same_receipt"])
        self.assertNotIn("original_receipt", result)
        self.assertEqual(0, result["logical_mutation_count"])
        self.assertEqual(HEAD, result["state"]["verified_head"])
        self.assertEqual({}, result["state"]["requests"])

    def test_exact_retry_is_idempotent_and_changed_digest_collides(self):
        first = advance(self.state, request(), evidence())
        retry = advance(first["state"], request(), evidence())
        self.assertEqual("IDEMPOTENT_RETRY", retry["outcome"])
        self.assertEqual(0, retry["logical_mutation_count"])
        collision_request = request(digest="2" * 64)
        collision = advance(first["state"], collision_request, evidence())
        self.assertEqual("REQUEST_ID_COLLISION", collision["outcome"])
        self.assertEqual(0, collision["logical_mutation_count"])

    def test_local_commit_without_monitor_proof_is_frozen(self):
        result = advance(self.state, request(), evidence(monitor_available=False))
        self.assertEqual("COMMITTED_UNWITNESSED", result["outcome"])
        self.assertEqual(1, result["logical_mutation_count"])
        self.assertTrue(result["state"]["write_frozen"])
        self.assertEqual(HEAD, result["state"]["verified_head"])
        self.assertFalse(result["verified_current_head"])

    def test_pending_exact_retry_reconciles_only_matching_monitor_event(self):
        pending = advance(self.state, request(), evidence(monitor_available=False))
        pending_head = pending["state"]["pending"]["head"]
        reconciled = advance(
            pending["state"], request(),
            evidence(monitor_event_digest=pending_head["eventDigest"],
                     monitor_proof_digest=NEW_PROOF),
        )
        self.assertEqual("IDEMPOTENT_RETRY", reconciled["outcome"])
        self.assertTrue(reconciled["reconciled"])
        self.assertEqual(pending_head, reconciled["state"]["verified_head"])
        self.assertFalse(reconciled["state"]["write_frozen"])

    def test_matching_event_without_valid_monitor_attestation_stays_unwitnessed(self):
        pending = advance(self.state, request(), evidence(monitor_available=False))
        pending_head = pending["state"]["pending"]["head"]
        unverified = advance(
            pending["state"], request(),
            evidence(monitor_event_digest=pending_head["eventDigest"],
                     monitor_proof_valid=False, monitor_proof_digest=NEW_PROOF),
        )
        self.assertEqual("COMMITTED_UNWITNESSED", unverified["outcome"])
        self.assertTrue(unverified["state"]["write_frozen"])
        self.assertEqual(HEAD, unverified["state"]["verified_head"])

    def test_pending_retry_with_unrelated_monitor_state_freezes_as_divergence(self):
        pending = advance(self.state, request(), evidence(monitor_available=False))
        divergent = advance(
            pending["state"], request(),
            evidence(monitor_event_digest="9" * 64),
        )
        self.assertEqual("DIVERGENCE", divergent["outcome"])
        self.assertTrue(divergent["state"]["write_frozen"])

    def test_superseded_retry_returns_original_receipt_without_mutation(self):
        first = advance(self.state, request(), evidence())
        newer_state = copy.deepcopy(first["state"])
        newer_state["verified_head"]["version"] = 9
        newer_state["verified_head"]["sequence"] = 14
        newer_state["verified_head"]["payloadDigest"] = "9" * 64
        superseded = advance(newer_state, request(), evidence())
        self.assertEqual("COMMITTED_SUPERSEDED", superseded["outcome"])
        self.assertEqual(0, superseded["logical_mutation_count"])
        self.assertEqual(first["receipt"], superseded["original_receipt"])

    def test_missing_freshness_or_rollback_evidence_denies(self):
        no_freshness = advance(self.state, request(), evidence(freshness_proven=False))
        self.assertEqual("FRESHNESS_PROOF_UNAVAILABLE", no_freshness["outcome"])
        rollback = advance(self.state, request(), evidence(rollback_detected=True))
        self.assertEqual("ROLLBACK_DETECTED", rollback["outcome"])
        self.assertEqual(0, rollback["logical_mutation_count"])


if __name__ == "__main__":
    unittest.main()
