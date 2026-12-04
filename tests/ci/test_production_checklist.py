import io
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from scripts.ci.check_production_checklist import count_tasks, main


class ProductionChecklistTests(unittest.TestCase):
    def test_counts_only_markdown_tasks_outside_fenced_examples(self):
        fence = chr(96) * 3
        markdown = (
            "# Release checklist\n"
            "- [ ] Real open task\n"
            "  - [x] Nested completed task\n"
            "~~~markdown\n"
            "- [ ] Example task in a tilde fence\n"
            "~~~\n"
            + fence + "text\n"
            "- [ ] Example task in a backtick fence\n"
            + fence + "\n"
            "* [X] Another completed task\n"
        )

        result = count_tasks(markdown)

        self.assertEqual(result.total, 3)
        self.assertEqual(result.open_count, 1)
        self.assertEqual(result.completed_count, 2)
        self.assertEqual(result.open_tasks[0].line, 2)

    def test_cli_fails_when_real_tasks_remain_open(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            checklist = Path(temp_dir) / "PRODUCTION_CHECKLIST.md"
            checklist.write_text(
                "- [ ] Auth test\n"
                "~~~markdown\n- [ ] Example, not a task\n~~~\n",
                encoding="utf-8",
            )

            output = io.StringIO()
            with redirect_stdout(output):
                exit_code = main(["--file", str(checklist)])

        self.assertEqual(exit_code, 1)
        self.assertIn("1 open", output.getvalue())
        self.assertIn("line 1", output.getvalue())
        self.assertNotIn("Example, not a task", output.getvalue())

    def test_cli_passes_only_when_all_real_tasks_are_complete(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            checklist = Path(temp_dir) / "PRODUCTION_CHECKLIST.md"
            checklist.write_text(
                "- [x] Auth test\n"
                "  - [X] Rate limiting\n"
                "~~~markdown\n- [ ] Example, not a task\n~~~\n",
                encoding="utf-8",
            )

            output = io.StringIO()
            with redirect_stdout(output):
                exit_code = main(["--file", str(checklist)])

        self.assertEqual(exit_code, 0)
        self.assertIn("2 complete, 0 open", output.getvalue())


if __name__ == "__main__":
    unittest.main()