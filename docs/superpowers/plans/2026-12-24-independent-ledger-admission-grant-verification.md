# Independent Ledger Admission Grant Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make OrchestratorLedger independently verify the original TenantDirectory Ed25519 Admission Grant before accepting a tenant/project Task, while preserving atomic Task/receipt/audit/JTI semantics.

**Architecture:** Runtime continues its existing Grant verification and current TenantDirectory recheck, then forwards the original bounded Grant only as a transient private method argument. Ledger verifies that token using a Ledger-specific public-key configuration, cross-checks its claims and exact-byte digest against the signed Orchestrator v4 evidence and normalized Task, then uses the existing Schema v15 transaction for Task, receipt, audit and both JTI consumptions. Raw Grant bytes never enter persistence, logs, traces, metrics or error payloads.

**Tech Stack:** JavaScript ES modules, Cloudflare Workers/Durable Objects, Ed25519 WebCrypto, SQLite Durable Object transactions, Vitest/Cloudflare Vitest plugin, Wrangler.

**Spec:** `docs/architecture/ledger-independent-admission-grant-verification-design-v1.md`

## Global Constraints

- Work only on a new isolated feature branch based on Chat-gpt PR #782 exact head `58512fda17c91e0b8d9bd7cb6c1841d7fdacfa96`.
- Keep all changes in an OPEN/DRAFT/UNMERGED PR stacked on PR #782; do not merge, deploy, force-push or modify Main/Production.
- Do not provision, rotate, revoke or change any signing key, secret, Cloudflare variable value, binding, namespace, Durable Object, database or live resource.
- Ledger verification uses a separate non-secret configuration input named `ORCHESTRATOR_LEDGER_ADMISSION_VERIFY_PUBLIC_KEYS`; absence or invalidity fails closed. Do not populate this variable in Wrangler or any live environment in this plan.
- Runtime's existing `TASK_ADMISSION_PUBLIC_KEYS` remains distinct; do not fall back to it in Ledger.
- Reuse `verifyTaskAdmissionGrant`, `decodeTaskAdmissionGrantClaims`, `taskAdmissionGrantDigest`, and the existing canonical Task/idempotency digest helpers. Do not create a second token parser or cryptographic implementation.
- Keep Grant JTI and Orchestrator assertion JTI as separate replay domains.
- Preserve Schema v15, immutable receipt triggers, exact-retry behavior, legacy Task classification, tenant isolation and transaction rollback.
- Never put raw Grant bytes in a receipt, Task JSON, Audit details, outbox, logs, traces, metrics labels, exceptions or serialized diagnostics.
- Do not perform cryptography, RPC or other asynchronous work inside `transactionSync`.
- Do not broaden Task Admission policy to direct Scheduler-originated Task flows; that remains a separate unresolved policy decision.
- Missing evidence, skipped staging smoke and absent live deployment are UNKNOWN, never PASS.

## Review Focus

- **Missing/invalid Ledger public-key configuration:** reject without evidence-only fallback or any Task/receipt/audit writes.
- **Forged token with internally consistent Orchestrator evidence:** reject because the TenantDirectory signature is independently invalid.
- **Raw Grant leakage through diagnostics or persistence:** ensure only the digest and bounded claims survive.
- **Key-ID or token substitution:** reject a token whose key ID, exact-byte digest, JTI or claims differ from the signed evidence.
- **Concurrent replay and retry after lost response:** preserve exactly-one Task/receipt/audit semantics and separate JTI consumption.

---

### Task 1: Add a real signed-Grant adversarial Ledger regression test (RED)

**Files:**
- Modify: `cloud-engineering-connector/cloudflare-test/orchestrator-ledger-admission-receipt.test.js`
- Test helper changes limited to this test file until the RED is observed.

**Interfaces:**
- Use existing `createTaskAdmissionGrant(privateKeySet, activeKid, expected)` from `orchestrator-admission.js`.
- Use existing `createOrchestratorWorkerAssertion(...)` to sign a structurally valid v4 `admissionEvidence`.
- Test-only TenantDirectory key ring and a separate attacker key ring must be distinct from `TEST_ORCHESTRATOR_PRIVATE_KEYS`.

