# MBREG1 Independent Witness — Checkpoint 26

Date: 2026-12-15

## Scope and safety boundary

This checkpoint records a shared, cross-language HTTP CAS status contract fixture and its execution in the Python and JavaScript clients.

All changes remain on isolated feature/design branches. No merge, deploy, Worker request-path wiring, live endpoint provisioning, credential provisioning, Main/Production mutation, or Root activation occurred.

## 1. Defect addressed

The Python and JavaScript HTTP CAS clients had separately authored status-classification tests. Although both suites covered the same broad cases, the expected behavior was duplicated in two places and could drift without a common machine-readable source of truth.

## 2. Shared fixture

Canonical fixture:
`mbreg1-http-cas-status-v1.json`

Identical copies:
- Python: `master-brain-security-engine/tests/fixtures/mbreg1-http-cas-status-v1.json`
- JavaScript: `Chat-gpt/cloud-engineering-connector/test-vectors/mbreg1-http-cas-status-v1.json`
- Parity branch: `master-brain-security-engine/tests/fixtures/mbreg1-http-cas-status-v1.json`

All three files have the same Git Blob SHA:
`7df2d69e8ff4cf6e44d655b25bcd630147f32388`.

The fixture contains 19 cases across GET and PUT operations:
- HTTP 300, 301, 302, 304, 399: redirect rejected;
- HTTP 400, 401, 403: invalid response;
- GET 404: missing state, without bootstrap;
- PUT 404: invalid CAS response;
- PUT 409/412: conflict result;
- PUT 428: precondition required;
- GET/PUT 429, 500, 503: service unavailable.

The Python and JavaScript unit suites now read this fixture directly; the previous duplicated hand-authored status table was replaced.

## 3. Failure-first and per-client CI evidence

### Python — Security Engine PR #29

- Exact candidate: `0615561188c255bf3cba65a00ceb049bf0c4b3c0`.
- Failure-first run `49638060902`: expected failure because the fixture file was not yet present.
- Green run `49638165542`: PASS on Python 3.11.18 and 3.13.17; 329 tests on each runtime.

### JavaScript — Chat-gpt PR #701

- Exact candidate: `5583d9313897cfd51e0795fa0230fd7d5d458cec`.
- Failure-first run `49638222838`: expected failure because the fixture file was not yet present.
- Green Connector CI run `49638370740`: PASS; 448 tests, 443 passed, 0 failed, 5 skipped; npm audit reported zero vulnerabilities; syntax and Wrangler checks passed.
- Full History Secret Scan run `49638370726`: **PASS** on the exact candidate SHA above. PR diff, merge-resolution coverage, reachable Git object database, every two-parent merge-resolution diff, and every fetched ref/reachable commit scans completed successfully.

## 4. Same-run cross-language execution

Parity branch head:
`b530cbcb5ae13ad412054b0a9aba54bddadee42b`.

Pinned candidates:
- Python: `0615561188c255bf3cba65a00ceb049bf0c4b3c0`.
- JavaScript: `5583d9313897cfd51e0795fa0230fd7d5d458cec`.

The parity workflow now:
1. Checks out both exact candidate commits independently.
2. Verifies that the Python and JavaScript fixture files are byte-identical.
3. Runs the existing Python and JavaScript Witness verifier/Merkle parity runners.
4. Runs the Python HTTP CAS client test suite against the shared fixture.
5. Runs the JavaScript HTTP CAS client test suite against the same fixture.
6. Compares the exact Witness verifier outputs.

Evidence:
- Push parity run `49638576245`: **PASS** on Python 3.11.18 and 3.13.17. Fixture comparison, Witness/Merkle parity, both HTTP CAS client suites, and output comparison all passed.
- Pull-request parity run `49638582338`: **PASS** on both Python versions with the same checks.

This establishes same-fixture, same-run test conformance for the client status contract. It does not establish a real remote Anchor service's atomicity, durability, or operational independence.

## 5. PR and review state

