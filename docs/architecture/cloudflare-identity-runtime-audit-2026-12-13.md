# Cloudflare Identity and OAuth Runtime Audit

**Audit date:** 2026-12-13  
**Evidence type:** Read-only Cloudflare API inspection plus repository source review  
**Scope:** Identity-provider discovery for the Master Brain cross-repository trust boundary  
**Mutation boundary:** No Worker, route, Access application, OAuth client, secret, setting, deployment, or production resource was changed.

## 1. Executive result

The connected Cloudflare account does **not** currently provide evidence of an enabled Cloudflare Access identity-provider path:

- The Cloudflare Access Identity Provider and Access Application list endpoints returned HTTP 403 with the explicit Cloudflare error `access.api.error.not_enabled`.
- Therefore Cloudflare Access is not enabled for this account at the time of this audit. No Access IdP or Access application could be inventoried.
- The Cloudflare OAuth Client list endpoint returned HTTP 403 because the connected authorization lacks the `OAuth Client Read` permission. This is an observability limitation, not evidence that no OAuth client exists.
- The Cloudflare API connection identifies an account operator/profile. That API connection identity is not evidence that the application authenticates its end users through an external IdP.

**Conclusion:** Cloudflare Access-backed human authentication is **NOT OBSERVED / NOT ENABLED** in this account. The existence of another external OIDC/SAML provider or a separately hosted OAuth authorization server remains **UNKNOWN**. Do not infer either presence or absence from the OAuth-related variable names previously seen in repository configuration.

## 2. Deployed Worker inventory

The account's read-only Workers script inventory returned:

| Worker | Observed deployment metadata | Identity significance |
|---|---|---|
| `chat-gpt111` | Worker script exists; deployment metadata reports a 100% deployed version; workers.dev enabled | This is the deployed Cloud Connector Worker candidate to inspect for actual runtime identity wiring. |
| `chat-gpt111-staging` | Separate staging script exists | Staging configuration must not be assumed equal to production. |
| `master-brain-cloud-agent` | Separate deployed Worker exists; AI and Durable Object bindings are present | Its existence does not establish that it is the human Identity Provider or the canonical TenantDirectory authority. |

Worker architecture diagrams were obtained for `chat-gpt111` and `master-brain-cloud-agent`. They are configuration evidence only; they do not prove observed request traffic or end-user authentication.

## 3. Secret-safe binding metadata inspection

Worker settings were queried using GET only. The inspection returned binding names and types; secret values were not requested, copied, logged, or disclosed.

For `chat-gpt111`, the observed bindings include secret-text bindings named `GITHUB_READONLY_TOKEN`, `GITHUB_TOKEN`, `MCP_ALLOWED_ORIGINS`, `MCP_AUTH_TOKEN`, `PUBLIC_READ_ONLY`, and `SERVICE_MODE`, plus `MCP_RATE_LIMITER`.

For `chat-gpt111-staging`, the same named secret-text bindings were observed; `PUBLIC_READ_ONLY` and `SERVICE_MODE` are represented as plain-text bindings, and a `WRITE_CONTROL` Durable Object namespace is present. This difference is a configuration-drift review item, not an instruction to modify either environment.

For `master-brain-cloud-agent`, the observed bindings include `AGENT_AUTH_TOKEN`, `AGENT_BUDGET`, `AGENT_SESSIONS`, `AGENT_RATE_LIMITER`, and `AI`.

The inspected Worker settings response did not expose a plain-text variable map for these scripts. This does not rule out code-embedded configuration, external identity services, or configuration held outside these Worker settings.

## 4. Cross-check against repository source

The previously reviewed Cloud Connector candidate at PR #682 HEAD `0a9a599d414e2fb1af32fc5cd76d18b043e4c3a9` uses `MCP_AUTH_TOKEN` for the MCP request path and maps that shared bearer credential to a fixed service principal. That is service authentication, not an authenticated human principal.

The same candidate contains an OIDC-shaped principal-resolution interface, but the reviewed Worker request path connects the shared MCP bearer authenticator rather than a verified OIDC claims adapter. The presence of OAuth-related configuration names alone is not proof of an Authorization Code flow, callback handler, token exchange, issuer/JWKS validation, or active external IdP integration.

The repository candidate is Draft/unmerged. The deployed Worker metadata and repository PR snapshot are separate evidence sources; this audit does not claim that PR #682 source is byte-for-byte identical to the currently deployed Worker bundle.

## 5. Engineering consequences

1. Keep Cloud Connector TenantDirectory as the **proposed canonical Membership/Policy authority**, subject to the existing owner decision and contract gates. Do not treat it as an end-user authenticator.
2. Do not create a parallel Identity Provider merely because Cloudflare Access is disabled.
3. Do not accept the existing shared MCP bearer as a human identity or as tenant authorization.
4. Do not reuse the `orchestrator-ledger` audience membership/worker assertion for Backend or Security Engine.
5. Keep Backend tenant identity and Security Engine B-side sender authentication **NOT ESTABLISHED** until a verifiable upstream principal and audience-specific service assertion contract are implemented and tested.
6. Do not read secret values to discover identity configuration. A future inspection should use explicit metadata, public issuer discovery documents, and a least-privilege OAuth-client metadata permission if the owner chooses to grant it.

## 6. Required evidence to close the remaining UNKNOWN

The remaining unknown can be resolved only by inspecting the actual authentication path, not by guessing from variable names:

- Identify whether an external IdP exists outside Cloudflare Access (for example, a separately hosted OIDC/SAML provider).
- Identify the actual authorization endpoint, callback route, token-exchange path, and server-side token-validation adapter.
- Verify issuer, audience, signature/JWKS, expiry, nonce/state, and subject mapping without exposing tokens or client secrets.
- Prove that the deployed Cloud Connector Worker routes authenticated human claims into the principal resolver, rather than only the shared MCP bearer.
- Confirm whether the OAuth Client inventory exists after obtaining the narrow `OAuth Client Read` permission, if that inventory is relevant to the selected architecture.

Until these checks are complete, human authentication remains **UNKNOWN / NOT PROVEN** across the Master Brain system. The safe current classification is: service authentication exists; Cloudflare Access is not enabled; external human IdP status is unknown.

## 7. Exact read-only observations

- Cloudflare account inventory: one accessible account; account ID is intentionally omitted from this document.
- Workers script inventory: three scripts listed above.
- Access identity-provider listing: HTTP 403, `access.api.error.not_enabled`.
- Access application listing: HTTP 403, `access.api.error.not_enabled`.
- OAuth client listing: HTTP 403, missing `OAuth Client Read` permission.
- Worker settings: GET only; secret values were not read or returned to the conversation.
- No resource mutation, secret read/write, Worker code update, deployment, route change, or Production operation was performed.
