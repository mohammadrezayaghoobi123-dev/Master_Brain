# Cross-Repository Conformance Gate

## Purpose

This CI control verifies that selected protocol and contract artifacts are taken from immutable source commits and remain byte-identical across repositories. It is an evidence gate, not a deployment mechanism and not a substitute for runtime integration tests.

## Current conformance scope

The initial manifest, `contracts/cross_repository_sources.json`, pins:

| Source | Immutable commit | Artifact |
|---|---|---|
| `mohammadrezayaghoobi123-dev/Chat-gpt` | `b7975b56af475b9aa015b4f0b754729e61039e06` | Cloud Engineering Connector MBREG1 vector |
| `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `8096f02cea7cff13052065cdfd16fdf48610cf99` | Security Engine MBREG1 fixture |

Both source files currently have Git blob object ID `4efd74c8e741aa132eb96e50cc6ee22f4c72cd4f`. The gate independently verifies:
1. The checkout HEAD equals the full commit SHA in the manifest.
2. Every declared file exists within its checkout and its Git blob object ID matches the manifest.
3. Members of each equivalence group are byte-identical.
4. The MBREG1 fixture parses as UTF-8 JSON without duplicate object members and declares the expected protocol identifier.

The verifier reads files only. It never imports or executes code from external repositories.

## CI credential boundary

Chat-gpt is public. Security Engine is private. GitHub's default repository-scoped `GITHUB_TOKEN` cannot be assumed to read another private repository.

Configure repository Actions secret `CROSS_REPO_READ_TOKEN` in **Master_Brain** with a fine-grained token or GitHub App installation token that has **Contents: read only** access to **master-brain-security-engine**. Do not grant write, administration, workflow, or organization permissions. The token is used only by the Security Engine checkout step and is not persisted by `actions/checkout`.

The workflow deliberately fails closed if this credential is absent. Unit tests run in a separate job and remain independently observable. Do not mark the overall conformance gate successful by skipping the private source.

## Updating pins safely

When an upstream protocol artifact intentionally changes:
1. Review the upstream PR and exact immutable commit.
2. Confirm the source file path and Git blob object ID from that exact commit.
3. Update the source commit and blob pin in the manifest together.
4. Update the corresponding immutable checkout SHA in the workflow.
5. Keep all source references on full 40-character commit IDs; never use branch names or tags.
6. Run the full workflow and review the exact-head evidence before accepting the change.

A changed vector must be reviewed as a protocol change, not normalized or reformatted by this gate.

## Security and verification limits

- Git commit and blob IDs use Git's current SHA-1 object format; the verifier also prints a SHA-256 digest of each equivalence group's bytes for audit correlation.
- Commit pinning plus blob pinning protects against accidental drift and mutable-branch substitution. It is not a claim that SHA-1 is collision-resistant against a determined cryptographic attacker.
- Byte equality proves shared test-vector content only. It does not prove equivalent implementation behavior, independent deployment, key custody, provider durability, rollback resistance, or operational Witness trust-domain separation.
- This workflow is not yet a required branch-protection check. Required-check enforcement remains UNKNOWN until repository protection settings are independently verified.
