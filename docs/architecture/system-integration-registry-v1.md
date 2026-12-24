# System Integration Registry v1 — Draft

**Status:** PROPOSED / INCOMPLETE  
**Authority:** This document is an evidence index, not runtime authority, deployment approval, or a replacement for repository-owned contracts.  
**Baseline:** Created from the repository's current `main` documentation and the explicitly recorded cross-repository evidence available on 2026-12-24.

## 1. Purpose

Establish one auditable index of system components, their bounded responsibilities, source repositories, immutable evidence pins, interface contracts, verification state, and unresolved dependencies.

The registry MUST NOT infer that two repositories are integrated merely because both have passing independent CI. Integration requires an exact producer/consumer pair, an executable contract test, and evidence bound to both immutable source revisions.

## 2. Classification vocabulary

- `VERIFIED_SOURCE`: source artifact and immutable revision were directly inspected.
- `VERIFIED_CI`: CI passed for the exact stated revision.
- `VERIFIED_INTEGRATION_CI`: an executable cross-component test passed against the exact stated revisions.
- `OBSERVED_DEPLOYMENT`: live provider reports a deployment/version; this alone does not prove runtime behavior or source equivalence.
- `BLOCKED`: a known prerequisite prevents the intended path.
- `UNKNOWN`: evidence is absent, stale, ambiguous, or insufficient.
- `PROPOSED`: design only; not an approved runtime contract.

Never promote `UNKNOWN` to pass. Never infer live readiness from source or CI alone.

## 3. Initial component inventory

| Component | Repository | Bounded responsibility | Evidence / pin | Current classification |
|---|---|---|---|---|
| Governance and policy root | `mohammadrezayaghoobi123-dev/Master_Brain` | Policies, templates, CI enforcement, standards and architecture index; not a deployable runtime service | Main files: `README.md` blob `188329ca0f41dc4ea2ffdaa562234f64de91130a`; `docs/PROJECT_BRIEF.md` blob `5bad09e333f9ff47b447fba166159b805a7590b3`; `capabilities.yml` blob `b851cda8ae4a7f67a8021e4a811803352476ca28` | `VERIFIED_SOURCE`; capability inventory incomplete |
| MCP Hub | `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` | MCP-facing orchestration/client and UNKNOWN reconciliation boundary | PR #96 head `d033342c45cee0178f34970418cfcbf4c1eb0a84` | `VERIFIED_INTEGRATION_CI` with Backend PR #12 for the specific terminalization path |
| Brain Backend | `mohammadrezayaghoobi123-dev/The-Brain` | Brain receipt storage/resolution and operation terminalization API | PR #12 head `c7f1228c32015e8b0194279d7ea47d7ceb30fdf8`; separate schema-v7 candidate `80d29754c0e44e5f0a1703d7f280de2b15603015` | PR #12 `VERIFIED_CI`; schema-v7 candidate `VERIFIED_CI`; live deployment UNKNOWN |
| Cloud engineering connector | `mohammadrezayaghoobi123-dev/Chat-gpt` | Cloud control-plane connector and Worker-facing tools; exact runtime composition must be mapped per deployment | Repository contains Dashboard, Ledger, TenantDirectory, Scheduler and Executor areas; exact current source pins require a separate inventory | `UNKNOWN` at system-composition level |
| Security Engine | `mohammadrezayaghoobi123-dev/master-brain-security-engine` | Security / witness / TBFW authority candidate | Private-source conformance gate in Master_Brain PR #52 has historically failed closed at credential/read preflight; latest exact source pin must be refreshed | `BLOCKED` for full cross-repository conformance; runtime integration UNKNOWN |
| Replay Registry Staging Worker | Cloudflare Worker `master-brain-cloud-agent-replay-staging` | Replay Registry staging surface | Deployment `69106c40-5497-4408-8171-63f0fb512a67`; Version `24c0cda9-3b28-46a7-8466-ccd7926c9b03`; annotation references Chat-gpt PR #755 head `2548daf3adacb4a3954c12e57fea2e2bf72dd26b` | `OBSERVED_DEPLOYMENT`; authenticated path BLOCKED because `REPLAY_REGISTRY_AUTH_TOKEN` binding was absent in read-only settings inventory |
| Task / Artifact lifecycle | Cross-context; see Master_Brain PR #62 | Task ownership, immutable Artifact references, evidence and audit linkage | PR #62 proposes invariants; explicitly records Ledger runtime path not yet calling Task operations and no enabled R2 Artifact provider in inspected settings | `PROPOSED` / runtime integration UNKNOWN |

This inventory is deliberately partial. A row is not a declaration that the component is production-ready or that it is the sole authority for its domain.

## 4. Capability record requirements

Every capability record MUST include:

1. Stable `capability_id` and semantic version.
2. Exactly one accountable source repository and owner team/person (owner identity itself must be verified).
3. Runtime class: `governance`, `worker`, `api`, `mcp`, `library`, `database`, or `test_only`.
4. Immutable source commit and relevant file blob IDs.
5. Provider/environment and deployment/version IDs, if deployed.
6. Producer and consumer identities, exact interface/contract version, auth principal class, tenant/project scope.
7. Side-effect classification and idempotency/reconciliation semantics.
8. Unit, contract, integration, readback and E2E evidence references as applicable.
9. Operational state from the controlled vocabulary above.
10. Explicit unknowns, rollback procedure, data-retention implications, and last verification timestamp.

A capability MUST NOT be marked `VERIFIED_INTEGRATION_CI` without a test that starts or reaches both sides and asserts the contract at the boundary.

## 5. Cross-repository invariants

- **Single authority per fact:** each durable fact has one declared writer/authority. Replicas and projections must be identified as such.
- **No implicit identity translation:** service credentials are not end-user identities. Tenant/project context must be derived and authorized at the owning boundary.
- **Immutable evidence:** every verification record binds exact source commits, contract version, workflow run, and result.
- **No false completion:** Task completion requires the approved Artifact/evidence gate; a successful enqueue or local write is not completion.
- **Fail closed on ambiguity:** timeouts, missing receipts, unavailable witnesses, and mismatched operation IDs remain UNKNOWN or blocked until proof-backed reconciliation.
- **No unsafe cleanup:** retention/GC cannot remove fences, receipts, audit evidence, or version floors without a separately verified safe protocol.
- **Deployment provenance:** source commit, Worker version, deployment ID, bindings, migrations and secrets inventory are separate evidence dimensions.
- **No cross-environment inference:** Staging evidence does not establish Production readiness; one Cloudflare account does not establish other accounts.

## 6. Current architecture contradictions to reconcile

1. The repository README describes Governance and Runtime folders, while `docs/PROJECT_BRIEF.md` describes this repository as a governance/policy root with no runtime endpoints or internal dependencies. The registry therefore classifies this repository as governance until a runtime entrypoint and ownership boundary are evidenced.
2. `capabilities.yml` currently declares only `policy_enforcement` and `template_provision`. It does not enumerate the broader multi-repository system. Do not add runtime capabilities to this file until each has the required immutable source, owner, contract and test evidence.
3. Cloudflare source configuration previously declared application Durable Object bindings that were absent from the inspected live Worker settings. Source configuration and deployed bindings must be reconciled per Worker and environment.
4. The Task/Artifact proposal records that the inspected Worker entry path does not call Ledger Task operations and that an enabled R2 Artifact provider was not observed. A binding declaration alone is insufficient.
5. The Security Engine private-source conformance gate has a credential/read-access precondition. Do not weaken the gate or infer source conformance from unit tests.

## 7. Required next evidence gates

| Gate | Required proof | Until satisfied |
|---|---|---|
| G1 — Repository census | Complete list of repositories, owners, default branches, active PR chains and exact source pins | Inventory remains INCOMPLETE |
| G2 — Contract map | Every producer/consumer pair, contract version, auth principal and tenant scope | Interface integration UNKNOWN |
| G3 — Runtime binding parity | For each Worker: source commit, deployed version/deployment, bindings, migrations, secret names (never values) | Deployment readiness UNKNOWN |
| G4 — Task-to-Artifact | Durable Task reference, immutable Artifact version, independently recomputed digest, audit linkage and readback | No end-to-end completion claim |
| G5 — Security Engine | Private source checkout and executable provider-backed conformance, with independent witness/key custody evidence | TBFW runtime NOT READY |
| G6 — Recovery | Backup/restore, anti-rollback, fence retention, replay and disaster-recovery drills | Production readiness NOT PROVEN |

## 8. Change control

This registry is documentation-only. It does not authorize:
- changing `main` or Production;
- merging any PR;
- deploying Workers or services;
- creating or rotating secrets;
- selecting a canonical memory store or migrating data;
- enabling R2 or changing Durable Object bindings;
- deleting or expiring fences, receipts, audit rows, or version floors.

Any later implementation must be a separate atomic PR with explicit scope, red-team tests, exact-head CI, and rollback evidence.

## 9. Acceptance criteria for this proposal

- The document is reviewed against every source row and every exact pin.
- Every unverified or stale pin is explicitly replaced or retained as UNKNOWN.
- A machine-readable schema and validator are added only after the row model is accepted.
- The registry is not treated as authoritative until required branch protection and update ownership are established.


## 10. Evidence refresh — 2026-12-24

This section supersedes earlier pins and classifications above where they conflict. It records source/CI observations only; it does not change any component contract or release boundary.

### 10.1 Backend terminalization and schema-v7 hardening

- Backend PR #12 remains OPEN / Draft / Unmerged at head `c7f1228c32015e8b0194279d7ea47d7ceb30fdf8`. Its exact-head CI runs `51443685655` and `51443685707` both completed successfully. The latest parent update adds a WAL online-backup/restore test for terminal fences and audit provenance.
- A separate follow-up branch, `fix/operation-fence-tenant-identity-guards-20261224`, contains schema-v7 parent-identity guards at final exact head `80d29754c0e44e5f0a1703d7f280de2b15603015`. This merge candidate includes the latest Backend PR #12 parent test commit `c7f1228c32015e8b0194279d7ea47d7ceb30fdf8`, null-safe identity comparisons (`IS NOT`), and WAL backup/restore verification of all six v7 identity triggers. CI run `51445605521` passed on Node 22 and Node 24; each runtime reported 70 tests passed, zero failed, zero skipped, and dependency audit reported zero vulnerabilities.
- The schema-v7 branch is not Backend PR #12's current head and has not been merged or deployed. Classify it as `VERIFIED_SOURCE` and `VERIFIED_CI` for that exact branch only; do not promote the current PR #12 row to schema-v7.
- Backend live endpoint and live database migration remain `UNKNOWN`.

### 10.2 Hub consumer and exact-pair integration evidence

- Hub PR #96 remains OPEN / Draft / Unmerged at head `d033342c45cee0178f34970418cfcbf4c1eb0a84`; age-guard PR #97 remains OPEN / Draft / Unmerged at head `cfa1f41e7a8dc6910904bd3a3da72e2d2aafb248`, whose exact-head Hub CI run `51443923831` passed.
- Historical integration run `51434499360` passed, but its workflow pins Backend commit `8710e723f46204cffce197eecf4c5f61b836d41d`. That is not the current PR #12 head and is not the schema-v7 candidate; retain it as historical exact-pair evidence only.
- The final Hub validation branch `test/hub97-backend-v7-final-20261224` pins current Hub PR #97 head `cfa1f41e7a8dc6910904bd3a3da72e2d2aafb248` and Backend schema-v7 candidate `80d29754c0e44e5f0a1703d7f280de2b15603015`. Workflow `51445771201` passed: the isolated Backend built and provisioned, authenticated service identity was verified, and all 3 real Hub-to-Backend terminalization contract tests passed. The earlier #96/#97 integration runs are historical exact-pair evidence; this latest run supersedes them for the current Hub age-guard branch. The validation branch is not a PR and is not a merge/deploy authorization.
- The Hub contract consumer validates exact `operationId`, positive receipt content hash, and negative terminalization proof (`fenceId` and timestamp). These source-level checks do not prove that the configured live Backend endpoint is deployed.

### 10.3 Contract authority and version discrepancy

- The Hub's `CONTRACTS/api_contract.md` is version `1.2.0`; its `CONTRACTS/data_contract.md` is version `1.2.1`.
- The Master_Brain governance repository's own `CONTRACTS/api_contract.md` and `CONTRACTS/data_contract.md` on main are both version `1.0.0`.
- The documents are in different repositories and their authority/consumer relationship has not been proven. Record this as a G2 contract-authority/version reconciliation blocker, not as permission to edit either contract. The explicit approval previously granted for the Hub data-contract 1.2.1 change does not authorize an API-contract change or a Master_Brain contract change.

### 10.4 Replay Registry Staging refresh

- Cloudflare read-only API observation confirms Worker deployment `69106c40-5497-4408-8171-63f0fb512a67` with active Version `24c0cda9-3b28-46a7-8466-ccd7926c9b03` (version number 3), created 2026-12-22.
- The current Worker settings inventory contains no secret binding named `REPLAY_REGISTRY_AUTH_TOKEN`. The candidate handler is documented to fail closed with HTTP 503 when that binding is absent. No authenticated POST was issued; authenticated consume behavior remains `BLOCKED/UNKNOWN`.
- Chat-gpt PR #755 remains OPEN / Draft / Unmerged at head `2548daf3adacb4a3954c12e57fea2e2bf72dd26b`. Its PR description records that the active Staging deployment's module bytes match this head; the absence of the required secret binding still prevents an authenticated runtime proof. Production remains untouched.

### 10.5 Task-to-Artifact lifecycle gap — refreshed source evidence

- Master_Brain PR #62 remains OPEN / Draft / Unmerged at head `bbcfe1bf8a1a9a7bea1dfc08f4edcc41e7ab52b2`; its Task–Artifact lifecycle document is a proposal, not an approved API/data contract.
- Current `Chat-gpt/main` source pins inspected: `orchestrator-ledger.js` blob `35662c3f39440e5bf3bcde0e7066100b5babc25d`, `orchestrator-core.js` blob `6fff43bf231273e4cf03d2ad87baf5437ddc9c77`, and `worker.js` blob `8911b4fc7df279ecbea7689506e0f814b2414dff`. The inspected Ledger source has Task/lease/Outbox state but no Artifact persistence/reference boundary; the inspected Worker path contains no Task create/claim calls. The existing completion gate binds independent approval to the exact Task commit SHA but does not establish immutable Artifact read-back/digest verification.
- Therefore G4 remains `UNKNOWN / NOT READY`: no end-to-end Task → immutable Artifact → independently recomputed digest → verification evidence → Audit/Ledger chain is proven.

### 10.6 Governance inventory and CI

- `Master_Brain/main` `capabilities.yml` still declares only `policy_enforcement` and `template_provision`; it is not a complete runtime capability inventory.
- PR #63 remains OPEN / Draft / Unmerged. The preceding registry snapshot at `8bdbb1092e4b530995be7d43db540b70e0239050` passed four exact-head PR workflows (`51444617094`, `51444617076`, `51444617141`, `51444617129`), including PostgreSQL runtime integration, Docker Compose validation, container build, and container smoke test. The current branch head and its own checks are read from GitHub PR metadata; this document does not self-pin its own commit.
- The registry remains non-authoritative and incomplete. G1, G2, G4, G5 and G6 are not satisfied by this refresh.


### 10.7 Storage-provider and Security Engine read-only refresh

- A direct Cloudflare R2 bucket-list request returned HTTP 403 with Cloudflare error `10042`: “Please enable R2 through the Cloudflare Dashboard.” This confirms R2 is not enabled for the inspected account; it does not establish that an Artifact Store exists elsewhere. The account's Durable Object namespace inventory returned four namespaces, but no namespace inventory result establishes an Orchestrator Ledger or immutable Artifact Store.
- Master_Brain Security Engine PR #52 remains OPEN / Draft / Unmerged at head `2e32a181012530a104f2fc872acb59f5708a5680`. Its unit, public source-pin, policy, quality, and runtime-contract checks passed. The private `Cross-Repository Conformance Gate` run `51444113085` failed at `Verify read access to pinned Security Engine fixture`; subsequent private checkout and conformance steps were skipped. The failure log reports that the private Security Engine repository is not readable and directs verification of `CROSS_REPO_READ_TOKEN`, repository access, and Contents: Read permission. Do not weaken the gate or infer private conformance from public source-pin success.
- Chat-gpt PR #755 remains OPEN / Draft / Unmerged at exact head `2548daf3adacb4a3954c12e57fea2e2bf72dd26b`; exact-head Cloud Agent CI `51068025044` and Full History Secret Scan `51068025113` passed. The live Staging Worker still lacks the required `REPLAY_REGISTRY_AUTH_TOKEN` binding, so the authenticated path remains blocked despite source and CI evidence.
- The preceding PR #63 registry revision `8bdbb1092e4b530995be7d43db540b70e0239050` passed exact-head workflows `51444617094`, `51444617076`, `51444617141`, and `51444617129`. The generic push workflow creates no jobs on this feature branch because it only targets pushes to `main` and `staging`; PR workflows are the applicable validation evidence. This remains documentation/CI evidence only.


### 10.8 Repository ownership and canonical-authority census

A read-only repository inventory was performed through the connected GitHub identity. It is an inventory of repositories visible to that identity, not proof of all organization members or every repository in the wider organization.

