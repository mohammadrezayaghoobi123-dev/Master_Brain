# MBREG1 Independent Witness — Implementation Checkpoint 23

Date: 2026-12-15

## Scope and safety

This checkpoint records the second CAS client hardening cycle. Changes remain on isolated feature branches. No merge, deploy, Worker request-path wiring, live endpoint provisioning, credentials, Main/Production mutation, or Root activation occurred.

## 1. HTTP status classification mismatch

### Defect

The Python HTTP CAS client classified every HTTP error other than 409/412, GET 404, and 428 as `ANCHOR_HTTP_UNAVAILABLE`. This disagreed with the JavaScript client and obscured the distinction between redirects, caller/service rejection, and transient service unavailability.

### Failure-first evidence

Security Engine CI run `49634953354` failed the new classification test on four cases:
- HTTP 304 was reported as `ANCHOR_HTTP_UNAVAILABLE`, expected `ANCHOR_REDIRECT_REJECTED`.
- HTTP 400, 401 and 403 were reported as `ANCHOR_HTTP_UNAVAILABLE`, expected `ANCHOR_HTTP_INVALID`.

### Correction and contract

Python now matches JavaScript:
- all 3xx responses: `ANCHOR_REDIRECT_REJECTED`;
- 409/412: CAS conflict result (`false`);
- GET 404: missing state (`null`/None), with no Genesis bootstrap;
- 428: `ANCHOR_PRECONDITION_REQUIRED`;
- 429 and 5xx: `ANCHOR_HTTP_UNAVAILABLE`;
- other non-success statuses: operation-level `ANCHOR_HTTP_INVALID`.

No automatic retry was added. Ambiguous writes still require a fresh GET and full-record reconciliation.

## 2. Current exact candidates and CI

### Python — Security Engine PR #29

- Candidate: `051612565d638f8743d565ffe05d8b09a1344777`.
- Green CI run `49635057307`: PASS on Python 3.11.18 and 3.13.17; 329 tests on each runtime.

### JavaScript — Chat-gpt PR #701

- Candidate: `0ce1b92a647940c7654a5a79a68038afb7f56475`.
- Added explicit regression coverage for HTTP 304, 400, 401, 403, 429, 500 and 503.
- Cloud Engineering Connector CI run `49635112916`: PASS; 448 tests, 443 passed, 0 failed, 5 skipped; npm audit reported zero vulnerabilities; syntax and Wrangler checks passed.
- Full History Secret Scan run `49635112958` was still running when this checkpoint was written. No PASS claim is made for this exact JavaScript candidate until the run completes.

## 3. Cross-language verifier parity

- Parity branch head: `437a4d660ebae9791d49bc57687d9996a1d349a4`.
- Python candidate in the parity merge: `051612565d638f8743d565ffe05d8b09a1344777`.
- JavaScript candidate pin: `0ce1b92a647940c7654a5a79a68038afb7f56475`.
- Cross-language parity run `49635159950`: PASS on Python 3.11.18 and 3.13.17. Both jobs verified fixture byte identity, ran both verifiers, checked all six Merkle vectors, and compared exact canonical outputs.
- Security Engine CI run `49635159154`: PASS on Python 3.11.18 and 3.13.17; 329 tests on each runtime.

This is verifier/vector parity only. HTTP CAS classification is separately tested by the client unit suites. Neither suite proves remote CAS linearizability or storage durability.

## 4. OpenAPI contract status

The corrected OpenAPI file remains at `docs/specs/mbreg1-http-cas-anchor-v1.openapi.yaml` on the design branch. Its exact Git blob SHA is `84bae8a1f75c822b8d1a75f644f76dcd22355639`. Duplicate-key-safe YAML structural validation passed; a full semantic OpenAPI 3.1 validator remains pending.

## 5. Remaining blockers

1. No separately administered independent Witness endpoint has been provisioned or evidenced.
2. No external CAS service is available for live conformance, linearizability, or durability testing.
3. Restart/PITR continuity and ambiguous-commit reconciliation against real durable storage remain UNKNOWN.
4. Administrative, credential, account, and failure-domain independence remain unproven.
5. The HTTP CAS adapter remains a library contract, not wired into the Worker request path.
6. Platform TLS CA-chain/hostname validation is used; SPKI pinning is not implemented.
7. Full semantic OpenAPI validation remains pending.

R4 activation readiness remains UNKNOWN. No production or root activation is authorized by this checkpoint.
