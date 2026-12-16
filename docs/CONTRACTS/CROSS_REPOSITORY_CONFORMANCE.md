# Cross-Repository Conformance Gate

## Purpose

This CI control verifies that selected protocol and contract artifacts are taken from immutable source commits and remain byte-identical across repositories. It is an evidence gate, not a deployment mechanism and not a substitute for runtime integration tests.

## Current conformance scope

The manifest, `contracts/cross_repository_sources.json`, currently pins:

| Source | Immutable commit | Artifact |
|---|---|---|
| `mohammadrezayaghoobi123-dev/Chat-gpt` | `a7e11826759712d753f36623eeb2dbd3c2fd7aa0` | Cloud Engineering Connector MBREG1 Witness checkpoint vector |
| `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `4ac79080344fff75d078b3205f5a05599f29bbda` | Security Engine MBREG1 Witness checkpoint fixture |
| `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` | `3bfbaff21089b09aa425736c17c3e37ad5b5610d` | API contract v1.2.0, `src/brain/client.ts`, and `src/types/index.ts` |
| `mohammadrezayaghoobi123-dev/Master_Brain` | `1e693fca2824b90e64d470b5190321a45710c058` | Backend API contract v1.2.0 |
| `mohammadrezayaghoobi123-dev/Master_Brain` | `489d086d38f46165084c7b6c5bf918be83f9fa0a` | Backend runtime and canonical BrainEntry migration |
| `mohammadrezayaghoobi123-dev/Master_Brain` | `eae5594fabd3e9b0eb7a4a7849a3945ec0cb0349` | TBFW conformance vector and schema |
| `mohammadrezayaghoobi123-dev/Chat-gpt` | `6f5d08af511326c8764a3441056a8a2afdd119f6` | TBFW conformance vector, schema, and source manifest |
| `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `6502b4f9357b65ea8bca5a3be519f99908a118d9` | TBFW conformance vector, schema, and source manifest |

The two MBREG1 vector files currently have the same Git blob object ID `4efd74c8e741aa132eb96e50cc6ee22f4c72cd4f`. The gate independently verifies:


The TBFW vector group is currently marked `SPECIFIED_NOT_EXECUTED` with 24 declared vectors. This gate verifies immutable pins, schema artifacts, and byte equality only; it does not execute those vectors or establish formal proof.1. The checkout HEAD equals the full commit SHA in the manifest.
2. Every declared file exists within its checkout and its Git blob object ID matches the manifest.
3. Checkout directories are canonical relative paths and may not overlap or nest; file paths reject traversal, noncanonical separators, and symlink escapes.
4. Members of each equivalence group are byte-identical.
5. Required contract markers are present in both Hub and Backend API contracts: version 1.2.0, `/api/brain/stats` nullability, explicit HTTP 501 semantic-search unavailability, and Idempotency-Key 409 conflict behavior.
6. The MBREG1 fixture parses as UTF-8 JSON without duplicate object members and declares the expected protocol identifier.

The verifier reads files only. It never imports or executes code from external repositories.

## CI credential boundary

Chat-gpt is public. Security Engine is private. GitHub's default repository-scoped `GITHUB_TOKEN` cannot be assumed to read another private repository.

Configure repository Actions secret `CROSS_REPO_READ_TOKEN` in **Master_Brain** with a fine-grained token or GitHub App installation token that has **Contents: read only** access to **master-brain-security-engine**. Do not grant write, administration, workflow, or organization permissions. The credential is used by the preflight Contents API request and the Security Engine checkout step. The checkout sets `persist-credentials: false`, so the credential is not retained in the checkout's local Git configuration.

Before checkout, the workflow requests the exact pinned Security Engine fixture through the GitHub Contents API. This proves that the configured credential can read the required file, rather than merely read repository metadata. The current `gh api --silent` preflight deliberately emits a generic failure message for API errors; it does not claim to distinguish HTTP 401, 403, and 404. The subsequent pinned checkout is the final verification. The workflow deliberately fails closed if this credential is absent or cannot read the pinned file. Unit tests run in a separate job and remain independently observable. Do not mark the overall conformance gate successful by skipping the private source.

## Updating pins safely

When an upstream protocol artifact intentionally changes:
1. Review the upstream PR and exact immutable commit.
2. Confirm the source file path and Git blob object ID from that exact commit.
3. Update the source commit and blob pin in the manifest together.
4. Update the corresponding immutable checkout SHA in the workflow.
5. Keep all source references on full 40-character commit IDs; never use branch names or tags.
6. Run the full workflow and review the exact-head evidence before accepting the change.

A changed vector or contract marker must be reviewed as a protocol/API change, not normalized or reformatted by this gate.

## Security and verification limits

- Git commit and blob IDs use Git's current SHA-1 object format; the verifier also prints a SHA-256 digest of each equivalence group's bytes for audit correlation.
- Commit pinning plus blob pinning protects against accidental drift and mutable-branch substitution. It is not a claim that SHA-1 is collision-resistant against a determined cryptographic attacker.
- Byte equality proves shared test-vector content only. It does not prove equivalent implementation behavior, independent deployment, key custody, provider durability, rollback resistance, or operational Witness trust-domain separation.
- This workflow is not yet a required branch-protection check. Required-check enforcement remains UNKNOWN until repository protection settings are independently verified.
