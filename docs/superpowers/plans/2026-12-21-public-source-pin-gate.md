# Public Source Pin Gate Implementation Plan

> **For agentic workers:** Execute inline, task-by-task, with TDD and exact-head verification.

**Goal:** Add an independently runnable public-source pin verification job while preserving the complete private-source conformance gate unchanged and fail-closed.

**Architecture:** Add an explicit, versioned 12-public/3-private source profile policy; project a public-only manifest without partial equivalence groups; reuse the existing Git/blob verifier; run a credential-free public workflow job independently of the full private gate.

**Tech Stack:** Python 3.11, unittest, GitHub Actions YAML, actions/checkout pinned to full SHA.

**Spec:** `docs/CROSS_REPOSITORY_PUBLIC_GATE_DESIGN.md`

## Global Constraints

- Target branch: `feat/cross-repository-conformance-gate-20261215-main`.
- Do not merge PR #52 or deploy.
- Do not modify Main/default branch, Production, secrets, keys, live resources, migrations, or Actor Writes.
- Public Gate receives no private token and checks out only the 12 allowlisted public source IDs.
- Full Gate retains private preflight, all 15 source checkouts, original full manifest, and fail-closed behavior.
- Public PASS never implies Full or Overall PASS.
- No external checked-out source code may be executed.
- Every direct GitHub Action reference remains pinned to a full commit SHA.
- Every production behavior change follows a recorded RED → GREEN test cycle.

## Review Focus

- A manifest source added without policy classification must block policy validation.
- A public source whose repository or commit differs from policy must be rejected.
- A public-only profile with zero eligible equivalence groups must still verify source pins without treating groups as passed.
- A group with one private member must be excluded as a whole, never partially verified.
- A successful public job must not override a blocked full job or expose private credentials.

---

### Task 1: Source-profile policy and deterministic projection

**Files:**
- Create: `contracts/cross_repository_source_profiles.json`
- Create: `scripts/ci/cross_repository_source_profiles.py`
- Modify: `scripts/ci/check_cross_repository_conformance.py`
- Modify: `tests/ci/test_cross_repository_conformance.py`

**Interfaces:**
- Policy schema: `schema_version: 1`; `manifest_path`; `profiles.public.sources[]`; `profiles.private.sources[]`. Each source record contains exact `id`, `repository`, and 40-character `commit`.
- `load_profile_manifest(manifest: dict, policy: dict, profile_name: str) -> tuple[dict, list[str]]`
- The returned manifest contains only selected source records and only equivalence groups whose complete membership is selected. The returned list contains excluded group IDs.
- CLI adds `--profile {public,private}` and `--profile-policy PATH`; both are required together. Without these flags, the current full-manifest behavior is unchanged.
- Public profile permits zero eligible equivalence groups; full profile retains the existing non-empty group invariant.

**RED/GREEN steps:**
1. Add tests for exact 12/3 partition, disjointness, exact union, duplicate/unknown/unclassified IDs, repository/commit drift, whole-group exclusion, and zero eligible public groups.
2. Run `python -m unittest discover -s tests/ci -p "test_cross_repository_conformance.py" -v`; observe the new public-profile behavior fail for the expected missing CLI/policy behavior.
3. Implement policy validation and deterministic projection; do not duplicate the Git/blob verification algorithm.
4. Add CLI profile support that invokes the existing verifier on a temporary projected manifest and emits explicit `NOT_EVALUATED_PUBLIC_PROFILE` lines for excluded groups.
5. Run the same focused test command; verify the new tests pass and existing full-manifest tests remain green.

### Task 2: Independent credential-free Public Gate workflow

**Files:**
- Modify: `.github/workflows/cross-repository-conformance.yml`
- Modify: `tests/ci/test_cross_repository_conformance.py`

**Interfaces:**
- Add job `public-source-pins`, dependent on `unit` only; it must not depend on `conformance`.
- Checkout Master_Brain into `master-brain`.
- Checkout the 12 policy-selected sources at exact immutable commits under `public-gate/<manifest checkout_dir>`, with `persist-credentials: false`.
- Do not map `CROSS_REPO_READ_TOKEN` or any private credential into this job.
- Run the verifier with `--profile public --profile-policy master-brain/contracts/cross_repository_source_profiles.json --manifest master-brain/contracts/cross_repository_sources.json --workspace public-gate`.
- Existing `conformance` job remains full-manifest and retains private preflight and all 15 checkout pins.

**RED/GREEN steps:**
1. Add behavior-level workflow contract tests proving Public Gate is independent of Full Gate, has no private token, has exactly the 12 public checkout pins, and Full Gate still contains all 15 source pins and the private preflight.
2. Run the focused unittest command; observe failure because the Public Gate is absent.
3. Add the independent job and credential-free public checkouts; leave the full job's security boundary intact.
4. Run the focused unittest command and inspect the complete diff.

### Task 3: Evidence, policy checks, and exact-head CI

**Files:**
- Modify: `docs/CROSS_REPOSITORY_PUBLIC_GATE_DESIGN.md` only if implementation details require clarification.
- Modify: PR #52 body only after evidence exists.

**Steps:**
1. Run the full repository unit command used by the workflow.
2. Run YAML/workflow structure checks and `git diff --check` where available.
3. Push only to the existing PR branch and inspect exact-head CI, Public Gate, Full Gate, and Full History Secret Scan independently.
4. Confirm a Public Gate PASS cannot mask a Full Gate BLOCKED/FAIL.
5. Record exact SHA, run IDs, counts, and limitations. Do not claim live or full conformance unless the full gate actually passes.

## Commit boundaries

- Task 1: `feat(ci): add strict public source profile projection`
- Task 2: `ci: run public source pins independently of private conformance`
- Task 3: evidence-only follow-up if required.

## Completion contract

Implementation is not complete unless exact-head CI and secret-scan evidence are inspected, all source IDs are partitioned exactly, all four current equivalence groups are excluded from the public profile as a whole, and the full private gate remains fail-closed. PR remains Open/Draft/Unmerged.
