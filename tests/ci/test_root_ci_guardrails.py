import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "ci.yml"


class RootCiGuardrailTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workflow = WORKFLOW.read_text(encoding="utf-8")

    def test_hash_files_is_not_used_in_job_level_condition(self):
        self.assertNotIn("if: hashFiles(", self.workflow)

    def test_optional_node_project_is_detected_after_checkout(self):
        self.assertIn("id: root-project", self.workflow)
        self.assertIn("if: steps.root-project.outputs.present == 'true'", self.workflow)
        self.assertIn("Validate root CI workflow guardrails", self.workflow)
        self.assertIn("run: python3 -m unittest discover -s tests/ci -v", self.workflow)

    def test_core_gate_runs_even_after_failure_and_checks_every_result(self):
        self.assertIn('if: always()\n    needs: [structure, contracts, capabilities, secrets-scan, branch-name, test]', self.workflow)
        expressions = (
            'STRUCTURE: ${{ needs.structure.result }}',
            'CONTRACTS: ${{ needs.contracts.result }}',
            'CAPABILITIES: ${{ needs.capabilities.result }}',
            'SECRETS_SCAN: ${{ needs.secrets-scan.result }}',
            'BRANCH_NAME: ${{ needs.branch-name.result }}',
            'TEST: ${{ needs.test.result }}',
        )
        for expression in expressions:
            with self.subTest(expression=expression):
                self.assertIn(expression, self.workflow)

    def test_production_gate_runs_after_failed_readiness_checks(self):
        self.assertIn("if: always() && github.base_ref == 'main'", self.workflow)
        self.assertIn('if [ "$CORE_GATE" != "success" ] || [ "$CHECKLIST" != "success" ] || [ "$USER_GUIDE" != "success" ]; then', self.workflow)

    def test_production_checklist_uses_markdown_parser_not_raw_grep(self):
        self.assertIn("run: python scripts/ci/check_production_checklist.py --file PRODUCTION_CHECKLIST.md", self.workflow)
        self.assertNotIn('grep -c "\\[ \\]" PRODUCTION_CHECKLIST.md', self.workflow)


if __name__ == "__main__":
    unittest.main()
