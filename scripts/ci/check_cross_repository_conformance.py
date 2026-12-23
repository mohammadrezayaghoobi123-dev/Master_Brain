#!/usr/bin/env python3
"""Verify immutable cross-repository contract and vector conformance.

The verifier is deliberately offline: CI checks out every source at an immutable
commit before this program runs. No source code from those repositories is
executed; only pinned files are read and compared.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import tempfile
from pathlib import Path, PurePosixPath
from urllib.parse import urlparse
from typing import Any

if __package__:
    from .cross_repository_source_profiles import SourceProfileError, load_profile_manifest
else:
    from cross_repository_source_profiles import SourceProfileError, load_profile_manifest


VERIFIER_VERSION = "1"


class ConformanceError(ValueError):
    """Raised when a pinned source or conformance group is invalid."""


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ConformanceError(f"duplicate JSON member: {key}")
        result[key] = value
    return result


def _load_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_unique_object)
    except ConformanceError:
        raise
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ConformanceError(f"cannot read valid UTF-8 JSON from {path}: {exc}") from exc


def _safe_relative_path(value: Any, label: str) -> PurePosixPath:
    if not isinstance(value, str) or not value:
        raise ConformanceError(f"{label} must be a non-empty relative path")
    path = PurePosixPath(value)
    if (
        not path.parts
        or path.is_absolute()
        or path.as_posix() != value
        or any(part in ("", ".", "..") for part in path.parts)
    ):
        raise ConformanceError(f"unsafe {label}: {value!r}")
    if "\\" in value or "\x00" in value:
        raise ConformanceError(f"unsafe {label}: {value!r}")
    return path


def _inside(base: Path, relative: PurePosixPath, label: str) -> Path:
    """Resolve a manifest path without following any symlink component."""
    resolved_base = base.resolve()
    candidate = resolved_base
    for part in relative.parts:
        candidate = candidate / part
        if candidate.is_symlink():
            raise ConformanceError(f"{label} contains a symlink: {relative}")

    candidate = candidate.resolve()
    try:
        candidate.relative_to(resolved_base)
    except ValueError as exc:
        raise ConformanceError(f"{label} escapes its checkout: {relative}") from exc
    return candidate


def _git_toplevel(checkout: Path) -> Path:
    """Return the Git worktree root and reject directories inherited from a parent repo."""
    import subprocess

    try:
        result = subprocess.run(
            ["git", "-C", str(checkout), "rev-parse", "--show-toplevel"],
            check=True,
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise ConformanceError(f"cannot determine Git top-level for {checkout}: {exc}") from exc

    top_level = Path(result.stdout.strip()).resolve()
    if top_level != checkout.resolve():
        raise ConformanceError(
            f"Git top-level mismatch for checkout {checkout}: discovered {top_level}"
        )
    return top_level


def _git_origin(checkout: Path) -> str:
    import subprocess

    try:
        result = subprocess.run(
            ["git", "-C", str(checkout), "remote", "get-url", "origin"],
            check=True,
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise ConformanceError(f"cannot determine Git origin for {checkout}: {exc}") from exc

    remote = result.stdout.strip()
    if remote.startswith("git@github.com:"):
        repository = remote.removeprefix("git@github.com:")
    else:
        parsed = urlparse(remote)
        if parsed.hostname != "github.com" or parsed.scheme not in ("https", "ssh"):
            raise ConformanceError(f"unsupported Git origin URL for {checkout}: {remote!r}")
        repository = parsed.path.lstrip("/")

    if repository.endswith(".git"):
        repository = repository[:-4]
    return repository.casefold()


def _git_head(checkout: Path) -> str:
    import subprocess

    try:
        result = subprocess.run(
            ["git", "-C", str(checkout), "rev-parse", "--verify", "HEAD"],
            check=True,
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise ConformanceError(f"cannot determine Git HEAD for {checkout}: {exc}") from exc
    return result.stdout.strip().lower()


def _git_blob_content(checkout: Path, relative: PurePosixPath) -> bytes:
    """Read canonical bytes from the pinned Git object, not platform-normalized worktree bytes."""
    import subprocess

    try:
        result = subprocess.run(
            ["git", "-C", str(checkout), "cat-file", "blob", f"HEAD:{relative.as_posix()}"],
            check=True,
            capture_output=True,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise ConformanceError(
            f"cannot read pinned Git blob {relative} from {checkout}: {exc}"
        ) from exc
    return result.stdout


def _git_blob_sha(content: bytes) -> str:
    header = b"blob " + str(len(content)).encode("ascii") + b"\0"
    return hashlib.sha1(header + content).hexdigest()


def _validate_sha(value: Any, label: str) -> str:
    if not isinstance(value, str) or re.fullmatch(r"[0-9a-f]{40}", value) is None:
        raise ConformanceError(f"{label} must be a lowercase 40-character Git SHA")
    return value


def verify_manifest(
    manifest_path: Path,
    workspace_root: Path,
    *,
    allow_empty_groups: bool = False,
    source_evidence: list[dict[str, Any]] | None = None,
    group_evidence: list[dict[str, Any]] | None = None,
) -> list[str]:
    """Verify every pinned checkout, file object ID, and byte-equivalence group."""
    manifest = _load_json(manifest_path)
    if (
        not isinstance(manifest, dict)
        or type(manifest.get("schema_version")) is not int
        or manifest["schema_version"] != 1
    ):
        raise ConformanceError("manifest schema_version must be integer 1")

    sources = manifest.get("sources")
    groups = manifest.get("equivalence_groups")
    if not isinstance(sources, list) or not sources:
        raise ConformanceError("manifest sources must be a non-empty list")
    if not isinstance(groups, list) or (not groups and not allow_empty_groups):
        raise ConformanceError("manifest equivalence_groups must be a non-empty list")

    root = workspace_root.resolve()
    source_by_id: dict[str, dict[str, Any]] = {}
    checkout_paths: list[PurePosixPath] = []
    file_bytes: dict[tuple[str, str], bytes] = {}
    output: list[str] = []

    for source in sources:
        if not isinstance(source, dict):
            raise ConformanceError("each source entry must be an object")
        source_id = source.get("id")
        if not isinstance(source_id, str) or not source_id:
            raise ConformanceError("each source requires a non-empty id")
        if source_id in source_by_id:
            raise ConformanceError(f"duplicate source id: {source_id}")

        repository = source.get("repository")
        if not isinstance(repository, str) or re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository) is None:
            raise ConformanceError(f"invalid repository for source {source_id}")
        expected_commit = _validate_sha(source.get("commit"), f"source {source_id} commit")
        checkout_relative = _safe_relative_path(source.get("checkout_dir"), "checkout_dir")
        if any(
            checkout_relative.parts[: len(existing.parts)] == existing.parts
            or existing.parts[: len(checkout_relative.parts)] == checkout_relative.parts
            for existing in checkout_paths
        ):
            raise ConformanceError(
                f"overlapping checkout directories: {checkout_relative.as_posix()}"
            )
        checkout_paths.append(checkout_relative)
        checkout = _inside(root, checkout_relative, "checkout_dir")
        if not checkout.is_dir():
            raise ConformanceError(f"checkout missing for {source_id}: {checkout}")

        _git_toplevel(checkout)
        actual_repository = _git_origin(checkout)
        if actual_repository != repository.casefold():
            raise ConformanceError(
                f"repository mismatch for {source_id}: expected {repository}, got {actual_repository}"
            )

        actual_commit = _git_head(checkout)
        if actual_commit != expected_commit:
            raise ConformanceError(
                f"commit mismatch for {source_id}: expected {expected_commit}, got {actual_commit}"
            )

        file_evidence: list[dict[str, Any]] = []
        files = source.get("files")
        if not isinstance(files, list) or not files:
            raise ConformanceError(f"source {source_id} files must be a non-empty list")
        seen_paths: set[str] = set()
        for item in files:
            if not isinstance(item, dict):
                raise ConformanceError(f"source {source_id} file entries must be objects")
            relative = _safe_relative_path(item.get("path"), f"{source_id} file path")
            relative_text = relative.as_posix()
            if relative_text in seen_paths:
                raise ConformanceError(f"duplicate file path for {source_id}: {relative_text}")
            seen_paths.add(relative_text)
            expected_blob = _validate_sha(item.get("git_blob_sha"), f"{source_id}:{relative_text} git_blob_sha")
            target = _inside(checkout, relative, f"{source_id} file path")
            if not target.is_file():
                raise ConformanceError(f"pinned file missing: {source_id}:{relative_text}")
            content = _git_blob_content(checkout, relative)
            actual_blob = _git_blob_sha(content)
            if actual_blob != expected_blob:
                raise ConformanceError(
                    f"blob mismatch for {source_id}:{relative_text}: expected {expected_blob}, got {actual_blob}"
                )

            required_text = item.get("required_text", [])
            if not isinstance(required_text, list) or any(
                not isinstance(marker, str) or not marker for marker in required_text
            ):
                raise ConformanceError(
                    f"required_text for {source_id}:{relative_text} must be a list of non-empty strings"
                )
            if required_text:
                try:
                    decoded = content.decode("utf-8")
                except UnicodeDecodeError as exc:
                    raise ConformanceError(
                        f"required-text file is not UTF-8: {source_id}:{relative_text}"
                    ) from exc
                for marker in required_text:
                    if marker not in decoded:
                        raise ConformanceError(
                            f"required text marker missing for {source_id}:{relative_text}: {marker!r}"
                        )

            marker_evidence = [{"value": marker, "status": "PASS"} for marker in required_text]
            file_evidence.append({
                "path": relative_text,
                "expected_git_blob_sha": expected_blob,
                "observed_git_blob_sha": actual_blob,
                "status": "PASS",
                "required_markers": marker_evidence,
            })
            file_bytes[(source_id, relative_text)] = content

        source_by_id[source_id] = source
        if source_evidence is not None:
            source_evidence.append({
                "id": source_id,
                "repository": repository,
                "checkout_path": checkout_relative.as_posix(),
                "origin": {
                    "expected": repository,
                    "observed": actual_repository,
                    "status": "PASS",
                },
                "head": {
                    "expected": expected_commit,
                    "observed": actual_commit,
                    "status": "PASS",
                },
                "status": "PASS",
                "files": file_evidence,
            })
        output.append(f"PIN PASS {source_id} {repository}@{actual_commit}")

    group_ids: set[str] = set()
    for group in groups:
        if not isinstance(group, dict):
            raise ConformanceError("each equivalence group must be an object")
        group_id = group.get("id")
        if not isinstance(group_id, str) or not group_id:
            raise ConformanceError("each equivalence group requires a non-empty id")
        if group_id in group_ids:
            raise ConformanceError(f"duplicate equivalence group id: {group_id}")
        group_ids.add(group_id)

        members = group.get("members")
        if not isinstance(members, list) or len(members) < 2:
            raise ConformanceError(f"equivalence group {group_id} requires at least two members")
        resolved_members: list[tuple[str, bytes]] = []
        seen_members: set[tuple[str, str]] = set()
        seen_repositories: set[str] = set()
        for member in members:
            if not isinstance(member, dict):
                raise ConformanceError(f"invalid member in equivalence group {group_id}")
            source_id = member.get("source_id")
            if not isinstance(source_id, str) or not source_id:
                raise ConformanceError(
                    f"member source_id must be a non-empty string in equivalence group {group_id}"
                )
            if source_id not in source_by_id:
                raise ConformanceError(f"unknown source {source_id!r} in equivalence group {group_id}")
            repository_key = source_by_id[source_id]["repository"].casefold()
            if repository_key in seen_repositories:
                raise ConformanceError(
                    f"equivalence group {group_id} must span distinct repositories"
                )
            seen_repositories.add(repository_key)
            relative = _safe_relative_path(member.get("path"), f"{group_id} member path").as_posix()
            key = (source_id, relative)
            if key in seen_members:
                raise ConformanceError(f"duplicate member {source_id}:{relative} in {group_id}")
            seen_members.add(key)
            if key not in file_bytes:
                raise ConformanceError(f"unregistered member file {source_id}:{relative} in {group_id}")
            resolved_members.append((source_id, file_bytes[key]))

        reference = resolved_members[0][1]
        for source_id, content in resolved_members[1:]:
            if content != reference:
                raise ConformanceError(
                    f"content differs in equivalence group {group_id} at member source {source_id}"
                )

        identity_field = group.get("identity_field", "protocol")
        if not isinstance(identity_field, str) or not identity_field.strip():
            raise ConformanceError(
                f"equivalence group {group_id} requires a non-empty identity field"
            )
        identity_value = group.get("identity_value", group.get("protocol"))
        if not isinstance(identity_value, str) or not identity_value.strip():
            raise ConformanceError(
                f"equivalence group {group_id} requires a non-empty protocol identifier"
                if "identity_value" not in group
                else f"equivalence group {group_id} requires a non-empty identity value"
            )
        try:
            parsed = json.loads(reference.decode("utf-8"), object_pairs_hook=_unique_object)
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ConformanceError(f"group {group_id} is not valid UTF-8 JSON: {exc}") from exc
        if not isinstance(parsed, dict) or parsed.get(identity_field) != identity_value:
            if identity_field == "protocol":
                message = f"protocol mismatch in {group_id}: expected {identity_value!r}"
            else:
                message = (
                    f"identity mismatch in {group_id}: expected "
                    f"{identity_field}={identity_value!r}"
                )
            raise ConformanceError(message)

        digest = hashlib.sha256(reference).hexdigest()
        if group_evidence is not None:
            group_evidence.append({
                "id": group_id,
                "status": "PASS",
                "sha256": digest,
                "member_count": len(resolved_members),
                "members": [
                    {"source_id": member["source_id"], "path": member["path"]}
                    for member in members
                ],
            })
        output.append(f"CONFORMANCE PASS {group_id} sha256={digest} members={len(resolved_members)}")

    return output


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--workspace", type=Path, default=Path("."))
    parser.add_argument("--profile", choices=("public", "private"))
    parser.add_argument("--profile-policy", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    temporary_manifest: Path | None = None
    temporary_report: Path | None = None
    try:
        if bool(args.profile) != bool(args.profile_policy):
            raise ConformanceError("--profile and --profile-policy must be supplied together")

        if args.profile:
            if args.report is None:
                raise ConformanceError("--report is required with --profile")
            if args.report.resolve() in {args.manifest.resolve(), args.profile_policy.resolve()}:
                raise ConformanceError("--report must not overwrite the manifest or profile policy")
            manifest = _load_json(args.manifest)
            policy = _load_json(args.profile_policy)
            if not isinstance(policy, dict) or not isinstance(policy.get("manifest_path"), str):
                raise SourceProfileError("source profile policy requires manifest_path")
            if Path(policy["manifest_path"]).resolve() != args.manifest.resolve():
                raise SourceProfileError("source profile policy manifest_path does not match --manifest")

            projected, excluded_groups = load_profile_manifest(manifest, policy, args.profile)
            with tempfile.NamedTemporaryFile(
                mode="w", encoding="utf-8", suffix=".json", delete=False
            ) as handle:
                json.dump(projected, handle, ensure_ascii=False)
                temporary_manifest = Path(handle.name)

            verified_sources: list[dict[str, Any]] = []
            verified_groups: list[dict[str, Any]] = []
            verification_lines = verify_manifest(
                temporary_manifest,
                args.workspace,
                allow_empty_groups=True,
                source_evidence=verified_sources,
                group_evidence=verified_groups,
            )
            for line in verification_lines:
                print(line)
            for group_id in excluded_groups:
                print(f"NOT_EVALUATED_{args.profile.upper()}_PROFILE {group_id}")

            verifier_commit = _git_head(Path(__file__).resolve().parents[2])
            manifest_bytes = args.manifest.read_bytes()
            selected_source_ids = {source["id"] for source in projected["sources"]}
            excluded_sources = [
                {
                    "id": source["id"],
                    "repository": source["repository"],
                    "commit": source["commit"],
                    "reason": "outside selected profile",
                }
                for source in manifest["sources"]
                if source["id"] not in selected_source_ids
            ]
            report = {
                "schema_version": 1,
                "profile": args.profile,
                "policy_version": policy["policy_version"],
                "status": "PASS",
                "scope_note": "Public profile only; this report does not establish full cross-repository conformance.",
                "overall_conformance": "NOT_EVALUATED_BY_PUBLIC_PROFILE",
                "private_source_access": "NOT_EVALUATED_BY_PUBLIC_PROFILE",
                "verifier": {
                    "version": VERIFIER_VERSION,
                    "commit": verifier_commit,
                },
                "manifest": {
                    "path": str(args.manifest),
                    "commit": verifier_commit,
                    "git_blob_sha": _git_blob_sha(manifest_bytes),
                    "sha256": hashlib.sha256(manifest_bytes).hexdigest(),
                },
                "policy": {
                    "path": str(args.profile_policy),
                    "sha256": hashlib.sha256(args.profile_policy.read_bytes()).hexdigest(),
                },
                "sources": verified_sources,
                "excluded_sources": excluded_sources,
                "equivalence_groups": {
                    "verified": verified_groups,
                    "not_evaluated": [
                        {
                            "id": group_id,
                            "reason": "contains source outside selected profile",
                        }
                        for group_id in excluded_groups
                    ],
                },
                "verification_output": verification_lines,
            }
            args.report.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(
                mode="w", encoding="utf-8", suffix=".json", dir=args.report.parent, delete=False
            ) as handle:
                json.dump(report, handle, ensure_ascii=False, indent=2, sort_keys=True)
                handle.write("\n")
                temporary_report = Path(handle.name)
            temporary_report.replace(args.report)
            temporary_report = None
            print(f"{args.profile.upper()} SOURCE PINS: PASS")
        else:
            for line in verify_manifest(args.manifest, args.workspace):
                print(line)
            print("CROSS-REPOSITORY CONFORMANCE: PASS")
    except (ConformanceError, SourceProfileError) as exc:
        print(f"CONFORMANCE FAIL: {exc}", file=sys.stderr)
        return 1
    finally:
        if temporary_manifest is not None:
            temporary_manifest.unlink(missing_ok=True)
        if temporary_report is not None:
            temporary_report.unlink(missing_ok=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
