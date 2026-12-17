import tempfile
import unittest
from pathlib import Path

from scripts.ci.check_project_brief import check_required_fields, check_required_sections


class ProjectBriefContractTests(unittest.TestCase):
    def write_brief(self, content: str) -> Path:
        temporary = tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", delete=False)
        temporary.write(content)
        temporary.close()
        self.addCleanup(Path(temporary.name).unlink, missing_ok=True)
        return Path(temporary.name)

    def test_accepts_english_project_brief_sections_and_required_fields(self):
        brief = self.write_brief(
            "# Project Brief\n"
            "## 1. Project Overview\n"
            "| Name | Master_Brain |\n"
            "| Owner | Existing repository record |\n"
            "| Status | Active |\n"
            "## 2. Purpose\n"
            "A factual project description.\n"
        )

        self.assertEqual(check_required_sections(brief), [])
        self.assertEqual(check_required_fields(brief), [])

    def test_preserves_legacy_german_project_brief_sections(self):
        brief = self.write_brief(
            "# Projekt-Brief\n"
            "## 1. Projekt-Übersicht\n"
            "| Name | Master_Brain |\n"
            "| Owner | Existing repository record |\n"
            "| Status | Active |\n"
            "## 2. Zweck\n"
            "Eine sachliche Projektbeschreibung.\n"
        )

        self.assertEqual(check_required_sections(brief), [])
        self.assertEqual(check_required_fields(brief), [])

    def test_rejects_missing_purpose_section(self):
        brief = self.write_brief(
            "# Project Brief\n"
            "## 1. Project Overview\n"
            "| Name | Master_Brain |\n"
            "| Owner | Existing repository record |\n"
            "| Status | Active |\n"
        )

        self.assertEqual(len(check_required_sections(brief)), 1)


if __name__ == "__main__":
    unittest.main()