- [ ] **Step 1: Write a failing test** named `rejects an unsigned or attacker-signed Grant even when Orchestrator evidence is valid`. Build a valid Task, exact digests, and matching evidence; sign the evidence with the existing Orchestrator test key; pass a Grant signed by a different Ed25519 key as `admissionGrant`. Assert denial and zero Task, receipt, Audit and consumed-assertion rows.
- [ ] **Step 2: Run the focused test to verify RED.** Run from `cloud-engineering-connector`: `npx vitest run cloudflare-test/orchestrator-ledger-admission-receipt.test.js -t "attacker-signed Grant"`. Expected: FAIL because the current Ledger ignores the raw Grant and accepts the Orchestrator-signed evidence.
- [ ] **Step 3: Commit the test-only RED checkpoint.** Do not add product code in this task.

### Task 2: Independently verify the Grant in OrchestratorLedger (GREEN)

**Files:**
- Modify: `cloud-engineering-connector/orchestrator-ledger.js`
- Modify: `cloud-engineering-connector/cloudflare-test/orchestrator-ledger-admission-receipt.test.js`
- Modify: `cloud-engineering-connector/cloudflare-test/orchestrator-ledger-test-helpers.js`
- Modify: any existing Ledger test call sites that create Tasks through the shared helper.

**Interfaces:**
- Extend `OrchestratorLedger.createTask` input with required transient `admissionGrant: string`.
- Import and use `decodeTaskAdmissionGrantClaims`, `verifyTaskAdmissionGrant`, and `taskAdmissionGrantDigest` from `./orchestrator-admission.js`.
- Ledger public-key input: `this.env.ORCHESTRATOR_LEDGER_ADMISSION_VERIFY_PUBLIC_KEYS`; do not reuse `TASK_ADMISSION_PUBLIC_KEYS`.
- Derive expected claims from the already-verified `verifiedAssertion.admissionEvidence`, normalized Task, recomputed Task/idempotency digests and `inputHash`. Compare decoded `keyId` to evidence `keyId`, and recompute the exact token digest before proceeding.
- Preserve the existing `transactionSync` block and receipt/audit schema; no new SQL migration is expected.

- [ ] **Step 1: Run the RED test from Task 1 and retain its failure evidence.**
- [ ] **Step 2: Implement pre-transaction Grant verification.** Missing/invalid key set, missing token, invalid signature, unknown `kid`, token digest mismatch or any claim mismatch must return a bounded denial before transaction entry. Do not echo token bytes or cryptographic parser details.
- [ ] **Step 3: Update shared test fixtures to create real TenantDirectory-signed Grants.** Add a separate test-only Ed25519 TenantDirectory keypair/public key set; generate the Grant from exact fixture claims; derive `admissionEvidence` from those claims; pass both Grant and Orchestrator assertion to Ledger. Update every shared Task-creation helper/call site.
- [ ] **Step 4: Add fail-closed tests** for missing Ledger key set, malformed key set, unknown key ID, wrong signature, wrong audience/issuer, key-ID mismatch, exact token digest mismatch, and changed tenant/project/principal/Task/idempotency/input/policy claim.
- [ ] **Step 5: Run the focused suite.** Run: `npx vitest run cloudflare-test/orchestrator-ledger-admission-receipt.test.js`. Expected: all tests in that file pass, including the forged-token regression and the existing replay/rollback/immutability tests.
- [ ] **Step 6: Run all Durable Object tests.** Run: `npm run test:do`. Expected: zero failures; no unrelated Task-creation fixture remains on synthetic evidence.
- [ ] **Step 7: Commit the Ledger verification and fixture migration.**

### Task 3: Forward the original Grant transiently through the private Runtime boundary

**Files:**
- Modify: `cloud-engineering-connector/orchestrator-runtime/worker.js`
- Modify: `cloud-engineering-connector/cloudflare-test/orchestrator-runtime-worker.test.js`

**Interfaces:**
- `validateTaskAdmission(input, env, nowMs)` continues to verify the Grant and current TenantDirectory decision, and returns the original `admissionGrant` only for the internal `createTask` dispatch.
- `ledgerInputFor("createTask", ...)` must retain the transient Grant while excluding caller-supplied `principalId` and never changing other operation payloads.
- Ledger receives the Grant as a direct private Durable Object method argument; do not add a public route or a new binding.

