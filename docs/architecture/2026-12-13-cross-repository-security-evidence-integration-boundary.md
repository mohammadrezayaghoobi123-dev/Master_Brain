# Cross-Repository Security Evidence Integration Boundary

**Review date:** 2026-12-13  
**Document type:** As-built integration boundary and gated implementation sequence  
**Status:** Architecture evidence only; no new API, database, identity, or release authority is approved.

## 1. Executive finding

The repositories currently contain several independently tested candidate capabilities, but they do not yet form one verified Master Brain security-authority chain.

The Security Engine has a staged trusted-scan candidate: AT-03 request-envelope validation, AT-04 bounded in-memory Git object acquisition, and AT-05A deterministic candidate scanning. The current implementation is still in Draft PRs and has not run through the trusted workflow against a live target PR.

The Backend and MCP Hub have a tested BrainEntry/idempotency integration path. That path is not a security-attestation ingestion service, does not establish tenant identity/isolation, and does not provide Task Admission or lease authority. The Cloud Connector candidate has separate Ledger/Directory/Scheduler admission evidence, but no end-to-end transaction joining it to the Backend BrainEntry path and Security Engine was established in this review.

**Decision:** do not connect Security Engine output to the Backend or MCP Hub as an authoritative security verdict yet. Preserve `security_verdict=UNKNOWN`. Do not reuse the generic BrainEntry API as a security-evidence ledger.

## 2. Exact candidate snapshots reviewed

| System | Repository / candidate | Current state | What the evidence establishes |
|---|---|---|---|
| Backend | `Master_Brain`, PR #2 HEAD `fa99a5e662d8c6d903296af4ee670beb4131df6a` | Open / Draft / unmerged | Runtime and quality CI pass; Production checklist remains 0/120 complete and release gates fail closed. |
| Backend auth/audit extension | `Master_Brain`, PR #19 HEAD `029cafd87d3f25e7dcfe06d076059fde7d48bb5a` | Open / Draft / unmerged | Narrow auth-failure and rate-limit audit hardening. It does not add security-evidence ingestion, tenant identity, Task Admission, or lease APIs. |
| MCP Hub | `Master-Brain-MCP-Hub`, PR #58 HEAD `2b49a6e7e679d3929359218c5b936dbf80bbb360` | Open / Draft / unmerged | Hub↔Backend BrainEntry/idempotency integration on immutable Backend HEAD; search mode contract preserves explicit semantic-unavailable behavior. |
| Security Engine | PR #1 HEAD `40bde16df79b99b87360a54a65617ed3acb06fad` | Open / Draft / unmerged | AT-03 request-envelope preflight only. |
| Security Engine | PR #5 HEAD `a432cd80715fc3ce85f7ff33553f5925884fcf72` | Open / Draft / unmerged | AT-04 bounded, read-only, hash-verified object acquisition. |
| Security Engine | PR #7 HEAD `62fef05d8c20a5fea156c8b5e7ebd76e37705620` | Open / Draft / unmerged | AT-05A design record. |
| Security Engine | PR #8 HEAD `ec10ba6119b72fca47abe7cdbebafe947020170d` | Open / Draft / unmerged | AT-05A in-memory candidate scanner. No exact-head pull-request workflow run or combined status was returned in this audit; treat this head as NOT VERIFIED, not PASS. |
| Cloud Connector | PR #682 HEAD `0a9a599d414e2fb1af32fc5cd76d18b043e4c3a9` | Open / Draft / unmerged | Separate Ledger/Directory/Scheduler admission candidate tests and security scans; not proof of an end-to-end Backend↔Hub↔Security Engine transaction. |

## 3. Backend boundary — observed, not inferred

The reviewed Backend Runtime surface exposes health, BrainEntry create/recent/search/stats/delete, and legacy Memory routes. The OpenAPI document at the reviewed PR #19 head lists the same route family; it does not define a Security Engine evidence-ingestion route.

The Backend's current authentication middleware is a shared environment-configured Bearer credential. The reviewed BrainEntry request permits optional caller-supplied `source.user_id`; that field is request data, not a server-derived principal or tenant authorization boundary.

The reviewed schema and hostile Task Admission review do not establish:
- server-derived user or tenant principal;
- tenant-keyed storage or row-level tenant isolation;
- Task Admission or task lifecycle tables/routes;
- lease ID, generation, owner, expiry, or stale-generation fencing;
- durable security-attestation storage or an independent verification receipt.

The existing optional `Idempotency-Key` support applies to BrainEntry writes. It is not a security-evidence replay ledger, does not prove signed-evidence uniqueness, and does not establish exactly-once external side effects.

**Constraint:** keep the existing Backend API and database contract frozen until the owner approves identity, tenant, retention, authorization, and migration policy. Do not send Security Engine findings as ordinary BrainEntry records; doing so would conflate memory content with security authority and would not add integrity or verification guarantees.

## 4. MCP Hub boundary — observed

Hub PR #58 restores and forwards the declared `keyword`, `semantic`, and `hybrid` search modes. The current Backend response for semantic search remains HTTP 501 `SEMANTIC_SEARCH_UNAVAILABLE`; the Hub preserves that structured error and does not silently retry or fall back.

The tested Hub↔Backend integration path exercises BrainEntry/idempotency behavior, including concurrent replay, payload conflict, post-commit response-loss replay, restart durability, reads, auth, and delete. It does not establish:
- a Security Engine scan-request tool;
- an authoritative security-result or attestation query;
- independent signature verification;
- tenant-scoped evidence authorization;
- Security Engine-to-Backend evidence ingestion.

**Constraint:** the Hub may later expose read-only, tenant-authorized evidence queries after the Backend verification contract exists. It must not be the authority that upgrades `UNKNOWN` to a security pass or suppresses an incomplete/rejected result.

## 5. Security Engine boundary — observed

The current staged candidate is:
1. AT-03: validate a trusted request envelope.
2. AT-04: acquire only bounded changed-path Git blobs and verify Git object hashes in memory.
3. AT-05A: run a deterministic, standard-library candidate scanner over those exact bytes and emit metadata-only findings.

AT-05A does not provide exhaustive secret detection, completeness proof, trusted allowlist evaluation, B-side independent authentication, replay protection, signed attestation, authoritative GitHub Check publication, merge authorization, or production authorization. Its strongest successful result is a bounded candidate scan under an exact rule-set version/digest; every result remains `UNKNOWN`.

The trusted workflow remains manual-only and guarded to trusted `main`. The current PR chain has not been merged, and no trusted workflow dispatch or live target scan is claimed. AT-05A source snapshot `4734a53c7e8d736f94dda438bbea8058411db551` passed run `49111010113` with 70 tests on each supported Python runtime. PR #8 head `ec10ba6119b72fca47abe7cdbebafe947020170d` contains hostile tests that exposed malformed nested-field TypeErrors; this audit returned no exact-head pull-request workflow run and no combined status for that SHA, so PR #8 is NOT VERIFIED at that head (not a PASS). Dependent Security Engine PR #9 head `6633b452d3ab7276a19d84805c1cacd77f0badde` passed exact-head Security Engine CI run `49112186745`: 72 tests on Python 3.11.18 and 72 tests on Python 3.13.17. PR #9 remains Draft and unmerged; its fix is not yet incorporated into PR #8's base branch.

## 6. Required integration sequence

The following sequence is an engineering recommendation. It is not an approval to alter the frozen Backend contract or activate Production.

### Gate A — authority and identity contract

A relevant candidate already exists in Cloud Connector PR #682: `cloud-engineering-connector/identity/tenant-directory.js`, its tenant-bound adapter, and `orchestrator-membership-identity.js`.

Observed candidate capabilities at PR #682's immutable head:
- `getActiveMembership` resolves a tenant/principal pair to membership ID, role, status, and version.
- `issueMembershipAssertion` requires a Ledger worker assertion bound to tenant/project and operation, checks the active membership/version before signing and re-reads it after signing, then issues an Ed25519 membership assertion.
- The verifier checks canonical claims, issuer/audience, tenant, principal, membership ID/version, authorization epoch, expiry, key registry status, and Ed25519 signature.
- `authorizeProjectAction` checks current membership and project policy with a policy-scope epoch.
- `reserveExecutionStart` and `reserveLeaseRenewal` bind task, membership, policy, executor/worker, and lease-generation snapshots.
- The adapter binds each Durable Object namespace adapter to one selected tenant and rejects a different tenant ID.

This is a useful candidate authority, but it is not yet a Backend identity integration:
- PR #682 remains a Draft candidate; no merged or production authority is inferred.
- The membership assertion's current audience is `orchestrator-ledger`, not the Backend or Security Engine. It must not be accepted by either service as-is.
- `getActiveMembership` is a membership lookup, not end-user authentication. `issueMembershipAssertion` is gated by a Ledger worker assertion; the upstream source of the authenticated principal still needs to be established.
- The current issuer sets `authorizationEpoch: 0`; the relationship between that claim and the Directory's separate policy-scope/membership authorization epochs must be explicitly reviewed before reusing the token contract.
- No evidence shows that Backend validates this assertion, shares its trusted key registry, or derives its tenant scope from it.

Before any write integration, the owner must decide:
- whether Cloud Connector TenantDirectory is the canonical membership/policy authority for Backend and Security Engine, or only for the orchestrator domain;
- how an authenticated end-user principal is established upstream of TenantDirectory;
- whether a new audience-specific, short-lived service assertion is issued for Backend/Security Engine, with distinct subject, audience, key registry, revocation and expiry policy;
- which component is authoritative for authorization and evidence verification;
- whether Security Engine is a detector, verifier, or both;
- evidence retention, privacy, deletion, and audit requirements.

Until this is settled, no request-body user/tenant field may be treated as authority and no existing `orchestrator-ledger` audience token may be replayed across services.

### Gate B — versioned evidence/attestation contract

Design a separate, versioned security-evidence envelope. At minimum, the design must address:
- immutable repository ID/name, PR number, base/head commit IDs;
- acquisition provenance and object digest references;
- scanner implementation version and exact rule-set digest;
- result state (`CANDIDATES_FOUND`, `NO_CANDIDATES`, `SCAN_INCOMPLETE`, `SCAN_REJECTED`);
- `security_verdict=UNKNOWN` until independent verification is implemented;
- bounded findings metadata and a canonical evidence digest;
- signer identity/key ID, signature algorithm, signature verification policy;
- creation time, expiry, nonce/replay key, and immutable receipt identity.

Field names, signature algorithm, key custody, expiry, and authority are unresolved design decisions; this document does not silently select them.

### Gate C — independent receiver verification and durable receipt

Only after Gate A and B approval:
- Backend (or a separately approved verification service) must independently authenticate the sender and verify the evidence signature against an explicitly trusted key policy.
- Replay prevention must be receiver-side and durable; a caller-supplied idempotency key alone is insufficient.
- The receiver must bind the receipt to immutable repository/PR/head/base identity and reject conflicting replays.
- Evidence storage must be tenant-authorized using server-derived identity, not caller metadata.
- Verification, receipt creation, and state transition semantics must be atomic and restart-tested.
- No generic BrainEntry route may be repurposed as this evidence boundary.

### Gate D — MCP Hub read-only projection

After Gate C:
- add a read-only Hub contract for querying verified evidence and its immutable receipt;
- preserve all non-success states and provenance;
- never translate `NO_CANDIDATES` into PASS;
- return explicit unavailable/unknown states without fallback;
- test tenant-crossing and unauthorized access attempts against the real Backend.

### Gate E — authoritative CI and release policy

Only after independently verified evidence exists:
- publish an authoritative GitHub Check from the trusted verifier, not from untrusted target code;
- bind the Check to exact immutable head SHA and the evidence receipt;
- make incomplete, rejected, missing, expired, replayed, or signature-invalid evidence fail closed;
- keep merge/release/production gates separate and require their own owner-approved policy and evidence.

