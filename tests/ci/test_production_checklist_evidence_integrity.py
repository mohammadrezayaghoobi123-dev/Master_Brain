import re
import unittest
from collections import Counter
from pathlib import Path

from scripts.ci.check_production_checklist import FENCE_LINE, TASK_LINE, count_tasks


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


def load_source_tasks() -> dict[int, str]:
    markdown = CHECKLIST.read_text(encoding="utf-8")
    count_tasks(markdown)  # Reuse the production parser's fail-closed format checks.
    tasks: dict[int, str] = {}
    fence_char = None
    fence_length = 0

    for line_number, line in enumerate(markdown.splitlines(), start=1):
        fence_match = FENCE_LINE.match(line)
        if fence_char is not None:
            if fence_match:
                marker = fence_match.group(1)
                trailing = fence_match.group(2)
                if marker[0] == fence_char and len(marker) >= fence_length and not trailing.strip():
                    fence_char = None
                    fence_length = 0
            continue

        if fence_match:
            marker = fence_match.group(1)
            fence_char = marker[0]
            fence_length = len(marker)
            continue

        task_match = TASK_LINE.match(line)
        if task_match:
            tasks[line_number] = task_match.group(2).strip()

    return tasks


def load_matrix_rows() -> list[dict[str, object]]:
    rows: list[dict[str, object]] = []
    for line in MATRIX.read_text(encoding="utf-8").splitlines():
        if not re.match(r"^\|\s*REL-\d{3}\s*\|", line):
            continue
        fields = [field.strip() for field in line.split("|")]
        rows.append({
            "id": fields[1],
            "source_line": int(fields[2]),
            "requirement": fields[4],
            "status": fields[5],
            "evidence": fields[6],
        })
    return rows


def load_status_inventory() -> dict[str, int]:
    inventory: dict[str, int] = {}
    for line in MATRIX.read_text(encoding="utf-8").splitlines():
        match = re.match(
            r"^\|\s*(BLOCKED_AUTHORITY|BLOCKED_EXTERNAL|N/A_PENDING_AUTHORITY|N/A|OPEN|PARTIAL|PASS|UNKNOWN)\s*\|\s*(\d+)\s*\|$",
            line,
        )
        if match:
            inventory[match.group(1)] = int(match.group(2))
    return inventory


class ProductionChecklistEvidenceIntegrityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source_tasks = load_source_tasks()
        cls.rows = load_matrix_rows()

    def test_matrix_has_one_exact_mapping_for_each_source_requirement(self):
        expected_ids = [f"REL-{number:03d}" for number in range(1, 121)]
        actual_ids = [str(row["id"]) for row in self.rows]
        self.assertEqual(actual_ids, expected_ids)
        self.assertEqual(len(set(actual_ids)), len(actual_ids))
        self.assertEqual(len(self.rows), 120)
        self.assertEqual(len(self.source_tasks), 120)

        mapped_lines = {int(row["source_line"]) for row in self.rows}
        self.assertEqual(len(mapped_lines), len(self.rows))
        self.assertEqual(mapped_lines, set(self.source_tasks))

        for row in self.rows:
            item_id = str(row["id"])
            with self.subTest(item_id=item_id):
                source_text = self.source_tasks[int(row["source_line"])]
                self.assertEqual(
                    normalize_requirement(str(row["requirement"])),
                    normalize_requirement(source_text),
                )
                self.assertIn(str(row["status"]), ALLOWED_STATUSES)
                self.assertTrue(str(row["evidence"]).strip())

    def test_status_inventory_matches_item_level_rows(self):
        actual = Counter(str(row["status"]) for row in self.rows)
        summary = load_status_inventory()
        self.assertEqual(summary, dict(actual))
        self.assertEqual(sum(summary.values()), len(self.rows))

    def test_type_check_evidence_describes_actual_typed_validation(self):
        row = next(row for row in self.rows if row["id"] == "REL-012")
        evidence = normalize_requirement(str(row["evidence"]))

        self.assertEqual(row["status"], "PARTIAL")
        self.assertIn("validatebrainentryinput", evidence)
        self.assertIn("typeof", evidence)
        self.assertIn("array isarray", evidence)
        self.assertNotIn("no email field", evidence)

    def test_nested_object_evidence_describes_the_actual_bounds_gap(self):
        row = next(row for row in self.rows if row["id"] == "REL-016")
        evidence = normalize_requirement(str(row["evidence"]))

        self.assertEqual(row["status"], "OPEN")
        self.assertIn("metadata", evidence)
        self.assertIn("1 mb", evidence)
        self.assertIn("depth", evidence)
        self.assertIn("key count", evidence)
        self.assertIn("aggregate", evidence)
        self.assertIn("xss ui explanation belongs to rel 018", evidence)
        self.assertNotIn("ui rendering boundary", evidence)


if __name__ == "__main__":
    unittest.main()