- [ ] **Step 1: Add a failing Runtime test** that submits a valid Grant and confirms the Ledger stub receives the exact original token as `admissionGrant`, while the signed Orchestrator assertion contains only bounded evidence and no raw token.
- [ ] **Step 2: Run the focused Runtime test to verify RED.** Run: `npx vitest run cloudflare-test/orchestrator-runtime-worker.test.js -t "forwards the original Admission Grant"`. Expected: FAIL because current dispatch strips the Grant.
- [ ] **Step 3: Change the validated dispatch object and `ledgerInputFor` minimally** so only `createTask` carries the token transiently to Ledger; do not forward it for any other operation.
- [ ] **Step 4: Add negative tests** proving missing/oversized/malformed Grant is rejected, raw token is absent from the capability payload, and non-`createTask` operations do not receive an Admission token.
- [ ] **Step 5: Run the Runtime test file.** Run: `npx vitest run cloudflare-test/orchestrator-runtime-worker.test.js`. Expected: all Runtime tests pass.
- [ ] **Step 6: Commit the Runtime transport change.**

### Task 4: Harden end-to-end invariants, configuration documentation and full verification

**Files:**
- Modify: `cloud-engineering-connector/cloudflare-test/orchestrator-ledger-admission-receipt.test.js`
- Modify: `cloud-engineering-connector/cloudflare-test/orchestrator-runtime-worker.test.js`
- Modify: `cloud-engineering-connector/wrangler.toml` only for comments documenting the required public verification variable; do not add values or change bindings.
- Modify: `cloud-engineering-connector/README.md` or the existing architecture/security documentation that owns Runtime/Ledger configuration, if present; do not create a duplicate configuration guide.

**Interfaces:**
- The required Ledger public-key variable is `ORCHESTRATOR_LEDGER_ADMISSION_VERIFY_PUBLIC_KEYS`, a bounded JSON map of Ed25519 public JWKs keyed by `kid`; private `d` fields are rejected by the existing verifier.
- Configuration documentation must state that this is public verification material, separate from Runtime's `TASK_ADMISSION_PUBLIC_KEYS`, and that no live value is provisioned by this PR.
- Key rotation overlap must be documented as at least maximum Grant lifetime (300 seconds) plus the verifier's allowed clock skew and operational retry window; code must not invent automatic key retirement.

- [ ] **Step 1: Add adversarial assertions** for concurrent same-JTI requests, exact retry after lost response, token/evidence mismatch, unknown/retired key, and no token leakage into persisted receipt/Audit/Task/outbox or serialized error.
- [ ] **Step 2: Run those tests and verify RED** for each newly introduced behavior before changing code.
- [ ] **Step 3: Implement only missing minimal guards or documentation**; do not alter Schema v15 unless a test demonstrates a real schema defect.
- [ ] **Step 4: Run focused suites.** Run both test files named above. Expected: zero failures.
- [ ] **Step 5: Run the full connector test suite.** Run: `npm test`. Expected: node tests and all Durable Object tests pass.
- [ ] **Step 6: Run repository checks.** Run: `npm run check`. Expected: syntax checks and Wrangler dry-runs pass without deploying.
- [ ] **Step 7: Run `npm audit` and the existing full-history secret scan / allowlist integrity workflows.** Expected: no new vulnerabilities or unclassified secret findings; do not weaken allowlists or scan rules.
- [ ] **Step 8: Perform a hostile source review** of token lifetime, raw-token handling, key separation, downgrade paths, cross-tenant scope, replay, and transaction boundaries. Fix Critical/Important findings with a new RED→GREEN test and rerun the full suite.
- [ ] **Step 9: Commit the final hardening/documentation changes and open/update a Draft PR** stacked on PR #782. Record exact base/head SHAs and CI run IDs.

## Completion gates

- Every new regression test is observed failing before the corresponding implementation change and then passing.
- Full Node + Durable Object test suite, syntax checks, Wrangler dry-runs, dependency audit and security workflows are recorded against the exact final commit.
- PR remains OPEN/DRAFT/UNMERGED. No deployment, live authenticated request, key provisioning, secret/binding mutation, Main or Production change.
- Runtime enforcement, live key availability, public ingress and staging E2E remain UNKNOWN until separately authorized and proven.
- Update the Master_Brain integration registry with exact candidate SHA and CI evidence only after those checks complete.