### Gate F — end-to-end integration proof

Run immutable-SHA tests across Security Engine, Backend, and MCP Hub covering:
- valid signed evidence;
- signature tampering and wrong key;
- stale head/base identity;
- duplicate and conflicting replay;
- Backend restart and post-commit response loss;
- cross-tenant read/write attempts;
- incomplete scan and scanner exception;
- missing/expired receipt;
- Hub read-only projection and structured errors;
- exact Check publication and no stale-SHA authorization.

A successful component test or BrainEntry integration test cannot substitute for this end-to-end chain.

## 7. Current integration status

| Capability | Status | Reason |
|---|---|---|
| Hub↔Backend BrainEntry/idempotency | **TESTED CANDIDATE PATH** | Exact immutable PR heads and real-client integration evidence exist. |
| Backend tenant identity/isolation | **NOT ESTABLISHED** | Shared workload token and caller-supplied metadata do not establish a principal or tenant boundary. |
| Backend Task Admission / lease fencing | **NOT ESTABLISHED** | No matching Runtime routes/schema/receiver proof in reviewed candidate. |
| Security Engine live trusted scan | **NOT RUN** | Trusted workflow has not been dispatched; PR chain remains unmerged. |
| Security Engine B-side verifier / replay ledger / signed attestation | **NOT IMPLEMENTED** | Explicitly outside AT-05A. |
| Security Engine↔Backend evidence ingestion | **NOT IMPLEMENTED** | No approved envelope, endpoint, verifier, or durable receipt. |
| MCP Hub security-evidence query | **NOT IMPLEMENTED** | No verified evidence source/contract exists. |
| Cloud Connector↔Backend end-to-end transaction | **NOT ESTABLISHED** | Separate candidate evidence only; no single transaction proof. |
| Full Master Brain authority chain | **UNKNOWN / NOT ESTABLISHED** | Cross-repository exactly-once, tenant, verifier, and authoritative Check chain are absent. |
| Production readiness | **NOT APPROVED** | Backend PR #2 remains fail-closed at 0/120 production checklist items. |

## 8. Prohibited shortcuts

- Do not use caller-supplied `user_id` or tenant fields as authorization.
- Do not write findings into generic BrainEntry and treat them as signed evidence.
- Do not let MCP Hub or target-controlled workflow code self-assert a trusted security verdict.
- Do not trust a target-controlled allowlist, baseline, scanner configuration, or suppression file.
- Do not equate `NO_CANDIDATES` with clean/pass.
- Do not merge the stacked Security Engine PR chain out of order.
- Do not change Backend schema/API, identity, credentials, CI permissions, release gates, or Production without a separate approved contract and explicit authorization.

## 9. Acceptance criteria for the next implementation design

A subsequent implementation design is ready only when it contains:
1. owner-approved identity/tenant and service-auth model;
2. versioned evidence envelope and canonicalization rules;
3. signer/key custody and independent verification policy;
4. durable replay/receipt state machine and database migration design;
5. exact Backend API contract and OpenAPI changes;
6. Hub read-only contract and authorization tests;
7. immutable-SHA end-to-end test matrix with negative cases;
8. rollback, observability, retention, and privacy controls.

Until then, the correct engineering action is to keep the component PRs isolated, Draft, evidence-backed, and non-authoritative.


## 10. Live Cloudflare identity/runtime verification addendum

This section supersedes any assumption that the Cloud Connector PR #682 TenantDirectory candidate is already deployed.

Read-only inspection of the actual Cloudflare Workers script-content API found:

- Deployed `chat-gpt111` bundle version `0.1.0` exposes `GET /healthz`, `POST /mcp`, and `OPTIONS /mcp`; its handler returns 404 for any other path.
- Its MCP handler authenticates by exact comparison of the request Authorization header with the configured shared `MCP_AUTH_TOKEN`. It does not derive a human subject, tenant, membership, role, or authorization epoch.
- The deployed bundle does not contain `/admin/tenant-directory`, `getActiveMembership`, `issueMembershipAssertion`, `resolvePrincipal`, OIDC/JWKS validation, or an OAuth callback/token-exchange path.
- The separately deployed `chat-gpt111-staging` bundle also lacks the searched TenantDirectory/OIDC integration markers.
- The separate `master-brain-cloud-agent` Worker has a local bearer-token hash registry for its own principals. That is not evidence of a shared external IdP or canonical identity provider for Backend, MCP Hub, Cloud Connector and Security Engine.
- Cloudflare Access was reported not enabled in the inspected account. OAuth Client inventory remained inaccessible because the connection lacks `OAuth Client Read`; absence of an inventory result is not proof of absence.

Detailed source-level observations and the remediation gates are recorded in:
`docs/architecture/deployed-worker-identity-path-verification-2026-12-13.md`.

**Corrected status:** Cloud Connector service authentication is observed; deployed TenantDirectory integration is not present in the inspected bundle; human IdP status outside Cloudflare Access remains UNKNOWN. PR #682 remains a Draft candidate and must not be represented as deployed. No deployment, secret access, or runtime mutation was performed.

The next implementation must first establish the actual IdP and authenticated subject source, then define audience-specific membership assertions and deployment parity. Do not hotfix Production, enable Access, create an OAuth client, or reuse the `orchestrator-ledger` audience as a substitute.


## 11. Candidate OAuth/OIDC source audit — PR #682, not deployed

A second read-only source review was performed against Cloud Connector PR #682 head `0a9a599d414e2fb1af32fc5cd76d18b043e4c3a9`. It refines, but does not reverse, the live-runtime finding in section 10.

### What exists in the candidate source

- `identity/tenant-context.js` (`e37f6db402505f028f367f15294b72d4ccc876f9`) exports `resolvePrincipal`. It accepts an injected server-side `authenticator.authenticate(credential)` result and marks the returned principal as authenticated only after validating the supplied identity. Its comments explicitly state that OIDC claims must come from a trusted server-side authenticator.
- The same module derives the stable human principal identifier from the pair `issuer + subject`, not email. This is a principal-normalization boundary, not an OIDC verifier: the module does not itself fetch discovery metadata, validate issuer signatures/JWKS, check ID-token audience/nonce/state, or perform an authorization-code exchange.
- `identity/oauth-provider.js` (`a05ae52df029e3d4e6644a4c21e1470086248ec7`) constructs a Cloudflare OAuth 2.1 provider for the MCP resource. Its default `/authorize` handler explicitly returns HTTP 503 with “Interactive sign-in is not configured yet.” The module's own contract says authorization remains unavailable until an upstream OIDC flow is implemented and verified.
- `worker.js` (`56c92408e057e808d12bdc6e663e7d50722ec51c`) imports `resolvePrincipal`, but the request path supplies an authenticator that validates only the configured shared `MCP_AUTH_TOKEN` and returns the fixed service principal `service:shared-mcp-bearer`. The Worker does not import or instantiate `createOAuthProvider`; its active `/mcp` route remains the shared-bearer path.
- `cloudflare-test/tenant-directory.test.js` (`708edd8aba6326649d62eb3d5fdcc0562416a9b6`) exercises the principal/membership abstractions using test authenticators and test-generated keys. Those tests establish behavior of the injected boundary; they do not prove an external OIDC provider is configured or that a live browser sign-in works.

### Correct classification

| Question | Finding |
|---|---|
| Is there OAuth 2.1 provider scaffolding in PR #682? | **OBSERVED** |
| Is the scaffold a configured external human IdP? | **NO** — an OAuth authorization-server framework is not itself proof of an upstream identity provider. |
| Is the upstream OIDC authenticator implemented and wired into the Worker? | **NOT OBSERVED** |
| Does `resolvePrincipal` normalize a trusted OIDC issuer/subject pair if supplied by a trusted authenticator? | **OBSERVED IN CANDIDATE SOURCE** |
| Does the deployed Worker authenticate human users through that path? | **NO EVIDENCE; deployed bundle review says NOT PRESENT** |
| Is the actual external IdP outside Cloudflare Access known? | **UNKNOWN** |

The presence of `@cloudflare/workers-oauth-provider`, `OAUTH_ISSUER`, or an OAuth metadata endpoint must not be described as proof that Google, Microsoft Entra, Auth0, Clerk, or another upstream IdP is configured. No provider name or issuer is established by this source review.

### Membership authorization epoch — unresolved contract question, not a confirmed exploit

At the same PR #682 head, `tenant-directory.js` (`6b93f05b43ea39506e1bedbc851ce89c8329fc25`) creates a persistent `tenant_directory_membership_authorization_epochs` table and advances its epoch during membership-revocation transitions. The membership assertion issuer currently emits `authorizationEpoch: 0`; the verifier requires exact equality with the caller-supplied expected epoch.

This is a concrete issuer/verifier contract that needs lifecycle proof. It is **not** classified here as an exploitable bypass: issuance also requires an active membership and checks membership identity/version before and after signing, while revocation changes membership state/version. Before changing code, add tests proving whether any supported transition can produce an active membership with a non-zero authorization epoch. If that state is possible, the issuer must read and bind the persisted epoch and re-check it after signing; if impossible by invariant, encode that invariant in tests and schema/state-machine documentation.

### Required implementation gate

Do not create or configure a new IdP speculatively. First obtain the actual provider's issuer and client-registration evidence, then implement a server-side OIDC authenticator with issuer/audience/signature/nonce/state/PKCE validation, and wire it explicitly into the Worker. Only after that can the verified `issuer + subject` be passed to `resolvePrincipal` and TenantDirectory membership lookup. Keep the existing shared bearer credential classified as service authentication only.

No runtime code, secret, binding, OAuth client, Access setting, route, deployment, or Production resource was changed by this audit.


## 12. Membership authorization-epoch lifecycle proof — PR #682 candidate

A focused source-and-test review was completed at Cloud Connector PR #682 head `0a9a599d414e2fb1af32fc5cd76d18b043e4c3a9`. This resolves the earlier epoch concern as an invariant question rather than a confirmed defect.

### State-machine evidence

- New membership creation inserts its authorization-epoch row at `0` in the same `upsertMembership` transaction (`identity/tenant-directory.js`, lines 3727–3740).
- `beginMembershipRevocation` reads the persisted epoch, increments it by exactly one, advances membership version, changes membership status to `suspended`, and persists the revocation intent in the same synchronous storage transaction (`identity/tenant-directory.js`, lines 3890–3940).
- Membership updates check for a pending revocation intent and reject changes while one exists (`identity/tenant-directory.js`, lines 3694–3711).
- Finalization requires the immutable Ledger receipt and the expected persisted epoch/version, then transitions membership to `revoked`. A finalized revoked membership is terminal; reactivation is rejected (`identity/tenant-directory.js`, lines 4011–4028 and 4081–4082; test lines 1331–1337).
- The membership assertion issuer checks active status and exact membership version before signing and repeats the active-status/version check after signing (`identity/tenant-directory.js`, lines 3624–3632 and 3659–3670).

### Test evidence

- The pending-revocation test verifies that membership becomes `suspended`, the epoch becomes `1`, the revocation intent is durable, and a reactivation attempt while pending is rejected (`cloudflare-test/tenant-directory.test.js`, lines 395–459 and 1142–1183).
- The finalization test verifies the Ledger receipt advances the epoch to `1`, finalizes membership, supports idempotent replay, and rejects reactivation after finalization (`cloudflare-test/tenant-directory.test.js`, lines 1270–1337).

### Corrected classification

**SUPPORTED INVARIANT (candidate source and tests):** under the currently implemented TenantDirectory state machine, a membership whose revocation epoch has advanced is suspended while the Ledger fence is pending and terminally revoked after finalization. No supported transition returns that membership to `active`. Therefore, every membership that is eligible for assertion issuance has epoch zero under the current state machine.

