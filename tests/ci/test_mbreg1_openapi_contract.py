from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "ci"))

from validate_mbreg1_openapi import (  # noqa: E402
    DuplicateYamlKeyError,
    load_and_validate,
    validate_openapi_document,
)


class Mbreg1OpenApiContractTests(unittest.TestCase):
    def test_current_anchor_contract_passes_full_validation(self) -> None:
        spec_path = ROOT / "docs" / "specs" / "mbreg1-http-cas-anchor-v1.openapi.yaml"
        spec = load_and_validate(spec_path)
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
        spec = {
            "openapi": "3.1.0",
            "info": {"title": "test", "version": "1"},
            "paths": {
                "/v1/anchors/{scopeKey}": {
                    "put": {
                        "parameters": [],
                        "requestBody": {"required": True, "content": {"application/json": {"schema": {"type": "object"}}}},
                        "responses": {"204": {"description": "ok"}},
                    }
                }
            },
            "components": {"schemas": {"AnchorRecord": {"type": "object"}}},
        }
        with self.assertRaises(ValueError):
            validate_openapi_document(spec, validate_semantics=False)


if __name__ == "__main__":
    unittest.main()
