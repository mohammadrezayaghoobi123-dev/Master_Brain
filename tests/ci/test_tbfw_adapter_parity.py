import hashlib
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from tbfw.sqlite_store import SQLiteTBFWStore, StoreError

ROOT = Path(__file__).resolve().parents[2]
PARTITION = {
    "authorityId": "test-authority", "protocol": "MBREG1",
    "registryId": "test-registry", "trustDomain": "test-domain",
    "policyId": "test-policy",
}
GENESIS = {
    **PARTITION, "version": 1, "sequence": 0, "payloadDigest": "1" * 64,
    "predecessorEventDigest": "0" * 64, "eventDigest": "2" * 64,
}
PROOF = "3" * 64

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def node_26_available():
    if not shutil.which("node"):
        return False
    try:
        version = subprocess.run(
            ["node", "--version"], check=True, text=True,
            capture_output=True, timeout=5
        ).stdout.strip().lstrip("v")
        return int(version.split(".")[0]) >= 26
    except (OSError, ValueError, subprocess.SubprocessError):
        return False

NODE_SCRIPT = r"""
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { SQLiteTBFWStore } from "./tbfw/sqlite_store.mjs";
const dir = mkdtempSync(join(tmpdir(), "tbfw-parity-"));
const store = new SQLiteTBFWStore(join(dir, "store.sqlite"));
const digest = value => createHash("sha256").update(value).digest("hex");
const partition = {
  authorityId: "test-authority", protocol: "MBREG1",
  registryId: "test-registry", trustDomain: "test-domain", policyId: "test-policy"
};
const genesis = {
  ...partition, version: 1, sequence: 0, payloadDigest: "1".repeat(64),
  predecessorEventDigest: "0".repeat(64), eventDigest: "2".repeat(64)
};
const proof = "3".repeat(64);
const event = {
  sequence: 1, version: 2, predecessorEventDigest: genesis.eventDigest,
  payloadDigest: digest("payload-1"), eventDigest: digest("event-1")
};
try {
  store.installVerifiedGenesis(partition, genesis, proof);
  const requestDigest = digest("parity-request");
  const first = store.commitPending(
    partition, genesis, proof, "parity-request", requestDigest, event
  );
  const pending = store.readPending(partition);
  const preWitness = store.readHead(partition);
  const witnessProof = digest("parity-monitor-proof");
  const witnessed = store.attachVerifiedCheckpoint(
    partition, event.eventDigest, witnessProof
  );
  const current = store.readHead(partition);
  const currentSnapshot = store.load(partition);
  const retry = store.commitPending(
    partition, genesis, proof, "parity-request", requestDigest, event
  );
  let collisionCode = null;
  try {
    store.commitPending(
      partition, genesis, proof, "parity-request", digest("changed"), event
    );
  } catch (error) { collisionCode = error.code; }
  let invalidPartitionCode = null;
  try { store.readHead({ ...partition, rootKeyId: "must-not-scope" }); }
  catch (error) { invalidPartitionCode = error.code; }
  process.stdout.write(JSON.stringify({
    first, pendingStatus: pending.status, pendingRequestId: pending.requestId,
    preWitnessStatus: preWitness.status, witnessedStatus: witnessed.status,
    currentStatus: current.status, currentHead: current.head,
    checkpointProofDigest: current.checkpointProofDigest,
    loadHeadStatus: currentSnapshot.headStatus,
    loadHeadState: currentSnapshot.headState,
    loadHead: currentSnapshot.head,
    loadUnwitnessedHead: currentSnapshot.unwitnessedHead,
    loadCheckpointProofDigest: currentSnapshot.checkpointProofDigest,
    retry, collisionCode, invalidPartitionCode
  }));
} finally {
  store.close();
  rmSync(dir, { recursive: true, force: true });
}
"""

