# Public Source Pin Gate — Architecture and Design Specification

**Status:** Approved design; implementation in progress — Public Gate verified on PR head `5990801a9b2bad3ce6bdb0f8dde0dafe15b6b44a`; Full Gate remains blocked by private repository visibility  
**Decision:** Split public source-pin verification from full cross-repository conformance  
**Target:** PR #52 — `feat/cross-repository-conformance-gate-20261215-main`  
**Design baseline:** Master_Brain HEAD `59d5a825119f74928323f7176c01a0d498809f12`  
**Manifest baseline:** `contracts/cross_repository_sources.json` blob `bf65c35166dfe0e39fa374aec54624d9b2f9ddce`  
**Date:** 2026-12-21

---

## 1. Executive decision

Introduce a dedicated **Public Source Pin Gate** job that verifies all explicitly classified public source snapshots without receiving or depending on the private Security Engine credential.

Keep the existing **Full Cross-Repository Conformance Gate** as a separate, authoritative, fail-closed job. It must continue to require access to every pinned private source and must continue to verify the complete manifest, including cross-public/private equivalence groups.

The two jobs share immutable source declarations but have separate execution and evidence boundaries.

A successful Public Source Pin Gate is evidence only for the public-source profile. It is not a full conformance result, does not waive private-source requirements, and cannot turn a failed or blocked full gate into PASS.

This is a structural isolation change, not a credential workaround.

## 2. Problem statement and root cause

At the design baseline, the workflow has a unit job and one full conformance job. The full conformance job performs the private Security Engine fixture access preflight before checking out the other pinned sources and invoking the verifier.

When that private preflight fails, all downstream source checkouts and full verification are skipped. Consequently, a private credential or repository-visibility failure prevents the same workflow run from producing independent evidence about public pins.

The root cause is an execution dependency between two logically separable evidence domains:

- Public repository identity and content integrity.
- Private repository access and complete cross-repository conformance.

The existing fail-closed behavior is correct for the full gate and must not be weakened. The defect is that public evidence is unnecessarily placed behind the private precondition.

## 3. Goals

1. Verify every source explicitly classified as public, even when the Actions credential for the private Security Engine repository is absent, invalid, expired, or unauthorized.
2. Verify immutable 40-character commit pins, repository origin, checkout HEAD, declared Git blob object IDs, and required text markers for every selected public source file.
3. Produce an independently visible result and machine-readable evidence for the public profile.
4. Preserve the existing full verifier's complete-manifest behavior and private-source preflight.
5. Prevent partial equivalence groups from being represented as fully verified.
6. Make source classification explicit, reviewable, deterministic, and fail-closed on drift.
7. Keep external repository contents data-only: no import, execution, or evaluation of checked-out source code.
8. Keep the change confined to PR #52; no merge, deployment, production mutation, secret change, or live resource mutation.

## 4. Non-goals

This design does not:

- Repair or replace `CROSS_REPO_READ_TOKEN`.
- Remove, skip, weaken, or downgrade the private Security Engine preflight in the full gate.
- Claim full cross-repository conformance when the private gate is blocked.
- Prove runtime behavioral equivalence, production deployment provenance, or live service topology.
- Execute code from pinned external repositories.
- Change the canonical source commits or declared file pins merely to make a check pass.
- Change Main/default branch, Production, Cloudflare resources, secrets, keys, migrations, or Actor Writes.
- Convert this workflow into a verified branch-protection requirement; that remains a separate governance decision.

## 5. Baseline source inventory and explicit classification

The baseline manifest contains 15 source IDs. The proposed public profile contains exactly the following 12 IDs; the private profile contains exactly three IDs.

### 5.1 Public profile — 12 source IDs