**NOT A CONFIRMED DEFECT:** the literal `authorizationEpoch: 0` in the assertion issuer is consistent with the above lifecycle invariant. The earlier concern is not classified as an exploitable bypass.

**REMAINING HARDENING / FUTURE CHANGE GATE:** retain a regression test that proves active membership cannot coexist with a non-zero membership authorization epoch. Any future reactivation, reinstatement, or membership replacement feature must revisit the issuer and bind the persisted epoch explicitly before it can be accepted. Do not weaken the terminal-revocation or pending-fence guards to implement reactivation.

This is candidate-source and test evidence only. PR #682 is still Draft/unmerged, and this does not establish that the state machine is deployed in Cloudflare.


## 13. Cloud Connector PR #682 exact-head CI evidence

A fresh read of PR #682 metadata and its workflow jobs confirmed that its current head remains `0a9a599d414e2fb1af32fc5cd76d18b043e4c3a9`, Draft/Open/Unmerged, based on `integration/ledger-registry-terminal-receipt-v3-20261212`.

Exact-head pull-request workflows:
- Cloud Engineering Connector CI run `49039738572`: **PASS**. Job `test` completed successfully. Its log reports 317 Node tests passed, 549 Durable Object tests passed, and `npm audit` found zero vulnerabilities. The post-deploy staging smoke job was **SKIPPED**; no staging deployment/smoke result is claimed.
- Gitleaks Allowlist Integrity run `49039738570`: **PASS**.
- Full History Secret Scan run `49039738573`: **PASS**. Its log reports 9,154 commits scanned (about 27.33 MB) with no leaks found. The separate Git-object inventory in the same job enumerated 9,470 reachable commits. Gitleaks' Git mode scans commit patches; its reported commit counter can be lower than the reachable-commit inventory when commits have no additions. This run does not provide a per-commit reconciliation of the 316-count difference, so the 9,154 figure must not be presented as a one-to-one count of every reachable commit.
- The separate merge-resolution scanner reports `covered=217`, `eligible=216`, `unsupported=0`, and `unscanned=0`. These counts use different categories: 216 eligible two-parent merges were scanned with remerge diffs, and the one octopus merge was scanned conservatively with a first-parent diff and all allowlists disabled. Thus 217 is the total number of merge commits covered; 216 is only the two-parent eligible subset. No merge was left unsupported or unscanned.
- The log explicitly reports `NECESSITY_NOT_RUN: UNKNOWN`; therefore allowlist necessity is not a PASS.

These checks support candidate-source and static CI quality only. They do not establish live identity-provider wiring, deployed TenantDirectory parity, end-to-end Backend/Hub/Security Engine trust, staging smoke, or Production readiness. PR #682 remains Draft and unmerged.


## 14. Security Engine AT-06 — sender authentication and replay boundary

Security Engine PR #10 introduces a separate documentation-only contract proposal:
https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/10

- Exact PR #10 head: `ea5a76f3a7f8c95bb83a9778fcab64baa8d44c30`; parent is Security Engine PR #9 head `6633b452d3ab7276a19d84805c1cacd77f0badde`.
- The contract distinguishes human authentication, workload assertion issuance, receiver-side authorization, durable replay/idempotency, and evidence attestation.
- It requires a distinct exact audience for Ledger, Backend, and Security Engine. The candidate `orchestrator-ledger` assertion is not transferable to Backend or Security Engine.
- It specifies issuer/subject identity, bounded Ed25519 assertions, request-digest binding, tenant/project/task/operation scope, membership version and authorization epoch, receiver-local durable replay keys, and a separate evidence-signing key.
- It explicitly records that the actual upstream identity provider/issuer, key lifecycle, current-membership API, durable replay stores, final audience identifiers, and Security Engine attestation signer remain unresolved hard blockers.

### Corrected integration classification

- Cloud Connector deployed shared MCP bearer: service transport authentication only; not human identity or tenant authorization.
- Cloud Connector PR #682 OAuth provider: unconfigured scaffold; interactive authorization returns 503; not an active external IdP path.
- PR #682 Ledger-audience assertion: candidate-only and audience-bound to `orchestrator-ledger`; not acceptable for Backend or Security Engine.
- Security Engine AT-03 nonce and event-delivery UUID validation: syntax validation only; no durable replay consumption.
- Security Engine AT-05A scan result: candidate detection evidence with `security_verdict=UNKNOWN`; not an attestation or authoritative Check.

PR #10 is Draft/Open/Unmerged and its exact-head workflow-run query currently returns no runs; combined status has no checks. Therefore this is a reviewed contract proposal, **not CI-verified implementation**. No runtime verifier, replay store, signer, identity provider, secret, route, or deployment was changed. Cross-repository sender authentication, replay resistance, and signed evidence remain **NOT ESTABLISHED** until the hard blockers are resolved and each receiving service independently verifies its audience-specific assertion.


## 15. AT-03B protocol reconciliation — Security Engine PR #10 update

A deeper audit found that Security Engine PR #3 already defines the directional B-to-A Security Gate protocol. PR #10's AT-06 contract has been amended to preserve that design rather than create a competing token exchange.

### Existing AT-03B design

- B-to-A authorization is represented by a signed `mbtg1` request envelope plus a durable one-time request record.
- A-to-B workload identity is GitHub Actions OIDC with fixed audience `urn:master-brain:trusted-scan:token-exchange:v1`; B must verify GitHub JWKS/signature and exact workflow/run claims.
- B consumes the exact pending request for one run/attempt before issuing a Target Reader GitHub App token restricted to the pinned target repository and `contents:read`.
- Dispatcher App and Target Reader App are separate least-privilege identities; B remains the only authoritative Check publisher.

### B-side implementation evidence and limits

- B-side candidate code is in `Chat-gpt/cloud-engineering-connector`; this identifies the candidate repository/runtime, not a complete live integration.
- PR #629 implements a SQLite Durable Object ledger/outbox with nonce uniqueness, request expiry, one-time run/attempt claim, and lease/retry fencing. Its Security Gate Durable Object binding is Staging-only in the inspected candidate.
- `SecurityGateLedger.issueRequest` validates the four-segment `mbtg1` transport shape and verifies the SHA-256 digest of the exact envelope bytes. It does not verify the Ed25519 signature or resolve the key ID against a trusted key registry. Stored-byte digest integrity is not signer authentication.
- PR #630 implements the raw-body GitHub webhook HMAC primitive only. It does not add the webhook route, event/repository allowlist, authoritative PR re-fetch, ledger admission, or dispatch.
- PR #643 fixes the outbox dispatch-result/claim race; it does not complete the end-to-end webhook-to-OIDC-token-exchange path.
- Security Engine's current AT-03 workflow has not been wired with job-scoped `id-token:write`, OIDC exchange, or the A-side Ed25519 envelope verifier.

### Corrected classification

The Security Gate is **DESIGNED / PARTIALLY IMPLEMENTED**, not end-to-end authenticated. The human IdP for Cloud Connector user sign-in remains unknown and is a separate boundary from GitHub Actions workload OIDC. The B-side signer/key registry, webhook admission route, OIDC verifier/token broker, A-side signature verification, target-token handling, and end-to-end replay/receipt tests remain open. The future direct service-assertion proposal in AT-06 applies only outside this AT-03B flow.

Security Engine PR #10 current amended head: `4ecb8e952e6cc7ca98e8daf23bf870efa72f2cd5`. PR #10 remains Draft/Open/Unmerged. Exact-head Security Engine CI run `49120871100`: **PASS**; compile and unit-test jobs passed on Python 3.11.18 and 3.13.17. This is documentation/contract verification only, not runtime OIDC, signer, replay, or end-to-end dispatch evidence. No runtime code, key, route, identity provider, or deployment was changed.


## 16. B-side nonce-hash hardening — Chat-gpt PR #684

The B-side SecurityGateLedger candidate now has an isolated implementation PR:
https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/684

- Exact head: `d896f808026054ea20e0a1e50829435525493b1e`; parent PR #643 head `4299c986d2a92e74c53d0faf4e81400da897dc43`.
- The ledger API requires `nonceHash`, rejects a raw `nonce` input, stores `nonce_hash`, and uses it for uniqueness and one-time claim lookup.
- Schema v2 migrates an empty v1 store. A populated v1 request/outbox store fails closed and requires explicit reissue; automatic rewriting could invalidate a signed envelope that contains a raw nonce.
- The B admission layer must generate the random nonce in memory, hash it, discard the raw value, and include only `nonce_hash` in the signed envelope and workflow input.
- Cloud Engineering Connector CI run `49122998366`: **PASS** — 221 Node tests, 214 Durable Object tests, 0 npm audit vulnerabilities, syntax and Wrangler dry-run checks passed.
- Full History Secret Scan run `49122998402`: **PASS** — 9,164 commits scanned, no leaks; merge-resolution scan 217 covered / 216 eligible / 0 unsupported / 0 unscanned. `NECESSITY_NOT_RUN: UNKNOWN` remains; allowlist necessity is not established.
- Post-deploy staging smoke skipped. PR #684 remains Draft/Open/Unmerged.

This is ledger input/storage hardening only. The candidate still does not verify the Ed25519 envelope signature or prove the envelope's signed `nonce_hash` matches the ledger record. The B signer/key registry, webhook admission route, GitHub OIDC verifier/token broker, A-side signature verification, and end-to-end target-token flow remain **NOT IMPLEMENTED / UNKNOWN**. The D1 wording in the original AT-03B draft has been superseded by the dedicated SQLite-backed Durable Object candidate; no Production binding or deployment is claimed.


## 17. AT-03B `mbtg1` wire-format contract proposal

Security Engine PR #10 now specifies a versioned candidate wire contract for the B-to-A dispatch envelope:

- Wire format: `mbtg1.<kid>.<payload_b64url>.<signature_b64url>`.
- Payload: bounded UTF-8 RFC 8785 JCS claims object; duplicate keys, non-canonical JSON/Base64URL, invalid UTF-8, unknown claims, and oversized payloads are rejected.
- Signature: Ed25519 over a protocol-specific domain-separated byte sequence that includes `kid` and the exact canonical payload bytes.
- Required claims bind exact issuer, engine audience, correlation ID, `nonce_hash`, target repository ID/name, PR number, immutable head/base SHAs, policy ID/digest, engine repository ID, workflow path/revision allowlist, and bounded issue/expiry times.
- B ledger admission must compare the decoded envelope's correlation ID, nonce hash, policy digest, target tuple, and expiry against the authoritative admission record. This proves consistency only; it is not signature verification.
- A must independently verify Ed25519 against B's purpose-specific public-key registry before trusting claims. Key rotation and emergency revocation are specified; no key is provisioned by the design.
- `run_id` and `run_attempt` remain excluded from issuance and are bound only after B verifies GitHub OIDC.

Security Engine PR #10 updated exact head: `14e97b5a66955464a5e77c5c9946c0ef6d84fe93`. The proposal remains **NOT IMPLEMENTED**. It does not claim that PR #684 verifies envelope signature or binds envelope `nonce_hash` to the stored ledger field. B signer/key registry, B-side consistency enforcement, A-side signature verification, OIDC verifier/token broker, webhook route, and cross-implementation test vectors remain open gates. No key, secret, route, runtime code, production binding, or deployment was changed.


## 18. Blocking A/B wire-format incompatibility — exact source comparison

A direct source comparison exposed a protocol mismatch that blocks end-to-end implementation:

