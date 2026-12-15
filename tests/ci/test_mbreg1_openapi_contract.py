from __future__ import annotations

import copy
import sys
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "ci"))

from mbreg1_openapi_validator import (  # noqa: E402
    DuplicateYamlKeyError,
    load_and_validate,
    validate_openapi_document,
)

STRONG_ETAG_PATTERN = "^" + chr(34) + "[" + r"\x21" + r"\x23-\x7e" + r"\x80-\xff" + "]+" + chr(34) + "$"

def _with_strong_etag_patterns(spec):
    path = spec["paths"]["/v1/anchors/{scopeKey}"]
    headers = [
        path["get"]["responses"]["200"]["headers"]["ETag"],
        path["put"]["responses"]["200"]["headers"]["ETag"],
        path["put"]["responses"]["204"]["headers"]["ETag"],
    ]
    for header in headers:
        header.setdefault("schema", {})["pattern"] = STRONG_ETAG_PATTERN
    return spec


class Mbreg1OpenApiContractTests(unittest.TestCase):
    def setUp(self) -> None:
        self.spec_path = ROOT / "docs" / "specs" / "mbreg1-http-cas-anchor-v1.openapi.yaml"

    def test_current_anchor_contract_passes_full_validation(self) -> None:
        spec = load_and_validate(self.spec_path)
        self.assertEqual(spec["openapi"], "3.1.0")

    def test_duplicate_yaml_mapping_key_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "duplicate.yaml"
            path.write_text("openapi: 3.1.0\ninfo: {}\ninfo: {}\n", encoding="utf-8")
            with self.assertRaises(DuplicateYamlKeyError):
                load_and_validate(path)

    def test_semantically_incomplete_openapi_document_is_rejected(self) -> None:
        with self.assertRaises(Exception):
            validate_openapi_document({"openapi": "3.1.0"})

    def test_missing_conditional_write_precondition_is_rejected(self) -> None:
        spec = _with_strong_etag_patterns(yaml.safe_load(self.spec_path.read_text(encoding="utf-8")))
        parameters = spec["paths"]["/v1/anchors/{scopeKey}"]["put"]["parameters"]
        spec["paths"]["/v1/anchors/{scopeKey}"]["put"]["parameters"] = [
            parameter for parameter in parameters if parameter.get("name") != "If-Match"
        ]
        with self.assertRaisesRegex(ValueError, "PUT must require If-Match"):
            validate_openapi_document(spec, validate_semantics=False)

    def test_get_success_response_requires_a_strong_etag(self) -> None:
        spec = _with_strong_etag_patterns(yaml.safe_load(self.spec_path.read_text(encoding="utf-8")))
        spec["paths"]["/v1/anchors/{scopeKey}"]["get"]["responses"]["200"]["headers"]["ETag"]["schema"]["pattern"] = 'W/"weak"'
        with self.assertRaisesRegex(ValueError, "GET 200 must require a strong ETag"):
            validate_openapi_document(spec, validate_semantics=False)

    def test_put_success_responses_require_strong_etags(self) -> None:
        original = _with_strong_etag_patterns(yaml.safe_load(self.spec_path.read_text(encoding="utf-8")))
        for status in ("200", "204"):
            with self.subTest(status=status):
                spec = copy.deepcopy(original)
                del spec["paths"]["/v1/anchors/{scopeKey}"]["put"]["responses"][status]["headers"]["ETag"]["schema"]["pattern"]
                with self.assertRaisesRegex(ValueError, f"PUT {status} must require a strong ETag"):
                    validate_openapi_document(spec, validate_semantics=False)


    def test_redirects_and_put_missing_anchor_are_explicit(self) -> None:
        spec = yaml.safe_load(self.spec_path.read_text(encoding="utf-8"))
        path = spec["paths"]["/v1/anchors/{scopeKey}"]
        self.assertIn("3XX", path["get"]["responses"])
        self.assertIn("3XX", path["put"]["responses"])
        self.assertIn("404", path["put"]["responses"])
        self.assertIn("redirect", path["get"]["responses"]["3XX"]["description"].lower())
        self.assertIn("redirect", path["put"]["responses"]["3XX"]["description"].lower())
        self.assertIn("no write", path["put"]["responses"]["404"]["description"].lower())


if __name__ == "__main__":
    unittest.main()
