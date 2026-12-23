import subprocess
import unittest
from unittest.mock import patch

from scripts import quality_gate


class QualityGateChangedFilesTests(unittest.TestCase):
    @patch("scripts.quality_gate.subprocess.run")
    def test_ci_diff_uses_base_to_head_and_preserves_paths_with_spaces(self, run):
        run.return_value = subprocess.CompletedProcess(
            args=["git", "diff"], returncode=0,
            stdout="docs/a file.md\0runs/report.json\0", stderr=""
        )

        files = quality_gate.get_ci_changed_files("base-sha")

        self.assertEqual(files, ["docs/a file.md", "runs/report.json"])
        run.assert_called_once_with(
            ["git", "diff", "--name-only", "--diff-filter=ACM", "-z", "base-sha...HEAD"],
            check=True, capture_output=True, text=True
        )

    def test_ci_diff_rejects_missing_base_ref(self):
        with self.assertRaisesRegex(ValueError, "base"):
            quality_gate.get_ci_changed_files("")

    @patch("scripts.quality_gate.subprocess.run")
    def test_ci_diff_fails_closed_when_git_diff_fails(self, run):
        run.side_effect = subprocess.CalledProcessError(128, ["git", "diff"])

        with self.assertRaisesRegex(RuntimeError, "changed-file"):
            quality_gate.get_ci_changed_files("base-sha")


if __name__ == "__main__":
    unittest.main()