- B-side Cloud Connector `SecurityGateLedger` expects the four-segment `mbtg1.<kid>.<payload_b64url>.<signature_b64url>` transport. PR #684's API and persistence use `nonceHash` / `nonce_hash`.
- A-side Security Engine `scripts/validate_request_envelope.py` currently parses a plain JSON schema-v1 object, not `mbtg1`. It requires `request_nonce` (raw 32-byte nonce encoded as 64 lowercase hex characters), a single `engine_workflow_revision`, and the legacy metadata fields. It validates structure/time/target metadata only; it does not verify a B-side Ed25519 signature.
- Therefore B's `mbtg1` envelope is not accepted by current A preflight, and A's raw `request_nonce` contract is incompatible with B's hash-only `nonce_hash` contract.
- The current A validator returns `VALIDATED_NOT_SCANNED`, `security_verdict=UNKNOWN`, and `scanner_started=false`; it is not an authenticated envelope verifier.

Security Engine PR #10 now records this as a hard compatibility blocker and proposes a versioned A-side `mbtg1` verifier. The migration rule is no dual-trust fallback: legacy plain JSON remains non-authorizing only; the new path must verify Ed25519, consume the exact verified `nonce_hash` and `correlation_id`, and then independently verify GitHub OIDC before the durable one-time ledger claim. No alias from raw `request_nonce` to `nonce_hash` is permitted.

Security Engine PR #10 exact head after recording this mismatch: `ac3f9bd733bd312b211d54c2d74c001610cbdd4e`. This is a documentation-only finding; no A/B runtime code or workflow was changed. Current B/A transport compatibility and end-to-end authentication remain **NOT ESTABLISHED**.


## 19. B-side `mbtg1` consistency and signature primitives — Chat-gpt PR #685

Cloud Connector PR #685 now contains two separate, non-authorizing primitives:

- PR: https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/685
- Exact head: `cad2648aee68c4f68b7f90fe20aaed0dd3460420`; stacked on PR #684's nonce-hash branch.
- The consistency helper checks bounded four-segment `mbtg1` transport, canonical unpadded Base64URL, strict UTF-8, canonical JSON byte representation, duplicate-key and invalid-surrogate rejection, and exact ledger equality for non-empty `correlation_id`, lowercase 64-hex `nonce_hash`, and positive expiry.
- A separate `verifyMbtg1EnvelopeSignature` function verifies Ed25519 over the exact domain-separated AT-03B signing input, using a raw 32-byte public key supplied by the caller. It does **not** establish key trust, resolve `kid` in a trusted purpose-scoped registry, validate the full claims schema, or authorize any operation.
- `kid` now follows the exact lowercase pattern `[a-z0-9][a-z0-9_-]{0,63}`.
- Neither helper is wired into `SecurityGateLedger.issueRequest`. The current ledger admission API still lacks authoritative target/policy metadata needed to bind all AT-06 claims, and no purpose-scoped B public-key registry is provisioned.
- The local canonical JSON comparison has not yet passed the complete RFC 8785 interoperability suite.

## 20. Shared deterministic B/A Ed25519 vector

The same byte-identical test-only vector is committed in both repositories:
- B: `cloud-engineering-connector/test-vectors/mbtg1-v1-valid-ed25519.json`.
- A: `tests/vectors/mbtg1-v1-valid-ed25519.json`.

The private test seed is not stored. The fixture uses an explicitly non-production test issuer. B verifies the valid signature and rejects payload, `kid`, signature, and wrong-public-key mutations using WebCrypto. B's JCS tests cover ECMAScript number serialization edge cases, UTF-16 ordering for non-BMP property names, decoded 16 KiB payload bounds, and correlation ID bounds/control characters. A independently reconstructs the exact signing input and verifies the same vector with OpenSSL; it rejects payload, `kid`, and signature mutations. This establishes one shared cross-implementation test vector, **not** an A-side runtime verifier or full JCS interoperability.

The first A test run correctly caught a mismatch between the fixture's Base64URL payload and UTF-8 payload. The Base64URL value and envelope segment were regenerated from the canonical payload bytes, and the same corrected fixture was mirrored into B. The corrected A CI run passed.

### Exact-head verification

- B PR #685 head `cad2648aee68c4f68b7f90fe20aaed0dd3460420`, CI run `49130675267`: **PASS** (245 Node tests, 214 Durable Object/Vitest tests, npm audit 0 vulnerabilities, syntax checks and Wrangler dry-runs passed). Staging smoke skipped.
- B SonarQube Quality Gate: **PASS**, 0 new issues. Gitar review: **APPROVED**, 2 findings closed.
- B Full History Secret Scan run `49130675275`: **PASS** — 9,201 commits scanned, no leaks found; merge-resolution scan complete (217 covered, 216 eligible, 0 unsupported, 0 unscanned). Baseline passed. Allowlist necessity remains **UNKNOWN** (`NECESSITY_NOT_RUN`); the independent full-coordinate oracle and reviewed 16-scan legacy allowlist matrix were not run. Gitleaks PR-diff/all-fetched-refs: **PASS**, no leaks found.
- Security Engine PR #10 current head `ac3f9bd733bd312b211d54c2d74c001610cbdd4e`, exact-head CI run `49125508054`: **PASS**; compile and unit-test jobs passed on Python 3.11.18 and 3.13.17. This is a documentation-only contract proposal; it does not implement the A-side runtime verifier or close the B/A transport incompatibility.

This work is a preparatory step, not a resolution of the B/A protocol mismatch. A still uses legacy plain JSON/raw `request_nonce`; B's proposed `mbtg1`/hash-only nonce contract remains incompatible until a versioned A-side verifier is implemented. No production issuer/key, registry, route, workflow permission, runtime admission integration, merge, or deployment was introduced.


## 21. AT-07 purpose-scoped signing-key trust boundary — Security Engine PR #10

Security Engine PR #10 adds the proposed lifecycle contract:
`docs/specs/2026-12-13-at-07-purpose-scoped-signing-key-registry-lifecycle.md`
at commit `db9d1836829cf011b23d911a0424eb682633280a`.

The contract closes an important design ambiguity without claiming implementation:

- A verifier must resolve `kid` against exactly one trusted record scoped by the expected issuer, protocol purpose, and audience. `kid` syntax is an identifier, not a trust decision.
- The algorithm is fixed to Ed25519; public keys must come from an integrity-protected registry, never from the envelope, caller, or an untrusted URL.
- Key IDs are immutable and cannot be rebound to different key bytes. Rotation uses a distinct `kid`, a bounded overlap, and an explicit retirement cutoff. Revocation is terminal and overrides validity dates.
- Unknown, ambiguous, pending, expired, not-yet-active, retired beyond cutoff, revoked, stale, unverifiable, or rolled-back registry state must fail closed.
- Registry authority, approval principals, authenticated distribution, rollback protection, and maximum staleness remain **OPEN** decisions. No production key or registry was created.

The B-side Ed25519 helper in Chat-gpt PR #685 still accepts caller-supplied raw public-key bytes and is intentionally only a cryptographic primitive. It is not yet a registry-backed verifier and is not wired into ledger admission. A-side runtime verification and GitHub OIDC exchange remain unimplemented.

Security Engine PR #10 now includes the AT-07 design commit `db9d1836829cf011b23d911a0424eb682633280a`. No workflow run or combined status was returned for that commit at the time of this update; CI is **NOT YET VERIFIED**. This document update is architecture evidence only. No Backend/MCP Hub API, identity, database, production binding, workflow permission, secret, or deployment was changed.


## 22. AT-07 A-side verifier implementation update — Security Engine PR #11

This section supersedes earlier statements in sections 20–21 that described all A-side runtime verification as unimplemented. A dedicated isolated verifier now exists in Security Engine PR #11:

- PR: https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/11
- Implementation commit: `5f615de7a18959431353706b28a2b02c10fdcd70`
- Exact implementation-head CI run `49160076090`: **PASS** — 107 tests on Python 3.11.18 and 107 tests on Python 3.13.17; Gitar passed.
- Verifier path: `scripts/verify_mbtg1_envelope.py`; adversarial tests: `tests/test_mbtg1_registry_verifier.py`.

The isolated verifier enforces canonical transport/payload parsing, strict claim schema, exact local policy pins for issuer/purpose/audience, engine and target repository IDs/names, workflow path and revision allowlist, policy ID/digest, time bounds, purpose-scoped `kid` resolution, registry snapshot freshness/integrity/rollback assertions, active Ed25519 key validity, and cryptographic verification over the domain-separated message. It returns immutable verified claims, key fingerprint, and registry revision.

**Critical trust limitation:** `RegistrySnapshot.integrity_verified` and `rollback_detected` are assertions supplied by the caller's trusted adapter boundary. PR #11 does not implement the authoritative registry, cryptographically authenticate registry snapshots, establish registry ownership/approval, or provide monotonic anti-rollback storage. No production trust anchor exists.

**Still not integrated or authorized:**
- PR #11 is stacked on Security Engine PR #10 and remains Draft/Open/Unmerged.
- The verifier is not wired into `.github/workflows/trusted-scan.yml`; the workflow continues to use the legacy non-authorizing JSON preflight and current acquisition/scanner path.
- B-side key selection remains caller-key based; the B helper is not registry-backed and is not wired into ledger admission.
- No authoritative ledger comparison for correlation/nonce-hash/PR/head/base claims, GitHub OIDC identity verification, atomic one-time claim, or end-to-end replay/race/restart proof exists.
- No workflow permission, production key, secret, route, deployment, or merge was changed.

The exact-head CI evidence applies to implementation commit `5f615de7a18959431353706b28a2b02c10fdcd70`. Subsequent documentation-only commit `03dd994a20130ecb498a9f48b2d34b4521d58d53` is tracked separately and must pass its own exact-head checks before this documentation synchronization is considered fully verified.


## 23. Shared vector parity and canonicalization qualification

The current A-side verifier and B-side connector use the same test-only MBTG1 vector. Direct byte comparison on the current PR branches confirmed identical file content and Git blob SHA:

`b5cf1dec170b54fb1a9d0bfec630eb46bf236088` (6,653 bytes).

This proves fixture parity only. The A-side canonicalizer intentionally supports the constrained MBTG1 claim data model and UTF-16 code-unit property ordering; it has **not** yet passed the complete official RFC 8785 cross-implementation corpus. Full corpus validation remains a protocol acceptance gate. No production trust or authorization claim follows from the shared vector.



## 24. RFC 8785 restricted-intersection evidence — Security Engine PR #12

Security Engine PR #12 adds a pinned subset of upstream Cyberphone JCS test data to the A-side verifier branch:
- PR: https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/12
- Exact tested head: `defd6e04369a42645c742d3e97dc44a96f11024b`
- CI run `49163546533`: **PASS**, 109 tests on Python 3.11.18 and 109 tests on Python 3.13.17.
- Gitar review: approved with no open findings.

The included `french`, `unicode`, and `weird` vectors exercise locale-independent property ordering, UTF-16 ordering, preservation of non-normalized Unicode, and string/control-character serialization. The manifest excludes upstream arrays/structures/values cases outside the restricted data model. This is evidence for a restricted intersection only, **not** full RFC 8785 conformance, IEEE-754/ECMAScript number serialization, all JSON primitives, or complete I-JSON interoperability. The serializer remains a restricted MBTG1 canonicalizer.

## 25. AT-08 authenticated registry snapshot adapter — Security Engine PR #13

Security Engine PR #13 adds an isolated reference adapter:
- PR: https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/13
- Current exact head: `8292f468ae508f796520734ebbb56b3bcc5d6230`
- Exact-head CI run `49164142731`: **PASS**, 121 tests on Python 3.11.18 and 121 tests on Python 3.13.17.
- Implementation: `scripts/registry_snapshot_adapter.py`; tests: `tests/test_registry_snapshot_adapter.py`.

The adapter verifies a bounded `mbreg1` snapshot, canonical payload bytes, duplicate-member and duplicate scoped-`kid` rejection, a root Ed25519 signature, snapshot freshness, and an exact record schema. The root public key is a local constructor input, not a value accepted from the envelope. A SQLite transaction serializes writes and persists the highest accepted revision and its payload digest; lower revisions and same-revision content equivocation are rejected, while exact replay is idempotent.

