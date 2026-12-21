"""Strict source-profile validation and deterministic manifest projection."""

from __future__ import annotations

import re
from typing import Any
from pathlib import PurePosixPath


class SourceProfileError(ValueError):
    """Raised when source-profile policy does not exactly partition a manifest."""


def load_profile_manifest(
    manifest: dict[str, Any],
    policy: dict[str, Any],
    profile_name: str,
) -> tuple[dict[str, Any], list[str]]:
    """Return a verified source subset and whole equivalence groups only.

    The policy must partition every manifest source into exactly one of the
    public/private profiles and pin the same repository and immutable commit.
    Equivalence groups are retained only when every member belongs to the
    selected profile; otherwise the whole group is reported as excluded.
    """
    if not isinstance(manifest, dict) or type(manifest.get("schema_version")) is not int or manifest["schema_version"] != 1:
        raise SourceProfileError("manifest schema_version must be integer 1")
    if not isinstance(policy, dict) or type(policy.get("schema_version")) is not int or policy["schema_version"] != 1:
        raise SourceProfileError("source profile policy schema_version must be integer 1")
    if not isinstance(policy.get("policy_version"), str) or not policy["policy_version"].strip():
        raise SourceProfileError("source profile policy_version must be a non-empty string")
    if not isinstance(policy.get("manifest_path"), str) or not policy["manifest_path"].strip():
        raise SourceProfileError("source profile manifest_path must be a non-empty string")

    profiles = policy.get("profiles")
    if not isinstance(profiles, dict) or set(profiles) != {"public", "private"}:
        raise SourceProfileError("profiles must define exactly public and private")

    manifest_sources = manifest.get("sources")
    if not isinstance(manifest_sources, list) or not manifest_sources:
        raise SourceProfileError("manifest sources must be a non-empty list")
    manifest_by_id: dict[str, dict[str, Any]] = {}
    for source in manifest_sources:
        if not isinstance(source, dict):
            raise SourceProfileError("each manifest source must be an object")
        source_id = source.get("id")
        if not isinstance(source_id, str) or not source_id:
            raise SourceProfileError("each manifest source requires a non-empty id")
        if source_id in manifest_by_id:
            raise SourceProfileError(f"duplicate manifest source id: {source_id}")
        manifest_by_id[source_id] = source

    policy_by_profile: dict[str, dict[str, dict[str, str]]] = {}
    for name in ("public", "private"):
        profile = profiles[name]
        if not isinstance(profile, dict) or not isinstance(profile.get("sources"), list) or not profile["sources"]:
            raise SourceProfileError(f"profile {name} sources must be a non-empty list")
        records: dict[str, dict[str, str]] = {}
        for record in profile["sources"]:
            if not isinstance(record, dict):
                raise SourceProfileError(f"profile {name} source entries must be objects")
            source_id = record.get("id")
            repository = record.get("repository")
            commit = record.get("commit")
            if not isinstance(source_id, str) or not source_id:
                raise SourceProfileError(f"profile {name} source requires a non-empty id")
            if source_id in records:
                raise SourceProfileError(f"duplicate source id in {name} profile: {source_id}")
            if not isinstance(repository, str) or not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
                raise SourceProfileError(f"invalid repository for profile source {source_id}")
            if not isinstance(commit, str) or re.fullmatch(r"[0-9a-f]{40}", commit) is None:
                raise SourceProfileError(f"invalid immutable commit for profile source {source_id}")
            records[source_id] = {"repository": repository, "commit": commit}
        policy_by_profile[name] = records

    public_ids = set(policy_by_profile["public"])
    private_ids = set(policy_by_profile["private"])
    if public_ids & private_ids:
        raise SourceProfileError("public and private source profiles must be disjoint")
    policy_ids = public_ids | private_ids
    manifest_ids = set(manifest_by_id)
    missing = sorted(manifest_ids - policy_ids)
    unknown = sorted(policy_ids - manifest_ids)
    if missing:
        raise SourceProfileError(f"unclassified source IDs: {', '.join(missing)}")
    if unknown:
        raise SourceProfileError(f"unknown source IDs in policy: {', '.join(unknown)}")

    for name, records in policy_by_profile.items():
        for source_id, pin in records.items():
            source = manifest_by_id[source_id]
            if source.get("repository") != pin["repository"] or source.get("commit") != pin["commit"]:
                raise SourceProfileError(f"policy mismatch for source {source_id}")

    if profile_name not in ("public", "private"):
        raise SourceProfileError(f"unsupported source profile: {profile_name}")

    groups = manifest.get("equivalence_groups")
    if not isinstance(groups, list) or not groups:
        raise SourceProfileError("manifest equivalence_groups must be a non-empty list")

    selected_ids = set(policy_by_profile[profile_name])
    eligible_groups: list[dict[str, Any]] = []
    excluded_group_ids: list[str] = []
    seen_group_ids: set[str] = set()
    for group in groups:
        if not isinstance(group, dict):
            raise SourceProfileError("each equivalence group must be an object")
        group_id = group.get("id")
        if not isinstance(group_id, str) or not group_id:
            raise SourceProfileError("each equivalence group requires a non-empty id")
        if group_id in seen_group_ids:
            raise SourceProfileError(f"duplicate equivalence group id: {group_id}")
        seen_group_ids.add(group_id)
        members = group.get("members")
        if not isinstance(members, list) or len(members) < 2:
            raise SourceProfileError(f"equivalence group {group_id} requires at least two members")
        member_ids: list[str] = []
        seen_members: set[tuple[str, str]] = set()
        seen_repositories: set[str] = set()
        for member in members:
            if not isinstance(member, dict):
                raise SourceProfileError(f"invalid member in equivalence group {group_id}")
            member_id = member.get("source_id")
            if not isinstance(member_id, str) or not member_id:
                raise SourceProfileError(f"invalid source_id in equivalence group {group_id}")
            if member_id not in manifest_by_id:
                raise SourceProfileError(f"unknown source {member_id!r} in equivalence group {group_id}")
            member_path = member.get("path")
            if not isinstance(member_path, str) or not member_path:
                raise SourceProfileError(f"invalid member path in equivalence group {group_id}")
            relative = PurePosixPath(member_path)
            if (
                relative.is_absolute()
                or relative.as_posix() != member_path
                or any(part in ("", ".", "..") for part in relative.parts)
                or "\\\\" in member_path
                or "\\x00" in member_path
            ):
                raise SourceProfileError(f"unsafe member path in equivalence group {group_id}")
            key = (member_id, member_path)
            if key in seen_members:
                raise SourceProfileError(f"duplicate member {member_id}:{member_path} in {group_id}")
            seen_members.add(key)
            source = manifest_by_id[member_id]
            repository_key = str(source.get("repository", "")).casefold()
            if repository_key in seen_repositories:
                raise SourceProfileError(f"equivalence group {group_id} must span distinct repositories")
            seen_repositories.add(repository_key)
            source_files = source.get("files")
            if not isinstance(source_files, list) or not any(
                isinstance(item, dict) and item.get("path") == member_path for item in source_files
            ):
                raise SourceProfileError(f"unregistered member file {member_id}:{member_path} in {group_id}")
            member_ids.append(member_id)

        identity_field = group.get("identity_field", "protocol")
        identity_value = group.get("identity_value", group.get("protocol"))
        if not isinstance(identity_field, str) or not identity_field.strip():
            raise SourceProfileError(f"equivalence group {group_id} requires a non-empty identity field")
        if not isinstance(identity_value, str) or not identity_value.strip():
            raise SourceProfileError(f"equivalence group {group_id} requires a non-empty identity value")

        if all(member_id in selected_ids for member_id in member_ids):
            eligible_groups.append(group)
        else:
            excluded_group_ids.append(group_id)

    projected = dict(manifest)
    projected["sources"] = [source for source in manifest_sources if source["id"] in selected_ids]
    projected["equivalence_groups"] = eligible_groups
    return projected, excluded_group_ids
