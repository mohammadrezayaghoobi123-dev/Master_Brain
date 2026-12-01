import unittest
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = REPO_ROOT / ".github" / "workflows"


class WorkflowContractTests(unittest.TestCase):
    def test_feature_branch_pushes_are_included_in_root_ci(self):
        workflow = (WORKFLOWS / "ci.yml").read_text(encoding="utf-8")

        for branch in ("feature/**", "fix/**", "hotfix/**", "release/**", "agent/**"):
            with self.subTest(branch=branch):
                self.assertIn(f"'{branch}'", workflow)

    def test_root_test_job_has_no_job_level_hashfiles_condition(self):
        workflow = (WORKFLOWS / "ci.yml").read_text(encoding="utf-8")

        self.assertNotIn("if: hashFiles(", workflow)
        self.assertIn("id: root-project", workflow)
        self.assertIn("steps.root-project.outputs.present == 'true'", workflow)
        self.assertIn('if [ "$TEST" != "success" ]; then', workflow)

    def test_root_aggregate_gates_are_fail_closed(self):
        workflow = (WORKFLOWS / "ci.yml").read_text(encoding="utf-8")

        self.assertIn('gate:\n    name: "CI Gate"\n    if: always()', workflow)
        self.assertIn("needs: [structure, contracts, capabilities, secrets-scan, branch-name, test]", workflow)
        self.assertIn("if: always() && github.base_ref == 'main'", workflow)
        self.assertIn("CHECKLIST: " + "$" + "{{ needs.production-checklist.result }}", workflow)
        self.assertIn("USER_GUIDE: " + "$" + "{{ needs.user-guide.result }}", workflow)

    def test_legacy_quality_gate_does_not_mask_failure(self):
        workflow = (WORKFLOWS / "quality-gate.yml").read_text(encoding="utf-8")

        self.assertNotIn("|| true", workflow)
        self.assertIn("python3 scripts/quality_gate.py --ci", workflow)
        self.assertIn("python3 scripts/ci/scan_secrets.py --root .", workflow)

    def test_org_policy_gate_requires_security_tests_and_release_check(self):
        workflow = (WORKFLOWS / "org_policy_enforce.yml").read_text(encoding="utf-8")

        self.assertIn('gate:\n    name: "ci:gate"\n    if: always()', workflow)
        for job in (
            "unit-tests",
            "secrets-scan",
            "quality-gate",
            "production-readiness",
        ):
            with self.subTest(job=job):
                self.assertIn(f"      - {job}", workflow)
        self.assertIn("if: github.base_ref == 'main'", workflow)


if __name__ == "__main__":
    unittest.main()