A hostile review identified an attacker-controlled oversized `generated_at` conversion that could escape as a raw exception. The code now maps unrepresentable timestamps to `VerificationError`, with a dedicated regression test; the current exact-head CI above passed after that fix.

**Non-negotiable limitation:** SQLite is not a hardware-backed or externally witnessed monotonic counter. An attacker able to restore/replace the database or roll back the host filesystem can roll back the revision floor. PR #13 is therefore an authenticated-snapshot reference adapter and a defense against stale delivery/replay while its state is intact; it does not prove anti-rollback against a host administrator/filesystem attacker. Production use requires an independently protected monotonic service/store, a named registry authority and independent root-key approval, plus documented root-key rotation and emergency revocation.

**Integration remains blocked:** PR #13 is Draft/Open/Unmerged and its corrected head received Gitar independent approval (Medium risk; 1 finding closed / 1 total). The SQLite rollback limitation remains unchanged. The adapter is not wired into the A-side verifier, B-side signer, Cloud Connector ledger, OIDC exchange, or trusted-scan workflow. No production root key, key material, secret, workflow permission, deployment, or authorization behavior has been introduced. Earlier sections describing the adapter as wholly unimplemented are superseded only to this limited extent; all integration and production gates remain open.


## 26. MBTG1 / MBREG1 `kid` delimiter-parity correction — Security Engine PR #14

Security Engine PR #14 tightens the A-side identifier grammar to match the B-side parser and the dot-delimited four-segment transport:
- PR: https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/14
- Exact head: `4f1da7c30755569523ac40afff7ccd7ee23efd73`
- CI run `49166092783`: **PASS** — 123 tests on Python 3.11.18 and 123 tests on Python 3.13.17.
- Gitar independent review: **APPROVED**, Medium risk, no open findings.

The normative grammar is `^[a-z0-9][a-z0-9_-]{0,63}$`. A period is forbidden in `kid` because `.` is the transport segment delimiter and the parser requires exactly four segments. The A-side MBTG1 verifier and MBREG1 registry adapter now reject dotted identifiers explicitly; regression tests cover both paths. A proposed B-side widening was experimentally rejected by CI run `49165870889` and closed without merge in Cloud Connector PR #686. This is a negative compatibility result: delimiter-breaking dotted IDs are not valid protocol identifiers.

This change only clarifies and aligns parsing rules. It does not authenticate registry ownership, improve SQLite anti-rollback beyond the documented local-state boundary, connect the B-side signer to the trusted registry, bind claims to the authoritative ledger, verify GitHub OIDC, or authorize workflows. PR #14 remains Draft/Open/Unmerged; no production state was changed.


## 27. Shared MBREG1 v1 vector and B-side authenticated registry verifier — Security Engine PR #15 / Cloud Connector PR #687

### A-side contract and vector

Security Engine PR #15 establishes the MBREG1 v1 reference vector and normative contract:
- PR: https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/15
- Exact head: `59bf958a43919bc270cb128da8a9f2ea0f844083`
- CI run `49169218315`: **PASS**, 124 tests on Python 3.11.18 and 124 tests on Python 3.13.17.
- Gitar: **APPROVED**, Low risk, 2 findings closed / 2 total.

The test compares every parsed record field to the fixture's `expected_payload`, including decoded public-key bytes. The MBREG1 fixture contains MBREG1 data only; the existing MBTG1 vector remains separate.

### B-side isolated verifier and key selection

Cloud Connector PR #687 adds:
- PR: https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/687
- Current exact head: `b2b71e09a33bdfb2bb4726180fafa11a8e70c271`
- CI run `49170160416`: **PASS**, 257 Node tests, 0 failures; npm audit reported 0 vulnerabilities; syntax/Wrangler checks passed.
- Gitar current review: **APPROVED**, High risk, 1 finding closed / 1 total.
- Full-history secret scan run `49170160521`: **PASS** — 9,256 commits scanned, no leaks; merge-resolution scan covered 217/217 merges (216 eligible, 0 unsupported, 0 unscanned).
- Allowlist necessity remains **UNKNOWN / NOT RUN** because the independent full-coordinate oracle and reviewed 16-scan legacy allowlist matrix are not implemented; no allowlist-necessity PASS is claimed.

The B-side module `cloud-engineering-connector/security-gate-registry-snapshot.js`:
- Parses the four-segment MBREG1 v1 transport with bounded payload/signature sizes, canonical Base64URL, strict UTF-8, canonical JSON byte comparison, exact payload/record schemas, duplicate scoped-key rejection, safe-integer timestamps, freshness, and Ed25519 root signature verification.
- Captures the root public key in a verifier closure as local configuration; it is not read from the envelope or request.
- Binds snapshots to the exact verifier instance using a per-instance private `WeakSet`; snapshots verified under another root/verifier instance and caller-constructed objects cannot be treated as authenticated by this instance's resolver.
- Resolves exactly one active key by `kid + issuer + purpose + audience`, enforcing its validity interval.
- Verifies an MBTG1 signature using only the public key selected from the authenticated registry snapshot.

### Cross-repository parity

The MBREG1 fixture is byte-identical in both repositories. Its Git blob SHA is:

`39f7bbeb54c995e52b84f2debfc1e1ec943356bb`

The B-side positive-path test verifies the existing independent MBTG1 Ed25519 vector using the key selected from the root-authenticated MBREG1 snapshot. The MBREG1 and MBTG1 fixtures remain separate.

### Blocking limitations and authorization boundary

- B has **no persistent monotonic revision floor**. A still-fresh older signed snapshot can be replayed. Signature authenticity and freshness are not anti-rollback.
- A-side SQLite revision-floor state remains vulnerable to host/database/filesystem rollback.
- No production root authority, independent root approval, root-key custody/rotation/revocation, or production trust anchor exists.
- The verifier instance's `verifyMbtg1Signature` method proves only signature validity against a scoped registry key. It does not validate all MBTG1 claims, bind them to the authoritative Ledger, consume a one-time claim, verify GitHub OIDC, or authorize a workflow.
- Neither PR #15 nor PR #687 is merged or deployed. No runtime, ledger, OIDC, workflow, permission, secret, or production behavior changed.
- The B-side canonicalizer is restricted to the MBREG1 safe-integer schema; it does not claim complete RFC 8785 support for arbitrary JSON.

The next acceptance gates remain: provider-neutral revision-store interface and independently protected monotonic state; production root authority/ownership/rotation policy; B-side ledger binding; GitHub OIDC verification; atomic one-time claim; then end-to-end replay/race/restart/failover tests. No production authorization before those gates are independently evidenced.

## 28. MBREG1 monotonic revision-store contract and A/B verifier binding — Security Engine PR #17 / Cloud Connector PR #689

### Shared contract

- A-side Security Engine PR #17: https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/17
- Exact current A-side head: `0b67a2028c690d66f8d67fda808eba2f70db8324`.
- B-side Cloud Connector PR #689: https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/689
- Exact current B-side head: `b6b4e8b57a9d16bb2722df2fecb7219b6b493457`.
- Both sides specify the same atomic compare-and-advance semantics over a positive revision and SHA-256 digest: ACCEPTED, IDEMPOTENT, ROLLBACK_REJECTED, EQUIVOCATION_REJECTED. A backend must perform the comparison and floor advancement as one atomic operation; storage uncertainty fails closed.

### A-side implementation and verification

Security Engine PR #17:
- Defines the typed MonotonicRevisionStore protocol and candidate/decision/outcome types.
- Implements SQLiteMonotonicRevisionStore behind the protocol and refactors AuthenticatedRegistryAdapter to accept a fully injected store without requiring a local database path.
- SQLite uses BEGIN IMMEDIATE and synchronous FULL; exact replay is idempotent, lower revisions are rejected, and same-revision/different-digest content is rejected.
- Backend exceptions and malformed decisions fail closed as VerificationError.
- Tests cover injected-store use, unavailable backend, malformed decisions, restart/reconstruction, concurrent writers, and invalid candidates.
- Exact-head CI run `49172959680`: **PASS**, 134 tests on Python 3.11.18 and 134 tests on Python 3.13.17.
- Gitar: **APPROVED**, High risk, 2 findings closed / 2 total; no open findings.
- Earlier PR #16 was closed unmerged after its implementation was carried forward and hardened on canonical PR #17.

**Threat boundary:** SQLite is local/dev only. It protects concurrent updates and ordinary restart while its database state remains intact; it does not prevent an attacker with host/filesystem/database restore capability from rolling the floor back.

### B-side verifier binding and verification

Cloud Connector PR #689:
- Requires an injected revisionStore.acceptRevision when creating the authenticated MBREG1 verifier.
- After canonical parsing, freshness checks, and root Ed25519 verification, computes SHA-256 over the exact canonical payload bytes and submits revision + digest to the store.
- Only ACCEPTED and IDEMPOTENT outcomes return successfully. ROLLBACK_REJECTED and EQUIVOCATION_REJECTED now throw a typed MonotonicRevisionRejectedError; malformed results and storage errors fail closed.
- Tests cover missing store, idempotent replay, rollback rejection, malformed input, exact digest handoff, concurrent winner selection, concurrent idempotent replay, storage failure, and lost commit acknowledgement followed by idempotent retry.
- Exact-head Cloud Connector CI run `49173174157`: **PASS** — 272 Node tests, 214 Cloudflare/Vitest tests across 27 files, npm audit 0 vulnerabilities, syntax/Wrangler checks passed. Staging post-deploy smoke was **SKIPPED**.
- Full-history secret scan run `49173174123`: **PASS**. Exact B HEAD `b6b4e8b57a9d16bb2722df2fecb7219b6b493457`; 9,275 commits scanned, no leaks. Merge-resolution scan complete: 217/217 covered, 216 eligible, 0 unsupported, 0 unscanned. Synthetic HMAC allowlist pins and empty redacted baseline report validated. Allowlist necessity remains `NECESSITY_NOT_RUN / UNKNOWN`: independent full-coordinate oracle and reviewed 16-scan legacy allowlist matrix are not implemented; no allowlist-necessity PASS is claimed.
- The previous B Gitar review identified four items; the current branch has fixes for rejected-outcome truthiness, concurrency/input coverage, stale JSDoc, and Markdown newline formatting. Gitar: **APPROVED**, High risk, 1 finding closed / 1 total; no open findings.

The B-side tests use an in-memory conformance double only. There is still no persistent B store, Cloudflare Durable Object implementation, independent monotonic authority, or provider failover/restore proof.

### Provider qualification

Cloudflare SQLite-backed Durable Objects are documented as transactional and strongly consistent per object, but support point-in-time recovery to an earlier bookmark. This makes them a candidate for an atomic durable store while state remains intact, not automatically an independent anti-rollback witness. A separate authority must bound or detect privileged restore. No namespace or resource was provisioned; cost and restore-authority approval remain open. See the provider qualification ADR in this PR.

### Remaining cross-repository gates

- No independently protected monotonic state exists. Both A and B still require a production-grade authoritative store with durability, rollback resistance, failover, backup/restore, and adversarial recovery evidence.
- No production root authority, key custody/rotation/revocation, or independent approval process is established.
- No MBTG1 authoritative Ledger claim binding, GitHub OIDC verification, or atomic one-time claim is implemented.
- No trusted-scan workflow integration, workflow authorization, merge, or deployment occurred.
- PR #15, PR #17, PR #687, and PR #689 remain Draft/Open/Unmerged; PR #16 and PR #688 were closed unmerged as superseded.

**Decision:** A-side local adapter and B-side injected-store verifier binding are implemented and test-verified at their current PR heads. This is not production anti-rollback and does not complete the Master Brain authority chain. Continue with a genuinely independent durable monotonic store design and threat model before runtime authorization.


