# MBREG1 Independent Witness — Checkpoint 27

Date: 2026-12-15

## Scope and safety boundary

This checkpoint records the opt-in remote HTTP CAS conformance probe and the
cross-repository parity update that pins the Python candidate containing it.

All work remains on isolated branches. No merge, deploy, Worker request-path
wiring, live endpoint provisioning, credential provisioning, Main/Production
mutation, or Root activation occurred.

## 1. Remote CAS conformance probe

Python implementation:
- Repository: `master-brain-security-engine`
- PR: #29
- Branch: `security/mbreg1-independent-witness-protocol-20261215`
- Exact candidate: `56cf081afd2cec0d174c0807e80f00c162978285`
- Script: `scripts/mbreg1_remote_cas_conformance.py`
- Safety tests: `tests/test_mbreg1_remote_cas_conformance.py`
- Operator guide: `docs/MBREG1-REMOTE-CAS-CONFORMANCE.md`

The probe is not part of normal CI and refuses to run without an exact opt-in,
HTTPS endpoint, bearer secret, five-part scope, `test-` registry/trust-domain,
and exact scope confirmation. It requires an already provisioned anchor;
missing state is read-only and never bootstrapped. The unique missing-scope
probe never issues a PUT.

For the explicitly disposable test scope, the probe checks:
- canonical closed JSON, exact scope, bounded response size, safe integer and
  SHA-256 formats, strong ETag, and `Cache-Control: no-store`;
- missing-anchor GET semantics without Genesis;
- two concurrent writers using independent HTTP client instances and the same
  initial ETag, requiring exactly one successful CAS and one conflict;
- read-after-write reconciliation and stale-ETag replay rejection.

The probe intentionally leaves the winning test record in the disposable
anchor and prints this warning before mutation. It does not restore prior state.
It does not attempt to induce a post-commit network failure, restart a provider,
or run PITR.

## 2. Failure-first safety coverage and CI

The new safety tests cover:
- disabled-by-default behavior without explicit opt-in;
- valid exact test-scope acceptance;
- rejection of production-like registry scope;
- exact scope confirmation;
- HTTPS-only endpoint requirement;
- monotonic candidate generation and rejection of safe-integer overflow;
- failure-handler stderr availability and bounded writer-timeout classification;
- the full strong-ETag octet range, including valid obs-text and rejection of weak tags.

Exact Python candidate `56cf081afd2cec0d174c0807e80f00c162978285`:
- Security Engine CI run `49642906368`: **PASS** on Python 3.11.18 and
  Python 3.13.17.
- Gitar check `152894329837`: **PASS**.

These CI results validate code, tests, and safety preconditions. They do not
prove that any live remote service has been tested.

## 3. Cross-language parity updated to the latest Python candidate

Security Engine parity PR #30:
- Branch: `test/mbreg1-cross-language-parity-20261215`
- Exact head: `43a5383aa9cba6037cf76e5522ca24a97feb6201`
- Workflow now pins Python candidate
  `56cf081afd2cec0d174c0807e80f00c162978285`.
- The Python parity leg now runs both the shared HTTP CAS status suite and the
  remote-probe safety suite.
- JavaScript candidate remains Chat-gpt PR #701 head
  `5583d9313897cfd51e0795fa0230fd7d5d458cec`.

Exact-head parity run `49642954232`: **PASS** on Python 3.11.18 and 3.13.17.
Both matrix legs passed shared fixture byte comparison, Python and JavaScript
Witness/Merkle parity, Python HTTP CAS status and remote-probe safety tests,
JavaScript HTTP CAS status tests, and exact canonical verifier output
comparison.

Security Engine CI run `49642954229` on the parity candidate: **PASS** on
Python 3.11.18 and 3.13.17.

## 4. PR state

- Security Engine PR #29: Draft/Open/unmerged; head
  `56cf081afd2cec0d174c0807e80f00c162978285`.
- Security Engine PR #30: Draft/Open/unmerged; head
  `43a5383aa9cba6037cf76e5522ca24a97feb6201`.
- Chat-gpt PR #701: Draft/Open/unmerged; head
  `5583d9313897cfd51e0795fa0230fd7d5d458cec`.
- Master_Brain design branch before this checkpoint:
  `ea7e9b73170b2a40d557cd7253d673f38a576316`.

## 5. Remaining blockers and classification

- Python HTTP CAS client contract tests: **PASS**.
- Remote-probe opt-in/scope safety tests: **PASS**.
- Cross-language parity against the latest Python and current JavaScript
  candidates: **PASS**.
- Actual independent Witness endpoint and external CAS anchor: **BLOCKED / UNKNOWN**.
- Remote linearizability and durable commit semantics: **UNKNOWN until the
  probe is run against a provisioned disposable service**.
- Restart/PITR continuity and backup restore: **UNKNOWN; operator evidence required**.
- Separate account ownership, administrative control, credentials, and
  failure domain: **UNKNOWN; must be independently evidenced**.
- Forced network-loss-after-commit reconciliation: **NOT TESTED against a
  remote service**; existing in-process tests remain simulations.
- Worker request-path wiring and SPKI pinning: **NOT IMPLEMENTED**.

R4 activation readiness remains **UNKNOWN**. No merge, deploy, Worker wiring,
Main/Production mutation, or Root activation is authorized by this checkpoint.
