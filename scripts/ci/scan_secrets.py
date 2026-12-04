#!/usr/bin/env python3
"""Fail-closed repository secret scanner. Never emits matched secret values."""

from __future__ import annotations

import argparse
import codecs
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable


@dataclass(frozen=True)
class Finding:
    path: str
    line: int
    rule: str


@dataclass(frozen=True)
class Rule:
    name: str
    pattern: re.Pattern[str]


RULES = (
    Rule("OPENROUTER_API_KEY", re.compile(r"\bsk-or-v1-[A-Za-z0-9_-]{20,}\b")),
    Rule("OPENAI_API_KEY", re.compile(r"\bsk-(?!or-v1-|ant-)[A-Za-z0-9_-]{20,}\b")),
    Rule("ANTHROPIC_API_KEY", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{20,}\b")),
    Rule("GITHUB_FINE_GRAINED_TOKEN", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b")),
    Rule("GITHUB_TOKEN", re.compile(r"\bgh[pousr]_[A-Za-z0-9_]{20,}\b")),
    Rule("GITLAB_TOKEN", re.compile(r"\bglpat-[A-Za-z0-9_-]{20,}\b")),
    Rule("SLACK_TOKEN", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{20,}\b")),
    Rule("AWS_ACCESS_KEY", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    Rule("PRIVATE_KEY", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
    Rule(
        "API_KEY_ASSIGNMENT",
        re.compile(
            r"\b(?:API_KEY|OPENROUTER_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY)"
            r"\s*[:=]\s*['\"]?([A-Za-z0-9_./+=-]{24,})"
        ),
    ),
)

SUPPORTED_SUFFIXES = {
    ".conf", ".cfg", ".crt", ".env", ".example", ".html", ".ini", ".js", ".json",
    ".jsx", ".key", ".md", ".mjs", ".pem", ".properties", ".py", ".rst", ".sh",
    ".sql", ".toml", ".ts", ".tsx", ".txt", ".xml", ".yaml", ".yml",
}
SUPPORTED_NAMES = {".npmrc", ".pypirc", "Dockerfile", "Makefile"}
EXCLUDED_DIRS = {
    ".git", ".hg", ".svn", ".venv", "venv", "node_modules", "vendor",
    "dist", "build", "coverage", ".cache", "__pycache__", ".worktrees",
}
MAX_FILE_BYTES = 5 * 1024 * 1024


def _is_placeholder_secret(value: str) -> bool:
    """Ignore unmistakable documentation placeholders, not realistic tokens."""
    normalized = value.strip().strip("\"'.,;:)")
    lowered = normalized.casefold()

    placeholder_values = {
        "placeholder",
        "example",
        "your_token",
        "your_token_here",
        "your-key",
        "your-key-here",
        "changeme",
        "change_me",
        "replace_me",
        "dummy",
    }
    if lowered in placeholder_values:
        return True

    payload = normalized[3:] if normalized.startswith("sk-") else normalized
    return len(payload) >= 20 and len(set(payload)) == 1


def scan_text(path: str, content: str) -> list[Finding]:
    """Return location and rule metadata only; never retain matching text."""
    findings: list[Finding] = []

    specific_rules = [rule for rule in RULES if rule.name != "API_KEY_ASSIGNMENT"]
    assignment_rule = next(
        (rule for rule in RULES if rule.name == "API_KEY_ASSIGNMENT"),
        None,
    )

    for line_number, line in enumerate(content.splitlines(), start=1):
        specific_rules_found: set[str] = set()

        for rule in specific_rules:
            for match in rule.pattern.finditer(line):
                if not _is_placeholder_secret(match.group(0)):
                    specific_rules_found.add(rule.name)

        if specific_rules_found:
            findings.extend(
                Finding(path=path, line=line_number, rule=rule_name)
                for rule_name in sorted(specific_rules_found)
            )
            continue

        # Generic assignment detection is a fallback and must not double-count
        # a provider-specific token already identified on this line.
        if assignment_rule is not None:
            for match in assignment_rule.pattern.finditer(line):
                candidate = match.group(1) if match.lastindex else match.group(0)
                if not _is_placeholder_secret(candidate):
                    findings.append(
                        Finding(
                            path=path,
                            line=line_number,
                            rule=assignment_rule.name,
                        )
                    )
                    break

    return findings


def is_supported_text_file(path: Path) -> bool:
    return (
        path.name.startswith(".env")
        or path.name in SUPPORTED_NAMES
        or path.suffix.lower() in SUPPORTED_SUFFIXES
    )


def _iter_files(root: Path) -> Iterable[Path]:
    for current, dirs, filenames in os.walk(root):
        dirs[:] = sorted(directory for directory in dirs if directory not in EXCLUDED_DIRS)
        for filename in sorted(filenames):
            path = Path(current) / filename
            if is_supported_text_file(path):
                yield path


def scan_repository(root: Path) -> list[Finding]:
    """Scan supported text files; unreadable or oversized files fail closed."""
    root = Path(root).resolve()
    if not root.is_dir():
        raise NotADirectoryError(f"Scan root is not a directory: {root}")

    findings: list[Finding] = []
    for path in _iter_files(root):
        relative_path = path.relative_to(root).as_posix()
        try:
            if path.stat().st_size > MAX_FILE_BYTES:
                findings.append(
                    Finding(path=relative_path, line=0, rule="UNSCANNED_FILE_TOO_LARGE")
                )
                continue
            raw = path.read_bytes()
        except OSError as exc:
            raise OSError(f"Could not inspect file: {relative_path}") from exc

        try:
            if raw.startswith((codecs.BOM_UTF32_LE, codecs.BOM_UTF32_BE)):
                content = raw.decode("utf-32")
            elif raw.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
                content = raw.decode("utf-16")
            elif raw.startswith(codecs.BOM_UTF8):
                content = raw.decode("utf-8-sig")
            elif b"\x00" in raw:
                findings.append(
                    Finding(path=relative_path, line=0, rule="UNSCANNED_FILE_CONTAINS_NUL")
                )
                continue
            else:
                content = raw.decode("utf-8")
        except UnicodeDecodeError:
            findings.append(
                Finding(path=relative_path, line=0, rule="UNSCANNED_FILE_INVALID_ENCODING")
            )
            continue

        findings.extend(scan_text(relative_path, content))

    return sorted(findings, key=lambda item: (item.path, item.line, item.rule))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    args = parser.parse_args(argv)

    try:
        findings = scan_repository(args.root)
    except OSError as exc:
        print(f"ERROR: Secret scan incomplete ({exc})")
        return 2

    if findings:
        print(f"FAIL: {len(findings)} potential credential finding(s). Values are redacted.")
        for finding in findings:
            print(f"{finding.path}:{finding.line}: {finding.rule}")
        return 1

    print("PASS: No configured secret patterns detected.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