- The personal-owner inventory returns eight repositories. The active Master Brain working set is `mohammadrezayaghoobi123-dev/Master_Brain`, `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub`, `mohammadrezayaghoobi123-dev/The-Brain`, `mohammadrezayaghoobi123-dev/Chat-gpt`, and the private `mohammadrezayaghoobi123-dev/master-brain-security-engine`. The public `gitleaks-controller-lab` README describes an isolated Gitleaks controller lab with no production credentials; it is supporting security research, not a runtime dependency. The private `verbose-funicular` repository has size 0, a Codespaces-generated default branch, and no `main` ref; classify it as an empty scratch repository, not a project component. One additional account repository is outside this Master Brain scope and is intentionally not enumerated here.
- Targeted organization search under `Activi-AI` for the exact Master Brain names returns four public repositories: `Activi-AI/Master_Brain`, `Activi-AI/Master-Brain-MCP-Hub`, `Activi-AI/The-Brain`, and `Activi-AI/cloud-vgrok`. The `cloud-vgrok` README/HANDOFF identifies a separate Cloud Assistant MVP/template; it is not evidence of a Master Brain runtime dependency. Broader organization searches also surfaced `Activi-AI/Activi-Agent-Hub`, `Activi-AI/Activi-AI-project-template-`, and `Activi-AI/Lead-aIi-Hoiusefinder--merge`; the first two share the same template README blob as `cloud-vgrok`, while the latter is a separate Housefinder/Lead-AI system. None is currently evidenced as a Master Brain runtime dependency. Because the connected identity cannot list the organization repositories directly, these search results are not a complete organization-wide census.
- The three similarly named `Activi-AI` repositories are separate repositories, not GitHub forks of the personal-owner working repositories. Repository metadata for all three reports `pull=true`, `push=false`, `admin=false` for the connected identity. No writes or branch mutations were attempted in the organization namespace.
- Exact file comparisons show that the two Master_Brain contract files in the personal and organization repositories share the same Git blob SHAs, and `Activi-AI/The-Brain/src/db.ts` shares its blob SHA with `mohammadrezayaghoobi123-dev/The-Brain/main`. In contrast, the organization Hub's API and data contract files remain at version `1.0.0`, while the personal Hub main branch is at `1.1.0` and the active Hub PR chain carries later `1.2.x` revisions. The organization Hub repository was last updated 2026-01-19; organization The-Brain was last updated 2026-01-18; organization Master_Brain was last updated 2026-03-02.
- The current active PR chain and writable administrative permissions are in the personal-owner namespace. This makes that namespace the current operational working set, but does not prove that the user intends it to be the permanent canonical owner. Record canonical-owner authority as `UNKNOWN / REQUIRES OWNER DECISION`; do not push, mirror, transfer, or reconcile organization repositories without explicit authorization and write access.
- G1 repository census is improved but not fully closed: the visible personal and organization inventories are recorded, while organization ownership authority, branch synchronization policy, and any non-visible repositories remain unverified.


### 10.9 Evidence refresh — 2026-12-24 (exact-head and provider recheck)

This subsection supersedes earlier pins and provider observations in this registry where they conflict. It is a read-only evidence refresh plus documentation update; it does not change runtime resources or contracts.

**Fresh PR and exact-head CI observations**

| Component / PR | Current state and head | Exact-head CI observation |
|---|---|---|
| Backend PR #12 | OPEN / Draft / Unmerged; `c7f1228c32015e8b0194279d7ea47d7ceb30fdf8` | Runs `51443685655` and `51443685707`: completed successfully |
| Hub PR #96 | OPEN / Draft / Unmerged; `0928c5005e5422b5b899cc4898c95fdde2655a91` | Run `51447579488`: completed successfully |
| Hub PR #97 | OPEN / Draft / Unmerged; `cfa1f41e7a8dc6910904bd3a3da72e2d2aafb248` | Run `51443923831`: completed successfully |
| Master_Brain PR #62 Task–Artifact proposal | OPEN / Draft / Unmerged; refreshed docs head `4d44bfcd915b1e4b33ba1c7301fb0933ea531418` | At this refresh, the quality/structure gates had completed successfully; the Runtime build/auth/PostgreSQL contract job was still in progress. Do not mark the full run green until it completes. |
| Master_Brain PR #63 registry | OPEN / Draft / Unmerged; this registry's prior head was `99e0134db11ef81072999155d09098c48eecada0` before this update | Prior four exact-head PR workflows `51446912665`, `51446912733`, `51446912790`, `51446912794` completed successfully; this new documentation commit requires its own exact-head checks. |
| Chat-gpt PR #755 Replay Registry | OPEN / Draft / Unmerged; `2548daf3adacb4a3954c12e57fea2e2bf72dd26b` | Runs `51068025044` and `51068025113`: completed successfully |

The earlier Hub integration run `51445771201` remains evidence only for the exact pair Hub PR #97 head `cfa1f41e7a8dc6910904bd3a3da72e2d2aafb248` plus Backend schema-v7 candidate `80d29754c0e44e5f0a1703d7f280de2b15603015`. It does not cover the newer Hub PR #96 head and does not prove a live deployment.

**Cloudflare read-only recheck**

- The connected Cloudflare session exposes one account. Its Worker inventory returned four scripts: `chat-gpt111`, `chat-gpt111-staging`, `master-brain-cloud-agent`, and `master-brain-cloud-agent-replay-staging`.
- The Replay Registry staging Worker settings currently return only the `REPLAY_REGISTRY` Durable Object namespace binding. The Worker secrets-list endpoint returns an empty list. No `REPLAY_REGISTRY_AUTH_TOKEN` secret binding, R2 binding, or Artifact Store binding was observed in that Worker settings/secrets inventory.
- The account-level R2 bucket-list endpoint returns HTTP 403 / Cloudflare error `10042`: R2 must be enabled through the Cloudflare Dashboard. R2 is therefore not enabled for this inspected account at this time. No subscription, resource, secret, or deployment change was attempted.
- These observations are bounded to the one connected account and the returned Worker inventory. They do not prove that no artifact provider exists in another account or external service.

**Task–Artifact root-cause update**

The Task–Artifact lifecycle remains `PROPOSED`; runtime integration remains `UNKNOWN / NOT READY`. Fresh source inspection reconfirmed the following exact default-branch pins:

- Ledger `orchestrator-ledger.js`: `35662c3f39440e5bf3bcde0e7066100b5babc25d` — Task/tenant/project/lease/Outbox logic, but no Artifact persistence/reference boundary in the inspected file.
- Task core `orchestrator-core.js`: `6fff43bf231273e4cf03d2ad87baf5437ddc9c77` — completion requires passing acceptance criteria and independent approval bound to the exact Task commit SHA; no Artifact read-back/digest evidence is required by this validator.
- Worker `worker.js`: `8911b4fc7df279ecbea7689506e0f814b2414dff` — inspected entry path contains no Task create/claim or Ledger reconciliation call.

These are three separate blockers, not one storage toggle: (1) runtime Task admission/claim is not wired into the inspected Worker path; (2) Ledger and completion validation lack an Artifact reference/read-back proof boundary; (3) the inspected Cloudflare account has no enabled R2 provider and no verified alternative provider/identity path. Do not attempt implementation by adding an Artifact field alone, reusing Brain Store as the Ledger, or treating CI as live evidence.

**Security Engine visibility**

A fresh read of Master_Brain PR #52 through the connected GitHub session returned 404. This means the current connection could not retrieve that private PR; it is not evidence that the PR was deleted, closed, or merged. Retain private source conformance as BLOCKED/UNKNOWN until authorized read access and exact-head evidence are available.

No API/data contract, SQL schema, Main/Production branch, Cloudflare setting, secret, R2 subscription, Worker binding, deployment, merge, or data migration was changed by this refresh.


### 10.10 Artifact provider ADR and atomic write protocol — 2026-12-24

