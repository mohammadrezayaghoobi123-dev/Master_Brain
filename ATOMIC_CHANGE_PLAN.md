# Phase 01 — Atomic Change Plan

## Completed candidate-level correction

### A. Conformance checkout/manifest consistency

- Repository: `Master_Brain`
- Branch: `feat/cross-repository-conformance-gate-20261215-main`
- Original base: `489d086d38f46165084c7c6b5bf918be83f9fa0a`
- Final candidate SHA: `d8a823a852fd66ba23a1e9203ec1256aab55b44e`
- Changed files:
  - `tests/ci/test_cross_repository_conformance.py`
  - `.github/workflows/cross-repository-conformance.yml`
- Invariant: workflow checkouts exactly equal the manifest's repository/commit/directory source set.
- Regression: added a test that parses pinned checkout steps and compares the complete set with the manifest.
- RED evidence: exact-head run `49772959840` failed the new unit test against the original drifted workflow.
- GREEN evidence: exact-head run `49773842736`, unit job passed 23 tests; conformance job was blocked at private read-access preflight.
- Other exact-head checks: Runtime Build and Contract CI `49773842785` PASS; Quality Gate `49773842693` PASS; PR Quality Checks `49773842959` PASS; org-policy-enforce `49773842862` PASS.
- Not merged. No runtime source, schema, migration, Main, Production or secret was changed.

### Rollback

Do not rewrite the branch. If the candidate is rejected, use a normal revert commit on this isolated branch or close the Draft PR. Do not merge the revert to Main without separate authorization.

## Required owner action

Configure `CROSS_REPO_READ_TOKEN` as a fine-grained, read-only GitHub Actions secret with access to the private Security Engine repository and Contents: Read. Do not provide the token value in chat, logs, or commits. Then rerun the conformance workflow against the exact final candidate SHA. Do not bypass the preflight.

## Critical runtime work — not yet safe to implement

### Registry terminalization sequence

1. Freeze exact parent and candidate SHAs for PR #683, #693, #706.
2. Define immutable Ledger Terminal Receipt identity, canonical payload/digest, issuer, key version, signature, tenant/project/task/admission/claim/reservation/lease generations and terminal outcome.
3. Define independent Terminal Attestation source policy, provenance, freshness, trust-domain quorum, contradiction behavior and typed UNKNOWN/DISPUTED outcomes.
4. Persist the Ledger Terminal Receipt and event append-only in the Ledger transaction; bind Registry outbox delivery.
5. Add Directory terminal inbox and immutable ACK receipt/event binding the exact Ledger receipt digest and all operation scope fields.
6. Wire TenantRegistry to consume the terminal ACK and validate it before inserting the Resolution Event/Receipt and deleting only the exact active Scope Lock row in the existing local transaction.
7. Add RED-first tests for ACK loss/retry, duplicate delivery, replay, claim reclaim/expiry, cross-tenant/project/task substitution, stale generations, conflicting attestations, invalid signatures, missing evidence and transaction rollback.
8. Keep all PRs Draft and do not release Scope Lock until end-to-end tests pass.

### Artifact verification sequence

1. Identify artifact storage authority and immutable object identity.
2. Define signed verifier receipt binding Task, tenant, project, artifact reference, content digest, storage identity, verifier identity/key version and result.
3. Persist verifier receipt append-only and bind it to Ledger transitions.
4. Add negative tests for missing, foreign-tenant, replaced, corrupted and wrong-task artifacts and unavailable verifier.
5. Keep `ARTIFACT_VERIFICATION_UNAVAILABLE` fail-closed until exact-head evidence passes.

### MBREG1 current-candidate parity

1. Resolve PR #701 npm audit failure.
2. Reconcile the Gitleaks generic-api-key allowlist fingerprint with the exact pinned rule source; do not broaden or disable the rule.
3. Triage six full-history baseline findings without printing their values.
4. Rerun PR #701 secret scans and CI at its new exact SHA.
5. Update Security Engine parity pin only after the selected Chat-gpt candidate is clean; rerun both Python matrix jobs.

## Explicit non-actions

No merge, deploy, publish, migration, force-push, history rewrite, secret mutation, production database action, or Main modification is authorized by this plan.
