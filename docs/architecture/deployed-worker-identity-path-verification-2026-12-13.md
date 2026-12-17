# Deployed Worker Identity Path — Runtime Source Verification

**Date:** 2026-12-13  
**Parent evidence:** `cloudflare-identity-runtime-audit-2026-12-13.md`  
**Method:** Cloudflare Workers Script Content API (GET only), source-text inspection of returned deployed bundles.  
**Safety:** No secret values were read. No Worker, binding, route, secret, deployment, or Production resource was modified.

## 1. Result

This inspection closes an important gap from the previous audit: it examines the **deployed Worker source bundle**, not just repository code or Worker settings metadata.

The deployed `chat-gpt111` bundle is version `0.1.0` and exposes the request paths visible in its source as:

- `GET /healthz`
- `POST /mcp`
- `OPTIONS /mcp`

Its request handler explicitly returns 404 for paths other than `/mcp` and `/healthz`. The deployed source does **not** contain the `/admin/tenant-directory` route, `getActiveMembership`, `issueMembershipAssertion`, `resolvePrincipal`, OIDC discovery/JWKS validation, or an OAuth callback/token-exchange handler.

This is a concrete runtime gap: the TenantDirectory candidate described in Cloud Connector PR #682 is **not present in the deployed `chat-gpt111` bundle inspected here**. PR #682 remains Draft/unmerged, and its source must not be represented as deployed functionality.

## 2. Deployed Cloud Connector authentication behavior

The deployed `chat-gpt111` request handler computes authentication as an exact comparison:

```js
const authenticated =
  Boolean(env.MCP_AUTH_TOKEN) &&
  request.headers.get("authorization") === "Bearer " + env.MCP_AUTH_TOKEN;
```

Observed behavior:

- If `MCP_AUTH_TOKEN` is configured and the request does not match exactly, the Worker returns HTTP 401 after applying its authentication-failure rate limit.
- If `MCP_AUTH_TOKEN` is absent and `PUBLIC_READ_ONLY` is not explicitly `true`, the Worker returns HTTP 503.
- If public read-only mode is enabled and the request is unauthenticated, a separate rate-limit path applies.
- The handler does not derive an authenticated human subject, issuer, tenant membership, role, or authorization epoch from this bearer token.
- No TenantDirectory lookup or membership assertion is performed in this deployed request path.

**Classification:** the deployed MCP bearer is a shared service credential. It is not human authentication and does not establish tenant authorization.

## 3. Staging parity observation

The separately deployed `chat-gpt111-staging` script bundle was also inspected. It likewise contains the `/mcp` and `/healthz` route markers, but does not contain the inspected TenantDirectory or OIDC integration markers.

This source-text comparison does not prove complete byte-for-byte equivalence between production and staging. It establishes only that the searched identity integration components were not found in either returned bundle.

## 4. Separate Master Brain Cloud Agent

The deployed `master-brain-cloud-agent` bundle contains a different local principal mechanism:

- It validates an `AGENT_USER_KEYS` registry containing principal identifiers and SHA-256 token hashes.
- It accepts the configured `AGENT_AUTH_TOKEN` as the `owner` principal.
- It can resolve a principal ID by hashing a presented bearer token and comparing the hash against that registry.

This is an application-specific bearer-capability registry. The inspected source does not establish OIDC/SAML login, issuer/JWKS validation, an external human IdP, or a shared principal authority with Cloud Connector, Backend, or Security Engine.

Do not treat the Master Brain Cloud Agent's local principal registry as the canonical identity provider for the wider system without a separately reviewed trust and lifecycle contract.

## 5. Corrected system-wide state

| Capability | Current evidence state |
|---|---|
| Cloud Connector deployed service authentication | **OBSERVED** — shared `MCP_AUTH_TOKEN` bearer comparison |
| Cloud Connector deployed human authentication | **NOT OBSERVED** |
| Cloud Connector deployed TenantDirectory route/integration | **NOT PRESENT IN INSPECTED BUNDLE** |
| Cloud Connector PR #682 TenantDirectory implementation | **CANDIDATE ONLY** — Draft/unmerged; not deployed |
| Cloudflare Access IdP | **NOT ENABLED** in the inspected account |
| Cloudflare OAuth Client inventory | **UNKNOWN** — blocked by missing `OAuth Client Read` permission |
| External IdP hosted outside Cloudflare | **UNKNOWN** |
| Master Brain Cloud Agent local bearer principal registry | **OBSERVED**, but separate and not proven as system-wide identity |
| Backend end-user/tenant principal validation | **NOT ESTABLISHED** |
| Security Engine B-side authenticated sender | **NOT ESTABLISHED** |

## 6. Required atomic remediation sequence

Do not solve this by adding an unreviewed OAuth endpoint or by deploying PR #682 immediately. The safe sequence is:

### Gate A — Identity provider decision
Obtain owner confirmation of the actual human IdP, if one exists, and verify its issuer, discovery document, JWKS, supported flow, client ownership, redirect URI, logout/revocation semantics, and account lifecycle. Do not expose client secrets or bearer tokens.

### Gate B — Cloud Connector deployment parity
Review PR #682 against the deployed Worker source and settings. Produce an explicit, reviewed release candidate and a rollback reference. The candidate must not be promoted until all gates pass. Production deployment remains separately authorized.

### Gate C — TenantDirectory trust contract
Define and test:
- authenticated human subject source (issuer + subject, not caller-supplied body fields);
- TenantDirectory membership lookup and authorization decision;
- service-specific assertion audiences for Backend and Security Engine;
- signer/key registry, key rotation, revocation, expiry and authorization-epoch semantics;
- fail-closed behavior for unknown, stale, revoked, or mismatched membership.

The existing `orchestrator-ledger` audience must not be reused for Backend or Security Engine.

### Gate D — Backend and Security Engine verification
Backend must validate the intended assertion and derive tenant/principal scope only from verified claims. Security Engine must independently authenticate the sender, validate the evidence envelope, enforce replay protection, and bind its attestation to the verified tenant/principal context. Neither service may trust a caller-provided tenant ID or the shared MCP bearer as proof of a human identity.

### Gate E — Hub projection and end-to-end proof
Only after A–D pass, add a read-only Hub projection and cross-repository tests for valid, expired, revoked, wrong-audience, cross-tenant, replayed, and missing-identity cases. Keep all outcomes fail-closed and preserve `UNKNOWN` when evidence is absent.

## 7. Explicit non-actions

- No OIDC provider or OAuth client was created.
- No Cloudflare Access application or identity provider was enabled.
- No secrets were read, printed, rotated, or changed.
- No Worker source or binding was modified.
- No deployment or route change was performed.
- No Backend, Hub, or Security Engine runtime contract was changed.
- No PR was merged.

**Final assessment:** the live Cloud Connector currently exposes shared-bearer service authentication, not the proposed TenantDirectory-backed identity path. The architecture is not ready for identity integration rollout. The next implementation must begin with an explicit IdP decision and a reviewed deployment-parity plan, not a production hotfix.
