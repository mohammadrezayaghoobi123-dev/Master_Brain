# MBREG1 Independent Witness — Checkpoint 25

Date: 2026-12-15

## Scope

This checkpoint records the introduction of a dedicated semantic OpenAPI 3.1 validation gate for the HTTP CAS Anchor contract. It is isolated to the MBREG1 design branch and does not alter runtime or deployment behavior.

No merge, deploy, Worker request-path wiring, live endpoint provisioning, credential provisioning, Main/Production mutation, or Root activation occurred.

## 1. Defect addressed

The Anchor OpenAPI file had previously been repaired structurally, but the repository had no dedicated CI gate to prevent future regressions involving:

- duplicate YAML mapping keys;
- invalid OpenAPI 3.1 structure or schema references;
- removal or weakening of the mandatory conditional-write precondition;
- omission of ETag response requirements;
- accidental widening of the AnchorRecord schema or loss of safe-integer/hash constraints.

A YAML parse alone is insufficient because ordinary YAML loaders can silently overwrite duplicate keys, and syntactic validity does not establish OpenAPI semantic validity.

## 2. Implemented validation boundary

New validator:
`scripts/ci/mbreg1_openapi_validator.py`

New regression suite:
`tests/ci/test_mbreg1_openapi_contract.py`

Pinned validation dependencies:
`requirements-mbreg1-openapi.txt`

Dedicated workflow:
`.github/workflows/mbreg1-openapi-contract.yml`

The validator:
1. Uses PyYAML SafeLoader with duplicate-key rejection at every mapping depth.
2. Runs the official `openapi-spec-validator` semantic validator against the parsed document.
3. Enforces MBREG1-specific invariants that generic OpenAPI validation cannot express:
   - OpenAPI version exactly 3.1.0;
   - global HTTP bearer authentication;
   - required `scopeKey` path parameter;
   - mandatory GET ETag;
   - mandatory PUT `If-Match` strong-ETag pattern;
   - required PUT request body;
   - mandatory new ETag on successful PUT 200/204;
   - closed AnchorRecord schema;
   - mandatory protocol/scope/checkpoint fields;
   - non-negative JavaScript-safe integers;
   - lowercase 64-character SHA-256 digests.

The workflow is read-only, scoped to the MBREG1 contract, validator, tests, pinned dependency file, and this evidence checkpoint. It does not access secrets or deploy anything.

## 3. Failure-first and green evidence

### Red

- Initial gate run `49636604368`: failed because the validator module did not yet exist. The test import failure confirmed the new gate was active and did not silently skip missing validation code.

### Intermediate corrections

- The first implementation exposed a malformed source literal during CI parsing; it was superseded rather than retained.
- The replacement module initially exposed a test expectation/message mismatch. The implementation correctly rejected removal of `If-Match`; the assertion was corrected to match the stable invariant message.
- The abandoned validator draft `scripts/ci/validate_mbreg1_openapi.py` was deleted. Only the replacement module is referenced by the workflow and tests.

### Green

Exact tested candidate before removal of the unused draft and evidence-path update:
`0f8cf60f383171758e3d7b4a6e4fac59fc0433ad`

Workflow run:
`49637501290`

Conclusion: **SUCCESS**

- 4/4 regression tests passed:
  - current Anchor contract passes full validation;
  - duplicate YAML mapping key is rejected;
  - missing conditional-write precondition is rejected;
  - semantically incomplete OpenAPI document is rejected.
- Full semantic OpenAPI 3.1 validation passed.
- CLI reported: `MBREG1 OpenAPI validation PASS (OpenAPI 3.1.0)`.
- Validator dependencies installed successfully from the pinned requirements file.

The final branch head after removal of the unused draft validator and inclusion of this checkpoint is `ee2e70e2c08e49ca3913251f031acd9862c24471`. Workflow run `49637661058` completed with **SUCCESS** on this exact SHA. It ran all four regression tests successfully and the CLI reported `MBREG1 OpenAPI validation PASS (OpenAPI 3.1.0)`.

## 4. Dependency provenance

The workflow pins:
- `openapi-spec-validator==0.9.0`
- `PyYAML==6.0.2`

The validator release supports OpenAPI 3.1 and was selected from the current published package release information. Direct dependencies are pinned; transitive dependencies are resolved by pip and are not yet hash-locked.

## 5. Remaining limitations

This gate validates the OpenAPI contract and MBREG1-specific schema invariants. It does not prove:

1. A real Anchor service implements the contract correctly.
2. The remote store provides linearizable compare-and-swap.
3. Persisted state survives restart, backup restore, or PITR.
4. The Witness and Anchor have independent administration, credentials, accounts, and failure domains.
5. The adapter is wired into the Worker request path.
6. SPKI pinning is implemented.

The CI gate is a specification-integrity control, not operational Witness evidence. R4 activation readiness remains UNKNOWN.


## 6. Atomic strong-ETag response hardening — exact-head update

A second failure-first pass extended the contract beyond requiring the presence of response ETags: GET 200 and PUT 200/204 now require the exact strong-ETag schema pattern, preventing weak ETags or unvalidated response tokens from being described as valid CAS validators.

The OpenAPI document was reconstructed as one canonical document after an intermediate edit introduced invalid YAML. Final structural readback confirmed exactly one `paths` root and one `components` root, and four strong-ETag pattern declarations (GET response, PUT If-Match, PUT 200 response, PUT 204 response).

Additional regression coverage:
- Weak GET 200 ETag schema is rejected.
- Missing strong ETag schema on PUT 200 is rejected.
- Missing strong ETag schema on PUT 204 is rejected.

Exact final verified candidate:
- SHA: `7a898f5d9fda1ecbecbe125e5fb2c9b0148380da`.
- Workflow run: `49639427405`.
- Job: `152881969678`.
- Conclusion: **SUCCESS**.
- Six regression tests passed, zero failed.
- Full semantic OpenAPI 3.1 validation passed.
- CLI: `MBREG1 OpenAPI validation PASS (OpenAPI 3.1.0)`.

The earlier failed runs in this hardening cycle were not suppressed: they exposed malformed YAML, missing strong-ETag response constraints, and test-fixture assumptions. Those defects were corrected before the exact-head green run above.
