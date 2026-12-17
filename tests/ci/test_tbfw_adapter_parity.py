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
    checkpointProofDigest: current.checkpointProofDigest, retry,
    collisionCode, invalidPartitionCode
  }));
} finally {
  store.close();
  rmSync(dir, { recursive: true, force: true });
}
"""

class TBFWAdapterParityTests(unittest.TestCase):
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
