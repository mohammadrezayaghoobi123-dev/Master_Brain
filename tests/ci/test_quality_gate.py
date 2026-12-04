import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts.quality_gate import check_secrets, is_kb_article


REPO_ROOT = Path(__file__).resolve().parents[2]
QUALITY_GATE = REPO_ROOT / "scripts" / "quality_gate.py"


class QualityGateCiTests(unittest.TestCase):
    def test_frontmatter_scope_excludes_indexes_and_templates(self):
        cases = {
            "kb/vendors/openai/guide.md": True,
            "kb/internal/decision.md": True,
            "kb/README.md": False,
            "kb/templates/DECISION_RECORD.md": False,
            "docs/PROJECT_BRIEF.md": False,
            "kb/vendors/openai/guide.txt": False,
        }
        for path, expected in cases.items():
            with self.subTest(path=path):
                self.assertEqual(is_kb_article(path), expected)

    def _init_repo(self, root: Path, tracked_files: dict[str, str]) -> None:
        subprocess.run(["git", "init", "-b", "main"], cwd=root, check=True, capture_output=True)
        subprocess.run(["git", "config", "user.name", "CI Test"], cwd=root, check=True)
        subprocess.run(["git", "config", "user.email", "ci-test@example.invalid"], cwd=root, check=True)

        for relative_path, content in tracked_files.items():
            path = root / relative_path
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")

        subprocess.run(["git", "add", "."], cwd=root, check=True)
        subprocess.run(
            ["git", "commit", "-m", "baseline"],
            cwd=root,
            check=True,
            capture_output=True,
        )

    def test_ci_mode_scans_tracked_files_even_when_nothing_is_staged(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self._init_repo(
                root,
                {
                    "README.md": "# Test repository\n",
                    "kb/vendors/openai/guide.md": "Missing required frontmatter.\n",
                },
            )

            result = subprocess.run(
                [sys.executable, str(QUALITY_GATE), "--ci"],
                cwd=root,
                text=True,
                capture_output=True,
                timeout=20,
            )

        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("kb/vendors/openai/guide.md", result.stdout)
        self.assertIn("FAILED", result.stdout)
        self.assertNotIn("No staged files to check", result.stdout)

    def test_ci_mode_does_not_mutate_open_questions(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self._init_repo(
                root,
                {
                    "README.md": "# Test repository\n",
                    "kb/vendors/openai/guide.md": "This note mentions anthropic as a comparison.\n",
                },
            )

            result = subprocess.run(
                [sys.executable, str(QUALITY_GATE), "--ci"],
                cwd=root,
                text=True,
                capture_output=True,
                timeout=20,
            )

            self.assertIn("Vendor Mixing", result.stdout)
            self.assertFalse((root / "ops" / "OPEN_QUESTIONS.md").exists())

    def test_local_precommit_secret_scan_includes_hidden_env_files(self):
        synthetic_secret = "sk-or-v1-" + ("R" * 40)
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / ".env").write_text(
                "OPENROUTER_API_KEY=" + synthetic_secret,
                encoding="utf-8",
            )

            original_cwd = os.getcwd()
            try:
                os.chdir(root)
                findings = check_secrets([".env"])
            finally:
                os.chdir(original_cwd)

        self.assertEqual(len(findings), 1)
        self.assertIn(".env:1: OPENROUTER_API_KEY", findings[0])
        self.assertNotIn(synthetic_secret, findings[0])

    def test_ci_secret_failure_does_not_echo_the_value(self):
        synthetic_secret = "sk-or-v1-" + ("Z" * 40)
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self._init_repo(
                root,
                {
                    "README.md": "# Safe fixture\n",
                    "ops/STATUS.md": "OpenRouter: " + synthetic_secret + "\n",
                },
            )

            result = subprocess.run(
                [sys.executable, str(QUALITY_GATE), "--ci"],
                cwd=root,
                text=True,
                capture_output=True,
                timeout=20,
            )

        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("OPENROUTER_API_KEY", result.stdout)
        self.assertNotIn(synthetic_secret, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()