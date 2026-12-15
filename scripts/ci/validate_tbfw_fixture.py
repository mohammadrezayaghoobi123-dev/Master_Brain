from __future__ import annotations

import json
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[2]
SCHEMA_PATH = ROOT / "docs" / "security" / "mbreg1" / "tbfw-conformance-v1.schema.json"
FIXTURE_PATH = ROOT / "docs" / "security" / "mbreg1" / "tbfw-conformance-v1.json"


def main() -> int:
    try:
        from jsonschema import Draft202012Validator
    except ImportError:
        print("MISSING DEPENDENCY: install requirements-tbfw-schema.txt", file=sys.stderr)
        return 2

    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    fixture = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))

    Draft202012Validator.check_schema(schema)
    validator = Draft202012Validator(schema)
    if not isinstance(fixture, dict):
        errors = sorted(
            validator.iter_errors(fixture),
            key=lambda error: (list(map(str, error.absolute_path)), error.message),
        )
        for error in errors:
            location = "/".join(map(str, error.absolute_path)) or "<root>"
            print(f"SCHEMA ERROR at {location}: {error.message}", file=sys.stderr)
        return 1

    vectors = fixture.get("vectors")
    if not isinstance(vectors, list) or len(vectors) != 24:
        print("SEMANTIC ERROR: expected exactly 24 vectors", file=sys.stderr)
        return 1
    identifiers = [vector.get("id") for vector in vectors if isinstance(vector, dict)]
    if (
        len(identifiers) != len(vectors)
        or any(not isinstance(identifier, str) for identifier in identifiers)
        or len(set(identifiers)) != len(identifiers)
    ):
        print("SEMANTIC ERROR: expected 24 vectors with unique IDs (all IDs must be strings)", file=sys.stderr)
        return 1

    errors = sorted(
        validator.iter_errors(fixture),
        key=lambda error: (list(map(str, error.absolute_path)), error.message),
    )
    if errors:
        for error in errors:
            location = "/".join(map(str, error.absolute_path)) or "<root>"
            print(f"SCHEMA ERROR at {location}: {error.message}", file=sys.stderr)
        return 1
    mismatches = [
        vector["id"]
        for vector in vectors
        if vector["stimulus"]["kind"] != vector["scenario"]
    ]
    if mismatches:
        print(f"SEMANTIC ERROR: stimulus/scenario identity mismatch: {mismatches}", file=sys.stderr)
        return 1

    print(
        "PASS: JSON Schema 2020-12 valid; "
        f"{len(vectors)} closed, stimulus-complete vectors validated."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