class TBFWAdapterParityTests(unittest.TestCase):
    @unittest.skipUnless(node_26_available(), "Node.js 26 is required for SQLite parity")
    def test_python_and_javascript_return_identical_error_codes_for_multi_invalid_inputs(self):
        event = {
            "sequence": 1, "version": 2,
            "payloadDigest": digest("validation-payload"),
            "predecessorEventDigest": GENESIS["eventDigest"],
            "eventDigest": digest("validation-event"),
        }
        bad_partition = {**PARTITION, "unexpected": "field"}
        bad_protocol = {**PARTITION, "protocol": "MBREG2"}
        bad_identifier = {**PARTITION, "registryId": "registry/alpha"}
        trailing_newline_identifier = {**PARTITION, "registryId": "registry-alpha\n"}

        def python_error(operation):
            with tempfile.TemporaryDirectory() as directory:
                store = SQLiteTBFWStore(Path(directory) / "validation.sqlite")
                try:
                    if operation == "genesis_digest_before_partition":
                        store.install_verified_genesis(bad_partition, GENESIS, "bad")
                    elif operation == "request_digest_before_partition":
                        store.commit_pending(
                            bad_partition, GENESIS, PROOF, "valid-request", "bad", event
                        )
                    elif operation == "non_object_partition":
                        store.commit_pending(
                            None, GENESIS, PROOF, "valid-request", digest("request"), event
                        )
                    elif operation == "request_id_before_digest":
                        store.commit_pending(
                            PARTITION, GENESIS, PROOF, "", "bad", event
                        )
                    elif operation == "invalid_protocol":
                        store.read_head(bad_protocol)
                    elif operation == "invalid_identifier":
                        store.read_head(bad_identifier)
                    elif operation == "trailing_newline_identifier":
                        store.read_head(trailing_newline_identifier)
                    elif operation == "trailing_newline_digest":
                        store.commit_pending(
                            PARTITION, GENESIS, PROOF, "valid-request", digest("request") + "\n", event
                        )
                    return None
                except StoreError as error:
                    return error.code
                finally:
                    store.close()

        expected = {
            "genesis_digest_before_partition": "INVALID_CHECKPOINT_PROOF_DIGEST",
            "request_digest_before_partition": "INVALID_REQUEST_DIGEST",
            "non_object_partition": "INVALID_OBJECT_INPUT",
            "request_id_before_digest": "INVALID_REQUEST_ID",
            "invalid_protocol": "INVALID_PARTITION",
            "invalid_identifier": "INVALID_PARTITION",
            "trailing_newline_identifier": "INVALID_PARTITION",
            "trailing_newline_digest": "INVALID_REQUEST_DIGEST",
        }
        python_results = {name: python_error(name) for name in expected}

        node_script = r"""
import { SQLiteTBFWStore } from "./tbfw/sqlite_store.mjs";
import { createHash } from "node:crypto";
const hash = value => createHash("sha256").update(value).digest("hex");
const partition = {
  authorityId: "test-authority", protocol: "MBREG1",
  registryId: "test-registry", trustDomain: "test-domain", policyId: "test-policy"
};
const badPartition = { ...partition, unexpected: "field" };
const badProtocol = { ...partition, protocol: "MBREG2" };
const badIdentifier = { ...partition, registryId: "registry/alpha" };
const trailingNewlineIdentifier = { ...partition, registryId: "registry-alpha\n" };
const genesis = {
  ...partition, version: 1, sequence: 0, payloadDigest: "1".repeat(64),
  predecessorEventDigest: "0".repeat(64), eventDigest: "2".repeat(64)
};
const proof = "3".repeat(64);
const event = {
  sequence: 1, version: 2, payloadDigest: hash("validation-payload"),
  predecessorEventDigest: genesis.eventDigest, eventDigest: hash("validation-event")
};
const store = new SQLiteTBFWStore(":memory:");
const capture = fn => { try { fn(); return null; } catch (error) { return error.code; } };
try {
  process.stdout.write(JSON.stringify({
    genesis_digest_before_partition: capture(() => store.installVerifiedGenesis(badPartition, genesis, "bad")),
    request_digest_before_partition: capture(() => store.commitPending(badPartition, genesis, proof, "valid-request", "bad", event)),
    non_object_partition: capture(() => store.commitPending(null, genesis, proof, "valid-request", hash("request"), event)),
    request_id_before_digest: capture(() => store.commitPending(partition, genesis, proof, "", "bad", event)),
    invalid_protocol: capture(() => store.readHead(badProtocol)),
    invalid_identifier: capture(() => store.readHead(badIdentifier)),
    trailing_newline_identifier: capture(() => store.readHead(trailingNewlineIdentifier)),
    trailing_newline_digest: capture(() => store.commitPending(partition, genesis, proof, "valid-request", hash("request") + "\n", event))
  }));
} finally { store.close(); }
"""
        result = subprocess.run(
            ["node", "--input-type=module", "-e", node_script],
            cwd=ROOT, check=True, text=True, capture_output=True, timeout=30
        )
        javascript_results = json.loads(result.stdout)
        self.assertEqual(expected, python_results)
        self.assertEqual(python_results, javascript_results)

    @unittest.skipUnless(node_26_available(), "Node.js 26 is required for SQLite parity")
    def test_python_and_javascript_enforce_identical_safe_integer_bounds(self):
        max_safe = 2**53 - 1
        beyond_safe = 2**53

        def python_head_error(field, value):
            with tempfile.TemporaryDirectory() as directory:
                store = SQLiteTBFWStore(Path(directory) / "range.sqlite")
                candidate = dict(GENESIS, **{field: value})
                try:
                    store.install_verified_genesis(PARTITION, candidate, PROOF)
                    return None
                except StoreError as error:
                    return error.code
                finally:
                    store.close()

        def python_event_error(field, value):
            with tempfile.TemporaryDirectory() as directory:
                store = SQLiteTBFWStore(Path(directory) / "range.sqlite")
                try:
                    store.install_verified_genesis(PARTITION, GENESIS, PROOF)
                    event = {
                        "sequence": 1, "version": 2,
                        "payloadDigest": digest("range-payload"),
                        "predecessorEventDigest": GENESIS["eventDigest"],
                        "eventDigest": digest("range-event"),
                    }
                    event[field] = value
                    try:
                        store.commit_pending(
                            PARTITION, GENESIS, PROOF, "range-request",
                            digest("range-request"), event
                        )
                        return None
                    except StoreError as error:
                        return error.code
                finally:
                    store.close()

        python_results = {
            "headSequenceAboveSafe": python_head_error("sequence", beyond_safe),
            "headVersionAboveSafe": python_head_error("version", beyond_safe),
            "eventSequenceAboveSafe": python_event_error("sequence", beyond_safe),
            "eventVersionAboveSafe": python_event_error("version", beyond_safe),
            "headAtSafeBoundary": python_head_error("sequence", max_safe),
        }

        node_script = r"""
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { SQLiteTBFWStore } from "./tbfw/sqlite_store.mjs";
const dir = mkdtempSync(join(tmpdir(), "tbfw-range-"));
const hash = value => createHash("sha256").update(value).digest("hex");
const partition = {
  authorityId: "test-authority", protocol: "MBREG1",
  registryId: "test-registry", trustDomain: "test-domain", policyId: "test-policy"
};
const genesis = {
  ...partition, version: 1, sequence: 0, payloadDigest: "1".repeat(64),
  predecessorEventDigest: "0".repeat(64), eventDigest: "2".repeat(64)
};
const proof = "3".repeat(64);
const maxSafe = Number.MAX_SAFE_INTEGER;
const beyondSafe = maxSafe + 1;
const headError = (field, value) => {
  const store = new SQLiteTBFWStore(join(dir, field + "-head-" + value + ".sqlite"));
  try {
    store.installVerifiedGenesis(partition, { ...genesis, [field]: value }, proof);
    return null;
  } catch (error) { return error.code; }
  finally { store.close(); }
};
const eventError = (field, value) => {
  const store = new SQLiteTBFWStore(join(dir, field + "-event-" + value + ".sqlite"));
  try {
    store.installVerifiedGenesis(partition, genesis, proof);
    const event = {
      sequence: 1, version: 2, payloadDigest: hash("range-payload"),
      predecessorEventDigest: genesis.eventDigest, eventDigest: hash("range-event")
    };
    event[field] = value;
    try {
      store.commitPending(partition, genesis, proof, "range-request", hash("range-request"), event);
      return null;
    } catch (error) { return error.code; }
  } finally { store.close(); }
};
try {
  process.stdout.write(JSON.stringify({
    headSequenceAboveSafe: headError("sequence", beyondSafe),
    headVersionAboveSafe: headError("version", beyondSafe),
    eventSequenceAboveSafe: eventError("sequence", beyondSafe),
    eventVersionAboveSafe: eventError("version", beyondSafe),
    headAtSafeBoundary: headError("sequence", maxSafe)
  }));
} finally { rmSync(dir, { recursive: true, force: true }); }
"""
        result = subprocess.run(
            ["node", "--input-type=module", "-e", node_script],
            cwd=ROOT, check=True, text=True, capture_output=True, timeout=30
        )
        javascript_results = json.loads(result.stdout)
        self.assertEqual(python_results, javascript_results)
        self.assertEqual("INVALID_HEAD_SEQUENCE", python_results["headSequenceAboveSafe"])
        self.assertEqual("INVALID_HEAD_VERSION", python_results["headVersionAboveSafe"])
        self.assertEqual("INVALID_NEXT_SEQUENCE", python_results["eventSequenceAboveSafe"])
        self.assertEqual("INVALID_NEXT_VERSION", python_results["eventVersionAboveSafe"])
        self.assertIsNone(python_results["headAtSafeBoundary"])

    @unittest.skipUnless(node_26_available(), "Node.js 26 is required for SQLite parity")
    def test_python_and_javascript_protocol_cas_conflicts_are_false_for_pending_and_witnessed_heads(self):
        def protocol_event(request_id, request_digest, version, sequence, predecessor, label):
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

        def python_scenario(witnessed):
            with tempfile.TemporaryDirectory() as directory:
                store = SQLiteTBFWStore(Path(directory) / "protocol.sqlite")
                try:
                    store.install_verified_genesis(PARTITION, GENESIS, PROOF)
                    first_digest = digest("first-request")
                    first_event = protocol_event(
                        "first-request", first_digest, 2, 1, GENESIS["eventDigest"], "first"
                    )
                    self.assertTrue(store.compare_and_swap(
                        PARTITION, GENESIS, PROOF, first_event, "first-request", first_digest
                    ))
                    if witnessed:
                        proof = {
                            "partition": dict(PARTITION),
                            "sequence": 1,
                            "eventDigest": first_event["eventDigest"],
                            "proofDigest": digest("first-proof"),
                        }
                        self.assertTrue(store.mark_witnessed(
                            PARTITION, "first-request", first_event["eventDigest"], proof
                        ))
                    second_digest = digest("second-request")
                    second_event = protocol_event(
                        "second-request", second_digest, 3, 2, first_event["eventDigest"], "second"
                    )
                    try:
                        return store.compare_and_swap(
                            PARTITION, GENESIS, PROOF, second_event,
                            "second-request", second_digest,
                        )
                    except StoreError as error:
                        return error.code
                finally:
                    store.close()

        python_results = {
            "staleAfterPending": python_scenario(False),
            "staleAfterWitness": python_scenario(True),
        }
        node_script = r"""
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { SQLiteTBFWStore } from "./tbfw/sqlite_store.mjs";
const dir = mkdtempSync(join(tmpdir(), "tbfw-protocol-cas-parity-"));
const hash = value => createHash("sha256").update(value).digest("hex");
const partition = {
  authorityId: "test-authority", protocol: "MBREG1",
  registryId: "test-registry", trustDomain: "test-domain", policyId: "test-policy"
};
const genesis = {
  ...partition, version: 1, sequence: 0, payloadDigest: "1".repeat(64),
  predecessorEventDigest: "0".repeat(64), eventDigest: "2".repeat(64)
};
const proofDigest = "3".repeat(64);
const protocolEvent = (requestId, requestDigest, version, sequence, predecessor, label) => ({
  partition: { ...partition }, version, payloadDigest: hash(label + "-payload"),
  sequence, predecessorEventDigest: predecessor, requestId, requestDigest,
  tbaKeyId: "tba-test-key", tbaSignatureDigest: hash(label + "-tba-signature"),
  tbfwKeyId: "tbfw-test-key", eventDigest: hash(label + "-event"),
  tbfwSignature: { keyId: "tbfw-test-key", algorithm: "Ed25519", signature: "A".repeat(86) }
});
function scenario(witnessed) {
  const store = new SQLiteTBFWStore(join(dir, witnessed ? "witnessed.sqlite" : "pending.sqlite"));
  try {
    store.installVerifiedGenesis(partition, genesis, proofDigest);
    const firstDigest = hash("first-request");
    const firstEvent = protocolEvent("first-request", firstDigest, 2, 1, genesis.eventDigest, "first");
    if (store.compareAndSwap(partition, genesis, proofDigest, firstEvent, "first-request", firstDigest) !== true) {
      throw new Error("first protocol CAS did not commit");
    }
    if (witnessed) {
      const proof = {
        partition: { ...partition }, sequence: 1,
        eventDigest: firstEvent.eventDigest, proofDigest: hash("first-proof")
      };
      if (store.markWitnessed(partition, "first-request", firstEvent.eventDigest, proof) !== true) {
        throw new Error("witness finalization failed");
      }
    }
    const secondDigest = hash("second-request");
    const secondEvent = protocolEvent(
      "second-request", secondDigest, 3, 2, firstEvent.eventDigest, "second"
    );
    try {
      return store.compareAndSwap(
        partition, genesis, proofDigest, secondEvent, "second-request", secondDigest
      );
    } catch (error) {
      return error.code;
    }
  } finally { store.close(); }
}
try {
  process.stdout.write(JSON.stringify({
    staleAfterPending: scenario(false),
    staleAfterWitness: scenario(true)
  }));
} finally { rmSync(dir, { recursive: true, force: true }); }
"""
        result = subprocess.run(
            ["node", "--input-type=module", "-e", node_script],
            cwd=ROOT, check=True, text=True, capture_output=True, timeout=30
        )
        javascript_results = json.loads(result.stdout)
        expected = {"staleAfterPending": False, "staleAfterWitness": False}
        self.assertEqual(expected, python_results)
        self.assertEqual(expected, javascript_results)
        self.assertEqual(python_results, javascript_results)

    @unittest.skipUnless(node_26_available(), "Node.js 26 is required for SQLite parity")
    def test_python_and_javascript_adapters_return_identical_receipts_and_state(self):
        with tempfile.TemporaryDirectory() as directory:
            store = SQLiteTBFWStore(Path(directory) / "python.sqlite")
            try:
                store.install_verified_genesis(PARTITION, GENESIS, PROOF)
                event = {
                    "sequence": 1, "version": 2,
                    "predecessorEventDigest": GENESIS["eventDigest"],
                    "payloadDigest": digest("payload-1"),
                    "eventDigest": digest("event-1"),
                }
                request_digest = digest("parity-request")
                first = store.commit_pending(
                    PARTITION, GENESIS, PROOF, "parity-request", request_digest, event
                )
                pending = store.read_pending(PARTITION)
                pre_witness = store.read_head(PARTITION)
                witness_proof = digest("parity-monitor-proof")
                witnessed = store.attach_verified_checkpoint(
                    PARTITION, event["eventDigest"], witness_proof
                )
                current = store.read_head(PARTITION)
                current_snapshot = store.load(PARTITION)
                retry = store.commit_pending(
                    PARTITION, GENESIS, PROOF, "parity-request", request_digest, event
                )
                collision_code = None
                try:
                    store.commit_pending(
                        PARTITION, GENESIS, PROOF, "parity-request", digest("changed"), event
                    )
                except StoreError as error:
                    collision_code = error.code
                invalid_partition_code = None
                try:
                    store.read_head(dict(PARTITION, rootKeyId="must-not-scope"))
                except StoreError as error:
                    invalid_partition_code = error.code
                python_result = {
                    "first": first, "pendingStatus": pending["status"],
                    "pendingRequestId": pending["requestId"],
                    "preWitnessStatus": pre_witness["status"],
                    "witnessedStatus": witnessed["status"],
                    "currentStatus": current["status"], "currentHead": current["head"],
                    "checkpointProofDigest": current["checkpointProofDigest"],
                    "loadHeadStatus": current_snapshot["headStatus"],
                    "loadHeadState": current_snapshot["headState"],
                    "loadHead": current_snapshot["head"],
                    "loadUnwitnessedHead": current_snapshot["unwitnessedHead"],
                    "loadCheckpointProofDigest": current_snapshot["checkpointProofDigest"],
                    "retry": retry, "collisionCode": collision_code,
                    "invalidPartitionCode": invalid_partition_code,
                }
            finally:
                store.close()
            result = subprocess.run(
                ["node", "--input-type=module", "-e", NODE_SCRIPT],
                cwd=ROOT, check=True, text=True, capture_output=True, timeout=30
            )
            javascript_result = json.loads(result.stdout)
            self.assertEqual(python_result, javascript_result)

if __name__ == "__main__":
    unittest.main()
