#!/usr/bin/env python3
"""Verify immutable cross-repository contract and vector conformance."""

from pathlib import Path


class ConformanceError(ValueError):
    """Raised when a pinned source or conformance group is invalid."""


def verify_manifest(manifest_path: Path, workspace_root: Path) -> list[str]:
    """Verify source commits, file object IDs, and equivalence groups."""
    raise NotImplementedError("cross-repository conformance verifier is not implemented")
