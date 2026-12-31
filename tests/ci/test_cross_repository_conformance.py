import hashlib
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts.ci.check_cross_repository_conformance import (
    ConformanceError,
    verify_manifest,
)


def git_blob_sha(data: bytes) -> str:
    header = b"blob " + str(len(data)).encode("ascii") + b"\0"
    return hashlib.sha1(header + data).hexdigest()


def make_repo(root: Path, name: str, relative_file: str, content: bytes, repository: str) -> tuple[Path, str]:
    repo = root / name
    repo.mkdir(parents=True)
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.email", "ci@example.invalid"], check=True)
    subprocess.run(["git", "-C", str(repo), "config", "user.name", "Conformance Test"], check=True)
    subprocess.run(["git", "-C", str(repo), "remote", "add", "origin", f"https://github.com/{repository}.git"], check=True)
    target = repo / relative_file
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    subprocess.run(["git", "-C", str(repo), "add", relative_file], check=True)
    subprocess.run(["git", "-C", str(repo), "commit", "-qm", "fixture"], check=True)
    commit = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
    return repo, commit


class CrossRepositoryConformanceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.protocol = b'{"protocol":"MBREG1-WITNESS-CHECKPOINT-V1","fixtureId":"MBREG1-TBFW-CONFORMANCE-V1","domainSeparatorHex":"00"}\n'
        self.chat_dir, self.chat_commit = make_repo(
            self.root, "chat", "vectors/protocol.json", self.protocol, "example/Chat-gpt"
        )
        self.security_dir, self.security_commit = make_repo(
            self.root, "security", "fixtures/protocol.json", self.protocol, "example/security-engine"
        )
        self.manifest_path = self.root / "manifest.json"
        self.manifest = {
            "schema_version": 1,
            "sources": [
                {
                    "id": "chat_gpt",
                    "repository": "example/Chat-gpt",
                    "commit": self.chat_commit,
                    "checkout_dir": "chat",
                    "files": [
                        {"path": "vectors/protocol.json", "git_blob_sha": git_blob_sha(self.protocol)}
                    ],
                },
                {
                    "id": "security_engine",
                    "repository": "example/security-engine",
                    "commit": self.security_commit,
                    "checkout_dir": "security",
                    "files": [
                        {"path": "fixtures/protocol.json", "git_blob_sha": git_blob_sha(self.protocol)}
                    ],
                },
            ],
            "equivalence_groups": [
                {
                    "id": "mbreg1-witness-v1",
                    "protocol": "MBREG1-WITNESS-CHECKPOINT-V1",
                    "members": [
                        {"source_id": "chat_gpt", "path": "vectors/protocol.json"},
                        {"source_id": "security_engine", "path": "fixtures/protocol.json"},
                    ],
                }
            ],
        }
        self.write_manifest()

    def tearDown(self) -> None:
        self.temp.cleanup()

    def write_manifest(self) -> None:
        self.manifest_path.write_text(json.dumps(self.manifest), encoding="utf-8")

    def test_accepts_identical_content_at_exact_pinned_commits(self) -> None:
        result = verify_manifest(self.manifest_path, self.root)
        self.assertTrue(any("mbreg1-witness-v1" in line for line in result))

    def test_rejects_checkout_at_a_different_commit(self) -> None:
        self.manifest["sources"][0]["commit"] = "0" * 40
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "commit mismatch"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_file_blob_hash_mismatch(self) -> None:
        self.manifest["sources"][0]["files"][0]["git_blob_sha"] = "0" * 40
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "blob mismatch"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_semantically_different_protocol_vectors(self) -> None:
        changed = b'{"protocol":"MBREG1-WITNESS-CHECKPOINT-V2"}\n'
        target = self.security_dir / "fixtures/protocol.json"
        target.write_bytes(changed)
        subprocess.run(["git", "-C", str(self.security_dir), "add", "fixtures/protocol.json"], check=True)
        subprocess.run(["git", "-C", str(self.security_dir), "commit", "-qm", "diverge"], check=True)
        self.manifest["sources"][1]["commit"] = subprocess.check_output(
            ["git", "-C", str(self.security_dir), "rev-parse", "HEAD"], text=True
        ).strip()
        self.manifest["sources"][1]["files"][0]["git_blob_sha"] = git_blob_sha(changed)
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "content differs"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_path_traversal_in_checkout_directory(self) -> None:
        self.manifest["sources"][0]["checkout_dir"] = "../outside"
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "unsafe checkout_dir"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_checkout_from_a_different_repository_origin(self) -> None:
        subprocess.run(
            ["git", "-C", str(self.chat_dir), "remote", "set-url", "origin", "https://github.com/attacker/fork.git"],
            check=True,
        )
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "repository mismatch"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_missing_required_contract_marker(self) -> None:
        self.manifest["sources"][0]["files"][0]["required_text"] = ["missing-contract-marker"]
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "required text marker missing"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_duplicate_source_ids(self) -> None:
        self.manifest["sources"][1]["id"] = "chat_gpt"
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "duplicate source id"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_wrong_protocol_identifier(self) -> None:
        self.manifest["equivalence_groups"][0]["protocol"] = "MBREG1-WITNESS-CHECKPOINT-V2"
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "protocol mismatch"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_missing_pinned_file(self) -> None:
        target = self.chat_dir / "vectors/protocol.json"
        target.unlink()
        subprocess.run(
            ["git", "-C", str(self.chat_dir), "rm", "-q", "vectors/protocol.json"],
            check=True,
        )
        subprocess.run(["git", "-C", str(self.chat_dir), "commit", "-qm", "remove pinned file"], check=True)
        self.manifest["sources"][0]["commit"] = subprocess.check_output(
            ["git", "-C", str(self.chat_dir), "rev-parse", "HEAD"], text=True
        ).strip()
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "pinned file missing"):
            verify_manifest(self.manifest_path, self.root)


    def test_rejects_boolean_schema_version(self) -> None:
        self.manifest["schema_version"] = True
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "schema_version must be integer 1"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_whitespace_only_protocol_identifier(self) -> None:
        self.manifest["equivalence_groups"][0]["protocol"] = "   "
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "requires a non-empty protocol identifier"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_noncanonical_checkout_path(self) -> None:
        self.manifest["sources"][0]["checkout_dir"] = "chat/./nested"
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "unsafe checkout_dir"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_overlapping_checkout_directories(self) -> None:
        self.manifest["sources"][1]["checkout_dir"] = "chat/nested"
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "overlapping checkout directories"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_file_symlink_that_escapes_checkout(self) -> None:
        outside = self.root / "outside.txt"
        outside.write_text("must not be read", encoding="utf-8")
        link = self.chat_dir / "vectors/escape.txt"
        try:
            link.symlink_to(outside)
        except OSError as exc:
            self.skipTest(f"symlink creation unavailable: {exc}")
        subprocess.run(
            ["git", "-C", str(self.chat_dir), "add", "vectors/escape.txt"],
            check=True,
        )
        subprocess.run(
            ["git", "-C", str(self.chat_dir), "commit", "-qm", "add escaping symlink"],
            check=True,
        )
        self.manifest["sources"][0]["commit"] = subprocess.check_output(
            ["git", "-C", str(self.chat_dir), "rev-parse", "HEAD"], text=True
        ).strip()
        self.manifest["sources"][0]["files"].append(
            {"path": "vectors/escape.txt", "git_blob_sha": git_blob_sha(str(outside).encode())}
        )
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "symlink"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_non_string_equivalence_member_source_id(self) -> None:
        self.manifest["equivalence_groups"][0]["members"][0]["source_id"] = ["chat_gpt"]
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "member source_id must be a non-empty string"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_missing_protocol_identifier(self) -> None:
        del self.manifest["equivalence_groups"][0]["protocol"]
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "requires a non-empty protocol identifier"):
            verify_manifest(self.manifest_path, self.root)


    def test_rejects_duplicate_json_members_in_manifest(self) -> None:
        self.manifest_path.write_text(
            '{"schema_version":1,"schema_version":1,"sources":[],"equivalence_groups":[]}',
            encoding="utf-8",
        )
        with self.assertRaisesRegex(ConformanceError, "duplicate JSON member: schema_version"):
            verify_manifest(self.manifest_path, self.root)


    def test_rejects_symlink_even_when_target_stays_inside_checkout(self) -> None:
        target = self.chat_dir / "vectors/protocol.json"
        link = self.chat_dir / "vectors/protocol-alias.json"
        link.symlink_to(target.name)
        subprocess.run(
            ["git", "-C", str(self.chat_dir), "add", "vectors/protocol-alias.json"],
            check=True,
        )
        subprocess.run(
            ["git", "-C", str(self.chat_dir), "commit", "-qm", "add internal symlink"],
            check=True,
        )
        self.manifest["sources"][0]["commit"] = subprocess.check_output(
            ["git", "-C", str(self.chat_dir), "rev-parse", "HEAD"], text=True
        ).strip()
        self.manifest["sources"][0]["files"].append(
            {
                "path": "vectors/protocol-alias.json",
                "git_blob_sha": git_blob_sha(target.read_bytes()),
            }
        )
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "symlink"):
            verify_manifest(self.manifest_path, self.root)


    def test_rejects_checkout_directory_that_inherits_parent_git_repository(self) -> None:
        nested = self.chat_dir / "nested-checkout"
        (nested / "vectors").mkdir(parents=True)
        (nested / "vectors/protocol.json").write_bytes(self.protocol)
        self.manifest["sources"][0]["checkout_dir"] = "chat/nested-checkout"
        self.manifest["sources"][0]["files"][0]["path"] = "vectors/protocol.json"
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "Git top-level mismatch"):
            verify_manifest(self.manifest_path, self.root)

    def test_rejects_equivalence_group_members_from_same_repository(self) -> None:
        duplicate_path = self.chat_dir / "vectors/protocol-copy.json"
        duplicate_path.write_bytes(self.protocol)
        subprocess.run(
            ["git", "-C", str(self.chat_dir), "add", "vectors/protocol-copy.json"],
            check=True,
        )
        subprocess.run(
            ["git", "-C", str(self.chat_dir), "commit", "-qm", "add same-repository protocol copy"],
            check=True,
        )
        self.manifest["sources"][0]["commit"] = subprocess.check_output(
            ["git", "-C", str(self.chat_dir), "rev-parse", "HEAD"], text=True
        ).strip()
        self.manifest["sources"][0]["files"].append(
            {
                "path": "vectors/protocol-copy.json",
                "git_blob_sha": git_blob_sha(self.protocol),
            }
        )
        self.manifest["equivalence_groups"][0]["members"] = [
            {"source_id": "chat_gpt", "path": "vectors/protocol.json"},
            {"source_id": "chat_gpt", "path": "vectors/protocol-copy.json"},
        ]
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "must span distinct repositories"):
            verify_manifest(self.manifest_path, self.root)


    def test_rejects_distinct_source_ids_that_alias_the_same_repository(self) -> None:
        subprocess.run(
            [
                "git", "-C", str(self.security_dir), "remote", "set-url", "origin",
                "https://github.com/example/Chat-gpt.git",
            ],
            check=True,
        )
        self.manifest["sources"][1]["repository"] = "example/Chat-gpt"
        self.write_manifest()
        with self.assertRaisesRegex(ConformanceError, "must span distinct repositories"):
            verify_manifest(self.manifest_path, self.root)



    def test_manifest_preserves_backend_contract_invariants(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        manifest_path = repository_root / "contracts" / "cross_repository_sources.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        sources = {source["id"]: source for source in manifest["sources"]}

        def required_markers(source_id: str, relative_path: str) -> set[str]:
            source = sources[source_id]
            file_entry = next(item for item in source["files"] if item["path"] == relative_path)
            return set(file_entry.get("required_text", []))

        hub_markers = required_markers("mcp_hub_pr76_baseline", "CONTRACTS/api_contract.md")
        self.assertTrue({
            "The response example above represents an empty BrainEntry store: `totalEntries` is zero, so `lastUpdated` is `null`.",
            "HTTP 501",
            "`semantic` is declared but currently returns HTTP 501 until Backend retrieval is implemented; no fallback is performed.",
        }.issubset(hub_markers))

        backend_markers = required_markers("legacy_master_brain_backend_contract", "CONTRACTS/api_contract.md")
        self.assertTrue({
            "`lastUpdated`: ISO-8601 string or `null` when empty.",
            "`semantic`: unavailable; returns `501` with `{ \"error\": \"SEMANTIC_SEARCH_UNAVAILABLE\" }`.",
            "Same key + different request returns `409`.",
        }.issubset(backend_markers))

    def test_workflow_checkouts_exactly_match_manifest_repository_commit_and_directory_pins(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        manifest_path = repository_root / "contracts" / "cross_repository_sources.json"
        workflow_path = repository_root / ".github" / "workflows" / "cross-repository-conformance.yml"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        workflow = workflow_path.read_text(encoding="utf-8").split("  conformance:\n", 1)[1]

        expected = {
            (source["repository"], source["commit"], source["checkout_dir"])
            for source in manifest["sources"]
        }
        actual = set()
        blocks = re.split(r"(?m)^      - name: ", workflow)
        for block in blocks:
            if not block.startswith("Checkout "):
                continue
            repository = re.search(r"(?m)^          repository: (\S+)\s*$", block)
            commit = re.search(r"(?m)^          ref: ([0-9a-f]{40})\s*$", block)
            checkout_dir = re.search(r"(?m)^          path: (\S+)\s*$", block)
            if repository and commit and checkout_dir:
                directory = checkout_dir.group(1)
                if directory.startswith("master-brain/"):
                    directory = directory[len("master-brain/"):]
                actual.add((repository.group(1), commit.group(1), directory))

        self.assertEqual(
            actual,
            expected,
            "every manifest source must have exactly one checkout at its immutable commit and declared directory",
        )

        source_by_id = {source["id"]: source for source in manifest["sources"]}
        self.assertEqual(
            source_by_id["canonical_backend_contract"]["commit"],
            "86c3a9972fad1c44e30964ebff1ecfebbba34c9c",
        )
        self.assertEqual(
            source_by_id["canonical_backend_runtime"]["commit"],
            "86c3a9972fad1c44e30964ebff1ecfebbba34c9c",
        )
        self.assertEqual(
            source_by_id["canonical_hub_contract"]["commit"],
            "e7c16cc036de5e9034f5bae0280135fe0474b47c",
        )
        self.assertEqual(
            source_by_id["canonical_hub_runtime"]["commit"],
            "e7c16cc036de5e9034f5bae0280135fe0474b47c",
        )
        self.assertEqual(
            source_by_id["replay_registry_worker"]["commit"],
            "2548daf3adacb4a3954c12e57fea2e2bf72dd26b",
        )
        self.assertEqual(
            source_by_id["replay_registry_consumer"]["commit"],
            "f5063745f264d6533b78dc2dd919a8a4851cfc3d",
        )
        self.assertEqual(
            source_by_id["replay_registry_worker"]["repository"],
            "mohammadrezayaghoobi123-dev/Chat-gpt",
        )
        self.assertEqual(
            source_by_id["replay_registry_consumer"]["repository"],
            "mohammadrezayaghoobi123-dev/master-brain-security-engine",
        )
        self.assertEqual(
            source_by_id["canonical_backend_contract"]["repository"],
            "mohammadrezayaghoobi123-dev/The-Brain",
        )
        self.assertEqual(
            source_by_id["canonical_hub_contract"]["repository"],
            "mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub",
        )
        self.assertEqual(
            source_by_id["canonical_hub_runtime"]["commit"],
            "e7c16cc036de5e9034f5bae0280135fe0474b47c",
        )
        self.assertEqual(
            source_by_id["registry_terminal_attestor"]["commit"],
            "9d9798cf2b612db14aecdcf28362fb32f54d3f31",
        )
        self.assertEqual(
            source_by_id["registry_terminal_attestor"]["repository"],
            "mohammadrezayaghoobi123-dev/Chat-gpt",
        )

        security_source = next(source for source in manifest["sources"] if source["id"] == "security_engine")
        preflight = re.search(
            r"contents/tests/fixtures/mbreg1-witness-protocol-v1\.json\?ref=([0-9a-f]{40})",
            workflow,
        )
        self.assertIsNotNone(preflight, "private-source preflight must pin the Security Engine fixture")
        self.assertEqual(
            preflight.group(1),
            security_source["commit"],
            "private-source preflight must use the exact Security Engine manifest commit",
        )
        repository_preflight = re.search(
            r'repos/mohammadrezayaghoobi123-dev/master-brain-security-engine(?:\s|")',
            workflow,
        )
        self.assertIsNotNone(
            repository_preflight,
            "private-source preflight must verify repository visibility before checking the pinned commit",
        )
        self.assertIn("Security Engine repository is not readable", workflow)
        commit_preflight = re.search(
            r"repos/mohammadrezayaghoobi123-dev/master-brain-security-engine/commits/([0-9a-f]{40})",
            workflow,
        )
        self.assertIsNotNone(
            commit_preflight,
            "private-source preflight must verify the pinned commit before checking the fixture path",
        )
        self.assertEqual(commit_preflight.group(1), security_source["commit"])
        self.assertIn("Pinned Security Engine commit is not readable", workflow)
        self.assertIn("Pinned Security Engine fixture path is not readable at the verified commit", workflow)

    def test_accepts_crlf_worktree_for_pinned_lf_git_blob(self) -> None:
        target = self.chat_dir / "vectors/protocol.json"
        target.write_bytes(self.protocol.replace(b"\n", b"\\r\n"))
        result = verify_manifest(self.manifest_path, self.root)
        self.assertTrue(any("mbreg1-witness-v1" in line for line in result))

    def test_accepts_explicit_fixture_identity_field(self) -> None:
        group = self.manifest["equivalence_groups"][0]
        del group["protocol"]
        group["identity_field"] = "fixtureId"
        group["identity_value"] = "MBREG1-TBFW-CONFORMANCE-V1"
        self.write_manifest()
        result = verify_manifest(self.manifest_path, self.root)
        self.assertTrue(any("mbreg1-witness-v1" in line for line in result))


    def test_chat_gpt_staging_topology_gate_is_pinned_and_checked_out(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        manifest_path = repository_root / "contracts" / "cross_repository_sources.json"
        workflow_path = repository_root / ".github" / "workflows" / "cross-repository-conformance.yml"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        sources = {source["id"]: source for source in manifest["sources"]}

        self.assertIn("chat_gpt_staging_topology_gate", sources)
        source = sources["chat_gpt_staging_topology_gate"]
        self.assertEqual(source["repository"], "mohammadrezayaghoobi123-dev/Chat-gpt")
        self.assertEqual(source["commit"], "9c9a6df30f476fa8336b2d790888a583c9c1b6a0")
        self.assertEqual(source["checkout_dir"], ".cross-repo/chat-gpt-staging-topology-gate")

        expected_paths = {
            "docs/phase-02/topology_conformance_manifest_2026-12-21.json",
            "cloud-engineering-connector/topology-conformance.js",
            "cloud-engineering-connector/scripts/check-topology-conformance.js",
            "cloud-engineering-connector/test/topology-conformance.test.js",
            "cloud-engineering-connector/wrangler.toml",
            "cloud-engineering-connector/admission-signer/wrangler.toml",
            "cloud-engineering-connector/platform-admission-signer/wrangler.toml",
            "cloud-engineering-connector/platform-admission-directory-signer/wrangler.toml",
            "cloud-engineering-connector/platform-admission-scheduler/wrangler.toml",
            ".github/workflows/connector-staging-release.yml",
        }
        pinned_paths = {item["path"] for item in source["files"]}
        self.assertTrue(expected_paths.issubset(pinned_paths))

        workflow = workflow_path.read_text(encoding="utf-8")
        self.assertIn("Checkout Chat-gpt Staging topology gate", workflow)
        self.assertIn("ref: 9c9a6df30f476fa8336b2d790888a583c9c1b6a0", workflow)
        self.assertIn("path: master-brain/.cross-repo/chat-gpt-staging-topology-gate", workflow)
        unit_section, conformance_section = workflow.split("  conformance:\n", 1)
        self.assertNotIn("Checkout Chat-gpt Staging topology gate", unit_section)
        self.assertLess(
            conformance_section.index("Checkout Chat-gpt Staging topology gate"),
            conformance_section.index("name: Set up Python"),
        )


    def test_private_preflight_is_credential_type_agnostic(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        workflow_path = repository_root / ".github" / "workflows" / "cross-repository-conformance.yml"
        workflow = workflow_path.read_text(encoding="utf-8").split("  conformance:", 1)[1]

        self.assertIn("GH_TOKEN: ${{ secrets.CROSS_REPO_READ_TOKEN }}", workflow)
        self.assertNotIn("gh api user", workflow)
        self.assertIn("repos/mohammadrezayaghoobi123-dev/master-brain-security-engine", workflow)
        self.assertIn("/commits/4ac79080344fff75d078b3205f5a05599f29bbda", workflow)
        self.assertIn("/contents/tests/fixtures/mbreg1-witness-protocol-v1.json", workflow)

if __name__ == "__main__":
    unittest.main()


class PublicSourceProfileCliTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.payload = b'{"fixtureId":"PUBLIC-PROFILE-TEST-V1"}\n'
        self.public_one, self.public_one_commit = make_repo(
            self.root, "public-one", "fixtures/one.json", self.payload, "example/public-one"
        )
        self.public_two, self.public_two_commit = make_repo(
            self.root, "public-two", "fixtures/two.json", self.payload, "example/public-two"
        )
        self.private, self.private_commit = make_repo(
            self.root, "private", "fixtures/private.json", self.payload, "example/private"
        )
        self.manifest_path = self.root / "manifest.json"
        self.policy_path = self.root / "profiles.json"
        self.report_path = self.root / "public-source-pin-report.json"
        self.manifest = {
            "schema_version": 1,
            "sources": [
                {
                    "id": "public_one",
                    "repository": "example/public-one",
                    "commit": self.public_one_commit,
                    "checkout_dir": "public-one",
                    "files": [{"path": "fixtures/one.json", "git_blob_sha": git_blob_sha(self.payload), "required_text": ["PUBLIC-PROFILE-TEST-V1"]}],
                },
                {
                    "id": "public_two",
                    "repository": "example/public-two",
                    "commit": self.public_two_commit,
                    "checkout_dir": "public-two",
                    "files": [{"path": "fixtures/two.json", "git_blob_sha": git_blob_sha(self.payload), "required_text": ["PUBLIC-PROFILE-TEST-V1"]}],
                },
                {
                    "id": "private_fixture",
                    "repository": "example/private",
                    "commit": self.private_commit,
                    "checkout_dir": "private",
                    "files": [{"path": "fixtures/private.json", "git_blob_sha": git_blob_sha(self.payload)}],
                },
            ],
            "equivalence_groups": [
                {
                    "id": "public-equivalence",
                    "identity_field": "fixtureId",
                    "identity_value": "PUBLIC-PROFILE-TEST-V1",
                    "members": [
                        {"source_id": "public_one", "path": "fixtures/one.json"},
                        {"source_id": "public_two", "path": "fixtures/two.json"},
                    ],
                },
                {
                    "id": "cross-boundary-fixture",
                    "identity_field": "fixtureId",
                    "identity_value": "PUBLIC-PROFILE-TEST-V1",
                    "members": [
                        {"source_id": "public_one", "path": "fixtures/one.json"},
                        {"source_id": "private_fixture", "path": "fixtures/private.json"},
                    ],
                },
            ],
        }
        self.policy = {
            "schema_version": 1,
            "policy_version": "test-profile-v1",
            "manifest_path": str(self.manifest_path),
            "profiles": {
                "public": {
                    "sources": [
                        {"id": "public_one", "repository": "example/public-one", "commit": self.public_one_commit},
                        {"id": "public_two", "repository": "example/public-two", "commit": self.public_two_commit},
                    ]
                },
                "private": {
                    "sources": [
                        {"id": "private_fixture", "repository": "example/private", "commit": self.private_commit}
                    ]
                },
            },
        }
        self.write_inputs()

    def tearDown(self) -> None:
        self.temp.cleanup()

    def write_inputs(self) -> None:
        self.manifest_path.write_text(json.dumps(self.manifest), encoding="utf-8")
        self.policy_path.write_text(json.dumps(self.policy), encoding="utf-8")

    def run_public_profile(self) -> subprocess.CompletedProcess[str]:
        repository_root = Path(__file__).resolve().parents[2]
        return subprocess.run(
            [
                sys.executable,
                str(repository_root / "scripts" / "ci" / "check_cross_repository_conformance.py"),
                "--manifest", str(self.manifest_path),
                "--workspace", str(self.root),
                "--profile", "public",
                "--profile-policy", str(self.policy_path),
                "--report", str(self.report_path),
            ],
            capture_output=True,
            text=True,
            check=False,
        )

    def test_public_profile_verifies_selected_pins_and_excludes_cross_boundary_groups(self) -> None:
        result = self.run_public_profile()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("PIN PASS public_one", result.stdout)
        self.assertIn("PIN PASS public_two", result.stdout)
        self.assertNotIn("PIN PASS private_fixture", result.stdout)
        self.assertIn("CONFORMANCE PASS public-equivalence", result.stdout)
        self.assertIn("NOT_EVALUATED_PUBLIC_PROFILE cross-boundary-fixture", result.stdout)
        self.assertIn("PUBLIC SOURCE PINS: PASS", result.stdout)
        report = json.loads(self.report_path.read_text(encoding="utf-8"))
        self.assertEqual(report["profile"], "public")
        self.assertEqual(report["status"], "PASS")
        self.assertIsInstance(report.get("verifier"), dict, "report must identify the verifier")
        self.assertIsInstance(report.get("manifest"), dict, "report must identify the manifest")
        self.assertRegex(report["verifier"].get("commit", ""), r"^[0-9a-f]{40}$")
        self.assertEqual(report["verifier"].get("version"), "1")
        self.assertEqual(report["manifest"].get("commit"), report["verifier"]["commit"])
        self.assertEqual(report["manifest"].get("git_blob_sha"), git_blob_sha(self.manifest_path.read_bytes()))
        self.assertIsInstance(report.get("sources"), list, "report must include structured source evidence")
        sources = {source["id"]: source for source in report["sources"]}
        self.assertEqual(set(sources), {"public_one", "public_two"})
        self.assertEqual(sources["public_one"]["checkout_path"], "public-one")
        self.assertEqual(
            sources["public_one"]["origin"],
            {"expected": "example/public-one", "observed": "example/public-one", "status": "PASS"},
        )
        self.assertEqual(
            sources["public_one"]["head"],
            {"expected": self.public_one_commit, "observed": self.public_one_commit, "status": "PASS"},
        )
        self.assertEqual(
            sources["public_one"]["files"][0],
            {
                "path": "fixtures/one.json",
                "expected_git_blob_sha": git_blob_sha(self.payload),
                "observed_git_blob_sha": git_blob_sha(self.payload),
                "status": "PASS",
                "required_markers": [{"value": "PUBLIC-PROFILE-TEST-V1", "status": "PASS"}],
            },
        )
        self.assertEqual(
            report["equivalence_groups"]["verified"][0]["id"], "public-equivalence"
        )
        self.assertEqual(
            report["excluded_sources"],
            [{
                "id": "private_fixture",
                "repository": "example/private",
                "commit": self.private_commit,
                "reason": "outside selected profile",
            }],
        )
        self.assertEqual(
            report["equivalence_groups"]["not_evaluated"],
            [{"id": "cross-boundary-fixture", "reason": "contains source outside selected profile"}],
        )

    def test_public_profile_rejects_unclassified_manifest_source(self) -> None:
        self.manifest["sources"].append({
            "id": "unclassified_source",
            "repository": "example/unclassified",
            "commit": "1" * 40,
            "checkout_dir": "unclassified",
            "files": [{"path": "missing.json", "git_blob_sha": "2" * 40}],
        })
        self.write_inputs()
        result = self.run_public_profile()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unclassified source IDs", result.stderr)

    def test_public_profile_rejects_policy_repository_or_commit_drift(self) -> None:
        self.policy["profiles"]["public"]["sources"][0]["repository"] = "attacker/fork"
        self.write_inputs()
        result = self.run_public_profile()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("policy mismatch for source public_one", result.stderr)


class PublicSourcePinWorkflowTests(unittest.TestCase):
    def test_checked_in_policy_exactly_partitions_all_manifest_sources(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        manifest = json.loads(
            (repository_root / "contracts" / "cross_repository_sources.json").read_text(encoding="utf-8")
        )
        policy = json.loads(
            (repository_root / "contracts" / "cross_repository_source_profiles.json").read_text(encoding="utf-8")
        )
        manifest_by_id = {source["id"]: source for source in manifest["sources"]}
        public = {source["id"]: source for source in policy["profiles"]["public"]["sources"]}
        private = {source["id"]: source for source in policy["profiles"]["private"]["sources"]}
        expected_public = {
            "chat_gpt", "mcp_hub_pr76_baseline", "legacy_master_brain_backend_contract",
            "legacy_master_brain_postgres_runtime", "canonical_backend_contract",
            "canonical_backend_runtime", "canonical_hub_contract", "canonical_hub_runtime",
            "master_brain_tbfw", "chat_gpt_tbfw", "replay_registry_worker",
            "chat_gpt_staging_topology_gate", "registry_terminal_attestor",
            "candidate_hub_terminalization_pr97", "candidate_backend_terminalization_pr12",
            "candidate_backend_schema_v7_integration_pr13",
            "candidate_mcp_hub_search_pr126", "candidate_chat_gpt_admission_outbox_pr833",
            "candidate_replay_registry_v2_node_pr904",
        }
        expected_private = {"security_engine", "security_engine_tbfw", "replay_registry_consumer", "candidate_replay_registry_v2_python_pr48"}
        self.assertEqual(len(public), 19)
        self.assertEqual(len(private), 4)
        self.assertEqual(set(public), expected_public)
        self.assertEqual(set(private), expected_private)
        self.assertFalse(set(public) & set(private))
        self.assertEqual(set(public) | set(private), set(manifest_by_id))
        for source_id, pin in {**public, **private}.items():
            self.assertEqual(pin["repository"], manifest_by_id[source_id]["repository"])
            self.assertEqual(pin["commit"], manifest_by_id[source_id]["commit"])

    def test_terminalization_candidates_remain_proposed_and_separate_from_canonical(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        manifest = json.loads(
            (repository_root / "contracts" / "cross_repository_sources.json").read_text(encoding="utf-8")
        )
        sources = {source["id"]: source for source in manifest["sources"]}
        hub = sources["candidate_hub_terminalization_pr97"]
        backend = sources["candidate_backend_terminalization_pr12"]
        backend_schema_v7 = sources["candidate_backend_schema_v7_integration_pr13"]
        hub_workflow = next(
            item for item in hub["files"]
            if item["path"] == ".github/workflows/the-brain-terminalization-integration.yml"
        )

        self.assertEqual(hub["commit"], "e5a6f3741e9a479e2defb6cbfa27fea27926d1a5")
        self.assertEqual(hub["evidence_state"], "PROPOSED_UNAUTHORIZED_CONTRACT_CHANGE")
        self.assertIn("not approved as canonical", hub["governance_note"])
        self.assertIn("ref: 80d29754c0e44e5f0a1703d7f280de2b15603015", hub_workflow["required_text"])
        self.assertEqual(backend["evidence_state"], "PROPOSED")
        self.assertEqual(backend["commit"], "c7f1228c32015e8b0194279d7ea47d7ceb30fdf8")
        self.assertEqual(backend_schema_v7["commit"], "80d29754c0e44e5f0a1703d7f280de2b15603015")
        self.assertEqual(backend_schema_v7["evidence_state"], "PROPOSED")
        self.assertIn("or canonical", backend_schema_v7["governance_note"])
        self.assertEqual(sources["canonical_hub_contract"]["commit"], "e7c16cc036de5e9034f5bae0280135fe0474b47c")
        self.assertEqual(sources["canonical_backend_contract"]["commit"], "86c3a9972fad1c44e30964ebff1ecfebbba34c9c")
        self.assertNotEqual(hub["commit"], sources["canonical_hub_contract"]["commit"])
        self.assertNotEqual(backend["commit"], sources["canonical_backend_runtime"]["commit"])
        self.assertIn("tests/dedup-operator-resolution.test.ts", {item["path"] for item in hub["files"]})
        self.assertIn(".github/workflows/the-brain-terminalization-integration.yml", {item["path"] for item in hub["files"]})
        self.assertIn("src/db.test.ts", {item["path"] for item in backend["files"]})
        self.assertIn("SQLite online backup preserves terminal fences", next(item for item in backend["files"] if item["path"] == "src/db.test.ts")["required_text"])
        self.assertEqual(
            {item["path"] for item in backend_schema_v7["files"]},
            {"src/http-app.ts", "src/tools.ts", "src/db.ts", "src/db.test.ts"},
        )

    def test_new_search_and_admission_outbox_candidates_remain_proposed_and_separate_from_canonical(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        manifest = json.loads(
            (repository_root / "contracts" / "cross_repository_sources.json").read_text(encoding="utf-8")
        )
        policy = json.loads(
            (repository_root / "contracts" / "cross_repository_source_profiles.json").read_text(encoding="utf-8")
        )
        sources = {source["id"]: source for source in manifest["sources"]}
        public_ids = {source["id"] for source in policy["profiles"]["public"]["sources"]}
        hub = sources["candidate_mcp_hub_search_pr126"]
        chat = sources["candidate_chat_gpt_admission_outbox_pr833"]

        self.assertEqual(hub["repository"], "mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub")
        self.assertEqual(hub["commit"], "49c30ec0f9c3fe3937e194cc5d6ff598ff556a4a")
        self.assertEqual(hub["evidence_state"], "PROPOSED")
        self.assertIn("not approved as canonical", hub["governance_note"])
        self.assertEqual(
            {item["path"] for item in hub["files"]},
            {"CONTRACTS/api_contract.md", "src/tools/search.ts", "src/brain/client.ts", "tests/brain-client.test.ts"},
        )

        self.assertEqual(chat["repository"], "mohammadrezayaghoobi123-dev/Chat-gpt")
        self.assertEqual(chat["commit"], "d56c7c5b5aff64a94a2b982ae2227c16576bdc3c")
        self.assertEqual(chat["evidence_state"], "PROPOSED")
        self.assertIn("not approved as canonical", chat["governance_note"])
        self.assertEqual(
            {item["path"] for item in chat["files"]},
            {
                "cloud-engineering-connector/orchestrator-ledger.js",
                "cloud-engineering-connector/cloudflare-test/orchestrator-ledger-outbox-atomic-receipt.test.js",
                "cloud-engineering-connector/cloudflare-test/tenant-directory-registry-operation.test.js",
            },
        )

        self.assertIn("candidate_mcp_hub_search_pr126", public_ids)
        self.assertIn("candidate_chat_gpt_admission_outbox_pr833", public_ids)
        self.assertEqual(sources["canonical_hub_runtime"]["commit"], "e7c16cc036de5e9034f5bae0280135fe0474b47c")
        self.assertEqual(sources["canonical_backend_runtime"]["commit"], "86c3a9972fad1c44e30964ebff1ecfebbba34c9c")
        self.assertNotEqual(hub["commit"], sources["canonical_hub_runtime"]["commit"])
        self.assertNotEqual(chat["commit"], sources["chat_gpt"]["commit"])

    def test_public_gate_is_independent_and_has_no_private_credential(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        workflow = (repository_root / ".github" / "workflows" / "cross-repository-conformance.yml").read_text(
            encoding="utf-8"
        )
        self.assertIn("  public-source-pins:", workflow)
        public_section = workflow.split("  public-source-pins:\n", 1)[1].split("  conformance:\n", 1)[0]
        self.assertIn("needs: [unit]", public_section)
        self.assertNotIn("needs: [conformance", public_section)
        self.assertNotIn("CROSS_REPO_READ_TOKEN", public_section)
        self.assertNotIn("master-brain-security-engine", public_section)
        self.assertEqual(public_section.count("repository:"), 19)
        self.assertIn("--profile public", public_section)
        self.assertIn("--profile-policy", public_section)
        self.assertIn("--report ../public-gate/public-source-pin-report.json", public_section)
        self.assertIn("uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02", public_section)
        self.assertIn("path: public-gate/public-source-pin-report.json", public_section)

        manifest = json.loads(
            (repository_root / "contracts" / "cross_repository_sources.json").read_text(encoding="utf-8")
        )
        policy = json.loads(
            (repository_root / "contracts" / "cross_repository_source_profiles.json").read_text(encoding="utf-8")
        )
        public_ids = {source["id"] for source in policy["profiles"]["public"]["sources"]}
        expected = {
            (source["repository"], source["commit"], "public-gate/" + source["checkout_dir"])
            for source in manifest["sources"] if source["id"] in public_ids
        }
        actual = set()
        for block in re.split(r"(?m)^      - name: ", public_section):
            if not block.startswith("Checkout public "):
                continue
            repository = re.search(r"(?m)^          repository: (\S+)\s*$", block)
            commit = re.search(r"(?m)^          ref: ([0-9a-f]{40})\s*$", block)
            checkout_dir = re.search(r"(?m)^          path: (\S+)\s*$", block)
            if repository and commit and checkout_dir:
                actual.add((repository.group(1), commit.group(1), checkout_dir.group(1)))
        self.assertEqual(actual, expected)

    def test_full_gate_keeps_private_preflight_and_all_twenty_three_source_checkouts(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        workflow = (repository_root / ".github" / "workflows" / "cross-repository-conformance.yml").read_text(
            encoding="utf-8"
        )
        full_section = workflow.split("  conformance:\n", 1)[1]
        self.assertIn("CROSS_REPO_READ_TOKEN", full_section)
        self.assertIn("Verify read access to pinned Security Engine fixture", full_section)
        checkout_blocks = re.split(r"(?m)^      - name: ", full_section)
        source_checkouts = [
            block for block in checkout_blocks
            if block.startswith("Checkout ") and re.search(r"(?m)^          repository: \S+\s*$", block)
        ]
        self.assertEqual(len(source_checkouts), 23)
        self.assertIn("--manifest contracts/cross_repository_sources.json", full_section)
        self.assertNotIn("--profile public", full_section)


    def test_replay_registry_v2_node_python_candidates_share_a_pinned_golden_vector(self) -> None:
        repository_root = Path(__file__).resolve().parents[2]
        manifest = json.loads(
            (repository_root / "contracts" / "cross_repository_sources.json").read_text(encoding="utf-8")
        )
        policy = json.loads(
            (repository_root / "contracts" / "cross_repository_source_profiles.json").read_text(encoding="utf-8")
        )
        sources = {source["id"]: source for source in manifest["sources"]}
        public_ids = {source["id"] for source in policy["profiles"]["public"]["sources"]}
        private_ids = {source["id"] for source in policy["profiles"]["private"]["sources"]}

        node = sources["candidate_replay_registry_v2_node_pr904"]
        python = sources["candidate_replay_registry_v2_python_pr48"]
        self.assertEqual(node["repository"], "mohammadrezayaghoobi123-dev/Chat-gpt")
        self.assertEqual(node["commit"], "d31549c619b3519b82242ab15ba82fe6c120411a")
        self.assertEqual(node["checkout_dir"], ".cross-repo/replay-registry-v2-node-pr904")
        self.assertIn("candidate_replay_registry_v2_node_pr904", public_ids)
        self.assertEqual(python["repository"], "mohammadrezayaghoobi123-dev/master-brain-security-engine")
        self.assertEqual(python["commit"], "d177a4fbd54e332ad48d9c2f813cbd43cfca07c0")
        self.assertEqual(python["checkout_dir"], ".cross-repo/replay-registry-v2-python-pr48")
        self.assertIn("candidate_replay_registry_v2_python_pr48", private_ids)

        node_files = {item["path"]: item for item in node["files"]}
        python_files = {item["path"]: item for item in python["files"]}
        self.assertEqual(
            node_files["cloud-agent/test/fixtures/replay-registry-v2-golden-001.json"]["git_blob_sha"],
            "b4e308a644a777bb0d190156f08f0c3975fafdb1",
        )
        self.assertEqual(
            python_files["tests/fixtures/replay-registry-v2-golden-001.json"]["git_blob_sha"],
            "b4e308a644a777bb0d190156f08f0c3975fafdb1",
        )
        self.assertEqual(
            node_files["cloud-agent/src/replay-receipt-v2.js"]["git_blob_sha"],
            "e1fe4c774dc71be04efff7d9c32c0ddd445b15e4",
        )
        self.assertEqual(
            node_files["cloud-agent/test/replay-receipt-v2.test.js"]["git_blob_sha"],
            "de45f457a8ba39734c17930f5698f37fa20b6a90",
        )
        self.assertEqual(
            node_files["cloud-agent/src/replay-registry-checkpoints-v2.js"]["git_blob_sha"],
            "4812d929546021edb68602891735ab92e3e711f6",
        )
        self.assertEqual(
            python_files["tools/replay_registry_v2.py"]["git_blob_sha"],
            "617f9a6a1c0fa00eff5408c9259872112725ea17",
        )
        groups = {group["id"]: group for group in manifest["equivalence_groups"]}
        group = groups["replay-registry-v2-golden-vector"]
        self.assertEqual(group["protocol"], "REPLAY-REGISTRY-V2-GOLDEN-VECTOR")
        self.assertEqual(group["identity_field"], "vector_id")
        self.assertEqual(group["identity_value"], "master-brain-replay-registry-v2-golden-001")
        self.assertEqual(
            group["members"],
            [
                {
                    "source_id": "candidate_replay_registry_v2_node_pr904",
                    "path": "cloud-agent/test/fixtures/replay-registry-v2-golden-001.json",
                },
                {
                    "source_id": "candidate_replay_registry_v2_python_pr48",
                    "path": "tests/fixtures/replay-registry-v2-golden-001.json",
                },
            ],
        )

        workflow = (repository_root / ".github" / "workflows" / "cross-repository-conformance.yml").read_text(
            encoding="utf-8"
        )
        public_section = workflow.split("  public-source-pins:", 1)[1].split("  conformance:", 1)[0]
        full_section = workflow.split("  conformance:", 1)[1]
        self.assertIn("Run Node Replay Registry v2 golden-vector conformance", public_section)
        self.assertIn("node --test test/replay-receipt-v2.test.js", public_section)
        self.assertIn("Run Node Replay Registry v2 checkpoint conformance", full_section)
        self.assertIn("node --test test/replay-registry-checkpoints-v2.test.js", full_section)
        self.assertIn("Run Python Replay Registry v2 conformance", full_section)
        self.assertIn("Run Replay Registry v2 cross-runtime differential conformance", full_section)
        self.assertIn("test_replay_registry_v2_differential.py", full_section)
        self.assertIn("REPLAY_REGISTRY_V2_NODE_ROOT", full_section)
        self.assertIn("REPLAY_REGISTRY_V2_PYTHON_ROOT", full_section)
        self.assertIn("test_replay_registry_v2.py", full_section)
        self.assertIn(
            "/contents/tests/fixtures/replay-registry-v2-golden-001.json?ref=d177a4fbd54e332ad48d9c2f813cbd43cfca07c0",
            full_section,
        )
