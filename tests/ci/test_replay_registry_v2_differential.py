from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import unittest
from pathlib import Path


REPOSITORY_ROOT = Path(__file__).resolve().parents[2]


def _candidate_root(environment_name: str, default: Path) -> Path:
    configured = os.environ.get(environment_name)
    path = Path(configured) if configured else default
    if not path.is_absolute():
        path = REPOSITORY_ROOT / path
    return path.resolve()


NODE_ROOT = _candidate_root(
    "REPLAY_REGISTRY_V2_NODE_ROOT",
    Path(".cross-repo/replay-registry-v2-node-pr904"),
)
PYTHON_ROOT = _candidate_root(
    "REPLAY_REGISTRY_V2_PYTHON_ROOT",
    Path(".cross-repo/replay-registry-v2-python-pr48"),
)
CORPUS_PATH = REPOSITORY_ROOT / "tests" / "fixtures" / "replay-registry-v2-adversarial-cases.json"
NODE_PROBE_PATH = REPOSITORY_ROOT / "scripts" / "ci" / "replay_registry_v2_node_probe.mjs"


def _load_python_candidate():
    module_path = PYTHON_ROOT / "tools" / "replay_registry_v2.py"
    spec = importlib.util.spec_from_file_location("replay_registry_v2_candidate", module_path)
    if spec is None or spec.loader is None:
        raise AssertionError(f"Cannot load pinned Python candidate at {module_path}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _materialize_raw(case: dict) -> str:
    if isinstance(case.get("raw"), str):
        return case["raw"]
    generator = case["generator"]
    if generator["kind"] == "nested-arrays":
        depth = generator["depth"]
        return "[" * depth + "0" + "]" * depth
    if generator["kind"] == "quoted-repeat":
        return '"' + "x" * generator["count"] + '"'
    raise AssertionError(f"Unsupported raw input generator: {generator['kind']}")


def _keyset_outcome(result):
    if result is None:
        return {"accepted": False}
    return {
        "accepted": True,
        "idempotent": bool(result["idempotent"]),
        "state": result["state"],
    }


def _anchor_outcome(result):
    if result is None:
        return {"accepted": False}
    return {
        "accepted": True,
        "idempotent": bool(result["idempotent"]),
        "state": result["state"],
        "keyset_state": result["keyset_state"],
    }


class ReplayRegistryV2CrossRuntimeDifferentialTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.python_candidate = _load_python_candidate()
        cls.corpus = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
        completed = subprocess.run(
            [
                "node",
                str(NODE_PROBE_PATH),
                str(NODE_ROOT),
                str(CORPUS_PATH),
            ],
            cwd=REPOSITORY_ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
        )
        if completed.returncode != 0:
            raise AssertionError(
                "Node candidate probe failed before differential comparison: "
                + completed.stderr
                + completed.stdout
            )
        cls.node = json.loads(completed.stdout)

    def test_strict_json_parser_matches_language_neutral_adversarial_corpus(self):
        node_results = {item["id"]: item for item in self.node["parse_results"]}
        for case in self.corpus["parse_cases"]:
            with self.subTest(case=case["id"]):
                try:
                    parsed = self.python_candidate.parse_replay_v2_json(_materialize_raw(case))
                    actual = {
                        "id": case["id"],
                        "accepted": True,
                        "canonical_utf8": self.python_candidate.canonicalize_replay_v2(parsed).decode("utf-8"),
                    }
                except (TypeError, ValueError, UnicodeError):
                    actual = {"id": case["id"], "accepted": False}
                self.assertEqual(actual["accepted"], case["accepted"])
                self.assertEqual(actual["accepted"], node_results[case["id"]]["accepted"])
                if actual["accepted"]:
                    self.assertEqual(actual["canonical_utf8"], node_results[case["id"]]["canonical_utf8"])

    def test_canonicalization_matches_nfc_utf16_and_numeric_boundary_corpus(self):
        node_results = {item["id"]: item for item in self.node["canonicalization_results"]}
        for case in self.corpus["canonicalization_cases"]:
            with self.subTest(case=case["id"]):
                try:
                    canonical = self.python_candidate.canonicalize_replay_v2(case["value"]).decode("utf-8")
                    actual = {"id": case["id"], "accepted": True, "canonical_utf8": canonical}
                except (TypeError, ValueError, UnicodeError):
                    actual = {"id": case["id"], "accepted": False}
                self.assertEqual(actual["accepted"], case["accepted"])
                self.assertEqual(actual["accepted"], node_results[case["id"]]["accepted"])
                if actual["accepted"]:
                    self.assertEqual(actual["canonical_utf8"], case["expected_utf8"])
                    self.assertEqual(actual["canonical_utf8"], node_results[case["id"]]["canonical_utf8"])

    def test_shared_golden_vector_canonical_hashes_match_both_candidates(self):
        node_fixture = (
            NODE_ROOT / "cloud-agent" / "test" / "fixtures" / "replay-registry-v2-golden-001.json"
        ).read_bytes()
        python_fixture = (
            PYTHON_ROOT / "tests" / "fixtures" / "replay-registry-v2-golden-001.json"
        ).read_bytes()
        self.assertEqual(node_fixture, python_fixture)
        vector = json.loads(python_fixture)
        self.assertEqual(self.node["fixture_id"], vector["vector_id"])
        python_hashes = {
            "request": self.python_candidate.hash_replay_request_v2(vector["request_core"]),
            "authorization": self.python_candidate.hash_replay_authorization_v2(vector["authorization_core"]),
            "event": self.python_candidate.hash_replay_event_v2(vector["event_core"]),
        }
        self.assertEqual(python_hashes, self.node["hashes"])
        self.assertEqual(python_hashes["request"], vector["request_hash"])
        self.assertEqual(python_hashes["authorization"], vector["authorization_hash"])
        self.assertEqual(python_hashes["event"], vector["event_hash"])

    def test_keyset_and_anchor_signature_high_water_state_machines_match(self):
        checkpoint_data = self.node["checkpoints"]
        root = checkpoint_data["root"]
        allowed = {
            (item["public_key"], item["signature"], bytes.fromhex(item["message_hex"]))
            for item in checkpoint_data["allowed_signatures"]
        }

        # The Python API deliberately accepts a provider callback. This callback
        # pins the exact public-key/signature/message tuples emitted by the Node
        # fixture generator; cryptographic primitives are tested separately by
        # each candidate's own test suite.
        def signature_verifier(public_key, signature, message):
            return (public_key, signature, message) in allowed

        for case in checkpoint_data["keyset_cases"]:
            with self.subTest(case=case["id"]):
                result = self.python_candidate.verify_keyset_checkpoint_v2(
                    case["raw"], root, signature_verifier, case["previous_state"]
                )
                self.assertEqual(_keyset_outcome(result), case["expected"])

        for case in checkpoint_data["anchor_cases"]:
            with self.subTest(case=case["id"]):
                result = self.python_candidate.verify_anchor_checkpoint_v2(
                    case["raw"],
                    case["raw_keyset"],
                    root,
                    signature_verifier,
                    case["previous_keyset_state"],
                    case["previous_anchor_state"],
                )
                self.assertEqual(_anchor_outcome(result), case["expected"])


if __name__ == "__main__":
    unittest.main()
