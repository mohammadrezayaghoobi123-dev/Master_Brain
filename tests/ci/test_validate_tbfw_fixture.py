from __future__ import annotations

import contextlib
import copy
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
VALIDATOR_PATH = ROOT / "scripts" / "ci" / "validate_tbfw_fixture.py"
FIXTURE_PATH = ROOT / "docs" / "security" / "mbreg1" / "tbfw-conformance-v1.json"

spec = importlib.util.spec_from_file_location("tbfw_fixture_validator", VALIDATOR_PATH)
if spec is None or spec.loader is None:
    raise AssertionError(f"cannot load validator module: {VALIDATOR_PATH}")
validator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(validator)

try:
    import jsonschema  # noqa: F401
    JSONSCHEMA_AVAILABLE = True
except ImportError:
    JSONSCHEMA_AVAILABLE = False


@unittest.skipUnless(JSONSCHEMA_AVAILABLE, "jsonschema is installed in the dedicated schema-validation workflow")
class TbfwFixtureValidatorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))

    def run_with_fixture(self, fixture):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.json"
            path.write_text(json.dumps(fixture), encoding="utf-8")
            output = io.StringIO()
            errors = io.StringIO()
            with patch.object(validator, "FIXTURE_PATH", path):
                with contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
                    result = validator.main()
            return result, output.getvalue(), errors.getvalue()

    def test_real_fixture_passes(self):
        output = io.StringIO()
        errors = io.StringIO()
        with contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
            result = validator.main()
        self.assertEqual(0, result, errors.getvalue())
        self.assertIn("24 closed, stimulus-complete vectors validated", output.getvalue())

    def test_duplicate_vector_ids_are_rejected(self):
        fixture = copy.deepcopy(self.fixture)
        fixture["vectors"][1]["id"] = fixture["vectors"][0]["id"]
        result, _, errors = self.run_with_fixture(fixture)
        self.assertEqual(1, result)
        self.assertIn("unique IDs", errors)

    def test_scenario_stimulus_mismatch_is_rejected(self):
        fixture = copy.deepcopy(self.fixture)
        fixture["vectors"][0]["stimulus"]["kind"] = fixture["vectors"][1]["stimulus"]["kind"]
        result, _, errors = self.run_with_fixture(fixture)
        self.assertEqual(1, result)
        self.assertIn("stimulus/scenario identity mismatch", errors)

    def test_missing_stimulus_is_rejected_by_json_schema(self):
        fixture = copy.deepcopy(self.fixture)
        fixture["vectors"][0].pop("stimulus")
        result, _, errors = self.run_with_fixture(fixture)
        self.assertEqual(1, result)
        self.assertIn("stimulus", errors)

    def test_wrong_vector_count_is_rejected(self):
        fixture = copy.deepcopy(self.fixture)
        fixture["vectors"].pop()
        result, _, errors = self.run_with_fixture(fixture)
        self.assertEqual(1, result)
        self.assertIn("exactly 24 vectors", errors)


    def test_non_object_json_fixture_returns_schema_error(self):
        result, _, errors = self.run_with_fixture([])
        self.assertEqual(1, result)
        self.assertIn("SCHEMA ERROR at <root>", errors)


if __name__ == "__main__":
    unittest.main()