## 29. Shared MBREG1 monotonic-store conformance vectors — A/B exact-head evidence (2026-12-14)

### Shared fixture
- Canonical fixture: `docs/architecture/mbreg1-monotonic-revision-store-v1-conformance-vectors.json`.
- Git blob SHA: `90385da1099e1c0981b97e2d6c5b9dc65e502a37`; the A and B repository copies were fetched and confirmed byte-identical.
- Covers first acceptance, idempotent replay, rollback, same-revision equivocation, higher-revision advancement, replay after advancement, stale revision after advancement, invalid inputs, and two allowed orderings for competing revisions.
- API mapping is explicit: Python `accept_revision(RevisionCandidate)` maps to JavaScript `acceptRevision({ revision, payloadDigest })`; Python `payload_digest` maps to JS `payloadDigest`; outcome strings are identical and case-sensitive.

### A-side Security Engine PR #17
- Exact current head: `ab7bd3e7a99684c2d7c6e27c2851502f6db13b86`.
- CI run `49174351818`: **PASS**, 135 tests on Python 3.11.18 and 135 tests on Python 3.13.17.
- Gitar: **APPROVED**, High risk, 3 findings closed / 3 total; no open findings. The suggestion that sequential replay should not be described as a concurrency test was resolved by renaming/documenting the test. Actual SQLite contention remains covered separately by the threaded test.
- PR title was corrected to accurately reflect the production adapter change.

### B-side Cloud Connector PR #689
- Exact current head: `5fa25c104399b3dea996099509da7bd8ff9f4721`.
- CI run `49174224125`: **PASS**, 273 Node tests, 214 Cloudflare/Vitest tests across 27 files, syntax checks and Wrangler dry-runs passed. Staging post-deploy smoke was **SKIPPED**.
- Full-history secret scan `49174224102`: **PASS**, 9,277 commits scanned, no leaks; merge-resolution scan 217/217 covered, 216 eligible, 0 unsupported, 0 unscanned. Synthetic HMAC allowlist pins and empty redacted baseline validated. Allowlist necessity remains **UNKNOWN / NECESSITY_NOT_RUN** because the independent full-coordinate oracle and reviewed 16-scan legacy allowlist matrix are not implemented.
- Gitar's verifier implementation review: **APPROVED**, High risk, 1 finding closed / 1 total. A new review of the later shared-vector test-only addition has not been observed.

### Scope and remaining boundary
- Both PR test suites consume the same byte-identical fixture. Sequential vectors establish transition semantics; separate threaded/concurrent-request tests cover test-double contention. Neither establishes production-store durability or independent authority.
- A-side SQLite remains local/dev and is vulnerable to host/database restore. B-side remains an in-memory conformance double; no persistent B provider or independent witness exists.
- The A-side database uses a singleton floor and therefore must be scoped to exactly one immutable registry identity. It must not be shared across tenants. Future multi-identity storage must use the full identity tuple as part of the atomic key.
- No production root authority, witness ownership boundary, Ledger/OIDC binding, atomic one-time claim, merge, or deployment has been completed.

**Decision:** Shared A/B contract vectors are now consumed and exact-head CI-tested. Production anti-rollback remains **NOT ESTABLISHED**. Keep PR #17, PR #689, and documentation PR #29 Draft/Open/Unmerged pending independent witness design approval and remaining authority-chain evidence.
 

## 30. MBREG1 monotonic scope-binding follow-up (2026-12-14)

The v1 compare-and-advance semantics were previously tested, but the singleton A-side floor and injected B-side store did not enforce registry/trust-domain isolation. This was an explicit integration gap, not proof of cross-registry authorization bypass. A follow-up v2 scope-binding change is now proposed in two stacked Draft PRs:

