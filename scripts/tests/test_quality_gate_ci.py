import os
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
            ["git", "diff", "--name-only", "--diff-filter=ACMR", "-z", "base-sha...HEAD"],
            check=True, capture_output=True, text=True
        )

    @patch("scripts.quality_gate.get_staged_files")
    @patch("scripts.quality_gate.get_ci_changed_files", return_value=["README.md"])
    @patch("scripts.quality_gate.check_frontmatter", return_value=[])
    @patch("scripts.quality_gate.check_secrets", return_value=[])
    @patch("scripts.quality_gate.check_run_reports", return_value=[])
    @patch("scripts.quality_gate.check_vendor_mixing", return_value=[])
    @patch("sys.argv", ["quality_gate.py", "--ci"])
    @patch.dict(os.environ, {"QUALITY_GATE_BASE_SHA": "base-sha"})
    def test_main_ci_uses_diff_files_instead_of_staged_files(
        self, vendor, reports, secrets, frontmatter, ci_files, staged
    ):
        self.assertEqual(quality_gate.main(), 0)
        ci_files.assert_called_once_with("base-sha")
        staged.assert_not_called()

    @patch("scripts.quality_gate.get_staged_files")
    @patch("sys.argv", ["quality_gate.py", "--ci"])
    @patch.dict(os.environ, {}, clear=True)
    def test_main_ci_fails_closed_when_base_ref_is_missing(self, staged):
        self.assertNotEqual(quality_gate.main(), 0)
        staged.assert_not_called()

    @patch("scripts.quality_gate.read_file_content", return_value=None)
    def test_all_quality_checks_accept_the_selected_changed_file_list(self, read_file):
        changed = ["README.md"]
        self.assertEqual(quality_gate.check_frontmatter(changed), [])
        self.assertEqual(quality_gate.check_secrets(changed), [])
        self.assertEqual(quality_gate.check_run_reports(changed), [])
        self.assertEqual(quality_gate.check_vendor_mixing(changed), [])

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