| Source ID | Repository | Pinned commit |
|---|---|---|
| `chat_gpt` | `mohammadrezayaghoobi123-dev/Chat-gpt` | `a7e11826759712d753f36623eeb2dbd3c2fd7aa0` |
| `mcp_hub_pr76_baseline` | `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` | `3bfbaff21089b09aa425736c17c3e37ad5b5610d` |
| `legacy_master_brain_backend_contract` | `mohammadrezayaghoobi123-dev/Master_Brain` | `1e693fca2824b90e64d470b5190321a45710c058` |
| `legacy_master_brain_postgres_runtime` | `mohammadrezayaghoobi123-dev/Master_Brain` | `489d086d38f46165084c7b6c5bf918be83f9fa0a` |
| `canonical_backend_contract` | `mohammadrezayaghoobi123-dev/The-Brain` | `b0fc8e1efa85616664beab6b9147fc7b26eff7a0` |
| `canonical_backend_runtime` | `mohammadrezayaghoobi123-dev/The-Brain` | `b0fc8e1efa85616664beab6b9147fc7b26eff7a0` |
| `canonical_hub_contract` | `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` | `379c35c98e9fbdc887b55a8e539393ad8147a89b` |
| `canonical_hub_runtime` | `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` | `379c35c98e9fbdc887b55a8e539393ad8147a89b` |
| `master_brain_tbfw` | `mohammadrezayaghoobi123-dev/Master_Brain` | `eae5594fabd3e9b0eb7a4a7849a3945ec0cb0349` |
| `chat_gpt_tbfw` | `mohammadrezayaghoobi123-dev/Chat-gpt` | `6f5d08af511326c8764a3441056a8a2afdd119f6` |
| `replay_registry_worker` | `mohammadrezayaghoobi123-dev/Chat-gpt` | `576e752ebb132384cdc75c1c7ecfabd707821c07` |
| `chat_gpt_staging_topology_gate` | `mohammadrezayaghoobi123-dev/Chat-gpt` | `9c9a6df30f476fa8336b2d790888a583c9c1b6a0` |

### 5.2 Private profile — 3 source IDs

