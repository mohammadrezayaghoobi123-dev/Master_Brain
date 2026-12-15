# MBREG1 Independent Witness — Implementation Checkpoint 33

Date: 2026-12-16
Scope: isolated documentation branch only; no merge, deploy, Worker wiring, Main/Production change, or Root activation.

## 1. Python CAS client hardening

On `security/mbreg1-independent-witness-protocol-20261215` in `master-brain-security-engine`:

- `scripts/mbreg1_http_cas_anchor.py` now validates outbound `AnchorRecord.issued_at` before any network request.
- Accepted form is RFC3339 UTC timestamp ending in `Z`, with calendar validity checked by `datetime.fromisoformat`.
- Invalid, non-UTC-offset, and impossible-calendar timestamps raise `ANCHOR_RECORD_INVALID`.
- Regression test added: `test_invalid_replacement_timestamp_is_rejected_before_network`; it checks all three invalid classes and verifies the opener was never called.
- The change preserves fail-closed behavior and prevents the local CAS adapter from sending a record that the remote conformance parser would reject.

Commits:
- Initial implementation: `aa5548509be4e7b0663e41b6a608782e0ad0ce1b`
- Regex correction: `d8459c7ba26901943a5ac8b84478364280a7a0b3`
- Regression test: `64fd318cb85cd0abf11341aeadd4aef171412707`

## 2. Remote CAS probe cleanup

- Removed an unused and incorrectly constructed `winners` intermediate from `scripts/mbreg1_remote_cas_conformance.py`.
- The authoritative winner assertion remains the explicit count requiring exactly one success and one conflict; read-after-write reconciliation still verifies the committed record and advanced ETag.

Commit: `5e895dcc45fa19ff57433208a903bb0c50790e24`.

## 3. Verification status

- GitHub file reads confirm the exact updated source and regression test are present on the intended isolated branch.
- No workflow run or combined status was returned for exact head `5e895dcc45fa19ff57433208a903bb0c50790e24` by the available GitHub Actions read tools at checkpoint time.
- Therefore the new code is **implemented but CI-unverified**. Do not claim test pass, Gitar pass, or merge readiness for this new head until CI is observed.
- Prior passing CI on earlier SHAs does not transfer to this changed head.

## 4. Independent provider feasibility

Read-only Supabase inventory:
- One accessible organization: `vspqlcdyzlfxzsyyloef`.
- One project: `cloud-engineering-auth`, status `INACTIVE`, region `eu-central-1`.
- No active Supabase project currently qualifies as an operational Witness/CAS service.

Preliminary external candidate, not provisioned:
- Neon managed Postgres publishes a Free plan with 100 projects, 1 GB per project, 100 CU-hours per project, and states no credit card is required.
- PostgreSQL conditional `UPDATE ... WHERE revision = expected_revision RETURNING ...` can implement an atomic row-level CAS, subject to a carefully designed transaction, uniqueness constraints, conflict semantics, and adversarial tests.
- This is only a candidate. It is not yet proven independent in the required administrative, credential, storage, backup, or failure domains; no Neon account, endpoint, credentials, or service has been configured.
- Turso was not selected as the first candidate because its current pricing page states that Turso is now part of Supabase, weakening provider-level separation from the only currently connected Supabase organization.

## 5. Next gates

1. Obtain exact-head CI evidence for `5e895dcc45fa19ff57433208a903bb0c50790e24`.
2. Continue adversarial review of CAS client/probe edge cases.
3. If the user independently provisions or authorizes a separate Neon account, inspect account ownership, project access controls, region, backup/PITR guarantees, and connection security before any service creation.
4. Implement a disposable-scope provider adapter and prove CAS race, stale-token rejection, ambiguous-commit reconciliation, restart continuity, and restore behavior.
5. Keep R4 operational activation blocked until independent Witness and durable CAS evidence exists.

## 6. Safety boundary

No resources were created or modified in Cloudflare or Supabase. No endpoint or secret was requested. No merge, deploy, production write, Worker request-path wiring, or Root activation was performed.