The Task–Artifact proposal branch now contains ADR-001 at commit `b95733124f0da43e728d798c062694e138a554cf` (PR #62 remains OPEN / Draft / Unmerged). The ADR identifies Cloudflare R2 Standard as the preferred **staging candidate only**, behind a provider-neutral ArtifactStore adapter. It does not authorize enabling R2 or attaching billing.

Evidence basis:
- Current inspected Cloudflare account still has R2 disabled (account bucket-list API returned error `10042`).
- R2 publishes a 10 GB-month / 1M Class A / 10M Class B monthly free allocation and zero egress fees; paid usage applies beyond the free allocation. The published Standard storage rate changes for new subscriptions on 2027-01-01. Pricing source: https://developers.cloudflare.com/r2/pricing/
- R2 documents strong read-after-write consistency: https://developers.cloudflare.com/r2/reference/consistency/
- R2 documents atomic conditional writes with `If-None-Match: *`, and explicitly warns that a `HeadObject 404` during an ambiguous in-flight write does not prove that the write failed: https://developers.cloudflare.com/r2/api/s3/conditional-operations/
- R2 bucket-lock rules can protect objects from overwrite/delete for configured periods: https://developers.cloudflare.com/r2/buckets/bucket-locks/
- Supabase Free publishes 1 GB file storage and 5 GB egress, and free projects pause after inactivity; it remains a prototype alternative, not the selected default: https://supabase.com/pricing

The ADR's key correctness decision is to keep an ambiguous object write `UNKNOWN/PENDING_RECONCILIATION` until the same `write_id` is positively resolved or quarantined. No single negative read, timeout, or connection reset may release an in-flight key or mark the Artifact failed. Artifact bytes remain provider-owned; Task state and references remain Ledger-owned; Audit remains append-only.

**Current gate:** R2 = PREFERRED CANDIDATE / NOT ENABLED / NOT PROVISIONED. No Worker path, bucket, secret, billing setting, schema, API/data contract, deployment, merge, or Production resource was changed. A staging implementation is blocked until provider activation/cost approval, retention selection, and authenticated Ledger runtime wiring are evidenced.


### 10.11 Runtime and identity bridge refinement — 2026-12-24

A deeper source audit of `Chat-gpt/cloud-engineering-connector` refines the earlier runtime diagnosis. The Ledger is not absent, and the identity subsystem is not absent. The missing proof is the end-to-end integration seam.

Exact pins:
- Wrangler `wrangler.toml` `29017471a2589d8dfae43318df1dc39418c57d9a`: main entry is `index.js`; default and Staging configs declare `ORCHESTRATOR_LEDGER` and `TENANT_DIRECTORY` Durable Object bindings/SQLite exports.
- `index.js` `4685b218fad92f8fe5b913c7e710a1067458d3b5`: exports the Ledger and TenantDirectory classes and the default Worker imported from `worker.js`.
- `worker.js` `8911b4fc7df279ecbea7689506e0f814b2414dff`: does not reference `env.ORCHESTRATOR_LEDGER` or Task create/claim/transition/reconciliation. Its existing authenticated project-change path authorizes `project.create_pr`, not Task operations.
- `orchestrator-ledger.js` `35662c3f39440e5bf3bcde0e7066100b5babc25d`: implements Task creation, claim, transition, leases, and Outbox, but requires short-lived signed worker assertions scoped to exact subject/operation/tenant/project/task.
- `orchestrator-admission.js` `7fb085205b1d6ed39208e855b94e800ab7d74670`: contains Ed25519 Task Admission grant creation/verification primitives bound to membership and policy evidence.
- `orchestrator-worker-identity.js` `fc3adc086a0ae596a1df0c2c651ffe6a604b6743`: contains HMAC worker assertion verification and minting helpers.
- `identity/tenant-context.js` `e37f6db402505f028f367f15294b72d4ccc876f9` and `identity/tenant-directory.js` `2551e635a9189702dd5dfadabef62e783ee15571`: implement trusted principal authentication, active membership resolution, project-policy decisions, and append-only TenantDirectory audit.

The MCP Worker currently maps the incoming bearer to the shared service principal `service:shared-mcp-bearer`. It can resolve an active Tenant membership and authorize the specific `project.create_pr` action. This does not by itself establish a distinct agent identity or Task-action authorization. No call path was found in the default Worker that uses the Task Admission grant helpers, mints the exact Ledger worker assertions, invokes the `ORCHESTRATOR_LEDGER` binding, or reconciles Task/Artifact Outbox work.

**Corrected classification:** Ledger component PRESENT; TenantDirectory/identity component PRESENT; admission/assertion primitives PRESENT; end-to-end Task runtime wiring NOT PROVEN. Do not describe the Ledger or identity subsystem as absent. The next code boundary is a trusted server-side runtime adapter that authorizes each Task action, verifies Task Admission grants, mints scoped short-lived worker assertions, calls the Ledger Durable Object, and uses its Outbox for recovery. No such adapter was implemented in this evidence update.

This refinement supersedes any broader wording in Sections 10.9–10.10 that could be read as saying no identity system or no Ledger binding exists. A Wrangler declaration is source configuration evidence, not proof that the binding is live in a deployed Worker. No code, secret, key, API/data contract, schema, binding, deployment, merge, or Production resource was changed.


## 11. Exact-head and blocker reconciliation — 2026-12-24

This section supersedes earlier PR-head, CI-run, and current-state references in Sections 3 and 10 where they conflict. Earlier entries remain historical evidence only. All PRs below remain proposals until merged through the repository's normal governance; CI does not authorize merge or deployment.

### 11.1 Current exact source and CI pins

| Component / candidate | Current exact source pin | Exact-head CI / integration evidence | Current state |
|---|---|---|---|
| Brain Backend PR #12 | `The-Brain` PR #12: `c7f1228c32015e8b0194279d7ea47d7ceb30fdf8` | `51443685655` The-Brain CI SUCCESS; `51443685707` Backend CI SUCCESS | OPEN / DRAFT / UNMERGED; live endpoint UNKNOWN |
| MCP Hub PR #96 | PR #96: `0928c5005e5422b5b899cc4898c95fdde2655a91` | `51447579488` Hub CI SUCCESS | OPEN / DRAFT / UNMERGED |
| MCP Hub PR #97 | PR #97: `e5a6f3741e9a479e2defb6cbfa27fea27926d1a5` | `51449042505` Hub CI SUCCESS | OPEN / DRAFT / UNMERGED |
| Backend–Hub terminalization pair | Hub PR #97 `e5a6f3741e9a479e2defb6cbfa27fea27926d1a5` + Backend schema-v7 code candidate `80d29754c0e44e5f0a1703d7f280de2b15603015` | `51449031881` exact-pair contract validation SUCCESS; 3 real Hub-to-Backend terminalization contract tests passed | Validation branch only; not a PR merge or deployment |
| Backend schema-v7 tenant-identity candidate | Code-bearing merge `80d29754c0e44e5f0a1703d7f280de2b15603015`; final docs-only branch tip `b8a74ca3b915528205b91fd6c3d3d9bf867c5e1a` | `51445605521` SUCCESS on the code-bearing merge; later tip changes only two design/plan documents and was not separately CI-run | Isolated candidate; no PR created, no merge/deploy |
| Master_Brain TBFW consumer / local adapters PR #57 | `be6a1f361f6165f254f3459298211060efecaf8b` | `51449866220` MBREG1 TBFW Conformance Validation SUCCESS | OPEN / DRAFT / UNMERGED; local adapters and opt-in proxy/Compose integration only |
| Master_Brain Task–Artifact proposal PR #62 | `67abf0c6d4a477e8c87cb06054f9eeb65841da04` | `51450591095` Quality Gate SUCCESS; `51450591118` Runtime Build and Contract CI SUCCESS; `51450591086` PR Quality Checks SUCCESS; `51450591165` org-policy SUCCESS | OPEN / DRAFT / UNMERGED; documentation proposal only |
| Master_Brain integration registry PR #63 | `a2fb10c1f57805a5c4aca4125a3fd0c6067d2921` | `51450622219` Quality Gate SUCCESS; `51450622241` org-policy SUCCESS; `51450622112` PR Quality Checks SUCCESS; `51450622179` Runtime Build and Contract CI SUCCESS | OPEN / DRAFT / UNMERGED; documentation registry only |
| Security Engine TBFW adapter PR #39 | `88f7c84fcc6a3bb7338bdabaf7015a969ab6c9c2` | `51450901878` Security Engine CI SUCCESS (Python 3.11/3.13, sidecar image smoke, wheel reproducibility) | OPEN / DRAFT / UNMERGED |
| Security Engine Replay Registry consumer PR #38 | `6dd63fd18d02def6dd0d9f21e1e16b6538a6db68` | `51450566331` Python Unit Tests SUCCESS; `51450566281` Pin Validator Unit Tests SUCCESS | OPEN / DRAFT / UNMERGED |
| Cloudflare Replay Registry Worker PR #755 | Documentation-updated PR head `58d4d75d9c0c372869d55934ffd3f1ebba0df5f6`; Worker code source head `2548daf3adacb4a3954c12e57fea2e2bf72dd26b` | `51450712520` Cloud Agent CI SUCCESS; `51450712534` Full History Secret Scan SUCCESS on documentation-updated head | OPEN / DRAFT / UNMERGED; Staging Worker code bytes were independently matched to the code source head |

GitHub metadata rechecked on 2026-12-24 reports the PRs above as OPEN / DRAFT / UNMERGED and mergeable. Mergeability is a GitHub branch property, not an approval or readiness judgment.

### 11.2 Cross-repository conformance gate — PR #52

- Master_Brain PR #52 remains at exact head `2e32a181012530a104f2fc872acb59f5708a5680`, OPEN / DRAFT / UNMERGED.
- Exact workflow run `51444113085`: the independent unit job and public-source-pin gate passed; the private conformance job failed at its initial repository-read preflight.
- The fetched job log shows `gh: Bad credentials (HTTP 401)` while checking read access to `mohammadrezayaghoobi123-dev/master-brain-security-engine`. The workflow did not reach the pinned commit or fixture-content checks. This is an authentication/read-access blocker, not evidence that the pinned source file is absent or invalid.
- Required permission is read-only Contents access to the private Security Engine repository. Keep the gate fail-closed. Do not skip the private job, convert its failure to success, or weaken its credential check.
- No secret value was read, printed, changed, or requested in this registry update.

### 11.3 TBFW implementation versus runtime authority

- PR #57 now contains a Node client and authenticated Express proxy endpoints for `POST /api/tbfw/read-head` and `POST /api/tbfw/advance-head`, plus an opt-in Docker Compose sidecar overlay. The sidecar has no published host port, uses an isolated internal network and a Docker secret file, and is pinned to a reviewed Security Engine source revision.
- This is transport/proxy integration and local adapter conformance. The sidecar has no qualified production monitor/provider and deliberately returns fail-closed `503 TBFW_RUNTIME_NOT_READY` for operations. The overlay has not been activated on a live host.
- The canonical 24-vector corpus remains `SPECIFIED_NOT_EXECUTED` against the complete real adapter. The abstract reference model and local SQLite adapters do not satisfy that gate. Independent monitor quorum, signer/key custody, provider independence, restore and anti-rollback remain UNKNOWN.
- Therefore do not classify the TBFW runtime as operationally integrated or production-ready.

### 11.4 Task-to-Artifact remains the largest application-level integration gap

- PR #62 is now at `67abf0c6d4a477e8c87cb06054f9eeb65841da04`; its only changed file is `docs/architecture/task-artifact-lifecycle-proposal.md`. Its four exact-head PR workflows passed, but the proposal is not an approved API/data contract and contains no runtime implementation.
- The inspected Ledger source has Task/lease/Outbox state but no durable Artifact reference boundary. The inspected Worker dispatch path does not call Task create/claim/transition operations. The existing completion gate's Task commit binding is not an immutable Artifact read-back and digest-verification chain.
- The inspected Cloudflare account did not expose an enabled R2 Artifact provider; a direct R2 bucket-list request returned HTTP 403 / error 10042 indicating R2 must be enabled in the Dashboard. This observation is account-scoped and does not prove that no Artifact provider exists in another account.
- G4 remains `UNKNOWN / NOT READY`: no end-to-end Task → immutable Artifact version → independently recomputed digest → verification evidence → append-only Audit/Ledger chain is proven.
- Do not enable R2, add bindings, change schemas, or implement an unapproved Task/Artifact API from this proposal alone.

### 11.5 Cloudflare Replay Registry Staging remains blocked

- Staging Worker `master-brain-cloud-agent-replay-staging` remains observed at deployment `69106c40-5497-4408-8171-63f0fb512a67`, active version `24c0cda9-3b28-46a7-8466-ccd7926c9b03`, with 100% traffic and Durable Object binding `REPLAY_REGISTRY` to class `ReplayRegistry`.
- The live secret inventory remains empty; `REPLAY_REGISTRY_AUTH_TOKEN` is absent. The handler therefore fails closed before accessing the Durable Object. No authenticated POST or state-changing consume was attempted.
- PR #755 source/CI evidence does not establish a successful authenticated consume, Durable Object migration execution, persistence, replay rejection, concurrency behavior, or anti-rollback. Keep anti-replay status `NOT_IMPLEMENTED` until those live tests and recovery controls pass.
- No secret was provisioned and no Worker was changed or deployed.

### 11.6 Remaining integration gates

| Gate | Current evidence | Classification |
|---|---|---|
| G1 — Complete repository / ownership census | Visible-repository census exists but is scoped to the connected GitHub identity; ownership and all runtime repositories are not fully established | INCOMPLETE |
| G2 — Contract authority and producer/consumer map | Hub contract versions 1.2.0 / 1.2.1 differ from Master_Brain's 1.0.0 documents; authority relationship is not proven | BLOCKED / UNKNOWN |
| G3 — Runtime binding parity | Source declarations and inspected live Cloudflare Worker bindings disagree; live runtime calls are not proven | BLOCKED / UNKNOWN |
| G4 — Task-to-Artifact lifecycle | PR #62 is proposal-only; no immutable Artifact read-back/digest/audit chain | UNKNOWN / NOT READY |
| G5 — Security Engine / TBFW | PR #52 private read preflight is HTTP 401; production monitor/provider/key custody and full 24-vector adapter execution remain unproven | BLOCKED / UNKNOWN |
| G6 — Recovery and anti-rollback | Backend fence backup/restore is test-covered; live restore drills, durable provider recovery, anti-rollback and long-term fence retention are not proven | PARTIAL / NOT PROVEN |

### 11.7 Change-control boundary

This refresh changes only this evidence registry on the PR #63 feature branch. It does not modify any runtime source, API, schema, credentials, Worker bindings, secrets, database, Main, Production, or deployment. It does not authorize merging PR #63 or any other PR. All OPEN / DRAFT / UNMERGED and BLOCKED / UNKNOWN classifications remain in force until new exact-revision evidence is observed.


### 11.8 Contract-scope audit — refinement of G2

A direct read of the four current contract documents shows that the version difference recorded in Section 10.3 is not, by itself, evidence of incompatible runtime contracts:

| Document | Exact ref / blob | Declared scope | Finding |
|---|---|---|---|
| MCP Hub API contract | Hub PR #97 head `e5a6f3741e9a479e2defb6cbfa27fea27926d1a5`; blob `2961450618e930b93346137d93c94ae4c3a1ba1f` | Explicitly titled “API Contract — Master Brain Backend”; states it defines the expected Hub↔Backend interface | This is the normative consumer-side interface contract for the Hub. It explicitly says it does not prove that a deployed Backend endpoint conforms. |
| MCP Hub data contract | Hub PR #97 head `e5a6f3741e9a479e2defb6cbfa27fea27926d1a5`; blob `aae9b4b9aec6be9589326a09f463fef20efbc926` | Memory domain and Hub-local dedup persistence; explicitly excludes the external Brain Backend SQLite/storage schema | This governs Hub-local data/domain semantics, not the Backend database schema. Version 1.2.1 is not a competing version of the API contract. |
| Master_Brain API contract | Main `489d086d38f46165084c7b6c5bf918be83f9fa0a`; blob `4ba9d50b2426a434c3677f23cf750f607dcc8c89` | Generic governance template; contains `[ENDPOINT_NAME]` and placeholder paths | Version 1.0.0 is a template baseline, not an evidenced Hub↔Backend runtime contract. |
| Master_Brain data contract | Main `489d086d38f46165084c7b6c5bf918be83f9fa0a`; blob `b88f506fb16e809030c5bd32d9b3e5af3691a3f3` | Generic database-design template; contains `[YOUR_TABLE]` and example schemas | Version 1.0.0 is a governance template, not the Hub's Memory data contract or the Backend's live schema. |

**Corrected G2 interpretation:**
- Do not treat the Hub API v1.2.0, Hub data v1.2.1, and Master_Brain template v1.0.0 as three competing versions of one contract. Their declared scopes differ.
- The Hub API contract is the current consumer-side specification for Hub↔Backend calls. Its own warning is binding: a specification is not proof of deployed Backend conformance.
- The exact-pair test run `51449031881` supplies candidate-level integration evidence for three terminalization scenarios between Hub PR #97 and the isolated Backend schema-v7 candidate. It does not establish that all Hub endpoints, all Memory fields, or any live deployment conform.
- Remaining G2 work is to pin the Backend-owned implementation revision and its route/schema evidence to each consumer contract, identify the accountable contract owner, and extend exact-pair tests to every consumed endpoint and relevant error/recovery path. No contract version is changed by this audit.
- This is a scope clarification, not authorization to edit either Hub contract or either Master_Brain template.



### 11.9 Task runtime admission-to-Ledger bridge — source-level root cause

Exact source files on the Chat-gpt default branch were fetched and inspected on 2026-12-24:

| File | Blob SHA | Directly observed behavior |
|---|---|---|
| `cloud-engineering-connector/worker.js` | `8911b4fc7df279ecbea7689506e0f814b2414dff` | MCP ingress authenticates the configured bearer as the single principal `service:shared-mcp-bearer`. Its tool list contains repository inspection/read, engineering standards, architecture review, and draft-PR creation. The draft-PR path resolves TenantDirectory membership and authorizes `project.create_pr`; this file does not call `env.ORCHESTRATOR_LEDGER`, Task create/claim/transition, Task Admission grant verification, or Task reconciliation. |
| `cloud-engineering-connector/orchestrator-ledger.js` | `35662c3f39440e5bf3bcde0e7066100b5babc25d` | `createTask` accepts a fixed `workerId === "orchestrator-scheduler"` and verifies a short-lived `system/createTask` worker assertion using `LEDGER_WORKER_ASSERTION_KEYS`. Agent transitions independently require a scope-bound `agent/transitionTask` assertion and a live matching lease generation. |
| `cloud-engineering-connector/orchestrator-admission.js` | `7fb085205b1d6ed39208e855b94e800ab7d74670` | Exports Ed25519 Task Admission grant creation and verification. The grant binds principal, tenant, project, task digest, idempotency digest, input hash, membership version, policy epoch/rule version, decision ID, admission ID, JTI, issuer `tenant-directory`, and audience `orchestrator-ledger`. |
| `cloud-engineering-connector/orchestrator-worker-identity.js` | `fc3adc086a0ae596a1df0c2c651ffe6a604b6743` | Exports HMAC worker assertion verification and minting. Scheduler assertion minting is limited to fixed scheduled principals/operations; agent assertions are short-lived and bind subject, tenant, project, and task. |
| `cloud-engineering-connector/identity/tenant-context.js` | `e37f6db402505f028f367f15294b72d4ccc876f9` | Resolves authenticated principal, active membership, and project policy decision. |
| `cloud-engineering-connector/identity/tenant-directory-adapter.js` | `a0efff296235b6b52ab6fcd568f1f0858744b84b` | Provides tenant-scoped adapters over the `TENANT_DIRECTORY` Durable Object namespace. |
| `cloud-engineering-connector/orchestrator-core.js` | `6fff43bf231273e4cf03d2ad87baf5437ddc9c77` | The existing state machine requires passing acceptance criteria and independent reviewer approval bound to the exact Task commit SHA for `COMPLETED`. |

**Root-cause correction:** the project has the constituent security primitives, DO bindings, and Ledger operations. The missing proven component is the trusted runtime bridge that composes them. The current shared MCP service principal is not itself a tenant-authorized human/agent Task capability. A valid Task Admission grant is not currently proven to be verified on the ingress-to-Ledger path. The Ledger's scheduler assertion check is a separate control; it does not, by itself, prove the TenantDirectory admission decision that should authorize the Task.

**Required implementation boundary (not yet implemented or approved as an API change):**

1. Introduce a dedicated server-side Task command boundary. Do not overload `create_change_pr` or infer agent identity from the shared MCP bearer.
2. Resolve a separately authenticated principal and active TenantDirectory membership. Re-evaluate the exact action/resource policy at the trusted boundary; bind membership version, policy scope epoch, policy rule version, decision ID, tenant, project, and canonical Task digest.
3. Issue the existing Ed25519 Task Admission grant only from the trusted TenantDirectory authority. Verify it against the current authoritative membership/policy snapshot before any Ledger mutation; stale membership, changed policy epoch, wrong audience/issuer, expiry, replay, or any scope mismatch must fail closed.
4. Only after admission succeeds, mint the exact short-lived Ledger scheduler assertion inside the trusted Worker secret boundary. Never accept caller-supplied worker role, assertion, JTI, lease generation, or tenant scope as trusted facts.
5. Call the declared `ORCHESTRATOR_LEDGER` Durable Object through its binding. Preserve Ledger idempotency and assertion JTI consumption. Do not add a second Task state machine or duplicate Ledger storage.
6. For claims/transitions, bind the actual authenticated agent principal to the current lease and exact task scope; the scheduler capability must not be reused as an agent capability.
7. Add end-to-end negative tests proving denial for shared-bearer-only Task creation, missing/forged/expired/replayed admission grant, stale membership, changed policy epoch, wrong tenant/project/task digest, missing signing configuration, and caller-supplied identity/role spoofing. Add positive tests only after the actual DO binding path is exercised.
8. Keep Task→Artifact as a separate subsequent boundary. Do not permit a Task to reach `COMPLETED` for artifact-producing work until immutable Artifact read-back, independently recomputed digest, verification evidence, and append-only Audit/Ledger references are proven.

**Current classification:** `COMPONENTS PRESENT / TASK RUNTIME BRIDGE NOT PROVEN / NOT READY`. This is a source-level finding, not evidence that the DO namespace is live, configured with usable signing keys, or exercised in Staging. No code, API/data contract, schema, secret, Worker binding, deployment, Main, or Production resource was changed by this registry entry.


### 11.10 Admission call-site audit — precise enforcement gap

The previous section described the missing runtime bridge. This audit narrows the finding to the exact current call-site boundary, using the default-branch source revisions observed on 2026-12-24:

| Component | Exact source blob | Observed public/runtime surface |
|---|---|---|
| Admission crypto module | `7fb085205b1d6ed39208e855b94e800ab7d74670` | Exports `createTaskAdmissionGrant`, `verifyTaskAdmissionGrant`, `taskAdmissionDigest`, and digest helpers. These are library functions; the module does not itself establish a principal, membership, policy decision, or persistent grant issuance record. |
| TenantDirectory DO | `2551e635a9189702dd5dfadabef62e783ee15571` | Public RPC methods include `getActiveMembership`, `upsertMembership`, `revokeMembership`, `upsertProjectPolicy`, and `authorizeProjectAction`. No Task Admission grant issuance method is present in this class. |
| Orchestrator Ledger DO | `35662c3f39440e5bf3bcde0e7066100b5babc25d` | `createTask` accepts `{ task, idempotencyKey, inputHash, now, workerId, workerAssertion }`. It verifies a fixed `orchestrator-scheduler` system assertion. Its input signature contains no Task Admission grant and this method does not call `verifyTaskAdmissionGrant`. |
| Worker MCP ingress | `8911b4fc7df279ecbea7689506e0f814b2414dff` | The current authenticated MCP credential resolves to the fixed service principal `service:shared-mcp-bearer`. The advertised tools do not expose Task creation or claim/transition operations. |
| Admission tests | `a67d99b2f8170553295b648ed3a0bd04a60fd17e` | The standalone admission test file is present. Passing unit tests for the cryptographic module would not prove issuance by TenantDirectory or enforcement by Ledger. |

**Corrected implementation status:**
- The Ed25519 admission primitives exist, but no runtime issuance route in TenantDirectory was observed.
- The Ledger's current `createTask` boundary does not accept or verify an admission grant. The existing scheduler HMAC assertion is a distinct service authorization mechanism and must not be relabeled as tenant admission.
- The shared MCP bearer does not identify a tenant member. Passing `tenant_id` and `project_id` in a request cannot upgrade that service credential into a human or agent principal.
- Consequently, no authenticated human/agent Task creation path is established by the current source. The existing scheduled/system path is a separate capability and remains subject to its own policy and audit requirements.
- The next code change must not simply add an optional grant parameter or bypass the fixed scheduler assertion. It requires a separately authenticated principal boundary, a TenantDirectory-owned issuance decision bound to the canonical Task and current membership/policy versions, and a Ledger verifier that atomically consumes grant JTI and creates the Task under the same idempotency/tenant scope.
- Until that contract is implemented and tested against the actual Durable Object RPC path, Task admission remains `NOT_INTEGRATED`; Task→Artifact work must not be treated as unblocked.

This is a source-level call-site finding. No runtime code, API contract, data schema, secret, Durable Object binding, Worker deployment, Main, or Production resource was changed by this registry update.


### 11.11 Human OAuth authentication is scaffolded but deliberately unavailable

A follow-up source audit found the missing identity-provider boundary is more specific than the generic phrase “OAuth not wired”:

| Component | Exact source blob | Verified behavior |
|---|---|---|
| OAuth provider wrapper | `a05ae52df029e3d4e6644a4c21e1470086248ec7` | Constructs `OAuthProvider` for `/mcp`, metadata, token and revocation routes, but its `defaultHandler` returns HTTP 503 for `/authorize` with “Interactive sign-in is not configured yet.” |
| Tenant principal resolver | `e37f6db402505f028f367f15294b72d4ccc876f9` | Already supports a trusted authenticator returning validated OIDC issuer, subject, email and `emailVerified: true`, then derives an opaque principal from issuer + subject. This is a reusable primitive, not an OIDC verifier or an authentication provider. |
| Worker MCP ingress | `8911b4fc7df279ecbea7689506e0f814b2414dff` | Still authenticates the MCP resource using `MCP_AUTH_TOKEN` and creates only `service:shared-mcp-bearer`. It does not delegate resource authentication to the OAuth provider. |
| OAuth provider tests | `f13e5f0da3fe748633762825d788a365a27b7528` | Verify discovery metadata, invalid bearer rejection, and fail-closed behavior when OAuth KV is absent. They do not prove interactive authorization, upstream OIDC validation, or a human MCP session. |
| OAuth design | `21ec52a8be34112460e6b079f619b452d2567320` | Proposes Cloudflare Access for SaaS email OTP upstream, stable OIDC `iss + sub`, explicit consent, and independent Tenant Directory authorization. Document status is proposed for review, not live implementation. |

**Correction and exact boundary:**
- `resolvePrincipal` already contains the OIDC-claim normalization path. Do not duplicate or rewrite it merely to “add OIDC support.”
- The absent pieces are the trusted upstream Access OIDC authorization-code handler, cryptographic ID-token/JWKS validation and nonce/state/PKCE binding, provider-to-MCP resource wiring, and provider-validated identity propagation into `resolvePrincipal`.
- OAuth metadata and token endpoint scaffolding are not evidence of an operational sign-in flow. The current `/authorize` handler explicitly returns 503.
- The current shared bearer must remain a service principal. It must not be reinterpreted as a human, and there must be no fallback from a failed OAuth login to the shared bearer for human Task creation.
- The OAuth provider wrapper's existing `OAUTH_KV` guard only proves fail-closed behavior when storage is absent. It does not prove a provisioned production/staging KV namespace or a completed grant lifecycle.
- The existing email-OTP design identifies Cloudflare Access for SaaS as the intended upstream IdP, but its own status is proposed. Implementation must first verify the exact provider package API and the Access OIDC issuer, audience, JWKS and claim contract; no unverified JWT parser or caller-supplied identity may be introduced.
- Therefore the correct dependency chain is: Access OIDC + OAuth authorization handler → provider-validated MCP token context → existing `resolvePrincipal` OIDC normalization → TenantDirectory membership/policy → Task Admission Grant issuance → Ledger atomic verification/consumption → Task→Artifact evidence.
- The first code-bearing increment should be an isolated, test-first OAuth authorization-handler integration. It must fail closed on missing Access configuration, invalid signature/issuer/audience/nonce, callback replay, invalid PKCE/state, missing verified identity, and absent OAuth storage. Only after that identity boundary is exercised may Task Admission issuance and Ledger consumption be implemented.

**Status:** `OAUTH_SCAFFOLD_PRESENT / INTERACTIVE_IDENTITY_UNAVAILABLE / HUMAN_TASK_ADMISSION_BLOCKED`.

This update is source/design evidence only. No Worker code, package lock, OAuth KV, Access application, OIDC secret, binding, deployment, Main, or Production resource was changed.


### 11.12 OAuth provider integration reachability audit — wrapper is not on the deployed entrypoint

A further source audit distinguishes “OAuth wrapper exists” from “Worker routes requests through it.” The current default-branch source revisions observed on 2026-12-24 show:

| Component | Exact source blob | Observed behavior |
|---|---|---|
| Worker entrypoint | 4685b218fad92f8fe5b913c7e710a1067458d3b5 | index.js imports the default export from worker.js, exports Durable Object classes, and re-exports that Worker. It does not import or instantiate createOAuthProvider. |
| OAuth wrapper | a05ae52df029e3d4e6644a4c21e1470086248ec7 | Exports createOAuthProvider, but no call site is present in the inspected entrypoint or Worker module. |
| MCP Worker | 8911b4fc7df279ecbea7689506e0f814b2414dff | Its request router accepts /healthz and /mcp; /mcp performs direct MCP_AUTH_TOKEN comparison and resolves only service:shared-mcp-bearer. It does not delegate to the OAuth provider. |
| OAuth wrapper tests | f13e5f0da3fe748633762825d788a365a27b7528 | Tests instantiate the wrapper directly. These unit tests do not exercise the deployed Worker entrypoint or prove route reachability. |
| Package manifest / lock | cfe6270b65598c65080c9f05ea2c74e2a25e7e17 / 6fb6943491cabef33e4c7dd04651ac0a5fb996d5 | Provider dependency is pinned at 1.4.0; dependency presence does not establish runtime integration. |
| Wrangler configuration | 29017471a2589d8dfae43318df1dc39418c57d9a | Canonical and Staging configs declare OAUTH_KV namespaces and issuer/resource variables. These declarations do not prove that the OAuth provider is reachable, nor that upstream Access OIDC is configured. |

**Root cause refinement:**
- The current Worker deployment entrypoint bypasses the OAuth wrapper entirely. This is a separate defect from the wrapper's deliberate /authorize 503 fallback.
- OAuth discovery/metadata tests are isolated module tests. They cannot be treated as evidence that the actual /mcp, /authorize, /oauth/token, or discovery paths are served by the active Worker.
- The present resource route still uses the shared bearer. No verified human OAuth token context reaches resolvePrincipal.
- The existing Wrangler KV binding is configured in source, but this does not prove live namespace binding parity or a successful token lifecycle.

**Required atomic repair sequence:**
1. Add entrypoint-level regression tests that fail until the default Worker routes discovery, authorization, token, revocation, protected-resource metadata, and /mcp through the OAuth provider.
2. Integrate the provider as the single routing boundary without duplicating protocol handlers; retain the shared bearer only as an explicitly isolated service-only compatibility path, never as human fallback.
3. Add a dedicated Access OIDC authorization handler only after the actual Access for SaaS issuer, client/audience, endpoints, JWKS and supported verified-email claim contract are confirmed. The existing design document is explicitly “Proposed for user review; not implementation authorization”; do not infer provider settings from the design.
4. Pass only provider-validated identity context to the existing principal resolver. Caller-supplied identity headers, query parameters, email, tenant and project must never create identity or membership.
5. Exercise end-to-end negative tests for missing configuration, untrusted issuer/key, wrong audience, invalid signature, nonce/state/PKCE mismatch, callback replay, missing verified identity, unavailable KV and attempted shared-bearer fallback.
6. Only after the real OAuth identity boundary is proven should TenantDirectory admission and Ledger grant issuance/consumption proceed.

**Status:** OAUTH_LIBRARY_AND_WRAPPER_PRESENT / WORKER_ENTRYPOINT_BYPASSES_WRAPPER / HUMAN_OIDC_UNREACHABLE / HUMAN_TASK_ADMISSION_BLOCKED.

This is a source-level reachability finding, not a live deployment test. No Worker code, package manifest/lock, Wrangler binding, Access application, KV namespace, secret, deployment, Main, or Production resource was changed by this registry update.


### 11.13 Live Cloudflare Access prerequisite check — Access is not enabled on the inspected account

A read-only Cloudflare API request was made on 2026-12-24 against the account used for the inspected Master Brain Staging resources:

- Request: `GET /accounts/{account_id}/access/apps?page=1&per_page=1000`.
- Result: HTTP 403, Cloudflare error code `9999`, message `access.api.error.not_enabled: Access is not enabled. Visit the Access dashboard ... and click the 'Enable Access' button.`
- This is an explicit account-level product-state response, not an empty application list. It establishes that Cloudflare Access is not enabled for this inspected account at the time of the request.
- Consequently, no existing Access application, Access for SaaS OIDC issuer, client/audience, JWKS endpoint, policy, or verified-email claim contract can be evidenced from this account. The proposed Access-for-SaaS design cannot be treated as configured identity infrastructure.
- This result strengthens the prior source-level finding: the OAuth wrapper is unreachable from the Worker entrypoint, its `/authorize` fallback is 503, and the proposed upstream Access identity provider is not enabled on the inspected account.
- Do not enable Access, create an Access application, configure Access for SaaS, or provision credentials as an inferred repair. Those are account/product configuration changes with potential billing, access-policy and user-authentication consequences; they require a separate explicit authorization and confirmed design.
- The next safe code increment remains an isolated test-first change proving actual Worker entrypoint routing and fail-closed behavior, but it must not pretend to provide interactive human sign-in until an approved identity provider is enabled and its exact OIDC contract is verified.
- Scope limitation: this is an account-scoped observation for the specific Cloudflare account queried. It does not prove that Access is disabled in every other Cloudflare account the user may own.

**Status:** `CLOUDFLARE_ACCESS_NOT_ENABLED_ON_INSPECTED_ACCOUNT / UPSTREAM_OIDC_CONFIGURATION_UNAVAILABLE / HUMAN_OAUTH_NOT_OPERATIONAL`.

No Access setting, application, policy, Worker, secret, KV namespace, deployment, Main, or Production resource was changed by this check.


### 11.14 Governance Quality Gate false-green defect and isolated repair

A source-level audit of `scripts/quality_gate.py` and `.github/workflows/quality-gate.yml` at Main baseline `489d086d38f46165084c7b6c5bf918be83f9fa0a` identified a false-green CI path:

- The script only discovered `git diff --cached --name-only`, which is empty in a normal GitHub Actions checkout because no files are staged.
- The workflow passed `--ci`, but the script did not parse that argument and therefore still selected staged files.
- The workflow appended `|| true`, explicitly suppressing any nonzero Quality Gate result.
- Consequently, a green Quality Gate run did not establish that the PR's changed files had been evaluated.

An isolated repair was implemented in Master_Brain PR #64:

- PR: `https://github.com/mohammadrezayaghoobi123-dev/Master_Brain/pull/64`
- Branch: `fix/quality-gate-ci-diff-scope-20261224`
- Exact head: `516e78ccc1804222be1975daeabe52883125dc3c`
- Changed files are limited to `.github/workflows/quality-gate.yml`, `scripts/quality_gate.py`, and `scripts/tests/test_quality_gate_ci.py`.
- CI mode now uses the event's `QUALITY_GATE_BASE_SHA` and NUL-delimited `git diff --name-only --diff-filter=ACMR -z BASE...HEAD`; missing base or diff failure returns nonzero. Local staged-file behavior remains separate.
- The workflow fetches full history for merge-base calculation and no longer suppresses Quality Gate failures.
- Five regression tests cover base-to-HEAD file selection, filenames with spaces, missing base, Git diff failure, and validator iteration over the selected file set.

TDD evidence:
- Initial red on PR #64 head `0551697ceab3e20d07f262f47722513fe94d1269`: all three initial tests errored because `get_ci_changed_files` did not exist.
- Second red on intermediate head `271f01f25c6959379b0ac7bce87419cc87f079be`: the newly active CI path exposed a `NameError` where validators still iterated `staged_files`.
- Green on exact final head `516e78ccc1804222be1975daeabe52883125dc3c`: all five regression tests and the Quality Gate command passed. Exact-head PR Quality Checks run `51456594407`, Quality Gate run `51456594553`, Runtime Build and Contract CI run `51456594503`, and Organization Policy run `51456594484` all completed successfully. Runtime evidence includes PostgreSQL integration tests, dependency audit, Docker Compose validation, production container build and smoke test.

PR #64 remains OPEN / Draft / Unmerged. These are CI and source-level proofs for the isolated governance repair, not permission to merge or deploy. Main and Production remain unchanged.

### 11.15 Push-workflow anomaly — failure without returned jobs

On exact PR #64 head `516e78ccc1804222be1975daeabe52883125dc3c`, GitHub Actions also reported a separate push-event run `51456587791` for `.github/workflows/ci.yml` as `completed / failure`. The run metadata identifies branch `fix/quality-gate-ci-diff-scope-20261224`, while the inspected workflow declares push triggers only for `main` and `staging`. The GitHub workflow-jobs endpoint returned an empty job list for this run.

This observation is not used to invalidate the four successful PR-event workflows, nor is its cause guessed. It remains `UNKNOWN` pending an independently retrievable run/event explanation. Do not claim that the push workflow passed or that its failure was caused by the Quality Gate change.


A second independent observation reproduced the same empty-job pattern on PR #63's documentation-only head `424310e56d062b1cea73525f81da4834f802cb05`:

- Push-event run: `51456816834`, workflow path `.github/workflows/ci.yml`, conclusion `failure`.
- Event metadata identifies the pushed branch as `docs/system-integration-registry-v1-20261224`.
- The inspected workflow declares `push.branches: [main, staging]`, so this feature branch does not match the declared push filter.
- The GitHub Actions jobs endpoint again returned an empty job list.

This repeated evidence supports classifying the run as a workflow/event/check-suite anomaly rather than a failed executable job. Its exact platform-level cause remains unknown because there is no job log or returned job record. It does not justify changing branch filters or broadening legacy CI triggers; do not make a speculative workflow edit.


### 11.16 Task Admission → Orchestrator Ledger runtime bridge: exact call-graph gap

A fresh source-level audit of `mohammadrezayaghoobi123-dev/Chat-gpt` default branch `main` confirms that the cryptographic Task Admission primitives are implemented but are not connected to the deployed Worker → TenantDirectory → OrchestratorLedger request path.

Exact source evidence:

- `cloud-engineering-connector/worker.js`, blob `8911b4fc7df279ecbea7689506e0f814b2414dff`: imports only `authorizeProjectAction`, `resolvePrincipal`, `resolveTenantContext`, and `createTenantDirectoryAdapters`. It authenticates the inbound `MCP_AUTH_TOKEN` as `service:shared-mcp-bearer`. The only mutating tool in its tool inventory is `create_change_pr`; that path checks TenantDirectory membership and project policy before GitHub writes. No task creation call or admission-grant verification is present in the Worker.
- `cloud-engineering-connector/orchestrator-admission.js`, blob `7fb085205b1d6ed39208e855b94e800ab7d74670`: implements `createTaskAdmissionGrant`, `decodeTaskAdmissionGrantClaims`, `verifyTaskAdmissionGrant`, and canonical Task/digest helpers. These are library exports, not evidence of runtime use.
- `cloud-engineering-connector/identity/tenant-directory.js`, blob `2551e635a9189702dd5dfadabef62e783ee15571`: exposes membership and project-policy operations (`getActiveMembership`, `upsertMembership`, `revokeMembership`, `upsertProjectPolicy`, `authorizeProjectAction`). No admission-grant issuance method is exposed.
- `cloud-engineering-connector/identity/tenant-directory-adapter.js`, blob `a0efff296235b6b52ab6fcd568f1f0858744b84b`: adapts membership and project-policy operations only; it has no grant-issuance adapter.
- `cloud-engineering-connector/orchestrator-ledger.js`, blob `35662c3f39440e5bf3bcde0e7066100b5babc25d`: `createTask` requires `workerId === "orchestrator-scheduler"` and a consumed `LEDGER_WORKER_ASSERTION_KEYS` assertion scoped to `system/createTask`. The inspected method does not accept or verify a TenantDirectory Task Admission grant.
- `cloud-engineering-connector/orchestrator-worker-identity.js`, blob `fc3adc086a0ae596a1df0c2c651ffe6a604b6743`: provides a separate HMAC worker assertion mechanism; its existence does not establish a grant-verification bridge.

The source-level integration gap is therefore not simply a missing call in one file: there are two independent authorization artifacts (Ed25519 TenantDirectory admission grant and HMAC Ledger worker assertion), but no proven runtime composition that binds the verified human/service principal, active membership version, project policy decision, canonical Task digest, idempotency digest, admission grant, and one-time Ledger assertion consumption into one task-creation transaction.

Required atomic implementation boundary (not yet implemented):

1. Establish an authenticated principal from a verified identity provider; caller-supplied tenant, project, email, principal, or role values must never establish identity.
2. Resolve active membership and policy from TenantDirectory, then issue a short-lived Ed25519 grant bound to the exact canonical Task, tenant/project, membership version, policy epoch/rule, decision ID, and idempotency digest.
3. At the Ledger boundary, verify the grant against a trusted public-key set and independently verify/consume the scheduler worker assertion. Both checks must precede any task or idempotency write.
4. Bind grant JTI/admission ID to durable single-use consumption and idempotent retry semantics. A replay, stale membership/policy, wrong tenant/project, wrong task digest, wrong idempotency digest, invalid signature, or missing key/config must fail closed without task creation.
5. Add Worker-entrypoint → TenantDirectory → Ledger integration tests using real Durable Object test bindings, including concurrency/replay and rollback cases. Library-only unit tests are insufficient.
6. Only after these tests pass may Task → Artifact persistence and digest/receipt integration be marked as the next completed boundary.

Current classification:
`ADMISSION_CRYPTO_PRIMITIVES_PRESENT / TENANT_DIRECTORY_GRANT_ISSUANCE_ABSENT / LEDGER_GRANT_VERIFICATION_ABSENT / WORKER_TASK_ROUTE_ABSENT / HUMAN_IDENTITY_UNREACHABLE / END_TO_END_TASK_ADMISSION_NOT_PROVEN`.

This is a source-level finding against the inspected default-branch blobs, not a live deployment assertion. No runtime source, secrets, Cloudflare resources, Main, Production, merge, or deployment were changed by this audit.


### 11.17 Task → Artifact persistence boundary — task state is durable, artifact custody is not evidenced

A separate read-only source audit inspected the current `mohammadrezayaghoobi123-dev/Chat-gpt` default-branch implementation and configuration. It distinguishes durable Task orchestration records from durable storage and verifiable custody of Task outputs.

Exact source evidence:

| Component | Exact source blob | Observed behavior |
|---|---|---|
| Orchestrator Ledger schema and Task creation/transition | `cloud-engineering-connector/orchestrator-ledger.js`, `35662c3f39440e5bf3bcde0e7066100b5babc25d` | `orchestrator_tasks` stores a bounded JSON Task projection in `task_json`, with state, version, timestamps, tenant/project scope and idempotency/input hashes. `createTask` persists the Task projection; `transitionTask` updates that projection and may enqueue an Outbox event in the same transaction. No artifact manifest, artifact reference, content-addressed object locator, or artifact retrieval API is present in this inspected Ledger module. |
| Task Admission normalization | `cloud-engineering-connector/orchestrator-admission.js`, `7fb085205b1d6ed39208e855b94e800ab7d74670` | Admission canonicalizes and hashes the Task projection, rejects secret-like fields, and imposes a 32 KiB Task bound. This proves a Task digest primitive, not persistence or custody of external output bytes. |
| Worker entrypoint and tool inventory | `cloud-engineering-connector/worker.js`, `8911b4fc7df279ecbea7689506e0f814b2414dff` | The inspected tool inventory exposes project inspection, file reads, engineering/architecture review and `create_change_pr`; it does not expose a Task artifact upload, commit, fetch, or verify route. The Worker does not invoke Ledger Task creation in this revision. |
| KnowledgeStore document-reference subsystem | `cloud-engineering-connector/knowledge-store.js`, `aad5d80356e02ecff973c9359e71d4f824e3c01c` | `knowledge_document_refs_v4` records tenant/project-scoped GitHub document identity, repository/path, Git commit SHA and content SHA-256. It enforces immutable mapping of a Git revision to its content digest and supports derived document indexing. This is a Git-backed knowledge-document reference/index, not evidence of a general Task-output artifact store or immutable artifact object lifecycle. |
| Worker resource configuration | `cloud-engineering-connector/wrangler.toml`, `29017471a2589d8dfae43318df1dc39418c57d9a` | Declares KV and Durable Object bindings for OAuth, KnowledgeStore, OrchestratorLedger and TenantDirectory. The inspected configuration declares no R2/object-storage bucket binding for Task artifacts. |
| Cloud-agent resource configuration | `cloud-agent/wrangler.toml`, `60f5cb322f4849531cb05f7a9abc93c6799fe78a` | Declares AI and Durable Object bindings for agent sessions/budget; no artifact object-storage binding is declared in this inspected file. |

The Ledger Outbox must not be misclassified as artifact storage: its `payload_json` transports bounded event envelopes, and its receipt table stores event type, schema version, envelope digest, consumer identity, receipt time and lease generation. These records establish delivery/processing evidence; they do not establish durable retention, retrieval, authorization, integrity verification or lifecycle management for the actual Task output bytes.

The KnowledgeStore must also not be misclassified as a Task artifact store. Its Git document references are useful immutable revision pointers for repository documents, but the inspected API does not provide a general artifact namespace bound to Task ID, Task version, output role, producer identity, media type, byte length, digest, retention policy and retrieval authorization.

**Root cause / missing integration contract:**

1. Task state and execution transitions are persisted, but no proven Task completion path atomically registers one or more output artifacts against the exact terminal Task version.
2. No inspected Worker route uploads output bytes to a durable object store and returns an immutable content-addressed reference.
3. No artifact manifest schema was found binding `tenantId`, `projectId`, `taskId`, terminal Task version/digest, producer identity, artifact role, media type, byte length, SHA-256, storage locator, creation time and retention/expiry policy.
4. No verified read path was found enforcing tenant/project/Task authorization before artifact retrieval and recomputing the content digest.
5. No proven atomic protocol links Task terminalization, artifact manifest registration, Outbox publication and consumer receipt. A Task marked complete while its output is absent, or an artifact stored but never referenced by the Task, remains an unresolved split-brain failure mode.
6. No evidence currently establishes artifact backup/restore, deletion/retention semantics, legal hold, orphan reconciliation, size limits, malware/content validation, or anti-substitution controls.

**Required atomic repair sequence (design boundary only; no implementation authorization inferred):**

- Define the artifact manifest and canonical digest contract before choosing a storage provider. Keep object bytes outside the Task JSON projection; Task JSON should carry only bounded, validated immutable artifact references.
- Define a two-phase completion protocol with an explicit non-terminal/pending-artifact state or equivalent durable intent: reserve output intent; upload to a non-public immutable object key; independently verify byte length and digest; register the manifest under tenant/project/Task/version; then atomically commit terminal Task state plus Outbox event/receipt intent. Recovery must distinguish missing object, unregistered object, committed manifest with non-terminal Task, and terminal Task with missing artifact.
- Require idempotent upload/registration keyed by Task ID, terminal version and artifact role; reject digest/metadata substitution and cross-tenant/project references.
- Add negative tests for partial upload, timeout after object write, duplicate upload, digest mismatch, stale Task version, cross-tenant read, missing object, object replacement, manifest replay, Outbox failure and crash/restart recovery.
- Add independent retention, deletion, backup/restore, orphan-sweep and audit-provenance tests before any artifact capability is marked production-ready.
- Only after the contract is agreed should an isolated candidate implement the storage adapter and Task/Outbox integration. Do not silently add an R2 bucket, public URL, credential, binding, or production storage resource.

**Current classification:**
`TASK_STATE_PERSISTENCE_PRESENT / KNOWLEDGE_GIT_DOCUMENT_REFERENCES_PRESENT / TASK_ARTIFACT_OBJECT_STORE_NOT_EVIDENCED_IN_INSPECTED_SOURCE_AND_CONFIG / TASK_ARTIFACT_MANIFEST_ABSENT / TASK_TO_ARTIFACT_ATOMIC_COMMIT_NOT_PROVEN / ARTIFACT_RECOVERY_AND_RETENTION_UNKNOWN`.

Scope: this is a source/configuration audit of the named Chat-gpt default-branch blobs and inspected Wrangler configurations. It does not prove that no external artifact store exists elsewhere in the wider system, nor does it test live object storage. No code, Worker binding, bucket, secret, cloud resource, Main, Production, merge or deployment was changed.


### 11.18 Live Cloudflare Worker configuration drift — declared runtime resources are absent from active version

A read-only Cloudflare API audit compared the Git source/configuration for `mohammadrezayaghoobi123-dev/Chat-gpt` with the active Cloudflare Worker deployment. This is stronger evidence than comparing Wrangler configuration alone: the active deployment and its version resource metadata were read directly from Cloudflare.

**Git source baseline:**
- `cloud-engineering-connector/index.js`, blob `4685b218fad92f8fe5b913c7e710a1067458d3b5`, imports `./worker.js` and exports the `KnowledgeStore`, `OrchestratorLedger`, `TenantDirectory`, and `WriteControl` Durable Object classes.
- `cloud-engineering-connector/worker.js`, blob `8911b4fc7df279ecbea7689506e0f814b2414dff`, passes `env.TENANT_DIRECTORY` into `createTenantDirectoryAdapters` on its project mutation path.
- `cloud-engineering-connector/wrangler.toml`, blob `29017471a2589d8dfae43318df1dc39418c57d9a`, declares `OAUTH_KV`, `KNOWLEDGE_STORE`, `ORCHESTRATOR_LEDGER`, and `TENANT_DIRECTORY` in the default environment; Staging additionally declares `WRITE_CONTROL`.

**Live Cloudflare evidence (read-only):**
- Worker: `chat-gpt111`.
- Active deployment ID: `8ba62286-395e-4082-9d69-29e40c4e9f09`.
- Active version ID: `b4667a11-aa74-49ca-8d29-2f7b62608de0`, version number `35`, created `2026-11-03T14:29:40.273955Z`, 100% allocation.
- Direct `GET /workers/scripts/chat-gpt111/settings` and `GET /workers/scripts/chat-gpt111/versions/{active-version-id}` both returned the same seven active bindings: `GITHUB_READONLY_TOKEN`, `GITHUB_TOKEN`, `MCP_ALLOWED_ORIGINS`, `MCP_AUTH_TOKEN`, `MCP_RATE_LIMITER`, `PUBLIC_READ_ONLY`, and `SERVICE_MODE`.
- The active version's `script.handlers` contains only `fetch`; its runtime metadata reports compatibility date `2026-10-23` and no compatibility flags.
- The active version metadata does not report any `OAUTH_KV`, `KNOWLEDGE_STORE`, `ORCHESTRATOR_LEDGER`, or `TENANT_DIRECTORY` binding. The version response does not report named Durable Object class handlers for the four classes exported by the repository entrypoint.
- The Cloudflare architecture discovery for this Worker independently exposed the rate-limit resource and no Durable Object/KV resource relationships. Discovery coverage for deployed bindings was reported complete.

**Impact / root-cause classification:**

This is a material source-to-deployment configuration drift, not proof that the Durable Object implementation is broken. The repository declares runtime dependencies that are absent from the active Worker version metadata. In particular, the inspected Worker mutation path references `env.TENANT_DIRECTORY`; the active deployment does not expose that binding. Therefore the project-policy/membership-backed mutation path cannot be considered operationally wired on the inspected active version. The Ledger and KnowledgeStore class exports in source likewise do not prove that their namespaces are bound to this live Worker.

The audit does not establish whether the Worker is intentionally a legacy read-only service, whether a different Worker/version is the intended current runtime, or whether another ingress path serves these capabilities. Those remain explicit unknowns. Do not repair by blindly uploading the current branch: that could alter a live service, reconcile Durable Object namespaces, or change behavior without a reviewed migration and compatibility plan.

**Required repair sequence (design only):**
1. Establish the intended runtime target and deployment ownership: confirm whether `chat-gpt111` is the canonical active Worker or a legacy/compatibility endpoint.
2. Produce an exact source-to-active-version provenance comparison, including deployed module content, exports, bindings, compatibility flags, migration tag, routes, callers and environment-specific configuration.
3. Build a Staging-only candidate with the exact intended code and explicit bindings. Validate namespace IDs/class identity and migrations before any deployment.
4. Add deployment conformance checks that compare required bindings/exports against the version metadata and fail closed when any required resource is absent. The check must distinguish intentionally optional resources from required runtime dependencies.
5. Exercise authenticated negative and positive tests for membership/policy access, Ledger, KnowledgeStore and OAuth behavior in Staging. Verify actual request paths and DO persistence, not merely metadata.
6. Only after independent Staging evidence and an explicit production change approval may any live binding or Worker version be changed.

**Current classification:**
`REPOSITORY_DECLARED_DO_AND_KV_DEPENDENCIES_PRESENT / ACTIVE_WORKER_VERSION_35_DO_AND_KV_BINDINGS_ABSENT / WORKER_SOURCE_TO_DEPLOYMENT_DRIFT_CONFIRMED / TENANT_DIRECTORY_MUTATION_PATH_NOT_PROVEN_OPERATIONAL / INTENDED_RUNTIME_ROLE_UNKNOWN / NO_LIVE_REPAIR_AUTHORIZED`.

Scope: all Cloudflare calls in this section were GET/read-only. No Worker upload, binding mutation, migration, secret read, secret write, KV/DO operation, request that changes application state, Main change, Production change, merge or deployment was performed.


### 11.19 Active Worker lineage and tenant-write authorization drift — current main is not the deployed runtime

A further read-only audit enumerated every Worker script in the Cloudflare account, inspected active production/Staging module content, inspected version metadata, and compared the deployed bundle with the current `Chat-gpt/main` source. This resolves part of the ambiguity recorded in 11.18 and identifies a security-relevant gap in the active production-named Worker.

**Cloudflare Worker inventory (account-level list, fetched 2026-12-24):**
- `chat-gpt111`: active deployment `8ba62286-395e-4082-9d69-29e40c4e9f09`, version `b4667a11-aa74-49ca-8d29-2f7b62608de0` (version 35), 100% allocation.
- `chat-gpt111-staging`: active deployment `ea057836-238f-49e1-87e0-455fe01f0913`, version `2a3283f0-f443-4d51-885c-e30e4ff7434a` (version 32), 100% allocation.
- `master-brain-cloud-agent`: active version `b5a8f54d-e2bc-4e3f-8a4b-b2172b739e2c` (version 5), 100% allocation.
- `master-brain-cloud-agent-replay-staging`: active version `24c0cda9-3b28-46a7-8466-ccd7926c9b03`, 100% allocation.

**Deployed code-content inspection (Cloudflare GET script content, no request execution):**
- Production-named `chat-gpt111` bundle contains `create_change_pr` and `createChangePr(args, env)`, and contains the old `feature/cloud-engineering-connector` base-branch constant.
- Its deployed `createChangePr` implementation validates the allowed base branch, path safety, duplicate paths and size limits, then proceeds through GitHub operations. The inspected function signature and body contain no `tenant_id`, `project_id`, TenantDirectory adapter, `resolveTenantContext`, or `authorizeProjectAction` call.
- The deployed production-named bundle contains no `TENANT_DIRECTORY`, `ORCHESTRATOR_LEDGER`, `KnowledgeStore`, `createTask`, or `createTenantDirectoryAdapters` symbols. Its current non-secret binding inventory contains only `MCP_RATE_LIMITER`. The settings inventory does include secret bindings named `MCP_AUTH_TOKEN`, `PUBLIC_READ_ONLY`, `SERVICE_MODE`, `GITHUB_TOKEN` and `GITHUB_READONLY_TOKEN` (names/types only; secret values were not read). The deployed bundle contains no `PUBLIC_READ_ONLY` or `SERVICE_MODE` reference, so the presence of those secret bindings does not prove that the active code enforces read-only mode or cloud-mode policy.
- Staging `chat-gpt111-staging` bundle contains `create_change_pr`, `architecture_analyze`, and `WriteControl`, but no `TENANT_DIRECTORY`, `ORCHESTRATOR_LEDGER`, `KnowledgeStore`, `createTask`, or `createTenantDirectoryAdapters` symbols. Its active settings bind `WRITE_CONTROL`, but do not bind the three newer classes.
- These are deployed-bundle observations, not live write attempts. No MCP write tool was invoked and no GitHub write was attempted.

**Current repository source baseline:**
- `Chat-gpt/main` currently resolves to commit `c17d5385a62d2d1ea3be7ff7577b52be7ffafb8b`.
- `cloud-engineering-connector/index.js`, blob `4685b218fad92f8fe5b913c7e710a1067458d3b5`, imports the Worker and exports `KnowledgeStore`, `OrchestratorLedger`, `TenantDirectory`, and `WriteControl`.
- `cloud-engineering-connector/worker.js`, blob `8911b4fc7df279ecbea7689506e0f814b2414dff`, imports `authorizeProjectAction`, `resolvePrincipal`, `resolveTenantContext`, and `createTenantDirectoryAdapters`; its current `createChangePr` path resolves active membership and project authorization before the first GitHub API request.
- `cloud-engineering-connector/wrangler.toml`, blob `29017471a2589d8dfae43318df1dc39418c57d9a`, declares `OAUTH_KV`, `KNOWLEDGE_STORE`, `ORCHESTRATOR_LEDGER`, and `TENANT_DIRECTORY` for the default Worker; the Staging environment also declares `WRITE_CONTROL`.
- Historical PR #126, which carried the architecture analyzer/console and WriteControl candidate, is **closed and unmerged** (head `647cf07f50d5a770f87706f6cf7df887047631e9`). It is not a valid source of authority for current `main`, and its old Staging lineage must not be mistaken for the current main runtime.

**Security and integration impact:**

The active production-named Worker is not running the current `main` authorization implementation. Its deployed write-capable `create_change_pr` path has no tenant/project authorization visible in the inspected bundle. The old path still has repository allowlisting, path validation, payload limits and bearer authentication elsewhere in the Worker, but those controls do not establish tenant membership or project-policy enforcement. Therefore tenant-isolated write authorization is **not proven in the active production-named Worker**. This is a high-priority security/configuration drift finding; it is not evidence that an unauthorized party has successfully written anything.

The Staging Worker is also not a valid conformance target for the current `main` runtime: its active bundle contains the older analyzer/console/WriteControl code path and lacks the newer Ledger/TenantDirectory/KnowledgeStore bindings and implementation symbols. The Staging label alone does not establish that it is testing the current main source.

**Root-cause classification:**
`CLOUDFLARE_WORKER_INVENTORY_COMPLETE_FOR_ACCOUNT / ACTIVE_PRODUCTION_NAMED_WORKER_SOURCE_DRIFT_CONFIRMED / DEPLOYED_WRITE_TOOL_WITHOUT_TENANT_PROJECT_AUTHORIZATION_CONFIRMED_BY_BUNDLE_INSPECTION / CURRENT_MAIN_TENANT_AUTHORIZATION_PRESENT_IN_SOURCE_ONLY / STAGING_RUNTIME_IS_LEGACY_CANDIDATE / PR_126_CLOSED_UNMERGED / CANONICAL_DEPLOYMENT_PROVENANCE_AND_RELEASE_LINEAGE_UNRESOLVED`.

**Required atomic repair sequence (design only):**
1. Treat the current production-named write path as a release blocker for tenant-isolated operation; do not make further write-capable feature additions against it.
2. Establish the canonical source commit, Worker name, environment, deployment owner, and required runtime bindings as an explicit signed/reviewed release manifest.
3. Build a new isolated Staging candidate from an approved current-main commit, not from closed PR #126 or the old feature branch.
4. Require the candidate's deployed bundle to prove tenant membership and project-policy checks before any GitHub write; require absent TenantDirectory, missing policy, stale membership and cross-tenant inputs to fail closed.
5. Add a deployment conformance gate comparing exact commit identity, module digest, exported DO classes, binding names/namespace IDs, compatibility flags and migration tag against the release manifest. A green source CI must not certify a different active bundle.
6. Verify Staging namespace identity and migration state without deleting, recreating, renaming or transferring any existing namespace.
7. Run authenticated positive/negative acceptance and recovery tests on the isolated candidate. Only then prepare a separately reviewed Production release; no Production deployment is implied or authorized by this registry finding.

Scope: Cloudflare inventory, Worker diagrams, settings, version metadata and active script content were read via GET. GitHub source and PR metadata were read only. No Worker request invoking application behavior, secret value, write tool, deployment, binding mutation, DO migration, namespace operation, KV operation, Main change, Production change, merge or deployment was performed.


### 11.22 PR #781 private Runtime candidate versus deployed Cloudflare topology — 2026-12-24

This section reconciles the new private Orchestrator Runtime source candidate with the actual Worker topology visible through the connected Cloudflare account. It supersedes any reading of Sections 11.9–11.18 that would imply either that no Runtime adapter code exists anywhere, or that the adapter is already deployed.

**Candidate source evidence — Chat-gpt PR #781**

- PR #781 exact candidate head: \`ce93831d8f16c68b40c1ddf6bcd1b890ba00089b\`, OPEN / DRAFT / UNMERGED.
- \`cloud-engineering-connector/orchestrator-runtime/worker.js\`, blob \`8810189a225428fb8111d246e071987ca8a98ade\`: a private Runtime adapter verifies a role/operation/request-digest-bound caller assertion, verifies the Ed25519 Task Admission grant for \`createTask\`, mints an Ed25519 v4 Orchestrator capability, and invokes the Ledger Durable Object through its cross-script binding.
- \`cloud-engineering-connector/orchestrator-runtime/caller-identity.js\`, blob \`6e827640f38fbbf6229c4b58025653e7c78bfcfc\`: HMAC caller assertions bind principal, role, operation, canonical request digest, expiry, and JTI. Runtime authorization also requires the expected fixed principal and key ID for each system role.
- \`cloud-engineering-connector/orchestrator-runtime/wrangler.toml\`, blob \`795ef5666a447d1d487cb23dd186aa48bbbb79ba\`: source declares a Staging-only Worker with \`workers_dev = false\`, \`preview_urls = false\`, and a cross-script Ledger binding to \`chat-gpt111-staging\`. Required caller keys, Ledger private signing keys, and Task Admission public keys are documented as required configuration, not supplied values.
- \`cloud-engineering-connector/wrangler.toml\`, blob \`3704642f1bb1a381e0f7e248d42ff89558d41494\`: source declares the Staging \`ORCHESTRATOR_RUNTIME\` Service Binding. This is source configuration, not proof of a deployed binding.
- The default MCP entrypoint \`cloud-engineering-connector/worker.js\`, blob \`8911b4fc7df279ecbea7689506e0f814b2414dff\`, still does not call \`env.ORCHESTRATOR_RUNTIME\`, mint a Runtime caller assertion, issue a Task Admission grant, or invoke the Ledger. It authenticates the shared bearer as \`service:shared-mcp-bearer\` and uses TenantDirectory for the separate \`project.create_pr\` path. Therefore the private adapter exists in the candidate branch, but no ingress-to-Runtime call path is proven.
- The Runtime intentionally returns HTTP 503 before Ledger mutation for all eight Agent operations and for Owner commands. Its test file, blob \`dc7431d4b6dc79fd56642b64ba246ae5e44b5707\`, now verifies all eight Agent operations fail closed with zero Ledger calls and that a validly signed Task Admission grant cannot be reused against a different Task.
- The Cloud Agent Worker is a separate user/session service. Its deployed user principal and session capability are not an independently verified per-Agent execution identity; do not connect them by equating user ID, session ID, and Ledger worker ID.

**Live Cloudflare metadata — read-only cross-check**

The connected Cloudflare account was queried directly for the three relevant deployed Workers. The discovery reported complete deployed-binding coverage for each selected Worker:

- \`chat-gpt111-staging\`: active deployment \`ea057836-238f-49e1-87e0-455fe01f0913\`, created 2026-11-02. The discovered deployed relationships contain \`WRITE_CONTROL\`, \`MCP_RATE_LIMITER\`, and its workers.dev endpoint. No deployed \`ORCHESTRATOR_RUNTIME\` Service Binding, \`ORCHESTRATOR_LEDGER\`, or \`TENANT_DIRECTORY\` relationship was returned.
- \`chat-gpt111\`: active deployment \`8ba62286-395e-4082-9d69-29e40c4e9f09\`, created 2026-11-03. The discovered deployed relationships contain the rate limiter, workers.dev, and a preview version; no Durable Object or Runtime Service Binding relationship was returned.
- \`master-brain-cloud-agent\`: active deployment \`d77d0b5e-08b6-4e30-ade0-8f5ea5de142a\`, created 2026-11-03. The discovered relationships contain Workers AI, \`AgentBudget\`, \`AgentSession\`, and its rate limiter; no Runtime Service Binding relationship was returned.
- A direct lookup for \`chat-gpt111-orchestrator-runtime-staging\` returned “No Worker with that name was found in the account this sign-in can read.” This is scoped to the connected account identity; it does not prove that no such Worker exists in another Cloudflare account.

The live topology therefore confirms a source-to-deployment gap: the private Runtime and Staging Service Binding are declared in PR #781 source, but are not present in the inspected active Cloudflare deployment. The Staging deployment also predates the candidate source. Do not treat Wrangler dry-run output as deployed binding evidence.

A fresh read-only R2 bucket-list request to the same inspected account returned HTTP 403 / Cloudflare error `10042`: “Please enable R2 through the Cloudflare Dashboard.” Bucket inventory is therefore unavailable in this account because R2 is not enabled. This does not establish whether an Artifact Store exists in another account or provider. No R2 subscription, bucket, billing setting, or credential was created or changed.

**Exact-head verification — PR #781**

On candidate head \`ce93831d8f16c68b40c1ddf6bcd1b890ba00089b\`:

- Cloud Engineering Connector CI run \`51458891031\`: SUCCESS; 31 test files / 230 tests passed; npm audit reported 0 vulnerabilities; JavaScript syntax checks and Wrangler dry-runs passed.
- Full History Secret Scan run \`51458891051\`: SUCCESS; 11,506 reachable commits; 263 merge revisions; all 263 merge revisions covered (262 two-parent scans plus one conservative octopus scan); Gitleaks count reconciled exactly at 11,126; no leaks found.
- Gitleaks Allowlist Integrity run \`51458891055\`: SUCCESS.
- SonarCloud Code Analysis: SUCCESS.
- \`post-deploy-staging-smoke\`: SKIPPED. No deployment or live Runtime invocation is evidenced by this check.
- Allowlist necessity remains \`UNKNOWN / NOT RUN\`; a clean baseline under the current allowlists does not prove that each historical exception is necessary.

**Corrected classification**

\`PRIVATE_RUNTIME_ADAPTER_SOURCE_PRESENT / TASK_ADMISSION_GRANT_VERIFICATION_PRESENT / AGENT_AND_OWNER_CALLERS_FAIL_CLOSED / DEFAULT_MCP_INGRESS_NOT_CONNECTED / TENANTDIRECTORY_GRANT_ISSUER_NOT_PROVEN / PRIVATE_RUNTIME_NOT_FOUND_IN_INSPECTED_ACCOUNT / LIVE_STAGING_BINDING_ABSENT / NOT_DEPLOYED / NOT_END_TO_END_READY\`.

The next safe code boundary is not to expose the shared MCP bearer as Scheduler or Agent authority. It is to implement and test a trusted Task Admission issuer from a separately authenticated principal and current TenantDirectory membership/policy decision, then connect a dedicated trusted caller to the private Runtime. Agent execution identity and Owner proof require their own independent credential/proof providers. Only after key custody, provider ownership, revocation/rotation, and exact Staging bindings are proven may a Staging deployment be proposed. No Worker deployment, secret/key provisioning, binding mutation, API/data contract change, schema migration, merge, Main, or Production change was performed by this audit.


### 11.20 Full-history Gitleaks failure — 17 generic-api-key findings mapped to non-secret source contexts

A read-only audit inspected scheduled GitHub Actions run `50793854126` on `Chat-gpt/main` commit `c17d5385a62d2d1ea3be7ff7577b52be7ffafb8b` (2026-12-21). The workflow uses Gitleaks `8.30.1`, `.gitleaks.toml`, full-history checkout, and disables comment/artifact upload. The first Gitleaks action step failed and the subsequent custom full-history/merge-resolution audit steps were skipped. The log reports **17 findings**, all under rule `generic-api-key`.

Each finding's commit/file/line context was inspected without exposing the matched value. The 17 findings map to:
- Commit/blob identifiers recorded in security or project-state documentation.
- A Gitleaks rule-source commit constant and a test line that deliberately exercises API-key-shaped scanner input.
- Test-only idempotency identifiers in the intent-queue and platform-admission-scheduler suites.
- Deliberate synthetic `SECRET`/HMAC fixtures in security and scheduler tests.
- A `claimKeys` source identifier in the TenantDirectory signer assertion implementation.

No inspected finding was identified as a live provider token or production credential. This is a context-based classification of the 17 reported findings, not proof that every historical secret in every fetched Git ref is absent. The full-history scan remains failed until the exact findings are handled and the scan reruns.

**Current allowlist integrity contract:**
- `.gitleaks.toml`, blob `64a4e5d46b0bb6969d0c4df5c4e4e038c7fa5453`, currently contains 32 allowlist entries.
- `security/validate_gitleaks_allowlists.py`, blob `8aeefd2b7d845d95a9d8b877cf1a818d9c0878e1`, pins `EXPECTED_ALLOWLIST_COUNT = 32`, 15 historical line-exact exceptions, and an immutable baseline for 15 legacy allowlists.
- `security/tests/test_gitleaks_allowlist_integrity.py`, blob `45c399b7f809d4bb4dbf0b9e90cbe058caf7c016`, asserts the 32-entry count and exact historical exception inventory.
- The current strict policy requires each line exception to bind a single full commit SHA, one anchored file path, `targetRules=["generic-api-key"]`, `condition="AND"`, `regexTarget="line"`, and a regex equal to the exact pinned source line. Broad patterns, widened paths, changed commits, and unscoped exceptions are rejected.

**Root cause:** the scanner has discovered 17 additional historical source lines that are not represented in the current exact-line exception inventory. The first action fails before `validate_gitleaks_allowlists.py` and the custom full-history scanner can complete, so the intended diagnostic/coverage stages do not run on this scheduled attempt.

**Recommended atomic repair (not yet implemented):**
1. Add one exact exception for each of the 17 reviewed tuples (full commit SHA + exact path + exact source line), with no wildcard or path-wide suppression.
2. Extend `EXPECTED_LINE_EXCEPTIONS` and the test's expected exception inventory with the same exact tuples; increase the expected total from 32 to 49 only if all 17 additions remain distinct and the validator confirms the resulting inventory.
3. Add adversarial tests proving each new exception fails if its commit, path, line, or literal changes, and that adjacent lines/commits remain detectable.
4. Run the focused allowlist integrity tests, Gitleaks PR-diff action, merge-resolution scan, and full-history scan. Do not mark the gate green until every stage completes and reports zero unapproved findings.

Do not replace this with a global `generic-api-key` ignore, a broad test-directory exclusion, a path-only exception, or disabling the scan. Any newly discovered real credential must instead be treated as an incident: revoke/rotate through the provider's authorized process and remove exposure from source/history under a separately reviewed remediation plan.

**Current classification:**
`GITLEAKS_FULL_HISTORY_SCAN_FAILED / 17_GENERIC_API_KEY_FINDINGS / ALL_17_CONTEXTS_REVIEWED_AS_NON_OPERATIONAL_FIXTURES_OR_IDENTIFIERS / NO_LIVE_CREDENTIAL_CONFIRMED_IN_REVIEWED_CONTEXT / EXACT_ALLOWLIST_INVENTORY_INCOMPLETE / SECURITY_GATE_NOT_GREEN`.

**Candidate-branch reconciliation (not a Main repair):** PR #781 head `ce93831d8f16c68b40c1ddf6bcd1b890ba00089b` contains 49 exact allowlist entries (`.gitleaks.toml` blob `f7f8255eaf34f87953a94994159ce96f1323deda`), pins `EXPECTED_ALLOWLIST_COUNT = 49` in validator blob `5d1e3810fe90920aa931815e0ff960f5d1550beb`, and asserts the exact inventory in test blob `7c41e4584e79233223254c3bd9230b2117a93305`. On that candidate head, Allowlist Integrity run `51458891055` and Full History Secret Scan run `51458891051` both passed; the latter reconciled 11,126 commits and covered all 263 merge revisions with no findings. This is branch-scoped evidence only: PR #781 remains Draft/unmerged, so the scheduled Main failure at `c17d5385...` remains unresolved on Main. Do not copy the candidate allowlists to Main outside the reviewed PR/change-control path.

Scope: workflow metadata and logs, allowlist config, validator and test sources were read only. No secret value was emitted in this registry, no credential was changed, no history rewrite/force push was performed, and no Main/Production, merge or deployment was changed.


### 11.21 Task Admission grant replay evidence is verified but not atomically consumed — PR #781 source audit

A focused source audit of PR #781 head \`ce93831d8f16c68b40c1ddf6bcd1b890ba00089b\` found a remaining distinction between cryptographic grant verification and durable one-time grant consumption.

**Observed source path**

- \`orchestrator-runtime/worker.js\`, blob \`8810189a225428fb8111d246e071987ca8a98ade\`, lines 149–200: \`validateTaskAdmission\` verifies the signed grant, principal, tenant/project/Task, Task digest, idempotency-key digest, input hash, membership version, policy epoch/rule, decision ID, admission ID, JTI, and grant timestamps. Immediately afterward it removes \`admissionGrant\` and \`principalId\` from the input and returns only \`{ ...ledgerInput, task }\`. The verified grant JTI and admission decision evidence are not forwarded.
- \`orchestrator-worker-identity.js\`, blob \`7a734588e7eb952e6378c0be4944996cd6b2c216\`: the v4 Orchestrator capability claim set contains the ordinary Orchestrator scope and actor ID; it has no Task Admission replay-coordinate claim.
- \`orchestrator-ledger.js\`, blob \`d32d478b34e76c207298c56adcf712d702db2cc9\`, lines 921–930 and 951–981: Ledger verifies and consumes the Orchestrator capability JTI inside the immediate transaction. It then applies tenant/project-scoped idempotency: an existing identical Task/input returns \`replay\`; a mismatch returns \`IDEMPOTENCY_CONFLICT\`; a new Task is inserted. It does not separately consume the Task Admission grant JTI or persist \`admissionId\` / \`policyDecisionId\` as Task/Audit evidence.
- \`orchestrator-admission.js\`, blob \`24d04d590a551fb23ceff966be25327ea5b2a0da\`: the signed grant contains \`jti\`, \`admissionId\`, membership and policy evidence. Maximum grant lifetime is 300 seconds.

**Security interpretation**

This is not evidence that a different Task can be created by replaying the same grant: the grant is bound to the exact principal, tenant, project, Task ID, canonical Task digest, idempotency-key digest, and input hash; Ledger idempotency returns the same Task or a conflict. That provides a strong duplicate-creation barrier while the Runtime continues to verify the grant.

However, this does **not** satisfy the earlier design requirement that the Task Admission JTI be consumed atomically with the first Task insertion, nor does it preserve the admission/policy decision receipt in Ledger/Audit. A grant can be cryptographically re-verified during its validity window, and the system cannot currently prove from Ledger state that the grant JTI was consumed exactly once. A membership/policy revocation occurring after grant issuance may also remain bounded by the grant's remaining lifetime unless a revocation check is added.

**Required decision and safe repair boundary**

- Preferred repair recommendation: carry a minimal, signed \`admissionReplay\` claim in the internal Orchestrator capability for \`createTask\` (grant JTI, issuer/subject, admission ID, issued-at, expires-at, and Task/idempotency binding digests); verify its exact shape in the Ledger; then consume the namespaced grant JTI inside the same \`transactionSync\` as first Task insertion. Check existing idempotency first so a retry of an already-created identical Task can return the same receipt without creating a second Task. The existing \`orchestrator_consumed_assertions\` table may be reusable, avoiding a new table, but this must be proven against its uniqueness, clock-domain, retention, and audit semantics.
- Persist a compact immutable admission receipt reference/digest in the existing Task/Audit evidence model, or explicitly document why the signed capability and existing Task record are sufficient. Do not silently drop \`admissionId\` and \`policyDecisionId\`.
- This changes the internal signed capability v4 claim contract and Ledger mutation semantics. No such change was made here because the required contract change has not been separately authorized. No database schema, API/data contract, migration, key, Worker, Main, or Production change was made.

**Current classification**

\`TASK_ADMISSION_SIGNATURE_AND_SCOPE_VERIFICATION_PRESENT / TASK_IDEMPOTENCY_REPLAY_BARRIER_PRESENT / ADMISSION_JTI_ATOMIC_CONSUMPTION_NOT_IMPLEMENTED / ADMISSION_DECISION_EVIDENCE_NOT_PERSISTED / INTERNAL_CAPABILITY_CONTRACT_CHANGE_REQUIRED / NOT_END_TO_END_ACCEPTANCE_COMPLETE\`.


### 11.22 Current Tenant Directory revalidation added to private Runtime candidate — PR #781

This is an additive source and CI recheck against PR #781 HEAD 3595c820a6969ccc5f30251548821309724883b7. It supersedes only the Section 11.21 statement that membership/policy revocation after grant issuance had no Runtime-side recheck. It does not resolve the separate admission-JTI consumption gap.

**Exact candidate source evidence**

| Artifact | Blob SHA | Verified behavior |
|---|---|---|
| cloud-engineering-connector/orchestrator-runtime/worker.js | 3f96ae0ddaeb56ea8f8923b0030aa77060004024 | After verifying the signed Task Admission grant, the private Runtime queries TenantDirectory for the fixed task.create action, scoped to the canonical Task digest and expected membership version. It requires the returned current decision to match the grant's principal, tenant, project, resource digest, membership ID/version, policy scope epoch, policy rule version, and decision ID before calling Ledger. |
| cloud-engineering-connector/orchestrator-runtime/wrangler.toml | d43c961f2fd1da35d519f47fac15f7fb1bf93ba2 | Candidate cross-script TENANT_DIRECTORY binding to chat-gpt111-staging; source config only, not deployed. |
| cloud-engineering-connector/cloudflare-test/orchestrator-runtime-worker.test.js | 163612fb27c764376f51e3e5e1aec9768b3eb09a | Positive Task Admission path and current Directory deny-before-Ledger behavior are covered. |

**Exact-head verification**
- Cloud Engineering Connector CI run 51461919091: success.
- Gitleaks Allowlist Integrity run 51461919241: success.
- Full History Secret Scan run 51461919521: success. Inventory reconciled 11,530 reachable commits; 263/263 Merge revisions covered; 11,150 commits scanned by Gitleaks; zero binary-only unclassified commits; zero findings.
- SonarCloud Quality Gate: success.
- Post-deploy Staging smoke: skipped. No deployment was performed.

**What this changes**
- A still-valid signed Task Admission grant is no longer sufficient by itself at this candidate Runtime boundary. Current membership and task.create policy must also allow the exact Task at the point of admission.
- A missing TenantDirectory binding or operational failure fails closed; a deny or stale membership version prevents Ledger mutation.
- This reduces the stale-grant window compared with signature/TTL-only validation.

**What remains unproven**
1. TenantDirectory and OrchestratorLedger are separate Durable Objects. The recheck and Task insert are not one atomic transaction. A policy or membership change after the Directory decision but before the Ledger commit remains a narrow race. This is not strict immediate revocation.
2. The task.create policy action is default-deny until explicitly provisioned through the authorized TenantDirectory policy process. The CI stub does not prove a live policy rule exists.
3. Task Admission grant JTI is still not separately consumed atomically with first Task insertion, and admission ID / policy decision evidence is not yet persisted in Ledger state. Task idempotency remains a duplicate-creation barrier, not one-time grant consumption.
4. The default MCP Worker still has no verified call path to this private Runtime. Scheduler-to-Runtime-to-Ledger end-to-end invocation remains unproven.
5. Agent identity provider and Owner proof provider remain unavailable and fail closed.
6. No Worker deployment, secret provisioning, key change, Durable Object migration, Main/Production change, merge, or live invocation occurred.

**Revised classification**
TASK_ADMISSION_SIGNATURE_AND_SCOPE_VERIFICATION_PRESENT / CURRENT_DIRECTORY_MEMBERSHIP_AND_POLICY_RECHECK_PRESENT_IN_PRIVATE_RUNTIME_CANDIDATE / CROSS_DO_ATOMICITY_NOT_PROVIDED / ADMISSION_JTI_ATOMIC_CONSUMPTION_NOT_IMPLEMENTED / PUBLIC_WORKER_TO_RUNTIME_PATH_NOT_PROVEN / STAGING_NOT_DEPLOYED / END_TO_END_ACCEPTANCE_NOT_MET.

The earlier Section 11.21 claim that a membership/policy revocation after grant issuance remains unchecked is superseded for the private Runtime candidate only. The admission-JTI, audit-evidence, and end-to-end wiring findings remain open.

### 11.23 Atomic Task Admission JTI consumption and durable evidence — implementation candidate PR #782

The source-level gap identified against Chat-gpt PR #781 has now been implemented in an isolated candidate branch after explicit user approval. The design proposal remains in [Master_Brain PR #65](https://github.com/mohammadrezayaghoobi123-dev/Master_Brain/pull/65), updated with implementation evidence. The code candidate is [Chat-gpt PR #782](https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/782), stacked on PR #781.

**Exact source and branch pins**
- PR #781 private Runtime prerequisite head: `3595c820a6969ccc5f30251548821309724883b7`.
- PR #782 implementation branch: `feat/admission-jti-atomic-ledger-v4-20261224`.
- PR #782 latest verified candidate head: `58512fda17c91e0b8d9bd7cb6c1841d7fdacfa96`.
- PR #782 base was retargeted to PR #781's head branch `feat/orchestrator-runtime-ledger-boundary-20261223`, so the incremental diff is isolated from the parent candidate.
- PR #782 is OPEN / DRAFT / UNMERGED / NOT DEPLOYED.

**Implemented behavior**
- Existing Orchestrator capability format v4 was already current. Its strict claim shape is extended only for `createTask` with bounded signed `admissionEvidence`; non-Task v4 claim shapes remain unchanged.
- Runtime verifies the signed Admission grant, hashes the exact token bytes, binds the grant JTI and immutable Task/principal/tenant/project/idempotency/input/policy claims, and rechecks the current TenantDirectory decision immediately before Ledger admission.
- TenantDirectory now returns the selected policy rule resource digest; Runtime requires it to match the signed grant. The provider-neutral tenant context preserves this field when the authorization provider supplies it, without breaking other providers.
- Raw Admission token and caller principal are not sent to Ledger. The Runtime-signed capability carries the bounded evidence object.
- Ledger schema v15 adds `orchestrator_task_admission_receipts`, unique on issuer-scoped `(issuer, admission_jti)` and on `task_id`, with foreign-key links to Task and the initial audit event.
- Receipt UPDATE/DELETE is blocked by SQL triggers. Startup validates v15 table columns, scope index, and immutable trigger definitions.
- Task row, receipt, audit-chain event, and Orchestrator caller-assertion JTI consumption commit or roll back together inside one Ledger `transactionSync`.
- Exact same-grant retries with a fresh current-policy recheck return the original Task. The full `evidence_sha256` hashes canonical evidence including the first accepted `recheckedAt`; a separate replay fingerprint excludes only `recheckedAt`, which is expected to change on a fresh recheck. The first timestamp remains immutable in the receipt and audit event.
- Same JTI with altered grant/evidence, different JTI against an existing Task, cross-tenant JTI reuse, and legacy Task without a receipt fail closed. Legacy Tasks are not retroactively blessed.
- Audit-head contention is retried outside the synchronous transaction; SQL failure-injection tests prove rollback after audit append and after receipt insertion.

**Adversarial verification**
- 32 test files / 247 tests passed at the exact candidate head.
- Coverage includes first create, exact retry with fresh caller assertion and changed recheck timestamp, concurrent same-JTI requests, altered grant digest, different JTI against existing Task, expiry at Ledger transaction time, legacy Task classification, cross-tenant JTI reuse, audit-chain continuity, receipt immutability, rollback after receipt insertion, audit failure rollback, schema-v15 migration-marker rollback, and current policy-rule resource-digest mismatch.
- Cloud Engineering Connector CI run `51470969937`: SUCCESS; npm audit zero vulnerabilities; JavaScript syntax and Wrangler dry-run checks passed.
- Gitleaks Allowlist Integrity run `51470969928`: SUCCESS.
- Full History Secret Scan run `51470969922`: SUCCESS — 11,572 reachable commits; 263 merge commits; 11,309 non-merge commits; 83 empty non-merge commits; 11,192 Gitleaks-eligible commits scanned; zero binary-only unclassified commits.
- Two historical generic-api-key detections were classified as non-credential false positives and bound by exact commit/path/line allowlists only; no global rule or broad regex was weakened.
- Allowlist necessity proof remains UNKNOWN / NOT RUN because the independent full-coordinate oracle and reviewed 16-scan legacy allowlist matrix are not implemented. No necessity PASS is claimed.
- Staging post-deploy smoke is SKIPPED. No deployment or live Runtime invocation is evidenced.

**Remaining integration and threat boundaries**
- TenantDirectory recheck and Ledger commit remain separate Durable Object operations; the narrow cross-DO revocation race is not eliminated.
- Public MCP Worker → private Runtime → Ledger and Scheduler → Runtime → Ledger end-to-end invocation remain unproven.
- Trusted Admission issuer provisioning, production key custody, and deployed Runtime bindings remain unknown.
- Agent execution identity and independent Owner proof remain separate unresolved boundaries.
- Task-to-Artifact durable persistence/read-back remains unresolved; R2 was not enabled or provisioned.

**Current classification**
`SIGNED_ADMISSION_EVIDENCE_IN_V4_CREATE_TASK_ONLY / LEDGER_SCHEMA_V15 / ISSUER_SCOPED_JTI_CONSUMPTION_ATOMIC_WITH_TASK_AND_AUDIT / 247_TESTS_PASS / GITLEAKS_PASS / FULL_HISTORY_SCAN_PASS / ALLOWLIST_NECESSITY_UNKNOWN / PR782_OPEN_DRAFT / NOT_DEPLOYED / CROSS_DO_REVOCATION_RACE_REMAINS / PUBLIC_INGRESS_WIRING_UNKNOWN`.

### 11.24 Chat-gpt security CI is not enforced by the Main merge policy; stacked PR lineage remains open

A read-only governance and ancestry audit of `mohammadrezayaghoobi123-dev/Chat-gpt` found that successful security workflows on a candidate branch are not currently proven to be mandatory merge prerequisites on `main`.

**Main protection and repository Ruleset evidence**
- The GitHub Branch API response for `main` reports `protected=true`, but `protection.required_status_checks.enforcement_level=off`, with empty `contexts` and `checks`. This is explicit evidence that required status checks are not enforced by the branch-protection response; it is not merely an inability to read the endpoint.
- Active repository Ruleset `26740429` named `main`, last updated `2026-12-02T03:04:59.924+03:30`, targets only `refs/heads/main`. Its rules are deletion protection, non-fast-forward protection, and pull-request requirement. The pull-request rule has `required_approving_review_count=0`, no required reviewers, and no required status-check rule.
- The Ruleset reports `current_user_can_bypass=never` and no bypass actors. This does not compensate for the absence of required CI checks.
- Direct branch-protection detail endpoint returned HTTP 403 to the connected GitHub integration; however, the branch listing response itself included the protection summary above. No settings write was attempted.

**Exact PR lineage**
- PR #741 is OPEN / DRAFT / UNMERGED. Its head is `bbb4bb5c68bda009c6cb433d0d9e725986ea98aa`; its base is temporary integration branch `ci-base/reconciled-public-boundary-semver-20261218` at `81bbe3d29465a473381d33354bd37607cf447b07`.
- PR #749 is OPEN / DRAFT / UNMERGED. Its head is `6fd525a0cd5ff8d222caa51b24f030979ffe1652`; its base is PR #741's head branch `fix/tenant-policy-gated-repository-reads-clean-20261218` at `bbb4bb5c68bda009c6cb433d0d9e725986ea98aa`.
- The temporary CI base is itself 35 commits ahead of Main; PR #741's current head is 35 commits ahead of Main; PR #749's current head is 48 commits ahead of Main. The stacked base relationship is intentional evidence of dependency ordering, not evidence that either PR is independently ready to merge to Main.
- PR #749 exact-head Full History Secret Scan run `51057130958` and Gitleaks Allowlist Integrity run `51057130954` both completed successfully on `6fd525a...`. This proves candidate-branch execution only; because Main's required-check enforcement is off, it does not prove a merge-time gate.

**Root-cause interpretation**
The repository has CI workflows and a branch-protection/Ruleset PR requirement, but no verified policy edge connecting the two security checks to permission to merge into Main. Therefore a green scan can be advisory rather than an enforced merge condition. This is a governance/control-plane gap, not a Gitleaks code failure.

**Required repair boundary**
1. Add exact required status-check contexts for Full History Secret Scan and Gitleaks Allowlist Integrity to the Main protection policy (or an equivalent active Ruleset required-status-check rule).
2. Confirm the contexts are stable and reported for the intended PR event, including reruns and renamed jobs.
3. Prove negative behavior with a controlled candidate: a missing, pending, or failed security check must block merge; successful checks permit the policy gate to pass.
4. Preserve PR review/thread-resolution rules and zero-bypass policy; do not lower existing protections.
5. Keep PR #741 → PR #749 stack ordering explicit and reconcile the complete 48-commit candidate lineage before any Main merge consideration.

No available GitHub connector write action for branch protection or repository Rulesets was exposed in this session. No API write was attempted. The required settings change therefore remains BLOCKED pending an authorized administrative configuration path.

**Current classification**
`MAIN_BRANCH_PROTECTED_FLAG_PRESENT / REQUIRED_STATUS_CHECK_ENFORCEMENT_OFF / ACTIVE_RULESET_HAS_NO_STATUS_CHECK_RULE / SECURITY_CI_NOT_PROVEN_AS_MERGE_PREREQUISITE / PR741_AND_PR749_STACKED_DRAFTS / MAIN_SETTINGS_WRITE_NOT_AVAILABLE / NO_MERGE_OR_DEPLOY`.

### 11.25 Expanded repository-tree audit of Task Artifact persistence

A bounded repository-wide inventory was performed against the exact Chat-gpt/main tree returned by GitHub at commit c17d5385a62d2d1ea3be7ff7577b52be7ffafb8b.

**Observed inventory**
- The recursive Git tree contains 182 entries and is not marked truncated.
- No tracked path in that tree is named for an Artifact Store, Task artifact manifest, object store, R2 bucket, or artifact-retention subsystem.
- The exact main-branch blobs previously identified for cloud-engineering-connector/orchestrator-ledger.js, cloud-engineering-connector/worker.js, cloud-engineering-connector/knowledge-store.js, cloud-engineering-connector/wrangler.toml, and cloud-agent/wrangler.toml were re-read. A bounded literal scan of those complete file contents found no artifact, R2, bucket, object-store, or task output references.
- The Ledger file is 121,110 characters; Worker 44,626; KnowledgeStore 53,862; connector Wrangler config 2,312; cloud-agent Wrangler config 765. The scan was over the complete fetched blob contents, not excerpts.

**Interpretation and limits**
- This materially strengthens the prior finding: the inspected Chat-gpt main tree does not expose a named Task Artifact subsystem, and the principal Task/Ledger/Worker/KnowledgeStore/config files inspected do not contain an artifact persistence path.
- This is still not proof that no external service, untracked deployment component, separately managed bucket, or artifact store exists outside this repository. It is not a live Cloudflare inventory and does not establish that no R2 bucket exists in every account or environment.
- The source-level gap remains: no evidenced API/manifest/authorization/digest-verification/retention/recovery contract links a terminal Task to durable output bytes.

**Required next atomic implementation boundary**
1. Keep Task terminalization independent from artifact availability until a durable artifact contract is approved; do not silently make artifact upload a new mandatory Task-completion dependency.
2. Define a versioned Artifact Manifest contract binding tenant, project, Task ID/version, artifact ID, media type, byte length, digest algorithm/value, storage locator, creation provenance, and retention class.
3. Define upload-finalize/read-back as a two-phase protocol: immutable bytes first, then an atomic Ledger manifest reference; failed manifest commit must leave a detectable orphan, never a false completed artifact.
4. Enforce tenant/project authorization on every read, verify digest after retrieval, and specify idempotency, overwrite prohibition, retention, deletion, backup, restore, and orphan reconciliation.
5. Implement behind an isolated candidate branch with failure-injection, cross-tenant denial, digest substitution, interrupted upload, lost response, duplicate finalize, retention and restore tests. No R2 activation, bucket creation, binding mutation, migration, or deployment is authorized by this audit.

**Revised classification**
CHAT_GPT_MAIN_TREE_182_ENTRIES_NONTRUNCATED / NO_TRACKED_ARTIFACT_SUBSYSTEM_PATH_IDENTIFIED / PRINCIPAL_TASK_LEDGER_WORKER_KNOWLEDGESTORE_AND_WRANGLER_BLOBS_HAVE_NO_ARTIFACT_PERSISTENCE_REFERENCES / EXTERNAL_OR_UNTRACKED_STORE_NOT_EXCLUDED / TASK_ARTIFACT_MANIFEST_AND_ATOMIC_LINK_NOT_EVIDENCED / NO_CLOUD_RESOURCE_CHANGE

### 11.26 Task Artifact contract boundary and Ledger integration design

Further source inspection was performed against `mohammadrezayaghoobi123-dev/Chat-gpt` Main:
- `cloud-engineering-connector/orchestrator-ledger.js` blob `35662c3f39440e5bf3bcde0e7066100b5babc25d`: `transitionTask()` updates the Task projection, optionally enqueues an Outbox event, and invalidates the terminal Lease inside one `transactionSync()` callback.
- `cloud-engineering-connector/orchestrator-core.js` blob `6fff43bf231273e4cf03d2ad87baf5437ddc9c77`: terminal states are `COMPLETED`, `FAILED`, and `CANCELLED`; `COMPLETED` still requires passing acceptance criteria and independent approval bound to the exact Task commit SHA.
- `cloud-engineering-connector/index.js` blob `4685b218fad92f8fe5b913c7e710a1067458d3b5` exports `OrchestratorLedger` as a Durable Object.
- `cloud-engineering-connector/worker.js` blob `8911b4fc7df279ecbea7689506e0f814b2414dff` has no source reference to `ORCHESTRATOR_LEDGER`, `OrchestratorLedger`, or `orchestrator-ledger`; a Worker-to-Ledger Artifact ingress path is therefore not evidenced in this file.
- `cloud-engineering-connector/wrangler.toml` blob `29017471a2589d8dfae43318df1dc39418c57d9a` declares no Task Artifact R2 binding.

**Engineering conclusion:** The existing Ledger transaction is the correct atomic boundary for an optional Artifact manifest commit. Do not introduce a second Task terminalization path. The proposed saga is: durable scoped upload intent → private immutable object write → read-back SHA-256/byte-length verification → atomic Ledger manifest + upload-intent commit inside the existing terminal Task transition, alongside existing Outbox and Lease effects. Task terminalization with no artifacts must retain current behavior.

A detailed, explicitly proposed contract and four-task implementation plan was added at `docs/architecture/task-artifact-manifest-contract-v1-proposal.md`. It defines the manifest shape, intent states, idempotency, tenant/project isolation, digest verification, orphan reconciliation, test cases, and unresolved size/retention/post-terminal attachment/R2 capability/Worker ingress decisions. It does not change Runtime code, schema, Wrangler configuration, Cloudflare resources, secrets, or deployment.

**Classification:** `LEDGER_TASK_OUTBOX_TERMINAL_LEASE_TRANSACTION_BOUNDARY_CONFIRMED_IN_SOURCE / TASK_ARTIFACT_MANIFEST_NOT_IMPLEMENTED / WORKER_TO_LEDGER_ARTIFACT_INGRESS_NOT_EVIDENCED_IN_INSPECTED_WORKER / R2_BINDING_ABSENT_FROM_INSPECTED_WRANGLER_CONFIG / OPTIONAL_ARTIFACT_SAGA_DESIGN_PROPOSED_ONLY / NO_RUNTIME_OR_CLOUD_CHANGE`.


### 11.27 Independent TenantDirectory Admission Grant verification at the Ledger boundary

A user-approved Option 1 design was approved and implemented as an isolated Chat-gpt candidate stacked on PR #782.

**Candidate provenance**
- Chat-gpt PR #788: https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/788
- Branch: `fix/ledger-independent-admission-grant-verification-20261224`
- Exact head: `f690ec275be2b366dd376988f3f76fac59b974f0`
- Exact base: PR #782 branch head `58512fda17c91e0b8d9bd7cb6c1841d7fdacfa96`
- PR #788 remains OPEN / DRAFT / UNMERGED.

**Implemented trust-boundary repair**
- `OrchestratorLedger.createTask()` now requires the original transient `admissionGrant` argument and independently calls the existing Ed25519 `verifyTaskAdmissionGrant()` using a distinct Ledger-owned public-key configuration: `ORCHESTRATOR_LEDGER_ADMISSION_VERIFY_PUBLIC_KEYS`.
- Ledger recomputes the exact Grant-byte SHA-256 and compares it with the Orchestrator-signed evidence; the verified Grant claims are matched to principal, tenant, project, Task, Task digest, idempotency digest, input hash, membership/policy snapshot, admission ID, JTI and issue/expiry claims.
- Runtime continues its existing Grant verification and immediate TenantDirectory policy/membership recheck. It forwards the original Grant only as a transient private `createTask` method argument; raw Grant bytes are not embedded in the Orchestrator assertion.
- The Ledger verifies cryptography before entering `transactionSync`; expiry is then rechecked against the monotonic Ledger transaction clock. Exact already-committed retries can be recognized without allowing an expired Grant to create a new Task.
- Task, immutable Admission receipt, initial audit event, Orchestrator assertion JTI and Admission JTI remain within the existing atomic Ledger transaction. No schema migration was added.
- Runtime dispatch strips any supplied `admissionGrant` from all non-`createTask` Ledger operations.
- Wrangler documentation names the separate public-key configuration but deliberately supplies no value. Missing or invalid Ledger key configuration fails closed.

**Adversarial and regression verification**
- The forged/attacker-signed Grant test was observed RED against the prior Ledger behavior: a valid Orchestrator assertion alone was sufficient to create the Task.
- The Runtime original-Grant forwarding test was observed RED before the private transport repair.
- The non-`createTask` Grant-isolation test was observed RED before dispatch sanitization.
- Latest exact-head Cloud Engineering Connector CI run `51602064105`: SUCCESS.
- Exact-head test result: 32/32 files and 251/251 tests passed.
- `npm audit`: zero vulnerabilities.
- JavaScript syntax checks and Wrangler dry-runs for the connector, Staging environment and private Runtime: SUCCESS. These were dry-runs only.
- Latest exact-head Full History Secret Scan run `51602064085`: SUCCESS. Baseline found no leaks; 11,686 reachable commits reconciled, 11,301 Gitleaks-eligible commits scanned, 268 merge-resolution scans completed, 267 eligible merge commits, zero unsupported and zero unscanned merge commits. Allowlist necessity remains UNKNOWN / NOT RUN; no necessity PASS is claimed.
- Staging post-deploy smoke is SKIPPED. No live request, key provisioning, deployment or Cloudflare resource mutation occurred.

**Remaining integration and trust boundaries**
- The inspected TenantDirectory implementation has an authorization/recheck method but no Task Admission Grant issuance method. PR #788 assumes the caller already presents an original TenantDirectory-signed Grant. A real issuer/issuance and delivery path remains a separate integration gap.
- The Ledger public-key variable is documented but not provisioned. The new Ledger verifier is source/CI-proven only; live Staging verification remains UNKNOWN until separately approved key provisioning and authenticated E2E.
- TenantDirectory policy recheck and Ledger commit remain separate Durable Object operations; the cross-DO revocation race is bounded by the signed policy snapshot and Grant lifetime but not eliminated.
- The policy decision for direct Scheduler-originated tenant/project Tasks remains unresolved; PR #788 does not broaden the admission gate.
- No Main/Production, merge, deployment, secret value, key, binding, namespace, migration or live resource was changed.

**Current classification**
`PR788_LEDGER_INDEPENDENT_TENANTDIRECTORY_GRANT_SIGNATURE_VERIFICATION_SOURCE_IMPLEMENTED / EXACT_HEAD_251_TESTS_PASS / NPM_AUDIT_ZERO_VULNERABILITIES / FULL_HISTORY_SCAN_BASELINE_PASS / ALLOWLIST_NECESSITY_UNKNOWN / LEDGER_PUBLIC_KEY_NOT_PROVISIONED / TENANTDIRECTORY_GRANT_ISSUANCE_PATH_NOT_IMPLEMENTED / CROSS_DO_REVOCATION_RACE_REMAINS / LIVE_STAGING_E2E_UNKNOWN / PR788_OPEN_DRAFT / NO_MAIN_OR_PRODUCTION_CHANGE`.


### 11.28 — OIDC human Principal and TenantDirectory Task Admission Grant issuer (Chat-gpt PR #792)

**Repository / provenance**
- Repo: `mohammadrezayaghoobi123-dev/Chat-gpt`.
- PR #792: https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/792
- Branch: `feat/oidc-human-principal-admission-grant-20261224`.
- Current PR head: `5150374ab3a3541bf6a8f7d13fb612a4bd33c40a`; code-bearing head: `9ebd2f1f79368459fb06e0e780246ced3c89f48a`.
- Base: PR #788 branch exact head `f690ec275be2b366dd376988f3f76fac59b974f0`.
- PR #792 is OPEN / DRAFT / UNMERGED; it is stacked on PR #788.

**Source implementation**
- Adds OIDC authorization-code and callback flow using Cloudflare OAuth provider consent/state and PKCE helpers. Discovery/JWKS/token fetches are bounded and endpoint origins must be explicitly allowlisted HTTPS origins.
- ID tokens are restricted to RS256, S256 PKCE, verified email, exact issuer/audience, nonce and time validation. Human Principal ID is an opaque stable digest of issuer + subject.
- OAuth MCP resource identity is taken only from provider-authenticated props and must match ctx.auth.userId. mcp:read and mcp:write are enforced at the resource/tool boundary. Human create_change_pr requests still pass TenantDirectory project policy.
- Shared MCP bearer remains a service Principal; it is not promoted to a human identity.
- TenantDirectory now exposes issueTaskAdmissionGrant through a scoped adapter. It accepts only oidc:v1 human Principal IDs; recomputes Task/idempotency digests; uses TenantDirectory's own clock (caller timestamps rejected); signs a maximum-300-second Ed25519 Grant; binds Membership and Policy snapshot; rechecks the snapshot before audit/return; and writes an append-only audit event containing Grant digest and JTI, never raw Grant bytes or private key.
- No new public Task-creation route or Scheduler role was added.

**Integration evidence and tests**
- A cross-component test uses the real TenantDirectory Durable Object to issue the Grant and the Runtime Worker to verify/recheck/forward the exact original token transiently to a Ledger stub. The test verifies the raw Grant is absent from the Orchestrator assertion.
- PR #788 separately tests real Ledger independent Grant signature verification and atomic Task / Admission receipt / Audit / JTI consumption. The PR #792 integration test does NOT claim a live Ledger commit.
- Current-head Cloud Engineering Connector CI run `51612082480`: SUCCESS; 255/255 tests, zero failures; npm audit zero vulnerabilities; JavaScript syntax checks and Wrangler dry-runs for connector, Staging config and private Runtime SUCCESS.
- Current-head Full History Secret Scan run `51612082457`: SUCCESS. Baseline found no leaks; 11,745 reachable commits reconciled; 11,360 eligible commits scanned; 268 merge-resolution scans completed (267 eligible, zero unsupported, zero unscanned). Allowlist necessity remains UNKNOWN / NOT RUN; no necessity PASS is claimed.
- Staging post-deploy smoke is SKIPPED. No live OIDC login, authenticated Staging E2E, deployment or Cloudflare mutation occurred.

**Unresolved integration and security boundaries**
- Repository-wide source inspection found no production call site that issues the Grant and delivers it to Runtime. The Staging ORCHESTRATOR_RUNTIME service binding exists in config, but no current MCP Worker source call uses it. Production issuance/delivery remains NOT IMPLEMENTED; only the test path is proven.
- OIDC client credentials, TenantDirectory signing private key, Runtime TASK_ADMISSION_PUBLIC_KEYS, and Ledger ORCHESTRATOR_LEDGER_ADMISSION_VERIFY_PUBLIC_KEYS are not provisioned.
- TenantDirectory Durable Object and MCP ingress share one Worker script. Cloudflare secrets are Worker-scoped, not per-DO-class isolated; a TenantDirectory signing secret would be technically accessible to all code in that Worker environment. This provides logical code-path ownership, not environment-level key isolation. Resolve this custody boundary before key provisioning (explicitly accept the trust model or isolate TenantDirectory in a separately deployed Worker).
- Supported OIDC profile is RS256 plus client_secret_basic. CIMD was not exercised; the Node test harness reported it disabled, while Wrangler config includes global_fetch_strictly_public. No live CIMD behavior is claimed.
- Cross-DO revocation race remains bounded by Grant lifetime and current-policy recheck, not eliminated. Scheduler-originated Task admission policy remains unresolved.
- A clean red-phase run was not captured for the new TenantDirectory issuer and real TenantDirectory→Runtime integration tests; do not claim a complete red/green TDD cycle for those tasks.
- No Main/Production writes, merge, deploy, secret provisioning, binding change, migration, force-push or history rewrite.

**Current classification**
`PR792_OIDC_HUMAN_IDENTITY_SOURCE_IMPLEMENTED / TENANTDIRECTORY_GRANT_ISSUER_SOURCE_IMPLEMENTED / REAL_TENANTDIRECTORY_TO_RUNTIME_TEST_WITH_LEDGER_STUB_PASS / EXACT_HEAD_255_TESTS_PASS / NPM_AUDIT_ZERO_VULNERABILITIES / FULL_HISTORY_SCAN_BASELINE_PASS / ALLOWLIST_NECESSITY_UNKNOWN / OIDC_AND_SIGNING_KEYS_NOT_PROVISIONED / WORKER_SCOPE_KEY_CUSTODY_NOT_ISOLATED / NO_PRODUCTION_TASK_CREATION_CALLER / NO_LIVE_STAGING_E2E / PR792_OPEN_DRAFT / NO_MAIN_OR_PRODUCTION_CHANGE`.


### 11.29 — TenantDirectory Worker isolation and secure Task Admission delivery design (Chat-gpt PR #793)

**Repository / provenance**
- Repo: `mohammadrezayaghoobi123-dev/Chat-gpt`.
- PR #793: https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/793
- Branch: `docs/tenant-directory-isolation-and-task-admission-delivery-20261224`.
- Head: `778ba38c9e55f0256aa5e502b8c2d0aac92b0a97`.
- Base: Chat-gpt PR #792 branch exact head `5150374ab3a3541bf6a8f7d13fb612a4bd33c40a`.
- PR #793 is OPEN / DRAFT / UNMERGED; one documentation file, 216 additions, zero deletions. No matching Actions runs were returned for its head (pull_request or push query); no CI PASS is claimed.

**New live-account evidence (Cloudflare read-only, 2026-12-24)**
- `chat-gpt111-staging` Worker diagram shows only the existing WriteControl DO and rate-limit binding; TenantDirectory and Ledger are not observed as deployed bindings.
- `chat-gpt111` diagram does not show TenantDirectory or Ledger bindings.
- Account namespace inventory returned `total_count=4`: AgentBudget, AgentSession, WriteControl, ReplayRegistry. No TenantDirectory or OrchestratorLedger namespace exists in that inventory.
- Read-only lookup for `chat-gpt111-orchestrator-runtime-staging` returned no Worker found.
- These observations contradict the repository Wrangler source declarations for Staging TenantDirectory/Ledger exports and the Runtime service target. Source declarations are not deployed-resource evidence.

**Design proposal**
- Dedicated private TenantDirectory Worker owns the TenantDirectory Durable Object and Grant signing private key.
- MCP ingress calls only a named `McpTenantDirectoryEntrypoint` through a private Service Binding.
- Private Runtime calls only a named `RuntimeTenantDirectoryEntrypoint` for current-policy recheck.
- Role-separated short-lived Ed25519 internal caller assertions bind issuer, audience, role, operation, Principal, tenant/project/Task digests, JTI and expiry. TenantDirectory derives Principal from verified assertions, not unsigned RPC arguments.
- Grant-issuance assertion JTI consumption and Grant digest Audit append are atomic in TenantDirectory; Ledger independently verifies Grant and atomically consumes Grant JTI with Task/Receipt/Audit under PR #788.
- No public `create_task` endpoint or Scheduler policy change is proposed.

**Namespace lifecycle decision**
- No live TenantDirectory namespace was found in the complete namespace inventory snapshot. The proposal therefore does not attempt a transfer; it proposes creating a new SQLite namespace in a dedicated Staging Worker only after fresh preflight and separate deployment approval.
- Do not deploy the current MCP Wrangler config unchanged: it declares TenantDirectory in the ingress Worker and would recreate the key-custody boundary.

**Hard blockers / non-claims**
- No production source call site was found that issues the Grant and calls Runtime. No public Task creation route or Scheduler role was invented.
- Private Runtime source config exists but its Worker is not present in the observed account.
- The live account inventory does not show an OrchestratorLedger namespace either.
- Scheduler-originated Task admission policy remains unresolved.
- PR #793 is design-only; no code, key, secret, binding, namespace, migration, deployment or live resource was changed. User approval is required before code changes; deployment and key provisioning require separate approval.

**Current classification**
`PR793_TENANTDIRECTORY_ISOLATED_WORKER_AND_NAMED_RPC_DESIGN / LIVE_TENANTDIRECTORY_NAMESPACE_ABSENT_AT_SNAPSHOT / LIVE_LEDGER_NAMESPACE_ABSENT_AT_SNAPSHOT / PRIVATE_RUNTIME_WORKER_NOT_FOUND / PRODUCTION_TASK_CALLER_UNKNOWN / DOCS_ONLY_DRAFT / USER_APPROVAL_REQUIRED / NO_MAIN_OR_PRODUCTION_CHANGE`.


### 11.30 — Admission plane reconciliation: Scheduler/Registry vs OIDC/Runtime (Chat-gpt PR #794)

**Design PR**
- Chat-gpt PR #794: https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/794
- Branch: `docs/admission-plane-registry-runtime-integration-20261224`
- Latest head: `95b8d09fa87fec07c2124286ffc32c26ec9b8ec4`
- Base: Chat-gpt PR #793 branch exact head `778ba38c9e55f0256aa5e502b8c2d0aac92b0a97`
- PR #794 remains documentation-only, OPEN/DRAFT/UNMERGED. Its workflow status is tracked separately; no integration CI PASS is claimed.

**Two independent source lines — not one integration candidate**
1. Chat-gpt PR #779 head `08783e68db0946ff2cb1fb032c98b2f42b40de0e` contains Scheduler→Ledger direct Registry Claim, Directory reservation/authorization and Platform Admission Signer Grant flow. Scheduler Wrangler directly binds OrchestratorLedger.
2. Chat-gpt PR #792 head `5150374ab3a3541bf6a8f7d13fb612a4bd33c40a` contains OIDC human Grant issuer and private Orchestrator Runtime. Runtime exposes createTask but not prepareRegistryClaimForAdmission; its branch lacks platform-admission-scheduler.

**Root-cause integration findings**
- PR #779 direct Scheduler→Ledger authority conflicts with the Orchestrator-only Ledger boundary implemented on the PR #792 line.
- Platform Admission Grant and TenantDirectory OIDC Grant have distinct issuers and proof sets.
- Runtime's createTask caller policy authorizes Scheduler, while the human MCP Task caller path is not wired.
- Registry Claim is already implemented on PR #779: durable PREPARED Ledger claim intent, exact signed assertion replay, TenantDirectory atomic Outbox claim + immutable event, reservation and linkage validation. Expired LEASED Outbox rows require reconciliation; no automatic reclaim.
- **New critical finding:** the two Ledger Admission Receipt schemas are incompatible. PR #779 uses admission_id/jti/action/resource_digest/registry_linkage_digest/created_at; PR #792 uses receipt_id/issuer/admission_jti/grant_sha256/rechecked_at/recheck_decision_id/consumed_at/evidence_json/evidence_sha256/replay_fingerprint_sha256/audit_event_id. They cannot be combined by copying either Ledger file. A transactional, lossless superset migration is required; absent evidence must remain absent, not be synthesized.
- No combined-head end-to-end test exists. Independent green CI on PR #779 and PR #792 does not prove cross-branch integration.

**Implementation-base ruling**
- Use PR #779 exact head `08783e68db0946ff2cb1fb032c98b2f42b40de0e` as the implementation base because it contains the later Registry/Scheduler pipeline and Ledger schema through Registry claim migrations.
- Forward-port PR #792 OIDC human Grant and Runtime behavior; do not overwrite the advanced PR #779 Ledger/TenantDirectory with the smaller PR #792 versions.
- New immutable receipts use explicit signed modes `human_oidc` or `scheduler_registry`. Historical PR #779 receipts remain `legacy_platform_admission`; complete OIDC evidence may be classified as `human_oidc` only after exact validation. Legacy mode-less Grants are replay-only for exact previously committed Task/Receipt/Grant-digest matches and cannot create new Tasks.

**Implementation PR**
- Chat-gpt PR #796: https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/796
- Branch: `feat/admission-plane-runtime-integration-registry-base-20261224`
- Base: PR #779 branch exact head `08783e68db0946ff2cb1fb032c98b2f42b40de0e`
- Latest recorded plan/source commit: `ecff30a9de9374fd1f4c218db138da0d591006ab`
- Current PR #796 commit contains only the design and implementation plan; no runtime source change yet.

**Recommended architecture**
- Two explicit, mutually exclusive admission modes: `human_oidc` and `scheduler_registry`.
- Separate strict issuer/proof validators and caller roles.
- Route all Ledger mutations through Orchestrator Runtime; Scheduler must not retain direct Ledger binding or Ledger worker signing authority.
- Runtime translates verified upstream actor/JTI/scope into a Runtime-signed internal assertion; it must not mint a Scheduler identity.
- TenantDirectory private named RPC migration remains gated by separate PR #793 approval.
- Keep expired-lease no-auto-reclaim until authoritative reconciliation is proven.

**Safety / current classification**
Design and plan only. No source runtime code, API contract, schema migration, Wrangler runtime binding, secret, key, live namespace, deployment, Main/Production write or merge has been performed.
`PR794_ADMISSION_PLANE_DESIGN / PR796_IMPLEMENTATION_PLAN / PR779_CANONICAL_REGISTRY_BASE / PR792_OIDC_FORWARD_PORT / LEDGER_RECEIPT_SCHEMA_INCOMPATIBLE / LOSSLESS_SCHEMA_MIGRATION_REQUIRED / TWO_SIGNED_ADMISSION_MODES / RUNTIME_ONLY_LEDGER_BOUNDARY_PENDING / USER_APPROVED_DESIGN / IMPLEMENTATION_NOT_STARTED`.
