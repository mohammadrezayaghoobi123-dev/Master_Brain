import hashlib
import tempfile
import threading
import unittest
from pathlib import Path

from tbfw.sqlite_store import SQLiteTBFWStore, StoreError


PARTITION = {
    "authorityId": "test-authority", "protocol": "MBREG1",
    "registryId": "test-registry", "trustDomain": "test-domain",
    "policyId": "test-policy",
}
GENESIS = {
    "authorityId": "test-authority", "protocol": "MBREG1",
    "registryId": "test-registry", "trustDomain": "test-domain",
    "policyId": "test-policy", "version": 1, "sequence": 0,
    "payloadDigest": "1" * 64, "predecessorEventDigest": "0" * 64,
    "eventDigest": "2" * 64,
}
PROOF = "3" * 64


def digest(label):
    return hashlib.sha256(label.encode()).hexdigest()


class SQLiteTBFWStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "tbfw.sqlite"
        self.store = SQLiteTBFWStore(self.path)
        self.store.install_verified_genesis(PARTITION, GENESIS, PROOF)

    def tearDown(self):
        self.store.close()
        self.temp.cleanup()

    def event(self, sequence=1, predecessor=None, event_digest=None):
        return {
            "sequence": sequence, "version": sequence + 1,
            "payloadDigest": digest("payload-" + str(sequence)),
            "predecessorEventDigest": predecessor or GENESIS["eventDigest"],
            "eventDigest": event_digest or digest("event-" + str(sequence)),
        }

    def test_partition_must_be_exact_and_cannot_include_root_key_id(self):
        invalid = dict(PARTITION, rootKeyId="must-not-scope")
        with self.assertRaises(StoreError) as caught:
            self.store.read_head(invalid)
        self.assertEqual("INVALID_PARTITION", caught.exception.code)


    def test_partition_identifiers_and_protocol_match_contract(self):
        invalid_partitions = [
            dict(PARTITION, protocol="MBREG2"),
            dict(PARTITION, authorityId="bad/value"),
            dict(PARTITION, registryId=" "),
            dict(PARTITION, trustDomain="x" * 129),
            dict(PARTITION, policyId=""),
        ]
        for partition in invalid_partitions:
            with self.subTest(partition=partition):
                with self.assertRaises(StoreError) as caught:
                    self.store.read_head(partition)
                self.assertEqual("INVALID_PARTITION", caught.exception.code)

    def test_genesis_requires_exact_partition_and_strict_integer_types(self):
        with self.assertRaises(StoreError) as caught:
            self.store.install_verified_genesis(
                PARTITION, dict(GENESIS, authorityId="other-authority"), digest("proof")
            )
        self.assertEqual("HEAD_PARTITION_MISMATCH", caught.exception.code)
        with self.assertRaises(StoreError) as caught:
            self.store.install_verified_genesis(PARTITION, dict(GENESIS, sequence=True), digest("proof"))
        self.assertEqual("INVALID_HEAD_SEQUENCE", caught.exception.code)
        with self.assertRaises(StoreError) as caught:
            self.store.install_verified_genesis(PARTITION, dict(GENESIS, version=1.0), digest("proof"))
        self.assertEqual("INVALID_HEAD_VERSION", caught.exception.code)

    def test_duplicate_genesis_is_rejected(self):
        with self.assertRaises(StoreError) as caught:
            self.store.install_verified_genesis(PARTITION, GENESIS, PROOF)
        self.assertEqual("GENESIS_ALREADY_INSTALLED", caught.exception.code)

    def test_checkpoint_rejects_missing_or_mismatched_pending_event(self):
        empty = SQLiteTBFWStore(":memory:")
        try:
            with self.assertRaises(StoreError) as caught:
                empty.attach_verified_checkpoint(PARTITION, GENESIS["eventDigest"], PROOF)
            self.assertEqual("NO_PENDING_EVENT", caught.exception.code)
        finally:
            empty.close()
        event = self.event()
        self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", digest("r1"), event)
        with self.assertRaises(StoreError) as caught:
            self.store.attach_verified_checkpoint(PARTITION, digest("wrong-event"), PROOF)
        self.assertEqual("PENDING_EVENT_MISMATCH", caught.exception.code)
        self.assertEqual("PENDING_UNWITNESSED", self.store.read_pending(PARTITION)["status"])

    def test_invalid_request_and_digest_inputs_are_rejected_without_mutation(self):
        event = self.event()
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(PARTITION, GENESIS, PROOF, "", digest("r"), event)
        self.assertEqual("INVALID_REQUEST_ID", caught.exception.code)
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", "bad", event)
        self.assertEqual("INVALID_REQUEST_DIGEST", caught.exception.code)
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(PARTITION, GENESIS, "bad", "request-1", digest("r"), event)
        self.assertEqual("INVALID_CHECKPOINT_PROOF_DIGEST", caught.exception.code)
        self.assertEqual("VERIFIED_HEAD", self.store.read_head(PARTITION)["status"])

    def test_failed_commit_rolls_back_all_mutations(self):
        event = self.event(predecessor="f" * 64)
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-fail", digest("fail"), event)
        self.assertEqual("INVALID_PREDECESSOR", caught.exception.code)
        self.assertEqual(GENESIS, self.store.read_head(PARTITION)["head"])
        self.assertEqual("NO_PENDING_EVENT", self.store.read_pending(PARTITION)["status"])

    def test_genesis_is_visible_only_after_explicit_verified_install(self):
        self.assertEqual("VERIFIED_HEAD", self.store.read_head(PARTITION)["status"])
        missing = SQLiteTBFWStore(":memory:")
        try:
            self.assertEqual("UNKNOWN", missing.read_head(PARTITION)["status"])
        finally:
            missing.close()

    def test_pending_event_is_never_returned_as_verified_head(self):
        receipt = self.store.commit_pending(
            PARTITION, GENESIS, PROOF, "request-1", digest("request-1"), self.event()
        )
        self.assertEqual("COMMITTED_UNWITNESSED", receipt["status"])
        self.assertEqual("UNKNOWN", self.store.read_head(PARTITION)["status"])
        snapshot = self.store.load(PARTITION)
        self.assertEqual("UNKNOWN", snapshot["headStatus"])
        self.assertEqual("COMMITTED_UNWITNESSED", snapshot["headState"])
        self.assertIsNone(snapshot["head"])
        self.assertEqual(digest("event-1"), snapshot["unwitnessedHead"]["eventDigest"])
        self.assertIsNone(snapshot["checkpointProofDigest"])
        self.assertEqual(PROOF, snapshot["predecessorCheckpointProofDigest"])

    def test_verified_checkpoint_promotes_exact_pending_event(self):
        event = self.event()
        self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", digest("r1"), event)
        result = self.store.attach_verified_checkpoint(
            PARTITION, event["eventDigest"], digest("monitor-proof")
        )
        self.assertEqual("WITNESSED", result["status"])
        self.assertEqual({**PARTITION, **event}, self.store.read_head(PARTITION)["head"])
        snapshot = self.store.load(PARTITION)
        self.assertEqual("VERIFIED_HEAD", snapshot["headStatus"])
        self.assertEqual("WITNESSED", snapshot["headState"])
        self.assertEqual({**PARTITION, **event}, snapshot["head"])
        self.assertIsNone(snapshot["unwitnessedHead"])


    def test_pending_event_survives_close_and_reopen_for_safe_recovery(self):
        event = self.event()
        self.store.commit_pending(
            PARTITION, GENESIS, PROOF, "request-recovery", digest("recovery"), event
        )
        self.store.close()
        reopened = SQLiteTBFWStore(self.path)
        try:
            self.assertEqual("UNKNOWN", reopened.read_head(PARTITION)["status"])
            pending = reopened.read_pending(PARTITION)
            self.assertEqual("PENDING_UNWITNESSED", pending["status"])
            self.assertEqual("request-recovery", pending["requestId"])
            self.assertEqual({**PARTITION, **event}, pending["head"])
            result = reopened.attach_verified_checkpoint(
                PARTITION, event["eventDigest"], digest("recovered-monitor-proof")
            )
            self.assertEqual("WITNESSED", result["status"])
            self.assertEqual({**PARTITION, **event}, reopened.read_head(PARTITION)["head"])
        finally:
            reopened.close()

    def test_witnessed_head_survives_close_and_reopen(self):
        event = self.event()
        self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", digest("r1"), event)
        proof = digest("monitor-proof")
        self.store.attach_verified_checkpoint(PARTITION, event["eventDigest"], proof)
        self.store.close()
        reopened = SQLiteTBFWStore(self.path)
        try:
            head = reopened.read_head(PARTITION)
            self.assertEqual("VERIFIED_HEAD", head["status"])
            self.assertEqual({**PARTITION, **event}, head["head"])
            self.assertEqual(proof, head["checkpointProofDigest"])
        finally:
            reopened.close()

    def test_retry_after_witness_returns_original_receipt_without_rewinding_head(self):
        event = self.event()
        request_digest = digest("r1")
        first = self.store.commit_pending(
            PARTITION, GENESIS, PROOF, "request-1", request_digest, event
        )
        self.store.attach_verified_checkpoint(
            PARTITION, event["eventDigest"], digest("monitor-proof")
        )
        retry = self.store.commit_pending(
            PARTITION, GENESIS, PROOF, "request-1", request_digest, event
        )
        self.assertEqual(first, retry)
        self.assertEqual({**PARTITION, **event}, self.store.read_head(PARTITION)["head"])

    def test_boolean_sequence_and_version_are_not_accepted_as_integers(self):
        candidate = self.event()
        candidate["sequence"] = True
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(
                PARTITION, GENESIS, PROOF, "request-1", digest("r1"), candidate
            )
        self.assertEqual("INVALID_NEXT_SEQUENCE", caught.exception.code)
        candidate = self.event()
        candidate["version"] = True
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(
                PARTITION, GENESIS, PROOF, "request-2", digest("r2"), candidate
            )
        self.assertEqual("INVALID_NEXT_VERSION", caught.exception.code)

    def test_request_retry_returns_same_receipt_without_second_mutation(self):
        event = self.event()
        first = self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", digest("r1"), event)
        retry = self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", digest("r1"), event)
        self.assertEqual(first, retry)

    def test_request_id_collision_is_rejected(self):
        self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", digest("r1"), self.event())
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", digest("different"), self.event())
        self.assertEqual("REQUEST_ID_COLLISION", caught.exception.code)

    def test_pending_event_freezes_partition(self):
        self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", digest("r1"), self.event())
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-2", digest("r2"),
                                      self.event(2, self.event()["eventDigest"]))
        self.assertEqual("FLOOR_UNAVAILABLE", caught.exception.code)

    def test_complete_head_tuple_is_compared_for_cas(self):
        changed = dict(GENESIS, payloadDigest="4" * 64)
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(PARTITION, changed, PROOF, "request-1", digest("r1"), self.event())
        self.assertEqual("CAS_CONFLICT", caught.exception.code)


    def test_checkpoint_proof_digest_is_part_of_cas_precondition(self):
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(
                PARTITION, GENESIS, "0" * 64, "request-1", digest("r1"), self.event()
            )
        self.assertEqual("CAS_CONFLICT", caught.exception.code)

    def test_candidate_version_must_strictly_increase(self):
        candidate = self.event()
        candidate["version"] = GENESIS["version"]
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(
                PARTITION, GENESIS, PROOF, "request-1", digest("r1"), candidate
            )
        self.assertEqual("INVALID_NEXT_VERSION", caught.exception.code)

    def test_sequence_and_predecessor_are_enforced(self):
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-1", digest("r1"),
                                      self.event(sequence=3))
        self.assertEqual("INVALID_NEXT_SEQUENCE", caught.exception.code)
        with self.assertRaises(StoreError) as caught:
            self.store.commit_pending(PARTITION, GENESIS, PROOF, "request-2", digest("r2"),
                                      self.event(predecessor="f" * 64))
        self.assertEqual("INVALID_PREDECESSOR", caught.exception.code)

    def test_concurrent_competing_requests_have_exactly_one_winner(self):
        barrier = threading.Barrier(2)
        results = []
        lock = threading.Lock()

        def attempt(index):
            local = SQLiteTBFWStore(self.path)
            barrier.wait()
            try:
                result = local.commit_pending(
                    PARTITION, GENESIS, PROOF, f"request-{index}", digest(f"request-{index}"),
                    self.event(event_digest=digest(f"event-{index}")),
                )
                value = result["status"]
            except StoreError as exc:
                value = exc.code
            except BaseException as exc:
                value = exc
            finally:
                local.close()
            with lock:
                results.append(value)

        threads = [threading.Thread(target=attempt, args=(i,)) for i in (1, 2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)
        self.assertFalse(any(thread.is_alive() for thread in threads), "writer thread timed out")
        unexpected = [value for value in results if isinstance(value, BaseException)]
        if unexpected:
            raise unexpected[0]
        self.assertEqual(1, results.count("COMMITTED_UNWITNESSED"))
        self.assertEqual(1, results.count("FLOOR_UNAVAILABLE") + results.count("CAS_CONFLICT"))



    def test_security_engine_protocol_round_trip_preserves_pending_proof_full_event_and_freeze(self):
        event = {
            "partition": dict(PARTITION),
            "version": 2,
            "payloadDigest": digest("protocol-payload"),
            "sequence": 1,
            "predecessorEventDigest": GENESIS["eventDigest"],
            "requestId": "protocol-request",
            "requestDigest": digest("protocol-request"),
            "tbaKeyId": "tba-test-key",
            "tbaSignatureDigest": digest("tba-signature"),
            "tbfwKeyId": "tbfw-test-key",
            "eventDigest": digest("protocol-event"),
            "tbfwSignature": {
                "keyId": "tbfw-test-key",
                "algorithm": "Ed25519",
                "signature": "A" * 86,
            },
        }
        self.assertTrue(self.store.compare_and_swap(
            PARTITION, GENESIS, PROOF, event, "protocol-request", digest("protocol-request")
        ))
        pending_state = self.store.load(PARTITION)
        self.assertEqual("COMMITTED_UNWITNESSED", pending_state["requests"]["protocol-request"]["status"])
        self.assertEqual(
            {"receiptId": digest("protocol-event"), "event": event, "status": "COMMITTED_UNWITNESSED"},
            pending_state["requests"]["protocol-request"]["receipt"],
        )
        self.assertIsNone(pending_state["head"])
        self.assertEqual("UNKNOWN", pending_state["headStatus"])
        self.assertEqual("COMMITTED_UNWITNESSED", pending_state["headState"])
        self.assertEqual(event["eventDigest"], pending_state["unwitnessedHead"]["eventDigest"])
        self.assertIsNone(pending_state["checkpointProofDigest"])
        self.assertEqual(PROOF, pending_state["predecessorCheckpointProofDigest"])
        self.assertEqual(event, pending_state["pending"]["event"])
        self.assertEqual(GENESIS, pending_state["pending"]["expectedHead"])
        self.assertEqual(PROOF, pending_state["pending"]["expectedCheckpointProofDigest"])
        self.assertEqual("COMMITTED_UNWITNESSED", pending_state["pending"]["status"])

        self.store.freeze(PARTITION, "monitor quorum unavailable")
        self.store.close()
        reopened = SQLiteTBFWStore(self.path)
        try:
            frozen_state = reopened.load(PARTITION)
            self.assertTrue(frozen_state["frozen"])
            self.assertEqual("monitor quorum unavailable", frozen_state["freezeReason"])
            self.assertIsNone(frozen_state["head"])
            self.assertEqual("UNKNOWN", frozen_state["headStatus"])
            self.assertIsNone(frozen_state["checkpointProofDigest"])
            self.assertEqual(PROOF, frozen_state["predecessorCheckpointProofDigest"])
            self.assertEqual(event, frozen_state["pending"]["event"])

            proof = {
                "eventDigest": event["eventDigest"],
                "sequence": event["sequence"],
                "partition": dict(PARTITION),
                "proofDigest": digest("protocol-monitor-proof"),
            }
            self.assertTrue(reopened.mark_witnessed(
                PARTITION, "protocol-request", event["eventDigest"], proof
            ))
            witnessed_state = reopened.load(PARTITION)
            self.assertIsNone(witnessed_state["pending"])
            self.assertEqual("VERIFIED_HEAD", witnessed_state["headStatus"])
            self.assertEqual("WITNESSED", witnessed_state["headState"])
            self.assertEqual(event["eventDigest"], witnessed_state["head"]["eventDigest"])
            self.assertIsNone(witnessed_state["unwitnessedHead"])
            self.assertFalse(witnessed_state["frozen"])
            self.assertIsNone(witnessed_state["freezeReason"])
            self.assertEqual(proof["proofDigest"], witnessed_state["checkpointProofDigest"])
            self.assertEqual("WITNESSED", witnessed_state["requests"]["protocol-request"]["status"])
            self.assertEqual(
            {
                "receiptId": digest("protocol-event"),
                "event": event,
                "status": "WITNESSED",
                "monitorProof": proof,
            },
            witnessed_state["requests"]["protocol-request"]["receipt"],
        )
        finally:
            reopened.close()


    def _protocol_event(self, request_id, request_digest, version, sequence, predecessor, label):
        return {
            "partition": dict(PARTITION),
            "version": version,
            "payloadDigest": digest(label + "-payload"),
            "sequence": sequence,
            "predecessorEventDigest": predecessor,
            "requestId": request_id,
            "requestDigest": request_digest,
            "tbaKeyId": "tba-test-key",
            "tbaSignatureDigest": digest(label + "-tba-signature"),
            "tbfwKeyId": "tbfw-test-key",
            "eventDigest": digest(label + "-event"),
            "tbfwSignature": {
                "keyId": "tbfw-test-key",
                "algorithm": "Ed25519",
                "signature": "A" * 86,
            },
        }

    def test_protocol_cas_stale_witnessed_head_returns_false_without_error(self):
        first_digest = digest("first-request")
        first_event = self._protocol_event(
            "first-request", first_digest, 2, 1, GENESIS["eventDigest"], "first"
        )
        self.assertTrue(self.store.compare_and_swap(
            PARTITION, GENESIS, PROOF, first_event, "first-request", first_digest
        ))
        proof = {
            "partition": dict(PARTITION),
            "sequence": 1,
            "eventDigest": first_event["eventDigest"],
            "proofDigest": digest("first-proof"),
        }
        self.assertTrue(self.store.mark_witnessed(
            PARTITION, "first-request", first_event["eventDigest"], proof
        ))

        second_digest = digest("second-request")
        second_event = self._protocol_event(
            "second-request", second_digest, 3, 2, first_event["eventDigest"], "second"
        )
        result = self.store.compare_and_swap(
            PARTITION, GENESIS, PROOF, second_event, "second-request", second_digest
        )
        self.assertIs(result, False)
        state = self.store.load(PARTITION)
        self.assertEqual("VERIFIED_HEAD", state["headStatus"])
        self.assertEqual(first_event["eventDigest"], state["head"]["eventDigest"])
        self.assertEqual({"first-request"}, set(state["requests"]))
        self.assertIsNone(state["pending"])

    def test_protocol_cas_stale_head_after_unwitnessed_successor_returns_false(self):
        first_digest = digest("first-request")
        first_event = self._protocol_event(
            "first-request", first_digest, 2, 1, GENESIS["eventDigest"], "first"
        )
        self.assertTrue(self.store.compare_and_swap(
            PARTITION, GENESIS, PROOF, first_event, "first-request", first_digest
        ))

        second_digest = digest("second-request")
        second_event = self._protocol_event(
            "second-request", second_digest, 3, 2, first_event["eventDigest"], "second"
        )
        result = self.store.compare_and_swap(
            PARTITION, GENESIS, PROOF, second_event, "second-request", second_digest
        )
        self.assertIs(result, False)
        state = self.store.load(PARTITION)
        self.assertIsNone(state["head"])
        self.assertEqual("UNKNOWN", state["headStatus"])
        self.assertEqual(first_event["eventDigest"], state["unwitnessedHead"]["eventDigest"])
        self.assertEqual({"first-request"}, set(state["requests"]))
        self.assertEqual("COMMITTED_UNWITNESSED", state["pending"]["status"])



    def test_load_returns_one_consistent_snapshot_during_concurrent_witness_finalization(self):
        request_id = "snapshot-request"
        request_digest = digest(request_id)
        event = {
            "partition": dict(PARTITION),
            "version": 2,
            "payloadDigest": digest("snapshot-payload"),
            "sequence": 1,
            "predecessorEventDigest": GENESIS["eventDigest"],
            "requestId": request_id,
            "requestDigest": request_digest,
            "tbaKeyId": "tba-test-key",
            "tbaSignatureDigest": digest("snapshot-tba-signature"),
            "tbfwKeyId": "tbfw-test-key",
            "eventDigest": digest("snapshot-event"),
            "tbfwSignature": {
                "keyId": "tbfw-test-key",
                "algorithm": "Ed25519",
                "signature": "A" * 86,
            },
        }
        self.assertTrue(self.store.compare_and_swap(
            PARTITION, GENESIS, PROOF, event, request_id, request_digest
        ))
        second = SQLiteTBFWStore(self.path)
        proof = {
            "partition": dict(PARTITION),
            "sequence": 1,
            "eventDigest": event["eventDigest"],
            "proofDigest": digest("snapshot-monitor-proof"),
        }
        callback_state = {"fired": False}

        def finalize_between_snapshot_queries(statement):
            if statement.lstrip().upper().startswith("SELECT REQUEST_ID") and not callback_state["fired"]:
                callback_state["fired"] = True
                second.mark_witnessed(PARTITION, request_id, event["eventDigest"], proof)

        self.store._connection.set_trace_callback(finalize_between_snapshot_queries)
        try:
            snapshot = self.store.load(PARTITION)
        finally:
            self.store._connection.set_trace_callback(None)
            second.close()

        self.assertTrue(callback_state["fired"])
        self.assertEqual("COMMITTED_UNWITNESSED", snapshot["requests"][request_id]["status"])
        self.assertIsNotNone(snapshot["pending"])
        self.assertEqual("UNKNOWN", snapshot["headStatus"])
        self.assertIsNone(snapshot["head"])
        self.assertIsNotNone(snapshot["unwitnessedHead"])
        self.assertIsNone(snapshot["checkpointProofDigest"])
        self.assertEqual(PROOF, snapshot["predecessorCheckpointProofDigest"])


if __name__ == "__main__":
    unittest.main()
