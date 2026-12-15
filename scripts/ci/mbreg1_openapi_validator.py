#!/usr/bin/env python3
"""Validate the MBREG1 HTTP CAS OpenAPI document strictly."""
from __future__ import annotations
import argparse
import sys
from pathlib import Path
from typing import Any
import yaml
from openapi_spec_validator import validate

class DuplicateYamlKeyError(ValueError):
    pass

class UniqueKeyLoader(yaml.SafeLoader):
    pass

def _construct_mapping(loader: UniqueKeyLoader, node: yaml.MappingNode, deep: bool = False) -> dict[Any, Any]:
    loader.flatten_mapping(node)
    result: dict[Any, Any] = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        try:
            duplicate = key in result
        except TypeError as exc:
            raise yaml.constructor.ConstructorError("while constructing a mapping", node.start_mark, "unhashable mapping key", key_node.start_mark) from exc
        if duplicate:
            raise DuplicateYamlKeyError(f"duplicate YAML key {key!r} at line {key_node.start_mark.line + 1}")
        result[key] = loader.construct_object(value_node, deep=deep)
    return result

UniqueKeyLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, _construct_mapping)

def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(f"MBREG1 contract invariant failed: {message}")

_STRONG_ETAG_PATTERN = '^"[' + r"\x21" + r"\x23-\x7e" + r"\x80-\xff" + ']+' + '"' + '$'

def _require_strong_etag_header(headers: dict[str, Any], status: str, operation: str) -> None:
    etag = headers.get("ETag", {})
    _require(etag.get("required") is True, f"{operation} {status} must require ETag")
    _require(etag.get("schema", {}).get("type") == "string" and etag.get("schema", {}).get("pattern") == _STRONG_ETAG_PATTERN, f"{operation} {status} must require a strong ETag")

def validate_mbreg1_invariants(spec: dict[str, Any]) -> None:
    _require(spec.get("openapi") == "3.1.0", "OpenAPI version must be exactly 3.1.0")
    bearer = spec.get("components", {}).get("securitySchemes", {}).get("bearerAuth", {})
    _require(bearer.get("type") == "http" and bearer.get("scheme") == "bearer", "bearerAuth must be HTTP bearer")
    _require(any("bearerAuth" in item for item in spec.get("security", [])), "global bearerAuth security is mandatory")
    path = spec.get("paths", {}).get("/v1/anchors/{scopeKey}")
    _require(isinstance(path, dict), "Anchor scope path is mandatory")
    scope = next((p for p in path.get("parameters", []) if p.get("name") == "scopeKey" and p.get("in") == "path"), None)
    _require(isinstance(scope, dict) and scope.get("required") is True, "scopeKey must be a required path parameter")
    get_200 = path.get("get", {}).get("responses", {}).get("200", {})
    _require_strong_etag_header(get_200.get("headers", {}), "200", "GET")
    put = path.get("put", {})
    if_match = next((p for p in put.get("parameters", []) if p.get("name", "").lower() == "if-match" and p.get("in") == "header"), None)
    _require(isinstance(if_match, dict) and if_match.get("required") is True, "PUT must require If-Match")
    _require(if_match.get("schema", {}).get("pattern") == _STRONG_ETAG_PATTERN, "If-Match must constrain callers to the exact strong-ETag pattern")
    _require(put.get("requestBody", {}).get("required") is True, "PUT requestBody must be required")
    for status in ("200", "204"):
        response = put.get("responses", {}).get(status, {})
        _require_strong_etag_header(response.get("headers", {}), status, "PUT")
    record = spec.get("components", {}).get("schemas", {}).get("AnchorRecord", {})
    _require(record.get("type") == "object" and record.get("additionalProperties") is False, "AnchorRecord must be a closed object")
    props = record.get("properties", {})
    required = {"protocol", "registryId", "trustDomain", "witnessId", "logId", "treeSize", "treeRootHash", "sequence", "revision", "checkpointDigest", "issuedAt"}
    _require(required.issubset(set(record.get("required", []))) and required.issubset(props), "AnchorRecord is missing mandatory fields")
    _require(props.get("protocol", {}).get("const") == "MBREG1", "AnchorRecord protocol must be MBREG1")
    for field in ("treeSize", "sequence", "revision"):
        schema = props.get(field, {})
        _require(schema.get("type") == "integer" and schema.get("minimum") == 0 and schema.get("maximum") == 9007199254740991, f"{field} must be a non-negative safe integer")
    for field in ("treeRootHash", "checkpointDigest"):
        _require(props.get(field, {}).get("pattern") == "^[0-9a-f]{64}$", f"{field} must be lowercase SHA-256 hex")

def validate_openapi_document(spec: dict[str, Any], *, validate_semantics: bool = True) -> None:
    if not isinstance(spec, dict):
        raise ValueError("OpenAPI document root must be a mapping")
    if validate_semantics:
        validate(spec)
    validate_mbreg1_invariants(spec)

def load_and_validate(path: str | Path) -> dict[str, Any]:
    with Path(path).open("r", encoding="utf-8") as handle:
        spec = yaml.load(handle, Loader=UniqueKeyLoader)
    validate_openapi_document(spec)
    return spec

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("openapi_file", type=Path)
    args = parser.parse_args()
    try:
        spec = load_and_validate(args.openapi_file)
    except Exception as exc:
        print(f"MBREG1 OpenAPI validation FAILED: {exc}", file=sys.stderr)
        return 1
    print(f"MBREG1 OpenAPI validation PASS (OpenAPI {spec['openapi']})")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
