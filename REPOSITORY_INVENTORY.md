# Phase 01 — Repository Inventory

Audit date: 2026-12-16  
Evidence policy: immutable commit references only; branch names are labels, not source identity.

## Repositories in the demonstrated dependency chain

| Repository | Visibility / identity | Default branch baseline | Relevant candidate branches / PRs | Access |
|---|---|---|---|---|
| `Master_Brain` | `mohammadrezayaghoobi123-dev/Master_Brain` | `main` — `489d086d38f46165084c7c6b5bf918be83f9fa0a` | PR #21 head `1e693fca2824b90e64d470b5190321a45710c058`, base `489d086d38f46165084c7c6b5bf918be83f9fa0a`; PR #52 head `d8a823a852fd66ba23a1e9203ec1256aab55b44e`, base `489d086d38f46165084c7c6b5bf918be83f9fa0a` | Read/write verified through connected GitHub integration |
| `Master-Brain-MCP-Hub` | `mohammadrezayaghoobi123-dev/Master-Brain-MCP-Hub` | `main` — `07c0a5c392a50fbd1b4adde93be033f406e76243` | PR #74 head `b582139d56648601ecb8ac276cc3f5a776038613`, base `fbdbee31c8aac768214b045a3305f286d23ed854`; PR #76 head `3bfbaff21089b09aa425736c17c3e37ad5b5610d`, base `b582139d56648601ecb8ac276cc3f5a776038613` | Read/write verified |
| `Chat-gpt` | `mohammadrezayaghoobi123-dev/Chat-gpt` | `main` — `c17d5385a62d2d1ea3be7ff7577b52be7ffafb8b` | PR #683 head `8440c484f0e7f3ed599561228c6209e50be4477d`, base `d6997b6c728af3c21d1c2b41928575d64ecc8122`; PR #693 head `7f30ea6121e0177a7398d689de314d4b2add8d0d`, base `8440c484f0e7f3ed599561228c6209e50be4477d`; PR #706 head `d2475e6d2bc2573cf324f2d2c43f273bd490ea07`, base `7f30ea6121e0177a7398d689de314d4b2add8d0d`; PR #701 head `5435c7ea2fd9f614b8c40a533e6af0488e413917`, base `adb41f8df07414a8c49ffb7913e35e07cb8f673b` | Read/write verified |
| `master-brain-security-engine` | `mohammadrezayaghoobi123-dev/master-brain-security-engine` | `main` — `1a4efaf72683c1b3309030e663d79cf22d50a1e8` | PR #29 head `30ddbd7a1a3a695f09d0f07d11e94796bc59e8ef`, base `0420c5d6216bb49efbdc227ea4b6057655d103dd`; PR #30 head `890af421d10d6ea9a3e3f466c2e3919caf1a9438`, base `1b41fe87fed8dc5341140f4c8c7cc38de72db945` | Private repository; content read and branch/PR metadata access verified through connected GitHub integration |

Ellipses in the PR #74 row are intentionally not treated as immutable references; the exact head was not needed for the contract baseline. The exact PR #76 base relationship was verified against PR metadata.

## Dependency determination

The four repositories above are demonstrably linked by source-level imports, API contracts, pinned CI checkouts, or shared protocol fixtures. No fifth repository was added: no further repository dependency was established from the inspected manifests and workflow definitions.

- Hub consumes the Backend Brain API.
- Chat-gpt contains the Cloud Engineering Connector, Platform Admission, Orchestrator Ledger, Tenant Directory, Tenant Registry, and their tests.
- Master_Brain hosts the cross-repository conformance manifest and Backend API.
- Security Engine is a private protocol-fixture / cross-language-test dependency in the inspected chain. Its Main README describes a bootstrap-only trusted engine; no deployed scanner or production runtime was established.

## Immutable conformance source pins

Manifest at Master_Brain PR #52 candidate `d8a823a852fd66ba23a1e9203ec1256aab55b44e` declares eight source snapshots:

| Source ID | Repository | Commit | Checkout directory |
|---|---|---|---|
| chat_gpt | Chat-gpt | `a7e11826759712d753f36623eeb2dbd3c2fd7aa0` | `.cross-repo/chat-gpt` |
| security_engine | master-brain-security-engine | `4ac79080344fff75d078b3205f5a05599f29bbda` | `.cross-repo/security-engine` |
| mcp_hub | Master-Brain-MCP-Hub | `3bfbaff21089b09aa425736c17c3e37ad5b5610d` | `.cross-repo/mcp-hub` |
| backend_contract | Master_Brain | `1e693fca2824b90e64d470b5190321a45710c058` | `.cross-repo/backend-contract` |
| backend_runtime | Master_Brain | `489d086d38f46165084c7c6b5bf918be83f9fa0a` | `.cross-repo/backend-runtime` |
| master_brain_tbfw | Master_Brain | `eae5594fabd3e9b0eb7a4a7849a3945ec0cb0349` | `.cross-repo/master-brain-tbfw` |
| chat_gpt_tbfw | Chat-gpt | `6f5d08af511326c8764a3441056a8a2afdd119f6` | `.cross-repo/chat-gpt-tbfw` |
| security_engine_tbfw | master-brain-security-engine | `6502b4f9357b65ea8bca5a3be519f99908a118d9` | `.cross-repo/security-engine-tbfw` |

The pinned file blob IDs were checked against the manifest for the witness fixture, Hub contract/client/types, Backend contract, and TBFW fixtures. The two MBREG1 witness fixture copies and the three TBFW conformance fixture copies have matching blob IDs/content at the declared commits.

## Access and credential findings

- GitHub connector read/write access was demonstrated by reading private Security Engine files and creating/updating isolated branches and PRs.
- GitHub Actions did **not** receive a usable `CROSS_REPO_READ_TOKEN` in the PR #52 conformance workflow. Exact-head run `49773842736` failed at the explicit read-access preflight with the workflow's missing-or-empty credential error; all downstream private checkouts were skipped.
- The token value was not read, printed, modified, or copied. The workflow log is the evidence for the effective missing credential.

## Discovery limitations

Branch enumeration was paginated for the larger repositories. The active PR heads, bases, integration branches, relevant workflow definitions, and pinned source refs were individually inspected. This inventory does not claim that every historical branch in the organization was enumerated.

## Scope

All baseline SHAs above are read-only observations. No default branch, Production branch, deployed service, production database, or secret was modified during this audit.
