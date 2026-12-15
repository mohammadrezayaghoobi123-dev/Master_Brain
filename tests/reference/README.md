# MBREG1 TBFW Reference Oracle

This directory contains a test-only, provider-neutral reference semantics for the TBFW conformance vectors.

## Isolation contract

- The oracle accepts exactly two arguments: protocol request input and explicit test-harness stimulus.
- It does not accept or read the vector's expected result, scenario label, or notes.
- It imports only Python standard-library modules.
- It does not import Security Engine, Cloud Connector, or any production adapter code.
- It is not production runtime code and is not a cryptographic verifier.

## Evaluation order

1. TBFW availability.
2. Independent authority pin and symbolic TBA signature validity.
3. Administrative and credential boundary independence.
4. Exact protocol/registry/trust-domain/policy scope.
5. Current bundle revocation and candidate-key revocation.
6. Recovery target and root-rotation reference binding.
7. Local-commit-before-monitor-publication boundary.
8. TBFW and Registry Witness rollback against the independent checkpoint.
9. Witness divergence and independent monitor quorum availability.
10. Immutable request ID/digest receipt replay, collision, and superseded receipt.
11. Lower/equal/higher bundle-version semantics.
12. CAS race winner schedule and successful witnessed advance.

The order is normative for this oracle and is cross-checked against the provider-neutral contract. Any mismatch between the oracle and fixture expectation is a blocking conformance failure.

## Evidence boundary

A green oracle test demonstrates consistency between the fixture and this independent reference implementation. It does not prove cryptographic signature correctness, provider CAS linearizability, storage durability, backup/restore behavior, administrative independence, or production readiness.
