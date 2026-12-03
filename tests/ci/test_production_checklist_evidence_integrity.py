import re
import unittest
from pathlib import Path

from scripts.ci.check_production_checklist import count_tasks


ROOT = Path(__file__).resolve().parents[2]
CHECKLIST = ROOT / "PRODUCTION_CHECKLIST.md"
MATRIX = ROOT / "docs" / "PRODUCTION_CHECKLIST_EVIDENCE_MATRIX.md"
ALLOWED_STATUSES = {
    "PASS",
    "PARTIAL",
    "OPEN",
    "UNKNOWN",
    "BLOCKED_AUTHORITY",
    "BLOCKED_EXTERNAL",
    "N/A_PENDING_AUTHORITY",
    "N/A",
}


def normalize_requirement(value: str) -> str:
    value = re.sub(r"[\x60*_]", "", value)
    value = re.sub(r"[^\w]+", " ", value, flags=re.UNICODE)
    return " ".join(value.lower().split())


def load_matrix_rows() -> dict[str, dict[str, object]]:
    rows: dict[str, dict[str, object]] = {}
    for line in MATRIX.read_text(encoding="utf-8").splitlines():
        if not re.match(r"^\|\s*REL-\d{3}\s*\|", line):
            continue
        fields = [field.strip() for field in line.split("|")]
        item_id = fields[1]
        rows[item_id] = {
            "source_line": int(fields[2]),
            "requirement": fields[4],
            "status": fields[5],
            "evidence": fields[6],
        }
    return rows


class ProductionChecklistEvidenceIntegrityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tasks = count_tasks(CHECKLIST.read_text(encoding="utf-8"))
        cls.rows = load_matrix_rows()

    def test_matrix_has_one_exact_mapping_for_each_source_requirement(self):
        expected_ids = [f"REL-{number:03d}" for number in range(1, 121)]
        self.assertEqual(list(self.rows), expected_ids)
        self.assertEqual(len(self.rows), 120)
        self.assertEqual(self.tasks.total, 120)

        tasks_by_line = {task.line: task for task in self.tasks.open_tasks}
        self.assertEqual(len(tasks_by_line), 120)
        self.assertEqual(
            {int(row["source_line"]) for row in self.rows.values()},
            set(tasks_by_line),
        )

        for item_id, row in self.rows.items():
            with self.subTest(item_id=item_id):
                source_task = tasks_by_line[int(row["source_line"])]
                self.assertEqual(
                    normalize_requirement(str(row["requirement"])),
                    normalize_requirement(source_task.text),
                )
                self.assertIn(str(row["status"]), ALLOWED_STATUSES)
                self.assertTrue(str(row["evidence"]).strip())

    def test_type_check_evidence_describes_actual_typed_validation(self):
        row = self.rows["REL-012"]
        evidence = str(row["evidence"])

        self.assertEqual(row["status"], "PARTIAL")
        self.assertIn("validateBrainEntryInput", evidence)
        self.assertIn("typeof", evidence)
        self.assertIn("Array.isArray", evidence)
        self.assertNotIn("No email field", evidence)

    def test_nested_object_evidence_describes_the_actual_bounds_gap(self):
        row = self.rows["REL-016"]
        evidence = str(row["evidence"]).lower()

        self.assertEqual(row["status"], "OPEN")
        self.assertIn("metadata", evidence)
        self.assertIn("1 mb", evidence)
        self.assertIn("depth", evidence)
        self.assertIn("key count", evidence)
        self.assertIn("aggregate", evidence)
        self.assertNotIn("xss", evidence)
        self.assertNotIn("ui rendering", evidence)


if __name__ == "__main__":
    unittest.main()