| Side | PR / exact head | CI | Independent review |
|---|---|---|---|
| A — Security Engine | [PR #18](https://github.com/mohammadrezayaghoobi123-dev/master-brain-security-engine/pull/18), `8dfe26359c46e0f64ecbb2d57ae18746cea9dedf` | Run `49176863483`: PASS, unit tests on Python 3.11.18 and 3.13.17 | Gitar APPROVED, High risk, no open findings |
| B — Cloud Connector | [PR #690](https://github.com/mohammadrezayaghoobi123-dev/Chat-gpt/pull/690), `f24b46cbbb63646d0fc975146bed7d65189a71b3` | Run `49176794488`: PASS, tests, dependency audit, JS syntax, Wrangler config checks; staging smoke SKIPPED | Gitar APPROVED, High risk, 2 findings closed / 2 total; no open findings |

### v2 contract changes

- The trusted verifier configuration now supplies immutable `registryId/registry_id` and `trustDomain/trust_domain`; neither value may be read from snapshot/request content.
- A-side SQLite persists the scope tuple and refuses use of the same database under another pair within the transaction.
- A-side SQLite refuses to auto-bind a legacy database containing an existing unscoped floor. Such a database requires an explicit, independently verified migration; it must not be assigned to whichever registry opens it first.
- B-side verifier forwards the trusted pair to the store operation. The store contract requires atomic state keyed by the full pair; the current B implementation remains an in-memory conformance double, not a persistent provider.
- The shared v1 fixture remains the outcome-semantics fixture. It does not by itself prove v2 tenant isolation; separate cross-scope adversarial tests cover that property.

### Evidence limits and gates

- Both PRs remain Draft/Open/Unmerged and are stacked on canonical implementation PRs #17 and #689.
- B full-history secret scan run `49176794491`: PASS — 9,287 commits scanned, no leaks; merge-resolution 217/217 covered, 216 eligible, 0 unsupported, 0 unscanned. Synthetic HMAC allowlist pins and empty redacted baseline validated. Allowlist necessity remains UNKNOWN / NECESSITY_NOT_RUN because the independent full-coordinate oracle and reviewed 16-scan legacy allowlist matrix are not implemented.
- No persistent B store, independent witness, restore authority, Ledger/OIDC binding, one-time claim, merge, or deployment is introduced.
- The Master_Brain integration PR #29 still needs exact-head CI after its documentation update. Prior CI on an earlier docs SHA is not transferable.

**Integration decision:** scope binding is now implemented and tested in the local A adapter and represented in the B verifier/store contract, but production anti-rollback remains NOT ESTABLISHED. Do not connect this path to authoritative security verdicts or downstream authorization until a persistent B provider, independent witness, restore/failover controls, and end-to-end integration evidence exist.


## 31. MBREG1 independent-witness transaction state machine (2026-12-14)

A new provider-neutral design artifact is proposed in [MBREG1 Witness Transaction State Machine and Recovery Protocol](2026-12-14-mbreg1-witness-transaction-state-machine.md).

It defines:
- Primary-first then witness compare-and-advance; authorization only after both exact durable results match.
- No distributed-transaction or implicit atomicity claim.
- Explicit verifier states: UNSEEN, PRIMARY_COMMITTED_WITNESS_PENDING, BOTH_COMMITTED, REJECTED, UNKNOWN, and RECONCILIATION_REQUIRED.
- Exact idempotent retry after primary/witness commit ambiguity.
- Forward-only reconciliation after independent restore, with no reset, floor lowering, or automatic re-enrollment.
- Adversarial acceptance cases for partial commit, lost response, concurrency, divergent restores, cross-scope mismatch, and missing payload.
- Owner-controlled open decisions for witness administration, quorum, outage policy, emergency recovery, provider, and cost.
- Monotonic partition key fixed to `(protocol, registry_id, trust_domain)`; root-key rotation is signed checkpoint metadata and cannot reset the revision floor.
- A previously committed request that has been superseded by a later witness checkpoint returns `SUPERSEDED`, not an old idempotent authorization result.
- Concurrent requests with a stale predecessor may rebase only against a verified signed current head; unknown predecessor chains remain rejected.
- Root-key rotation is an append-only authority event preserving the current revision floor, with a future activation revision and no new storage partition.

The state machine is design-only and awaits protocol review and owner decisions. It does not create a witness implementation or production authority. No provider or paid resource is provisioned. Production anti-rollback remains NOT ESTABLISHED.


The witness transaction vector fixture `docs/architecture/mbreg1-witness-transaction-v1-conformance-vectors.json` is schema version 2 and contains twelve symbolic scenarios. JSON parsing, unique scenario IDs, per-store final-state oracles, and scope attributes were checked. It is not yet consumed by A or B, and no behavioral witness conformance is claimed.


## 32. Candidate provider research for independent witness

A limited provider assessment is recorded in `2026-12-14-mbreg1-production-monotonic-store-provider-qualification.md`:
- Cloudflare SQLite Durable Objects are available on Workers Free within finite quotas and are a candidate for the atomic CAS layer only; a distinct account/admin/restore boundary is mandatory.
- Sigstore Rekor public transparency log provides append-only Merkle evidence and inclusion/consistency proofs, but is not a per-registry atomic compare-and-advance API. It is a candidate external checkpoint archive/monitor, not a sole CAS witness.
- immudb provides client-verifiable append-only history but requires a separately administered host and recovery domain.

Recommended candidate for further qualification (not approved): Cloudflare SQLite DO in a separate account/admin boundary plus Rekor as independently operated checkpoint archive and monitor. Rekor identity-indexed lookup completeness, duplicate/equivocation detection, monitor latency, restore detection, and current usage/cost limits must be tested before selection. No resource was provisioned and no no-card guarantee is claimed.


## 33. Exact-head validation for witness protocol design PR #31

- Branch head before this evidence note: `dbd98ba6edb11c149dffd09d771b7399e514c495`.
- Master_Brain push CI run `49178538386`: **PASS** for Check Structure, Secrets Scan, Check Contracts, Check Capabilities, and CI Gate.
- Lint & Test detected no root Node.js project; dependency install, lint, and tests were therefore **SKIPPED**, not passed.
- Production Gate was **SKIPPED**.
- The earlier fixture validation found eleven scenarios; this historical count was superseded by schema version 2 with twelve scenarios. This is structural validation only; the symbolic vectors are not consumed by A or B.
- No independent Gitar review is present in the PR timeline.

This CI evidence applies only to the exact branch head above and does not establish runtime witness behavior, provider conformance, independent restore resistance, or production anti-rollback.


## 34. MBREG1 witness vector hardening and Rekor monitor qualification (2026-12-14)

Master_Brain PR #31 was extended after the initial protocol review.

- Latest documentation branch head before the monitor-plan commit: e07fc7996d5f4083c5d94dacb16d2d15f7055d42.
- The witness transaction fixture is now schema version 2 and contains 12 unique symbolic scenarios.
- Every scenario includes expectedPrimaryState and expectedWitnessState as separate final-state oracles.
- Every candidate-bearing operation binds rootKeyId and policyId; a new negative policy-mismatch scenario requires rejection before either store mutates.
- Structural validation found 12 unique IDs, all required expected-state fields, and 27 candidate-bearing operations with both scope attributes. This is fixture structure validation only; the symbolic vectors are not consumed by A or B and are not behavioral proof.
- Initial Gitar review on PR #31 identified exactly two documentation/fixture gaps: missing per-store final-state oracles and missing policy-mismatch coverage. Both were addressed in the latest fixture/state-machine commit; re-review is pending.
- A Rekor monitor qualification plan now defines API-generation pinning, signed proof-bundle custody, local inclusion/consistency verification, complete tile scanning instead of search-index completeness, per-scope monitor states, independent administration, and adversarial tests.
- Rekor operational qualification remains NOT QUALIFIED. The public endpoint's deployed API generation and end-to-end proof retrieval/monitor behavior have not been tested.
- Cloudflare SQLite DO remains a CAS candidate only; PITR/restore rollback requires independently retained Rekor evidence and a separately administered monitor. No resource was provisioned.
- Exact-head CI for the latest documentation commit has not yet been observed. Earlier CI on a prior SHA does not transfer.
- PR #31 remains Draft/Open/Unmerged. No runtime, secret, account, namespace, Worker, permission, production, or deployment changes occurred.

**Decision:** Continue provider qualification and adversarial protocol validation only. Production anti-rollback remains NOT ESTABLISHED.


## 35. Rekor v2 compatibility gate refinement (2026-12-14)

The monitor qualification plan and provider ADR now explicitly capture Rekor v2 client constraints:
- v2 TransparencyLogEntry responses must be retained in verification bundles.
- The documented v2 entry type is hashedrekord 0.0.2; legacy DSSE support is removed from that interface.
- v2 does not return the old Signed Entry Timestamp or meaningful integrated time; a trusted RFC 3161 timestamp is needed when time evidence is required.
- SigningConfig may advertise multiple active log URLs/API versions; endpoint and checkpoint-key selection must follow trusted configuration rather than a hard-coded legacy URL.
- Tile-backed monitors compute inclusion/consistency proofs locally; the old online proof/search APIs are not assumed.
- Rekor's own log checkpoint witnessing is distinct from the MBREG1 monotonic witness and must not be conflated.

These are specification-derived compatibility requirements, not proof that the current public endpoint has been tested. Rekor remains NOT QUALIFIED. No resources were provisioned.


## 36. Rekor split-view resistance gate (2026-12-14)

The Rekor v2 client migration material states that initial v2 checkpoints were not witnessed while the public witness network was pending. Therefore, Rekor-signed checkpoints cannot be treated as independently co-witnessed by default.

The qualification plan now requires either a verified trusted M-of-N Rekor checkpoint-witness policy or an owner-approved quorum of at least two independently operated monitors that compare signed tree roots and consistency proofs. A single monitor remains audit-only and is insufficient for split-view-resistant authorization gating.

Current status: no quorum, operator, witness policy, or monitor infrastructure is selected or tested. Rekor remains NOT QUALIFIED. Production anti-rollback remains NOT ESTABLISHED.

## 37. Exact A/B witness-interface gap (2026-12-14)

A source inspection of the current scope-binding heads confirms that neither implementation yet composes the primary store with an independent witness:

- Security Engine PR #18 (8dfe26359c46e0f64ecbb2d57ae18746cea9dedf): AuthenticatedRegistryAdapter accepts the primary revision store only. No witness interface, signed checkpoint verifier, transaction journal, or BOTH_COMMITTED gate exists.
- Cloud Connector PR #690 (f24b46cbbb63646d0fc975146bed7d65189a71b3): createAuthenticatedRegistryVerifier accepts the primary revision store only. No witness interface, signed checkpoint verifier, transaction journal, or BOTH_COMMITTED gate exists.
- The A/B test doubles and shared v1 store fixture validate primary monotonic CAS behavior only. They are not witness conformance tests.
- The separate witness transaction fixture is schema v2 with 12 symbolic scenarios and remains unconsumed by both implementations.

This is a material integration gap, not a documentation-only caveat. The next implementation work must define a canonical signed witness request/checkpoint schema, add the same injected witness orchestration boundary to A and B, persist/recover pending transaction state, and consume the same vectors against real production seams. Missing witness configuration must never be treated as a successful independent-witness authorization.

No provider resource or deployment is required for this code-level protocol work. Rekor remains NOT QUALIFIED, and no production anti-rollback claim is permitted.

## 38. Exact A/B witness-orchestration implementation update — 2026-12-14 (supersedes §37 source-presence claims)

Section 37 records a pre-orchestration audit and is historical. The exact current source heads now contain an A/B orchestration slice:

- **A / Security Engine PR #18:** `47e5923d7f79dbf3a1d800de0626e828fe4c4177`. Added `scripts/witness_transaction.py` and `scripts/witness_transaction_journal.py`. The authenticated adapter accepts injected primary, witness, checkpoint-verification, and journal dependencies; independent witness is required by default, and snapshot authorization is gated on journal-confirmed `BOTH_COMMITTED`. The local SQLite journal is local/dev only and is not an independent anti-rollback authority. Exact-head CI run `49183383986` passed Python 3.11.18 and 3.13.17 unit tests.
- **B / Cloud Connector PR #690:** `e15b0e0acf56ea6be77e66b01e43ef7fcc9ad5ee`. Added `security-gate-witness-transaction.js` and `security-gate-witness-transaction-journal.js`. The authenticated verifier requires injected witness configuration by default and gates snapshot return on exact `BOTH_COMMITTED` finalization. The Durable Object journal adapter supports a SQLite `transactionSync()` path and an asynchronous KV fallback; its tests use fake storage, not a live Cloudflare namespace. Exact-head CI run `49184197237` passed Node tests, npm audit, syntax, and Wrangler configuration checks; staging post-deploy smoke was skipped.
- **B secret scan:** run `49184197304` completed successfully. Gitleaks scanned 9,321 commits / approximately 27.68 MB with no leaks. Merge-resolution coverage: 217 covered, 216 eligible, 0 unsupported, 0 unscanned. Allowlist necessity remains `UNKNOWN / NECESSITY_NOT_RUN`; do not infer allowlist necessity proof from a clean baseline scan.
- **B static analysis:** SonarCloud Quality Gate passed with zero new/open issues. New-code coverage reporting is 0.0%; coverage ingestion is not integrated, although the exact-head CI tests passed. Gitar latest review had no open findings.

### What this does and does not establish

Established at code/test level: A/B primary-first witness orchestration boundaries, injected checkpoint-verification hooks, durable transaction journals appropriate to each current test adapter, exact retry/pending handling, fail-closed defaults, and a final `BOTH_COMMITTED` authorization gate.

Not established: shared twelve-vector fixture consumption by either implementation; actual provider-backed signed checkpoints or cryptographic trust-root verification against deployed keys; live Cloudflare Durable Object qualification; separate administrative ownership; independent key custody; M-of-N witness/monitor quorum; restore/PITR and correlated-restore resistance; full `UNKNOWN` / `RECONCILIATION_REQUIRED` recovery; downstream sequence fencing; or MBTG1-envelope / MBREG1-witness protocol compatibility.

The witness transaction fixture remains schema v2, 12 symbolic scenarios and 30 operations. Structural validation found 12 unique IDs, all expected per-store oracles, and explicit authorization booleans. It is still `PROPOSED_CONFORMANCE_VECTORS_NOT_YET_CONSUMED_BY_A_OR_B`; no behavioral conformance claim is allowed.

**Current classification:** experimental A/B orchestration slice implemented and exact-head CI-verified. Full protocol conformance and production anti-rollback remain **NOT ESTABLISHED**. PR #18, #690, and #31 remain open/draft/unmerged. No resource provisioning, spend, secret/account changes, deployment, merge, or Main/Production mutation occurred.


## 39. Shared MBREG1 v2 vectors — first executable A/B slice (2026-12-14)

The same byte-identical schema-v2 fixture has now been copied into both implementation test trees. GitHub reports the same fixture blob SHA in A and B: `c7c43b90528e1b7032bc6efe12d3733013b27763`.

### Exact implementation PRs and CI

- **A / Security Engine PR #19**, head `6611a71628fc3daf40f886efa9ef2501dca8cd5a`, stacked on PR #18. CI run `49187552294`: Python 3.11.18 and 3.13.17 jobs both passed. The Python 3.11 test log confirms `test_mbreg1_shared_vectors` ran; the full discovered suite reported 161 tests, OK.
- **B / Cloud Connector PR #691**, head `e9292c4ee43fa6f55442c27730dc1c52e54cf7ac`, stacked on PR #690. CI run `49187556254`: Node tests, npm audit, syntax and Wrangler checks passed. The test log confirms all six shared-vector orchestrator tests passed; the complete Node suite reported 312 tests, 312 pass, 0 fail. Staging post-deploy smoke was skipped.
- **B full-history secret scan** run `49187556246` was still in progress at the time of this record; no scan-pass claim is made for PR #691 until its final status is observed.

### What the six executable scenarios actually prove

Both language implementations execute the same six fixture IDs against their actual orchestration function, using stateful in-memory primary/witness/journal test doubles. The tests verify authorization outcome and the fixture's final primary/witness revision, payload digest, sequence, and checkpoint digest:

1. `first-advance`
2. `exact-idempotent-current-head`
3. `superseded-idempotency-replay-after-primary-restore`
4. `primary-commit-witness-unavailable-then-exact-retry`
5. `lower-revision-after-current-head`
6. `same-revision-different-digest`

For the outage/retry vector, both suites prove one primary acceptance and two witness attempts, with no second primary advancement. Superseded replay remains non-authorizing and leaves the transaction pending. Primary rollback/equivocation outcomes fail closed without authorizing.

The tests hash symbolic fixture labels into syntactically valid SHA-256 values for the current orchestrator boundary. They do **not** create real signed checkpoint material or verify a production trust root. The test doubles model store outcomes; they do not prove provider linearizability, persistence, independent failure domains, or operational restore resistance.

### Six vectors explicitly deferred

The test suites assert that these IDs remain outside the executable set; they are not silently counted as passes:

- `concurrent-advance-rebase-stale-predecessor`
- `root-key-rotation-preserves-floor`
- `primary-restored-below-witness`
- `witness-restored-below-primary`
- `both-stores-restored-below-independent-checkpoint`
- `policy-mismatch-rejected-before-store-mutation`

These require capabilities not yet represented by the current A/B orchestrator interfaces: concurrent predecessor rebase, append-only key-rotation events, restore detection and recovery lock, independently retained evidence, and trusted policy binding. They require a separate implementation slice and must not be simulated as successful production behavior.

**Current classification:** 6/12 shared vectors are now executed on both actual A/B orchestrator functions with test doubles; 6/12 remain explicitly deferred. This is partial orchestration conformance only, not full fixture conformance, provider qualification, or production anti-rollback.


## 40. Shared-vector red-team review corrections — 2026-12-14

Gitar review of the first executable test cut identified weak oracle checks and insufficiently stateful test doubles. These were treated as valid findings, not waived.

- Deferred vectors now each appear as an explicit skipped test in both language suites. A separate guard compares the fixture's exact 12 scenario IDs against the six executable and six deferred IDs; the skip state is visible in CI rather than inferred from a hard-coded count.
- Rejection tests now require the exact fixture store outcome in the exception path (`SUPERSEDED`, `ROLLBACK_REJECTED`, or `EQUIVOCATION_REJECTED`), and assert the fixture verifier state.
- Primary test doubles now derive ACCEPTED / IDEMPOTENT / ROLLBACK_REJECTED / EQUIVOCATION_REJECTED from their stored revision and payload digest; they no longer replay the fixture's expected primary result.
- Witness test doubles now derive ADVANCED / IDEMPOTENT / SUPERSEDED / PREDECESSOR_STALE from the candidate, current head, request ID, predecessor checkpoint digest, predecessor sequence, root key ID, and policy ID. The fixture result is asserted against the derived result; only the explicitly modeled outage event is injected.
- The exact-idempotent-current-head vector now records its original request ID and predecessor tuple. Every witness advance candidate now carries `predecessorWitnessSequence`.
- Checkpoint test digests are independently recomputed in both languages from the same fixed-order canonical tuple (protocol, registry scope, revision, payload digest, sequence, predecessor digest, root key ID, policy ID). The verifier test no longer compares a fixture-sourced checkpoint value with itself. Symbolic checkpoint labels remain labels, not cryptographic proof material.
- Canonical fixture status now states `PARTIALLY_CONSUMED_BY_A_AND_B_6_EXECUTABLE_6_DEFERRED`; A and B fixture blobs are byte-identical at `c7c43b90528e1b7032bc6efe12d3733013b27763`.

### Verification status after review corrections

- A / Security Engine PR #19 latest head: `92f8717c5441b94830d91506dd24c01865c29426`; CI run `49188947847` passed Python 3.11.18 and 3.13.17; 169 tests passed with six explicit deferred skips.
- B / Cloud Connector PR #691 latest head: `b0910f2d49aa0aefa32033718099a1c7aee236d0`; Connector CI run `49189074752` passed: 319 tests, 313 pass, six explicit skips, zero failures; npm audit, syntax and Wrangler checks passed. Staging smoke skipped.
- Master_Brain fixture metadata head `4eb9a08927e490d0fc75452fbc2a66a563893026`; CI run `49188441008` passed Structure, Contracts, Secrets Scan, Capabilities and CI Gate. Root Node lint/tests and Production Gate were skipped/not applicable.

The six-vector executable slice is still test-double orchestration conformance only. Provider CAS semantics, real checkpoint signatures, trust-root pinning, independent witness administration, live Cloudflare DO behavior, restore/PITR recovery, and the six deferred vectors remain unproven.


## 41. Current review disposition and exact shared-vector status — 2026-12-14

- A / PR #19 latest head `92f8717c5441b94830d91506dd24c01865c29426`: Python CI passed on 3.11.18 and 3.13.17; 169 tests, six explicitly skipped vectors.
- B / PR #691 latest head `b0910f2d49aa0aefa32033718099a1c7aee236d0`: connector CI passed; 319 tests, 313 pass, six skipped, zero failures. npm audit, syntax and Wrangler checks passed; staging smoke skipped.
- B's latest full-history scan `49189074840` was in progress at this point. Earlier scan pass on a prior PR head is not transferable to this head.
- Gitar findings about silent deferrals, generic rejection assertions, scripted store outcomes, checkpoint-verifier coupling, missing rejection matcher guards, and redundant incident-map checks were corrected or explicitly scoped. The currently visible B review threads for those issues were replied to and resolved. The A review threads are resolved. Review resolution does not replace CI or independent provider qualification.
- The witness test double now accepts the supplied request candidate rather than accidentally reusing a closure-captured initial candidate. A regression in this exact point was exposed by the isolated stale-sequence test and corrected before the latest B CI pass.
- A/B share the same fixture blob SHA `c7c43b90528e1b7032bc6efe12d3733013b27763`. Six full vectors execute on both orchestrators; six full vectors remain explicit skips. One additional focused test exercises the stale predecessor sequence dimension from the deferred concurrent-rebase scenario, but the full vector remains deferred.
- Current result remains partial test-double orchestration conformance only. No live witness provider, cryptographic trust-root, production DO namespace, M-of-N quorum, independent admin domain, restore/PITR recovery or production anti-rollback is established.


## 42. Concurrent stale-predecessor rebase vector now executable in A/B — 2026-12-14 (supersedes §39–§41 vector counts)

The prior six-vector reports in §§39–41 are historical snapshots. The full concurrent rebase scenario has now been added to the executable set in both languages.

### Canonical fixture
- Status: `PARTIALLY_CONSUMED_BY_A_AND_B_7_EXECUTABLE_5_DEFERRED`.
- Canonical fixture and A/B copies are byte-identical at blob SHA `cd511bc77ccf42f124b806e6245ee5ae468c6089`.
- Seven full scenario IDs execute in A and B; five remain explicit skipped tests.

### Exact-head evidence

- **A / Security Engine PR #19:** head `1c5b1e5311956c14b715c2250ada17d51da9f4de`; CI run `49189613184` passed Python 3.11.18 and 3.13.17. Full suite: 169 tests, five skipped, no failures.
- **B / Cloud Connector PR #691:** head `4d8641cbab3660fed9e8933ae89b9e433acfa219`; CI run `49189616869` passed npm audit, Node tests, syntax and Wrangler checks. Full suite: 319 tests, 314 pass, five skipped, zero failures. Staging smoke skipped.
- **B full-history scan** run `49189616864` was still running when this section was first recorded; scan status must be refreshed before a pass claim.

### Concurrent rebase behavior exercised

1. Request `req-J10` advances the primary and witness from revision 9 to 10 and reaches `BOTH_COMMITTED`.
2. Request `req-K11-old` advances the primary to revision 11, but carries the old witness predecessor digest and sequence 9. The witness is at sequence 10 and returns `PREDECESSOR_STALE`; the orchestrator leaves that transaction pending and does not authorize it.
3. Request `req-K11-rebased` carries the actual checkpoint digest from J10 and predecessor sequence 10. The primary recognizes the same revision/digest as `IDEMPOTENT`; the witness advances to revision 11 / sequence 11; the exact journal reaches `BOTH_COMMITTED`.
4. The test asserts the old request remains pending/non-authorizing, the rebased request finalizes, and the final primary/witness state matches the fixture's independent state oracles.

A separate focused test changes the stale candidate's predecessor digest to the actual current digest while retaining the fixture-declared predecessor sequence 9. It still receives `PREDECESSOR_STALE` against live sequence 10, isolating and proving that the sequence dimension is consumed rather than relying only on digest mismatch.

### Remaining five deferred full vectors

- `root-key-rotation-preserves-floor`
- `primary-restored-below-witness`
- `witness-restored-below-primary`
- `both-stores-restored-below-independent-checkpoint`
- `policy-mismatch-rejected-before-store-mutation`

These remain explicit skips, not passes. Current status is seven of twelve full vectors executed against the actual A/B orchestrator functions with stateful in-memory test doubles. This is still not provider conformance or production anti-rollback proof. Real signed checkpoints, deployed trust-root verification, independent provider administration, M-of-N quorum, live Durable Object qualification and restore/PITR recovery remain outstanding.


## 43. Final rebase-vector review correction and exact-head CI — 2026-12-14

- A / Security Engine PR #19 latest head `6bf3a6da51c7ef777fd16e83200fe81902aff06d`; CI run `49189884566` passed Python 3.11.18 and 3.13.17. Full suite: 169 tests, five skipped.
- B / Cloud Connector PR #691 latest head `e6672bee76b708ab2c1bd5373dbaa7d757af2215`; connector CI run `49189889073` passed npm audit, Node tests, syntax and Wrangler. Full suite: 319 tests, 314 pass, five skipped, zero failures. Staging smoke skipped.
- Red-team review identified that the K11-rebased test was resolving the predecessor from live state without using the fixture's declared `checkpoint-J10` label. Both A and B now populate a checkpoint-alias map only after J10's successful commit and resolve the candidate predecessor using the fixture label. An unknown label fails closed.
- The old K11 request assertion now inspects its actual journal record and verifies it never reaches `BOTH_COMMITTED`; it no longer compares a fixture boolean to a literal.
- These two latest findings were replied to and resolved. No unresolved Gitar review threads remain on PR #19 or PR #691.
- B full-history scan run `49189889065` was still running when recorded; no pass claim yet.
- Seven of twelve full vectors are executable on both A and B; five are explicit skips. This remains stateful test-double orchestration conformance, not live provider conformance or production anti-rollback.


## 44. Final exact-head rebase-alias correction — 2026-12-14

- A / Security Engine PR #19 latest head `4da4dfe2d2a8d670ff264a3a32e5d9115b7b6d75`; CI run `49190218274` passed Python 3.11.18 and 3.13.17. Full suite: 169 tests, five deferred skips.
- The J10 checkpoint alias now resolves from the finalized `req-J10` journal record, not from the live witness-state variable. The fixture's declared `checkpoint-J10` predecessor label drives K11-rebased candidate construction.
- The test asserts both the fixture's `oldRequestIdAuthorization=false` oracle and the actual journal state `PRIMARY_COMMITTED_WITNESS_PENDING` for K11-old, with no checkpoint.
- B / Cloud Connector PR #691 current head is `c955ef46b179a3fc93012e0949ff28cb882cb93e`; connector CI run `49190149697` passed (319 tests, 314 pass, five skipped, zero failures; npm audit, syntax and Wrangler passed; staging smoke skipped). Full-history scan `49190149714` passed: Gitleaks scanned 9,336 commits, no leaks; merge-resolution scan 217 covered, 216 eligible, 0 unsupported, 0 unscanned. Allowlist necessity remains `UNKNOWN / NECESSITY_NOT_RUN`. Prior B test CI on `e6672bee...` does not transfer to the new SHA.
- No unresolved Gitar review threads remain on the latest A/B PR reviews.
- Seven of twelve full vectors are executable; five remain explicit skips. No provider-backed signed checkpoint, independent live witness, deployed trust root, M-of-N quorum, independent administrative boundary, restore/PITR recovery or production anti-rollback is established.


## 45. Latest Master_Brain documentation-head validation — 2026-12-14

- PR #31 head `59d3d8f847ccd909422fd1f99bf91d1a597bb856`.
- CI run `49190422518`: Check Structure, Check Contracts, Secrets Scan, Check Capabilities, and CI Gate all passed.
- Root Node Lint/Test setup, install, lint and test steps were skipped because no root Node.js project was detected. User Guide, Branch Name, Production Checklist and Production Gate were also skipped. This is a documentation/contract CI pass, not an application test-suite pass.


## 46. Final PR #31 exact-head CI gate — 2026-12-14

- Documentation branch head `4aa2bf0e06d0261043164625af96686afec9b662`.
- CI run `49190514052`: Check Structure, Check Contracts, Secrets Scan, Check Capabilities, and CI Gate passed.
- Root Node Lint/Test setup, dependency install, lint and tests were skipped because the repository has no root Node.js project. User Guide, Branch Name, Production Checklist and Production Gate were also skipped.
- This is a documentation/contract CI pass only; it is not an application test-suite pass or production gate approval.


## 47. Authenticated-adapter policy mismatch mutation fence — 2026-12-14

- A / Security Engine PR #19 exact head: `ac7be2e8db034673abb6de2dba7eb3e957f1dc95`; CI run `49191384625` passed on Python 3.11.18 and 3.13.17. Each job ran 170 tests: 165 passed, five explicitly skipped, zero failures. The new `test_rejects_policy_mismatch_before_any_store_or_journal_mutation` was collected and passed on both interpreters.
- B / Cloud Connector PR #691 exact head: `07357cdd864a7202bb36ee7e949dc5cdeafd7419`; connector CI run `49191300626` passed. Node suite: 320 tests, 315 passed, five explicitly skipped, zero failures; npm audit reported zero vulnerabilities; JavaScript syntax and Wrangler dry-run checks passed. Staging post-deploy smoke was skipped because no deployment was performed.
- The A and B authenticated snapshot adapters now have explicit regression tests in their existing test suites. Each test supplies a candidate whose `policyId` differs from the verifier's pinned policy, expects rejection at candidate/configuration binding, and asserts zero calls to the primary revision store, witness, and journal. The A test is inside the unittest class and was confirmed collected by both CI interpreter logs. The B test was confirmed executed as Node subtest 86.
- B full-history secret scan run `49191300615` passed: 9,337 commits scanned, no leaks found; merge-resolution scan complete with 217 covered, 216 eligible, zero unsupported and zero unscanned. Allowlist necessity remains `UNKNOWN / NECESSITY_NOT_RUN`; no necessity proof is claimed.
- Gitar review threads: zero unresolved on A PR #19 and B PR #691 at the verification checkpoint.
- Scope limitation: this adds authenticated-adapter-level policy-mismatch coverage, but the shared full transaction vector `policy-mismatch-rejected-before-store-mutation` remains in the explicit deferred set for the A/B orchestrator-vector harness. Therefore the full shared-vector count remains seven executable and five deferred; the adapter test must not be used to relabel that full vector as executed.
- No production code change, provider provisioning, cloud spend, deployment, merge, or Main/Production mutation. The primary/witness/journal observations are test doubles and do not establish live provider atomicity or production anti-rollback.
