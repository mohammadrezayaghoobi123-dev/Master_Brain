# MBREG1 Independent Witness — Implementation Checkpoint 22

Date: 2026-12-15

## Scope and safety boundary

This checkpoint records two atomic corrections discovered during strict review of the R4 Independent Witness implementation. All code and specification changes remain on isolated feature/design branches.

No merge, deploy, Worker request-path wiring, live endpoint provisioning, credential provisioning, Main/Production mutation, or Root activation occurred.

## 1. HTTP CAS credential preflight

### Defect

Both HTTP CAS clients invoked the secret-backed bearer-token provider before validating the request scope and, for conditional writes, before validating the expected strong ETag. Invalid local input therefore caused an unnecessary credential lookup.

### Failure-first evidence

The tests were committed before the implementation change.

- JavaScript Red: Cloud Engineering Connector CI run `49633314894`; exactly two new tests failed because the credential provider was called once instead of zero times.
- Python Red: Security Engine CI run `49633333159`; exactly two new tests failed for the same reason.

### Correction

Both clients now validate and encode the five-field scope and validate the strong `If-Match` ETag before invoking the credential provider. No request is sent and no secret is accessed for malformed local inputs.

### Green evidence

- JavaScript candidate: `906762ddf71c327ebfad9f237c502d9845c83476`.
  - Cloud Engineering Connector CI `49633518811`: PASS; 447 tests, 442 passed, 0 failed, 5 skipped; npm audit reported zero vulnerabilities; syntax and Wrangler configuration checks passed.
  - Repeat Cloud Engineering Connector CI `49633532584`: PASS; test, dependency-audit, syntax and Wrangler checks passed.
  - Full History Secret Scan `49633532371`: PASS on the exact candidate SHA; PR diff, merge-resolution coverage, reachable Git object database, every two-parent merge-resolution diff, and fetched-ref/reachable-commit scans completed.
- Python candidate: `f00fbf282e62dca725a6a536ca3bf44fd0ad0419`.
  - Security Engine CI `49633537705`: PASS on Python 3.11.18 and 3.13.17; 328 tests executed in each matrix job.

## 2. Cross-language verifier pin

The parity workflow's JavaScript checkout pin was advanced to the exact current JavaScript candidate `906762ddf71c327ebfad9f237c502d9845c83476`.

- Parity workflow branch head: `75ca3a4bdae80548cf1c01a4b7042373f0ec498a`.
- Cross-language parity run `49633696984`: PASS on Python 3.11.18 and 3.13.17. Both jobs verified byte-identical fixture files, ran Python and JavaScript verifiers, checked all six Merkle vectors, and compared exact canonical outputs.
- Security Engine CI run `49633696983`: PASS on Python 3.11.18 and 3.13.17.

This gate establishes verifier and test-vector parity only. It does not prove remote CAS semantics, storage durability, or operational Witness independence.

## 3. OpenAPI contract repair

### Defect

The prior `mbreg1-http-cas-anchor-v1.openapi.yaml` contained a duplicated top-level `components` mapping. It also had a duplicated `requestBody` and `responses` block incorrectly nested under `components.schemas.AnchorRecord`. The document was not a safe basis for code generation or service validation.

### Correction

The file was replaced with a single OpenAPI 3.1 document containing:

- one top-level `components` mapping;
- one `securitySchemes` mapping and one `schemas.AnchorRecord` schema;
- GET and PUT operations under `/v1/anchors/{scopeKey}`;
- the PUT request body and response map at the operation level;
- explicit strong ETag requirements on GET 200 and PUT 200/204;
- required conditional-write and ambiguous-commit behavior;
- bounded safe-integer fields and strict record properties.

Current file:
`docs/specs/mbreg1-http-cas-anchor-v1.openapi.yaml`

Exact Git blob SHA: `84bae8a1f75c822b8d1a75f644f76dcd22355639`.

### Validation performed

The exact file content was read back from GitHub and matched the recorded Git blob SHA. The same bytes were parsed using PyYAML with a custom duplicate-key-rejecting loader. Structural assertions passed for OpenAPI version, unique top-level mappings, GET/PUT operation placement, schema placement, and required ETag response headers.

A full semantic OpenAPI 3.1 validator/linter was not run. Therefore the document is structurally validated, not yet certified by a complete OpenAPI conformance tool.

## 4. Current PR state

- Security Engine PR #29: Draft/Open/unmerged; Python candidate `f00fbf282e62dca725a6a536ca3bf44fd0ad0419`.
- Chat-gpt PR #701: Draft/Open/unmerged; JavaScript candidate `906762ddf71c327ebfad9f237c502d9845c83476`.
- Security Engine PR #30: Draft/Open/unmerged; parity workflow candidate `75ca3a4bdae80548cf1c01a4b7042373f0ec498a`.

## 5. Remaining blockers

The following remain BLOCKED or UNKNOWN:

1. A separately administered, independently controlled Witness endpoint is not provisioned or evidenced.
2. An external CAS anchor service and its real atomic compare-and-swap behavior are not available for live conformance testing.
3. Durable storage, restart continuity, backup/PITR recovery, and ambiguous-commit reconciliation against real storage are not proven.
4. Administrative, credential, account, and failure-domain independence are not established.
5. The HTTP CAS adapter remains a library contract and is not wired into the Worker request path.
6. Platform TLS CA-chain/hostname validation is used; SPKI pinning is not implemented.
7. Full OpenAPI semantic validation remains pending.

Accordingly, R4 activation readiness remains UNKNOWN. No production or root activation is authorized by this checkpoint.
