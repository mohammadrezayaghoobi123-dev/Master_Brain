import io
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

from scripts.ci.check_production_checklist import ChecklistFormatError, count_tasks, main


class ProductionChecklistParserTests(unittest.TestCase):
    def test_counts_only_real_tasks_outside_backtick_and_tilde_fences(self):
        markdown = (
            "# Checklist\n"
            "- [ ] Open requirement\n"
            "  - [x] Completed nested requirement\n"
            "~~~markdown\n- [ ] Tilde example\n~~~\n"
            "```text\n- [ ] Backtick example\n```\n"
            "- [X] Another completed requirement\n"
        )
        counts = count_tasks(markdown)
        self.assertEqual((counts.total, counts.open_count, counts.completed_count), (3, 1, 2))
        self.assertEqual(counts.open_tasks[0].line, 2)

    def test_rejects_unclosed_fence_instead_of_silently_ignoring_tail(self):
        with self.assertRaises(ChecklistFormatError):
            count_tasks("- [x] Completed\n```markdown\n- [ ] Hidden open task\n")

    def test_rejects_unknown_task_state_and_empty_description(self):
        for markdown in ("- [?] Ambiguous state\n", "- [ ]   \n"):
            with self.subTest(markdown=markdown):
                with self.assertRaises(ChecklistFormatError):
                    count_tasks(markdown)

    def test_cli_fails_when_real_tasks_remain_open_and_ignores_fenced_examples(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "PRODUCTION_CHECKLIST.md"
            path.write_text("- [ ] Auth test\n~~~markdown\n- [ ] Example\n~~~\n", encoding="utf-8")
            output = io.StringIO()
            with redirect_stdout(output), redirect_stderr(output):
                result = main(["--file", str(path)])
        self.assertEqual(result, 1)
        self.assertIn("1 open (1 real task item)", output.getvalue())
        self.assertNotIn("Example", output.getvalue())

    def test_actual_repository_checklist_has_120_real_items(self):
        path = Path(__file__).resolve().parents[2] / "PRODUCTION_CHECKLIST.md"
        counts = count_tasks(path.read_text(encoding="utf-8"))
        self.assertEqual(counts.total, 120)
        self.assertEqual(counts.open_count, 120)
        self.assertEqual(counts.completed_count, 0)


if __name__ == "__main__":
    unittest.main()