- Security Engine PR #29: Draft/Open/unmerged; head `0615561188c255bf3cba65a00ceb049bf0c4b3c0`.
- Chat-gpt PR #701: Draft/Open/unmerged; head `5583d9313897cfd51e0795fa0230fd7d5d458cec`.
- Security Engine parity PR #30: Draft/Open/unmerged; head `b530cbcb5ae13ad412054b0a9aba54bddadee42b`.
- Current inline review threads: PR #29 = 0 unresolved; PR #701 = 0 unresolved; PR #30 = 0 unresolved.

## 6. Remaining blockers

1. No separately administered independent Witness endpoint or external CAS service has been provisioned/evidenced.
2. Real remote CAS linearizability, durable commit semantics, restart continuity, and PITR recovery remain UNKNOWN.
3. Administrative, credential, account, and failure-domain independence remain unproven.
4. The HTTP CAS adapter remains a library contract and is not wired into the Worker request path.
5. Platform TLS CA-chain/hostname validation is used; SPKI pinning is not implemented.
6. The OpenAPI semantic validation gate proves specification integrity, not service implementation conformance.

R4 activation readiness remains UNKNOWN. No merge, deploy, Worker wiring, Main/Production mutation, or Root activation is authorized by this checkpoint.


## 7. Strong ETag response-schema hardening

A second contract gap was found during adversarial review: the successful response ETag headers were described as strong ETags, but the schema originally constrained only the value type to string. That did not reject weak ETag values at the contract level.

The validator now requires the exact strong-ETag pattern on:
- GET 200 response ETag;
- PUT 200 response ETag;
- PUT 204 response ETag;
- PUT If-Match request header.

The pattern is:
`^"[\x21\x23-\x7e\x80-\xff]+"$`

The regression suite now contains six tests, including negative cases for:
- weak GET 200 ETag;
- missing/weak PUT 200 and 204 ETag schema patterns;
- missing PUT If-Match precondition.

The OpenAPI file was restored as one canonical document with exactly one top-level `components` mapping and eight `pattern` constraints. Its current Git Blob SHA is `9f890ec627b38e934a4cedf768980ca787b38aef`.

The validator's strong ETag implementation is in `scripts/ci/mbreg1_openapi_validator.py`; it checks both header requiredness and exact schema pattern, not merely string type.

A full semantic OpenAPI 3.1 CI run `49639751779` completed with **SUCCESS** on exact commit `9d5d31041d2109fed41f205af0e5cd9d0cb0fa04`. All six regression tests passed, including weak/missing ETag rejection, and the CLI reported `MBREG1 OpenAPI validation PASS (OpenAPI 3.1.0)`. The preceding run `49639427405` also passed on predecessor candidate `7a898f5d9fda1ecbecbe125e5fb2c9b0148380da`.


## 8. Latest exact-head parity confirmation

The parity branch subsequently advanced to `58a035e9ba682ed1c5741cf6a851191ce3832cc8`. Its exact-head workflow run `49639878271` completed with **SUCCESS** on Python 3.11.18 and 3.13.17.

Both matrix legs:
- verified the shared CAS status fixture byte-for-byte across the pinned Python and JavaScript candidate repositories;
- ran the existing Witness verifier and Merkle vector parity checks;
- ran the Python HTTP CAS client suite and JavaScript HTTP CAS client suite against the shared 19-case fixture;
- compared exact canonical Witness verifier outputs.

Pinned client candidates remained:
- Python: `0615561188c255bf3cba65a00ceb049bf0c4b3c0`.
- JavaScript: `5583d9313897cfd51e0795fa0230fd7d5d458cec`.

This is stronger same-run client test conformance evidence, not proof of an independently operated live Anchor service.


## 9. Explicit redirect and missing-anchor response semantics

The OpenAPI contract now explicitly declares:
- GET `3XX`: redirect response; clients must reject redirects and must not follow Location.
- PUT `3XX`: redirect response; clients must reject redirects and must not follow Location.
- PUT `404`: Anchor does not exist for the scope; no write occurred and Genesis is not initialized.

Regression test `test_redirects_and_put_missing_anchor_are_explicit` locks these response definitions.

The latest exact-head MBREG1 OpenAPI gate run is `49640233167`, on commit `2dfcf688496ad5b6a9a5699e1b8f6cc18da6a8bc`: **SUCCESS**. All seven regression tests passed and full semantic OpenAPI 3.1 validation passed.