| Source ID | Repository | Pinned commit |
|---|---|---|
| `security_engine` | `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `4ac79080344fff75d078b3205f5a05599f29bbda` |
| `security_engine_tbfw` | `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `6502b4f9357b65ea8bca5a3be519f99908a118d9` |
| `replay_registry_consumer` | `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `fac3bf72401e91982f4b11b40f72f498830dfcfd` |

These classifications are explicit policy declarations, not runtime guesses based on repository naming or whether a checkout happens to succeed.

### 5.3 Classification invariants

The profile policy must satisfy all of the following against the source manifest:

- Public IDs and private IDs are individually unique.
- The two sets are disjoint.
- Their union equals the complete set of manifest source IDs exactly.
- No unknown, missing, duplicate, or unclassified source ID is accepted.
- Each source ID maps to the same repository and immutable commit declared in the manifest.
- A newly added manifest source blocks profile validation until it is explicitly classified.
- Repository visibility is not inferred from an HTTP response or checkout outcome.

The exact inventory above is the baseline. Future pin updates must update the policy and tests through a reviewed change; they must not silently expand the public execution scope.

## 6. Equivalence-group semantics

The baseline manifest contains four equivalence groups:

1. `mbreg1-witness-checkpoint-v1-fixture`
2. `mbreg1-tbfw-conformance-v1-fixture`
3. `mbreg1-tbfw-conformance-v1-schema`
4. `mbreg1-tbfw-conformance-v1-source-manifest`

Every one of these groups contains at least one private source member. Therefore, none is eligible for complete evaluation in the current public profile.

Rules:

- A group is eligible for public-profile equivalence verification only when **all** its member source IDs are in the public profile.
- If any member is private or otherwise outside the selected profile, the entire group is marked `NOT_EVALUATED_PUBLIC_PROFILE`.
- A partial subset of a group must never be hashed or reported as proof of full group equivalence.
- Unknown source IDs or missing group members are policy/manifest errors, not reasons to silently omit the group.
- The full gate continues to evaluate all four groups against the complete manifest.

This preserves the distinction between verifying a public file's own identity and proving equality across a public/private boundary.

## 7. Proposed architecture

### 7.1 Workflow jobs

The workflow will expose three separately named jobs:

1. **Unit / Policy Tests** — validates the profile policy, projector/verifier behavior, workflow wiring, and regression constraints.
2. **Public Source Pin Gate** — checks out and verifies only the 12 explicitly classified public source IDs. It must not receive `CROSS_REPO_READ_TOKEN` or any private credential.
3. **Full Cross-Repository Conformance Gate** — retains the current private access preflight, checks out every source in the complete manifest, and runs full conformance.

The public job must not depend on the full conformance job. It may depend on the unit/policy test job so that unvalidated policy code is never used. The full job continues to depend on the unit/policy test job. The overall workflow remains failed/blocked when the full gate fails, even if the public job passes.

### 7.2 Public profile projection

Introduce a versioned, explicit source-profile policy file, proposed path:

`contracts/cross_repository_source_profiles.json`

It will define:

- A schema/version identifier.
- The manifest path it applies to.
- Explicit public source IDs.
- Explicit private source IDs.
- A deterministic profile identifier and policy version.

A deterministic projector will validate the exact partition and derive a temporary public-only manifest. It will retain only public source entries and only equivalence groups whose complete membership is public. Excluded groups will be enumerated in the public evidence report with their exclusion reason.

The projector must not mutate the checked-in full manifest. The full conformance job must continue to pass the original full manifest to the existing verifier.

Implementation should reuse the existing verifier for actual commit/origin/blob/marker checks. Do not fork or duplicate its security-sensitive verification logic. If the current verifier cannot consume a projected manifest without changing semantics, add a narrowly scoped profile-selection interface with a default behavior that remains full-manifest verification. The default must not become public-only.

### 7.3 Checkout isolation

- Use a unique checkout directory for every source ID, under a dedicated public-gate workspace root.
- Checkout exact immutable commit SHAs only.
- Pin every direct GitHub Action reference to a full commit SHA.
- Set `persist-credentials: false` for public source checkouts.
- Do not pass private secrets or tokens into the public job.
- Do not execute, import, install, or source external repository code.
- Verify repository origin and exact HEAD independently of the checkout action's success status.
- Prevent path overlap, path traversal, symlink escape, and inherited parent Git repository ambiguity.
- Keep the full job's existing checkout paths and private-token handling unchanged unless a separately reviewed change proves a necessary correction.

### 7.4 Evidence output

The Public Source Pin Gate should emit a machine-readable report and a concise CI summary containing:

- Profile ID and policy version.
- Manifest commit/blob identity used by the run.
- Selected public source IDs, repositories, commits, and checkout paths.
- Per-source origin and HEAD result.
- Per-file expected and observed Git blob IDs.
- Required-marker result for each declared marker set.
- Complete public-eligible equivalence-group results.
- Excluded equivalence groups and explicit reasons.
- Final public-profile status and verifier version/commit.

Do not place secret values, credential-bearing URLs, or private repository contents in the public artifact.

## 8. Result model and aggregation

Use the following evidence states consistently:

| State | Meaning |
|---|---|
| `PASS` | Every control required by the named profile passed. |
| `BLOCKED` | A required precondition for that profile was unavailable. |
| `UNKNOWN` | Evidence is insufficient to decide. |
| `CONTRADICTED` | Observed evidence conflicts with a pinned identity, blob, origin, commit, or required marker. |
| `NOT_EVALUATED` | A control is outside the profile's declared scope. |

The report must include the profile name with every status. A bare `PASS` without its profile is invalid.

Expected behavior when the public checks pass but the private credential preflight fails:

```text
PUBLIC_SOURCE_PINS: PASS
PUBLIC_SOURCES_VERIFIED: 12/12
PRIVATE_SOURCE_ACCESS: BLOCKED
FULL_CONFORMANCE: BLOCKED
EQUIVALENCE_GROUPS_PUBLIC_PROFILE: NOT_EVALUATED (4 groups)
OVERALL_CONFORMANCE: BLOCKED
```

This is an illustrative expected result, not an observed CI result.

Aggregation rules:

- Public PASS never implies Full PASS.
- Full PASS requires every source and every declared equivalence group in the full manifest to pass.
- Any full-gate private preflight failure keeps full conformance BLOCKED/failed.
- A contradiction in either profile is reported as a contradiction in that profile; it must not be hidden by another profile's success.
- `NOT_EVALUATED` must not be converted to PASS or counted as a verified equivalence group.
- The workflow's overall required conformance outcome remains non-success when Full Conformance is blocked or failed.

## 9. TDD and verification plan

Implementation must follow a recorded red/green/refactor sequence. Tests should exercise the policy and workflow contract, not merely assert that YAML contains a job name.

### 9.1 Public policy and partition tests

1. Exact baseline public set contains 12 IDs.
2. Exact baseline private set contains 3 IDs.
3. Public/private sets are disjoint.
4. Their union equals the manifest source set exactly.
5. Duplicate IDs fail.
6. Unknown IDs fail.
7. An unclassified newly added manifest source fails.
8. Repository/commit mismatch between policy and manifest fails.
9. Public Gate never checks out a private source ID.
10. Private source IDs never enter public-job secret or credential context.

### 9.2 Source integrity tests

11. Every public source checkout is pinned to the exact manifest commit.
12. Wrong checkout origin fails.
13. Wrong checkout HEAD fails.
14. Wrong Git blob ID fails.
15. Missing pinned file fails.
16. Missing required marker fails.
17. Unsafe or overlapping checkout paths fail.
18. Symlink/path traversal and inherited parent repository cases fail.
19. Public source content is read as data; external source code is never executed.

### 9.3 Equivalence-group tests

20. A group with all members public is evaluated normally.
21. A group with one private member is wholly excluded from public equivalence evaluation.
22. No partial group digest or equivalence PASS is emitted.
23. Every excluded group appears in the report with a reason.
24. Unknown group member IDs fail policy validation.
25. Full-profile equivalence behavior remains unchanged.

### 9.4 Workflow and aggregation tests

26. Public job is independent of the full conformance job.
27. Public job has no private token/secret reference.
28. Full job retains the private fixture preflight before private checkout.
29. Full job still checks out all 15 manifest sources.
30. Full job still invokes full-manifest verification.
31. Public PASS cannot satisfy or override Full Conformance.
32. Full private preflight failure does not suppress the Public Gate job.
33. The overall conformance result remains non-success when Full Conformance is blocked.
34. All direct action references remain pinned to full commit SHAs.
35. Public job does not upload private material or credentials in artifacts.

### 9.5 Regression and exact-head checks

- Existing cross-repository unit tests must remain green without reducing coverage.
- Existing full verifier tests must remain green.
- Workflow structure, source/profile inventory, checkout mapping, secret boundary, and action-pin checks must pass.
- Run `git diff --check` and applicable repository policy checks.
- Verify exact PR HEAD and exact workflow run SHA after push.
- Check Quality Gate, Runtime Build and Contract CI, PR Quality Checks, Organization Policy, Cross-Repository Unit, Public Source Pin Gate, Full Conformance Gate, and Full History Secret Scan separately.
- A successful unit job or Public Gate is not a substitute for Full Conformance.

## 10. Threat model and failure analysis

| Threat / failure | Required control | Failure outcome |
|---|---|---|
| Public/private misclassification | Exact disjoint partition of all manifest IDs | Policy validation fails |
| New source omitted from policy | Exact union invariant | Policy validation fails |
| Private source checked out by Public Gate | Explicit ID allowlist and workflow mapping tests | Public Gate fails |
| Credential leaks into public job | No secret mapping; isolated job | Workflow-policy test fails |
| Mutable branch substituted for commit | Full 40-character SHA pins | Source verification fails |
| Repository origin spoofed | Verify origin and exact checkout identity | Source verification fails |
| Blob drift or missing marker | Existing verifier | Source verification fails |
| Partial equivalence group | Whole-group eligibility rule | Group is NOT_EVALUATED |
| Public PASS masks private failure | Independent statuses and aggregate rule | Overall remains BLOCKED |
| External code executes in CI | Data-only inspection contract | Security acceptance fails |
| Artifact contains private data | Public-only evidence schema and content review | Artifact rejected |

## 11. Rollout and rollback

Rollout is limited to the PR branch:

1. Add this design specification.
2. Add the source-profile policy and tests in a later implementation commit.
3. Implement the Public Source Pin Gate as a new independent job.
4. Preserve the existing full job and compare its behavior before and after the change.
5. Require exact-head CI evidence before considering the implementation complete.

Rollback is removal/reversion of the new public-profile policy, projector, tests, and Public Gate job. The existing full conformance job and its private preflight must remain intact throughout rollback. No rollback operation may alter Main/default or Production.

## 12. Acceptance criteria

The design is implemented only when all conditions below are evidenced on the same exact PR HEAD:

- [ ] Explicit 12-public / 3-private partition validates exactly against the 15-source manifest.
- [ ] Public Gate runs without private credentials.
- [ ] Public Gate verifies every declared public commit, origin, file blob, and required marker.
- [ ] No private source is checked out or read by the Public Gate.
- [ ] All four current cross-boundary equivalence groups are explicitly NOT_EVALUATED in the public profile.
- [ ] Full Gate retains the private preflight and complete 15-source verification path.
- [ ] Public PASS cannot make Full or Overall Conformance PASS.
- [ ] TDD red/green evidence and regression tests pass.
- [ ] Exact-head CI and secret scan results are recorded.
- [ ] PR remains Draft/Open/Unmerged; no merge or deployment occurs.

## 13. Current evidence boundary

At the design baseline:

- PR #52 is Open, Draft, and Unmerged.
- The source manifest contains 15 immutable source IDs.
- The existing workflow checks the private Security Engine fixture before downstream source checkouts.
- The latest recorded exact-head run for the baseline had a passing 27/27 unit job and a full conformance job blocked at the private credential preflight.
- The Chat-gpt Staging topology source had independent read-back evidence of 13/13 declared Git blob IDs, but its checkout and verification were skipped in that full workflow run.
- No full cross-repository conformance PASS is established.

The above statements describe the historical design baseline. The implementation evidence below supersedes the future-tense status for the current PR head.

## 14. Decision record

**Approved direction:** Architecture A — independent Public Source Pin Gate plus unchanged Full Cross-Repository Conformance Gate.

**Implementation authorization:** The design was approved before implementation. Subsequent continuation instructions authorized execution of the implementation stage. This record now tracks implementation evidence and unresolved gates; it does not authorize merge, deployment, secret changes, or Production mutations.

**Explicitly prohibited:** bypassing private-source checks, weakening the full verifier, merging PR #52, changing Main/Production, changing secrets/keys, performing live migrations, deploying, or enabling Actor Writes.


## 15. Implementation evidence — 2026-12-21

**Exact PR head:** `5990801a9b2bad3ce6bdb0f8dde0dafe15b6b44a`  
**PR:** #52 — Open / Draft / Unmerged  
**Base:** `main` at `489d086d38f46165084c7b6c5bf918be83f9fa0a`

### 15.1 Public Source Pin Gate — PASS

Workflow run `50753119660`; job `156614475835`; artifact `17416804678` (`public-source-pin-evidence`).

- 12/12 public source IDs verified.
- 48/48 declared public files verified.
- 137/137 required text markers verified.
- Each public checkout's origin and exact HEAD were checked.
- Each expected Git blob ID matched the observed Git blob ID.
- 3 private source IDs were explicitly listed as excluded from the public profile.
- All 4 equivalence groups were `NOT_EVALUATED` because each crosses the public/private boundary; 0 groups were represented as verified.
- The report records verifier commit, manifest Git blob ID, source checkout paths, origin/HEAD comparisons, expected/observed file blobs, marker outcomes, excluded sources, and the profile scope limitation.
- The report explicitly states `overall_conformance=NOT_EVALUATED_BY_PUBLIC_PROFILE` and `private_source_access=NOT_EVALUATED_BY_PUBLIC_PROFILE`. Public PASS is not full conformance.

### 15.2 Unit and repository CI — PASS

On the same exact PR head:

- Cross-repository conformance unit suite: 33/33 passed.
- Runtime build, auth, and PostgreSQL contract CI: PASS.
- PR Quality Checks: PASS.
- Quality Gate: PASS; its repository secret scan reported `OK: Secrets scan complete`.
- Organization Policy: PASS.
- The standalone legacy `.github/workflows/ci.yml` push event produced no jobs because the feature branch is outside that workflow's configured push branches; it is not treated as a failed test result.
- No separate Full History Secret Scan result was present in the exact-head check set; do not claim that scan passed.

### 15.3 Full Cross-Repository Conformance — BLOCKED

The full job retains its private preflight and fails closed before private source checkout. The latest exact-head preflight attempted to read the Security Engine repository endpoint using the masked `CROSS_REPO_READ_TOKEN` and received `HTTP 404`.

Observed diagnostic:

```text
Security Engine repository is not readable; verify CROSS_REPO_READ_TOKEN,
private repository access, and Contents: Read permission.
```

The connected GitHub account was then independently checked with read-only repository operations:

- Repository metadata confirms `mohammadrezayaghoobi123-dev/master-brain-security-engine` exists, is private, and is visible to the connected account with Admin permission.
- All three private source IDs were fetched at their exact manifest commits.
- All 9/9 declared private files were read; all 9 expected Git blob IDs matched the observed blob IDs.
- All 20 declared required-text markers across those files were present.
- The Security Engine fixture commit, path, and blob were therefore independently validated; the manifest pins are not the cause of the Actions preflight failure.

This narrows the failing boundary to the credential used by GitHub Actions: `CROSS_REPO_READ_TOKEN` is not presenting the repository access that the linked GitHub account has. The secret value and its grants cannot be inspected from this workflow or this connector. The likely repair is to replace that repository secret with a fine-grained token (or GitHub App token) that is authorized for this exact private repository with `Contents: Read`. This remains a user-side credential operation; no secret was changed and no bypass was introduced.

### 15.3.1 Independent private-source and equivalence verification

Using the connected GitHub account (not the Actions secret), the three private source IDs were independently read at their exact manifest commits. All 9/9 files matched their expected Git blob IDs and all 20/20 required markers were present.

The four full-manifest equivalence groups were also fetched member-by-member across the public and private repositories. Results:

| Equivalence group | Members | Blob IDs | Byte equality | Identity |
|---|---:|---|---|---|
| `mbreg1-witness-checkpoint-v1-fixture` | 2 | 2/2 match | PASS | PASS |
| `mbreg1-tbfw-conformance-v1-fixture` | 3 | 3/3 match | PASS | PASS |
| `mbreg1-tbfw-conformance-v1-schema` | 3 | 3/3 match | PASS | PASS |
| `mbreg1-tbfw-conformance-v1-source-manifest` | 2 | 2/2 match | PASS | PASS |

Totals: 4/4 groups byte-identical; 10/10 member files matched their manifest blob IDs; all four group identity fields/values matched.

This is independent source-level evidence gathered through the connected GitHub account. It does **not** convert the failed GitHub Actions Full Gate into PASS: the full job still cannot execute its private checkout path using `CROSS_REPO_READ_TOKEN`, and the workflow remains BLOCKED until that credential boundary is repaired.

### 15.4 Current acceptance status

| Criterion | Status |
|---|---|
| Exact 12-public / 3-private partition | PASS |
| Public Gate independent of private credentials | PASS |
| All public commits, origins, files, blobs, and markers | PASS |
| No private source checkout in Public Gate | PASS |
| Four cross-boundary groups explicitly excluded | PASS |
| Full Gate private preflight preserved | PASS |
| Public PASS cannot override Full Conformance | PASS |
| TDD red/green and 33/33 unit tests | PASS |
| Exact-head Runtime / Quality / PR / Organization checks | PASS |
| Full History Secret Scan on this exact head | NOT OBSERVED |
| Independent private pins and all 4 equivalence groups | PASS (connected-account read verification) |\n| Credentialed Full Gate execution in GitHub Actions | BLOCKED |
| Full conformance / overall conformance | BLOCKED |

**No merge, deployment, Main/default-branch mutation, Production mutation, secret/key change, migration, or Actor Write occurred.**


## 16. Independent exact-head full conformance execution — 2026-12-21

**Master_Brain PR #52 HEAD:** `3c0135ced5428fc927a89b438cd43e55a4543908`  
**Execution host:** linked Windows 10 workstation through Remote Arc  
**Scope:** read-only source retrieval and local verification; no repository source or configuration was changed by this execution.

### 16.1 Credential-path diagnosis

- GitHub Actions repository secret inventory confirms that `CROSS_REPO_READ_TOKEN` exists; its recorded update timestamp is `2026-12-18T15:11:58Z`. The secret value is not readable through the available interfaces.
- The connected workstation's GitHub CLI is authenticated as the repository owner account with `repo` and `workflow` scopes.
- Read-only GitHub API calls through that CLI successfully resolved the exact private Security Engine commit `4ac79080344fff75d078b3205f5a05599f29bbda` and fixture blob `4efd74c8e741aa132eb96e50cc6ee22f4c72cd4f`.
- Therefore the repository and pinned fixture are readable through the workstation's authenticated GitHub identity, while the separate Actions secret still fails the workflow's repository preflight with HTTP 404. The secret's actual value/grants remain unobservable; no claim is made about its contents.

### 16.2 Independent full-manifest execution — PASS

All 15 source checkouts were created at their exact immutable manifest commits, including all three private source entries. The original verifier was then executed without modification:

```text
python scripts/ci/check_cross_repository_conformance.py --manifest contracts/cross_repository_sources.json --workspace .
```

Observed result:

- 15/15 source IDs: PASS (repository origin and exact HEAD).
- 57/57 declared files: PASS (Git blob identity and required markers).
- 4/4 cross-repository equivalence groups: PASS (byte equality and declared identity).
- Final verifier output: `CROSS-REPOSITORY CONFORMANCE: PASS`.
- `git diff --check`: PASS.

### 16.3 Exact-head regression suite — PASS

```text
python -m unittest discover -s tests/ci -p 'test_cross_repository_conformance.py' -v
```

Observed result: **33 tests passed**. The first attempted discovery path (`tests`) found zero tests; the corrected, repository-tracked path (`tests/ci`) ran the full 33-test suite successfully. The successful result is the latter only.

### 16.4 Interpretation and limits

This is a full local execution of the same checked-in verifier against the same 15 immutable sources. It closes the source-content and equivalence evidence gap independently of the Actions secret. It does **not** change the authoritative GitHub Actions result:

- Public Source Pin Gate: PASS.
- Local full-manifest verifier: PASS.
- GitHub Actions Full Conformance job: still BLOCKED at private repository preflight (HTTP 404).
- Overall workflow conformance status: BLOCKED until the Actions credential boundary is repaired and the exact-head workflow succeeds.

The local workstation's GitHub CLI credential was used only for read-only source retrieval. It was not copied into Actions, and no secret was replaced or created. No workflow bypass, merge, Main/default-branch mutation, Production mutation, deployment, migration, key change, or Actor Write occurred.


### 16.5 GitHub Actions exact-head checks after the evidence commit

The evidence commit `1600a17df36713fb9117be4add6d6f790be0b3c1` triggered a new pull-request workflow set:

| Check | Run | Result |
|---|---:|---|
| PR Quality Checks | 50756668197 | PASS |
| Organization Policy | 50756668202 | PASS |
| Quality Gate | 50756668257 | PASS |
| Runtime Build and Contract CI | 50756668385 | PASS |
| Full Cross-Repository Conformance Gate | 50756668236 | BLOCKED |
| Full Gate unit job | 156625838459 | PASS |
| Public Source Pin Gate | 156626032830 | PASS |
| Public evidence artifact | 17418578220 | Present |

The Full Gate again failed at `Verify read access to pinned Security Engine fixture` with `gh: Not Found (HTTP 404)`; all downstream private checkouts and the full workflow verifier were skipped. The Public Gate independently checked out all of its declared public sources and uploaded its evidence artifact successfully.

The legacy `.github/workflows/ci.yml` also has a push-event record `50756658711` with conclusion `failure` but **zero jobs**. Its checked-in trigger only includes `main` and `staging`, while this PR head is on `feat/cross-repository-conformance-gate-20261215-main`. This is classified as **NO JOBS / NOT EXECUTED**, not as a test failure or a code-quality result.

At this exact head, the authoritative status remains: public verification PASS; independent local full-manifest verification PASS; GitHub Actions Full Conformance BLOCKED by the private credential preflight. PR #52 remains OPEN / DRAFT / UNMERGED.
