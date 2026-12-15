#!/usr/bin/env python3
"""Strict structural and semantic validation for the MBREG1 HTTP CAS OpenAPI contract."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

import yaml
from openapi_spec_validator import validate


class DuplicateYamlKeyError(ValueError):
    """Raised when a YAML mapping repeats a key."""


class UniqueKeyLoader(yaml.SafeLoader):
    """Safe YAML loader that rejects duplicate mapping keys at every depth."""


def _construct_unique_mapping(
    loader: UniqueKeyLoader, node: yaml.MappingNode, deep: bool = False
) -> dict[Any, Any]:
    loader.flatten_mapping(node)
    mapping: dict[Any, Any] = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        try:
            duplicate = key in mapping
        except TypeError as exc:
            raise yaml.constructor.ConstructorError(
                "while constructing a mapping",
                node.start_mark,
                "found an unhashable mapping key",
                key_node.start_mark,
            ) from exc
        if duplicate:
            raise DuplicateYamlKeyError(
                f"duplicate YAML key {key!r} at line {key_node.start_mark.line + 1}"
            )
        mapping[key] = loader.construct_object(value_node, deep=deep)
    return mapping


UniqueKeyLoader.add_constructor(
    yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _construct_unique_mapping
)


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(f"MBREG1 contract invariant failed: {message}")


def validate_mbreg1_contract(spec: dict[str, Any]) -> None:
    """Enforce MBREG1-specific invariants that generic OpenAPI validation cannot express."""
    _require(spec.get("openapi") == "3.1.0", "OpenAPI version must be exactly 3.1.0")

    security_schemes = spec.get("components", {}).get("securitySchemes", {})
    bearer = security_schemes.get("bearerAuth", {})
    _require(
        bearer.get("type") == "http" and bearer.get("scheme") == "bearer",
        "bearerAuth must be an HTTP bearer security scheme",
    )
    _require(
        any("bearerAuth" in requirement for requirement in spec.get("security", [])),
        "global bearerAuth security requirement is mandatory",
    )

    path = spec.get("paths", {}).get("/v1/anchors/{scopeKey}")
    _require(isinstance(path, dict), "Anchor scope path is mandatory")
    path_parameters = path.get("parameters", [])
    scope_parameter = next(
        (
            parameter
            for parameter in path_parameters
            if parameter.get("name") == "scopeKey" and parameter.get("in") == "path"
        ),
        None,
    )
    _require(
        isinstance(scope_parameter, dict) and scope_parameter.get("required") is True,
        "scopeKey must be a required path parameter",
    )

    get_operation = path.get("get", {})
    get_200 = get_operation.get("responses", {}).get("200", {})
    get_etag = get_200.get("headers", {}).get("ETag", {})
    _require(get_etag.get("required") is True, "GET 200 must require an ETag response header")

    put_operation = path.get("put", {})
    put_parameters = put_operation.get("parameters", [])
    if_match = next(
        (
            parameter
            for parameter in put_parameters
            if parameter.get("name", "").lower() == "if-match"
            and parameter.get("in") == "header"
        ),
        None,
    )
    _require(
        isinstance(if_match, dict) and if_match.get("required") is True,
        "PUT must require the If-Match header",
    )
    etag_pattern = if_match.get("schema", {}).get("pattern", "")
    _require(
        isinstance(etag_pattern, str)
        and etag_pattern.startswith('^"[')
        and r"\x21" in etag_pattern
        and r"\x23-\x7e" in etag_pattern
        and r"\x80-\xff" in etag_pattern
        and etag_pattern.endswith(']+"$'),
        "If-Match must constrain callers to a strong ETag",
    )
    _require(
        put_operation.get("requestBody", {}).get("required") is True,
        "PUT requestBody must be required",
    )

    put_responses = put_operation.get("responses", {})
    for status in ("200", "204"):
        etag = put_responses.get(status, {}).get("headers", {}).get("ETag", {})
        _require(etag.get("required") is True, f"PUT {status} must require a new ETag")

    anchor_record = spec.get("components", {}).get("schemas", {}).get("AnchorRecord", {})
    _require(
        anchor_record.get("type") == "object"
        and anchor_record.get("additionalProperties") is False,
        "AnchorRecord must be a closed object schema",
    )
    required_fields = set(anchor_record.get("required", []))
    required_fields.update(
        {
            "protocol",
            "registryId",
            "trustDomain",
            "witnessId",
            "logId",
            "treeSize",
            "treeRootHash",
            "sequence",
            "revision",
            "checkpointDigest",
            "issuedAt",
        }
    )
    properties = anchor_record.get("properties", {})
    _require(
        required_fields.issubset(properties),
        "AnchorRecord is missing one or more mandatory properties",
    )
    _require(
        properties.get("protocol", {}).get("const") == "MBREG1",
        "AnchorRecord protocol must be constant MBREG1",
    )
    for field in ("treeSize", "sequence", "revision"):
        schema = properties.get(field, {})
        _require(
            schema.get("type") == "integer"
            and schema.get("minimum") == 0
            and schema.get("maximum") == 9007199254740991,
            f"{field} must be a non-negative JavaScript-safe integer",
        )
    for field in ("treeRootHash", "checkpointDigest"):
        _require(
            properties.get(field, {}).get("pattern") == r"^[0-9a-f]{64}$",
            f"{field} must be a lowercase SHA-256 hex digest",
        )


def validate_openapi_document(
    spec: dict[str, Any], *, validate_semantics: bool = True
) -> None:
    if not isinstance(spec, dict):
        raise ValueError("OpenAPI document root must be a mapping")
    if validate_semantics:
        validate(spec)
    validate_mbreg1_contract(spec)


def load_and_validate(path: str | Path) -> dict[str, Any]:
    source = Path(path)
    with source.open("r", encoding="utf-8") as handle:
        spec = yaml.load(handle, Loader=UniqueKeyLoader)
    validate_openapi_document(spec)
    return spec


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("openapi_file", type=Path)
    args = parser.parse_args()
    try:
        spec = load_and_validate(args.openapi_file)
    except Exception as exc:  # noqa: BLE001 - CLI must report validation failures uniformly.
        print(f"MBREG1 OpenAPI validation FAILED: {exc}", file=sys.stderr)
        return 1
    print(
        "MBREG1 OpenAPI validation PASS "
        f"(OpenAPI {spec['openapi']}; path=/v1/anchors/{{scopeKey}})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
,
        "If-Match must constrain callers to a strong ETag",
    )
    _require(
        put_operation.get("requestBody", {}).get("required") is True,
        "PUT requestBody must be required",
    )

    put_responses = put_operation.get("responses", {})
    for status in ("200", "204"):
        etag = put_responses.get(status, {}).get("headers", {}).get("ETag", {})
        _require(etag.get("required") is True, f"PUT {status} must require a new ETag")

    anchor_record = spec.get("components", {}).get("schemas", {}).get("AnchorRecord", {})
    _require(
        anchor_record.get("type") == "object"
        and anchor_record.get("additionalProperties") is False,
        "AnchorRecord must be a closed object schema",
    )
    required_fields = set(anchor_record.get("required", []))
    required_fields.update(
        {
            "protocol",
            "registryId",
            "trustDomain",
            "witnessId",
            "logId",
            "treeSize",
            "treeRootHash",
            "sequence",
            "revision",
            "checkpointDigest",
            "issuedAt",
        }
    )
    properties = anchor_record.get("properties", {})
    _require(
        required_fields.issubset(properties),
        "AnchorRecord is missing one or more mandatory properties",
    )
    _require(
        properties.get("protocol", {}).get("const") == "MBREG1",
        "AnchorRecord protocol must be constant MBREG1",
    )
    for field in ("treeSize", "sequence", "revision"):
        schema = properties.get(field, {})
        _require(
            schema.get("type") == "integer"
            and schema.get("minimum") == 0
            and schema.get("maximum") == 9007199254740991,
            f"{field} must be a non-negative JavaScript-safe integer",
        )
    for field in ("treeRootHash", "checkpointDigest"):
        _require(
            properties.get(field, {}).get("pattern") == r"^[0-9a-f]{64}$",
            f"{field} must be a lowercase SHA-256 hex digest",
        )


def validate_openapi_document(
    spec: dict[str, Any], *, validate_semantics: bool = True
) -> None:
    if not isinstance(spec, dict):
        raise ValueError("OpenAPI document root must be a mapping")
    if validate_semantics:
        validate(spec)
    validate_mbreg1_contract(spec)


def load_and_validate(path: str | Path) -> dict[str, Any]:
    source = Path(path)
    with source.open("r", encoding="utf-8") as handle:
        spec = yaml.load(handle, Loader=UniqueKeyLoader)
    validate_openapi_document(spec)
    return spec


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("openapi_file", type=Path)
    args = parser.parse_args()
    try:
        spec = load_and_validate(args.openapi_file)
    except Exception as exc:  # noqa: BLE001 - CLI must report validation failures uniformly.
        print(f"MBREG1 OpenAPI validation FAILED: {exc}", file=sys.stderr)
        return 1
    print(
        "MBREG1 OpenAPI validation PASS "
        f"(OpenAPI {spec['openapi']}; path=/v1/anchors/{{scopeKey}})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
