# MBREG1 Formal Specification and Verification Plan

> **For agentic workers:** Use the host's available task-by-task implementation workflow. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Establish a reviewable, falsifiable formal model and evidence pipeline for the MBREG1 Trust Bundle Floor (TBFW), while preserving the separation between specification-level results, executable adapter evidence, and provider-level operational evidence.

**Architecture:** Use TLA+ as the normative state-transition model and TLC as the bounded explicit-state model checker. Derive a language-neutral reference semantics and conformance oracle from the reviewed model; execute the same canonical scenarios against independent Python and JavaScript adapters; then compare complete outcomes and durable states. The model is an abstraction of the protocol, not a claim that current storage providers or administrative domains satisfy its assumptions.

**Tech Stack:** TLA+, TLC, JSON Schema 2020-12, canonical JSON conformance fixtures, Python adapter tests, JavaScript adapter tests, GitHub Actions. Exact tool versions and CI installation mechanism must be pinned before adding an executable workflow.

## Global Constraints

- Work only on isolated feature branches and draft pull requests.
- Do not merge, deploy, provision cloud resources, create credentials, change production configuration, or activate a root key.
- Treat PR #45 exact commit `4f61da11de12a051ac3b8167c73956ce372b8d37` as the candidate contract baseline. The predecessor PR #43 findings were reconciled in PR #45, but PR #45 remains Draft/unmerged and is not yet an adopted production contract.
- Do not treat declarative vectors, JSON parsing, schema validation, unit tests, or test doubles as evidence of provider-level rollback resistance.
- Keep Trust Bundle Authority (TBA), Trust Bundle Floor (TBFW), external monitor quorum, and Registry Witness as distinct trust roles. Distinct service names or cloud accounts alone do not prove administrative independence.
- Keep bundle publication, Registry Witness mutation, and root-key rotation as separate authority operations.
- Never derive authoritative sequence, predecessor digest, event digest, current head, or checkpoint proof from caller-controlled candidate fields.
- Rejected, conflicting, uncertain, or unverified operations must not advance the authoritative TBFW floor.
- An event committed locally but not independently witnessed is not a verified current head and must not authorize root rotation.
- All security claims must identify their assumptions, model boundary, verification method, and evidence artifact.
- Safety and liveness are separate claims. Liveness must be conditional on explicitly stated availability and fairness assumptions.
- Unknown, skipped, deferred, invalid, or unexecuted checks must not be counted as passes.
- No implementation task may weaken an invariant to make an existing test pass; a counterexample requires specification review and an explicit decision record.

---

## 1. Scope and normative inputs

### 1.1 In scope

This plan formalizes the provider-neutral TBFW protocol for one exact partition:

`Partition = (authorityId, protocol, registryId, trustDomain, policyId)`

The modeled behavior includes:

- authority pinning and signature-verification result as trusted inputs;
- exact partition and policy matching;
- version-floor monotonicity and equal-version equivocation;
- complete-head compare-and-swap (CAS);
- event sequence and predecessor linkage;
- stable request identity, exact retry, and request-ID collision;
- local commit followed by independent monitor checkpointing;
- the `COMMITTED_UNWITNESSED` crash boundary and write freeze;
- monitor quorum unavailability, conflicting proofs, and equivocation;
- Registry Witness cross-check and divergence freeze;
- stale-but-valid local restore detected by independent evidence;
- exact reconciliation and safe unfreeze conditions;
- root-rotation admission binding to one exact verified Trust Bundle head.

### 1.2 Out of scope

The model does not prove:

- correctness of Ed25519, SHA-256, canonical JSON, or the cryptographic library implementation;
- that a particular cloud provider's CAS, SQLite, Durable Object, backup, restore, PITR, or replication behavior matches the abstract actions;
- real-world independence of TBA, TBFW, monitor, and Registry Witness administrators;
- availability or liveness during permanent network partitions or unavailable quorum;
- correctness of operational key custody, HSM policy, human approval, or incident response;
- that a root key is activated merely because a Trust Bundle version is accepted;
- production readiness, deployment safety, or a valid provider selection.

Those require separate cryptographic, implementation, operational, and organizational evidence.

### 1.3 Normative inputs and dependency state

The initial model is derived from these unmerged documents:

| Input | Ref | Role | Current limitation |
|---|---|---|---|
| TBFW provider-neutral contract | PR #45, HEAD `4f61da11de12a051ac3b8167c73956ce372b8d37` | Operation and failure semantics | Gitar approved (1 finding closed, 0 open); CI passed 54 tests; still Draft/unmerged |
| Trust authority isolation ADR | PR #42, HEAD `da28ce05ee2982017edb9775b917d2cca2c7537f` | Trust-domain independence and threat scenarios | Owner decisions and real independence evidence absent |
| Trust Bundle R1 | PR #41, HEAD `6241741f91c2f1e4f8c223023acab7e245295e0c` | Bundle validity, scope, version floor and revocation | Authority and floor provider not selected |
| Root rotation R0 | Base of PR #41, commit `bfd10458c5139f4d06e19eaf95bf055fe0a86a14` | Rotation statement and two-store transaction | Administrative approval and custody decisions unresolved |
| TBFW fixture | PR #43, file `tbfw-conformance-v1.json` | Existing ISO scenario seed | Declarative only; not execution evidence |

A model change must record the exact source commit and file digest used. If a parent PR changes, the model input baseline must be re-evaluated before claiming conformance.

### 1.4 Contract defect reconciliation status

The three blocking findings from PR #43 have been addressed in the candidate contract/schema/fixture on PR #45, with the latest fixture chain correction at commit `4f61da11de12a051ac3b8167c73956ce372b8d37`:

1. **Complete CAS expectation:** `expectedHead` now references the complete `$defs.head` tuple, including exact partition, version, payload digest, sequence, predecessor event digest, and event digest. `expectedCheckpointProofDigest` and `requestDigest` are separate mandatory SHA-256 digest fields.
2. **Closed outcome vocabulary:** the contract classification table and JSON Schema enum now define the same 20 exact identifiers. Legacy fixture aliases are normalized rather than retained as alternate protocol values.
3. **Crash/idempotency coverage:** ISO-021 through ISO-024 add the unwitnessed local-commit crash, equal-version/equal-digest idempotent read, request-ID collision, and superseded exact-retry cases.

These are source-level repairs, not yet accepted protocol changes: PR #45 is Draft and unmerged. The follow-up review identified a broken prior-receipt/event-chain binding; ISO-023 now binds its prior receipt to the sequence-13 current head, and ISO-024 binds the same receipt to the sequence-14 head's predecessor digest. Dedicated assertions first failed on runs `49424931540` and `49425025988`; the corrected exact-head run `49425132928` passed all 54 Python tests and core CI checks. The symbolic fixture is still not cryptographic execution evidence. Gitar's exact-head review approved the change with one finding closed and zero open findings. The formal model is checked against this exact candidate commit; protocol adoption remains blocked until PR #45 is merged and the remaining owner decisions are approved. The TLA+ model must not use aliases or infer unspecified outcomes.

---

### 1.5 Canonical outcome vocabulary

The TLA+ model MUST use the following exact outcome identifiers from the PR #45 candidate contract. This is a closed set; no aliases or free-form outcomes are permitted. `UNKNOWN` remains a read-evidence status only.

| Outcome | Meaning |
|---|---|
| `ACCEPTED` | Higher valid bundle head committed and externally witnessed |
| `IDEMPOTENT` | Equal version and equal digest; existing head returned |
| `IDEMPOTENT_RETRY` | Exact request retry; same receipt, no additional event |
| `COMMITTED_UNWITNESSED` | Local commit pending independent checkpoint |
| `COMMITTED_SUPERSEDED` | Original receipt returned; newer verified head is current |
| `AUTHORITY_UNPINNED` | TBA authority is not independently pinned |
| `SIGNATURE_INVALID` | TBA signature or canonical signed payload invalid |
| `SCOPE_POLICY_MISMATCH` | Exact partition or policy mismatch |
| `VERSION_ROLLBACK` | Candidate version below verified floor |
| `VERSION_EQUIVOCATION` | Same version, different payload digest |
| `CAS_CONFLICT` | Complete expected head/checkpoint tuple lost CAS race |
| `REQUEST_ID_COLLISION` | Same request ID, different request digest |
| `FLOOR_UNAVAILABLE` | Current independent monotonic floor unavailable |
| `ROLLBACK_DETECTED` | Local state behind independent checkpoint |
| `DIVERGENCE` | TBFW, monitor, and/or Registry Witness evidence conflicts |
| `REVOKED_KEY_REJECTED` | Revoked key is used or reintroduced |
| `FRESHNESS_PROOF_UNAVAILABLE` | Monitor quorum cannot prove current head |
| `INDEPENDENCE_GATE_FAILED` | Required administrative/credential separation not established |
| `EXACT_HEAD_BINDING_REQUIRED` | Rotation does not bind exact verified bundle head |
| `RECOVERY_DECREMENT_REJECTED` | Recovery attempts to lower version or sequence |

The model may add internal state labels, but externally observable outcomes must remain within this set. The contract/schema/fixture must be re-pinned together if this vocabulary changes.

## 2. Scientific method and claim discipline

Every security claim is recorded as a tuple:

`Claim = (id, statement, assumptions, scope, method, expectedEvidence, falsifier, status)`

The status vocabulary is:

- `PROVEN_WITHIN_MODEL`: TLC or a mathematical argument establishes the property for the stated model and assumptions.
- `EXPERIMENTALLY_SUPPORTED`: repeatable execution supports the claim for tested implementations and inputs, without universal proof.
- `FALSIFIED`: a valid counterexample violates the claim.
- `INCONCLUSIVE`: evidence is insufficient or the model abstraction is inadequate.
- `NOT_EXECUTED`: the required check has not run.
- `INVALID_EXPERIMENT`: the experiment does not test the stated claim or its setup is invalid.

A green CI status is evidence only for the jobs and commit SHA actually executed. It is not a substitute for model checking, provider qualification, or administrative independence evidence.

### 2.1 Hypothesis and falsification protocol

For each hypothesis:

1. State the property in unambiguous mathematical or temporal form.
2. State the environment and adversary assumptions.
3. Identify the state variables and transitions on which the property depends.
4. Define the smallest counterexample class that would falsify it.
5. Run the relevant model or experiment on a pinned revision.
6. Preserve raw output, command, tool version, configuration, source SHA, and result.
7. If a counterexample appears, do not suppress it by weakening the property or excluding the state. First determine whether the specification, assumption, or implementation is wrong.
8. Record any accepted change as a versioned decision with its security consequences.

### 2.2 Independent oracle requirement

The Python and JavaScript adapters must not validate themselves using duplicated copies of their own decision logic. The oracle must be derived from the formal transition relation and must compare:

- stable outcome classification;
- exact request identity and digest;
- full pre-state and post-state head tuples;
- event sequence and predecessor linkage;
- event and checkpoint proof identities;
- logical and physical mutation accounting;
- frozen/unfrozen state;
- authorization and root-rotation admission result;
- exact receipt returned on retry.

The oracle is a separate implementation of the abstract semantics. It reduces common-mode implementation defects but does not make the formal model itself infallible.

---

## 3. System model

### 3.1 State vector

The abstract state is:

`S = (P, H, J, E, M, W, Q, F, R)`

where:

- `P`: immutable exact partition and policy tuple;
- `H`: current locally committed TBFW head;
- `J`: request ledger mapping request IDs to request digests and stable receipts;
- `E`: append-only logical TBFW event history;
- `M`: externally retained monitor checkpoint state and proof set;
- `W`: independently verified Registry Witness head;
- `Q`: in-flight operations and their captured expected-head tuples;
- `F`: partition safety mode (`OPEN`, `FROZEN_UNWITNESSED`, `FROZEN_EQUIVOCATION`, `FROZEN_DIVERGENT`, `FROZEN_ROLLBACK`, `FROZEN_FLOOR_UNAVAILABLE`, `FROZEN_FRESHNESS_UNAVAILABLE`, `FROZEN_RECOVERY_INTEGRITY`);
- `R`: root-rotation admission state, distinct from root activation.

The implementation may have more fields. The abstraction may omit fields only when the omitted field cannot affect any modeled transition or property; that omission must be documented.

### 3.2 Complete head tuple

The model's authoritative head identity is not a scalar version. It is the tuple:

`Head = (partition, bundleVersion, payloadDigest, sequence, predecessorEventDigest, eventDigest)`

The associated external checkpoint proof digest is a separately verified binding:

`CheckpointBinding = (Head, checkpointProofDigest, quorumPolicyId, monitorEpoch)`

The exact wire representation, canonical byte encoding, monitor epoch semantics, and proof freshness protocol remain interface decisions until the contract defines them. The model must not invent their cryptographic format.

### 3.3 Request identity

A request is modeled with:

`Request = (requestId, requestDigest, candidateBundleVersion, candidatePayloadDigest, expectedHead, expectedCheckpointProofDigest)`

The caller may propose candidate bundle bytes and an expected predecessor. The caller does not supply authoritative sequence, predecessor event digest, event digest, monitor proof, or the resulting head. Those values are computed or verified by the trusted TBFW/monitor protocol.

For a given request ID:

- first valid request may create one durable logical receipt;
- exact same request digest returns the same receipt and creates no additional logical event;
- different request digest is `REQUEST_ID_COLLISION` and causes no head or event mutation;
- if a newer head supersedes the original receipt, an exact retry returns the original receipt plus the verified current-head relation; it does not append another event.

### 3.4 Event transition

A new logical TBFW event is eligible only when:

- authority is independently pinned and its signature is valid;
- exact partition and policy match;
- candidate version is strictly greater than current version;
- the expected complete head and expected checkpoint proof exactly match current trusted state;
- no unresolved freeze, rollback, equivocation, or divergence exists;
- the request ID is new or is a valid exact retry handled without a new event.

For an accepted new event, TBFW derives the next sequence and predecessor from trusted current state. The event digest is derived from the protocol-defined canonical event bytes. The candidate cannot choose these values.

A CAS race from one predecessor may have at most one winner. A losing request must observe a conflict and must not mutate the durable head or event history.

### 3.5 Crash boundary and independent witness

The protocol contains at least two durable stages:

1. TBFW local CAS commits a new event and records a stable request receipt.
2. Independent monitor quorum produces and retains a checkpoint proof binding the exact new head.

Between these stages the state is `COMMITTED_UNWITNESSED`. The partition is write-frozen; no new bundle head or root-rotation admission is allowed. Exact reconciliation may clear the freeze only after the current local head, external checkpoint, and Registry Witness evidence agree under the accepted proof rules.

A local journal, idempotency table, backup timestamp, object-store ETag, or local database snapshot is not independent rollback evidence.

### 3.6 Restore and divergence

If local TBFW state is behind a previously retained external checkpoint, classify rollback and freeze. If local TBFW, monitor quorum, and Registry Witness disagree, classify divergence and freeze. Recovery cannot lower the external floor, rewrite an accepted event digest, silently replace a historical head, or reintroduce a revoked key.

The model must distinguish each branch with one canonical outcome and one freeze state:
- local state ahead of monitor proof: `COMMITTED_UNWITNESSED` and `FROZEN_UNWITNESSED`;
- equal bundle version with a different payload digest: `VERSION_EQUIVOCATION` and `FROZEN_EQUIVOCATION`;
- local state behind external proof: `ROLLBACK_DETECTED` and `FROZEN_ROLLBACK`;
- conflicting TBFW, monitor, or Registry Witness proofs at the same partition/sequence: `DIVERGENCE` and `FROZEN_DIVERGENT`;
- unavailable current floor: `FLOOR_UNAVAILABLE` and `FROZEN_FLOOR_UNAVAILABLE`;
- unavailable or insufficient freshness proof: `FRESHNESS_PROOF_UNAVAILABLE` and `FROZEN_FRESHNESS_UNAVAILABLE`;
- recovery request that attempts to decrement the floor: `RECOVERY_DECREMENT_REJECTED` and `FROZEN_RECOVERY_INTEGRITY`.

`UNKNOWN` is a `readHead` evidence status, not an `advanceHead` outcome classification. It MUST NOT be used as an alias for any member of the closed outcome vocabulary.

No stale cache fallback is permitted.

---

## 4. Threat model and assumptions

### 4.1 Adversary capabilities in scope

The bounded model must allow an adversary to:

- submit arbitrary candidate payloads, versions, request IDs, and expected-head values;
- replay exact requests and replay the same request ID with changed bytes;
- race multiple valid higher-version candidates from one predecessor;
- delay, drop, duplicate, or reorder responses;
- crash a process between any two durable protocol stages;
- make a monitor unavailable or present stale proof material;
- restore TBFW local storage, request ledger, journal, cache, or replicas to an older internally consistent state;
- cause TBFW and Registry Witness evidence to diverge;
- present equal version with a different digest;
- exploit a shared administrator or credential if the independence model permits that capability.

### 4.2 Explicit assumptions (not proven by TLA+)

The initial model must label each assumption and expose it as a parameter where practical:

- **A-01 Cryptographic soundness:** signature forgery and digest collision are outside the abstract state model.
- **A-02 Authority pinning:** the verifier's TBA public-key pin is provisioned through an independently controlled channel.
- **A-03 Honest-member behavior:** no more than the configured fault bound of monitor members violate the assumed signing/non-equivocation protocol.
- **A-04 Durable external evidence:** a qualifying monitor checkpoint survives rollback of all TBFW-controlled local stores.
- **A-05 Identity separation:** administrative and credential separation is an operational property to be evidenced, not inferred from provider names.
- **A-06 Atomic CAS:** the selected implementation's compare-and-swap is linearizable over the entire modeled head tuple.
- **A-07 Trusted time:** validity-time checks use a defined trusted-time policy; the model does not equate wall-clock time with registry revision.
- **A-08 Registry Witness semantics:** Registry Witness exposes an independently verifiable monotonic head under its own trust boundary.
- **A-09 Canonicalization:** all parties agree on exact canonical bytes and duplicate-member rejection before signature/digest verification.

If an assumption cannot be defended by evidence, the corresponding security claim is conditional or inconclusive. It must not be silently promoted to a fact.

### 4.3 Independence is a separate evidence problem

The model can represent separate principals, credentials, storage, backup, and recovery control sets. It cannot prove that real organizations, cloud administrators, identity providers, billing recovery, or emergency operators are independent. The operational evidence matrix must map each capability to a named owner, credential root, recovery path, and tested denial boundary.

---

## 5. Safety properties (must hold in every reachable state)

The first TLA+ model must encode these properties as invariants or state predicates. Names are stable identifiers for the evidence matrix.

| ID | Property | Formal intent | Required counterexample attempt |
|---|---|---|---|
| S-01 | Partition confinement | Every mutation is bound to exactly one trusted `P`; no wildcard or cross-scope mutation | Submit signed candidate with wrong registry/trust domain/policy |
| S-02 | Version monotonicity | Current bundle version never decreases | Restore older local snapshot after a higher external checkpoint |
| S-03 | Sequence monotonicity | New logical event increments sequence exactly once | Retry after lost response and replay after restart |
| S-04 | Event-chain integrity | New event predecessor equals prior accepted event digest | Replace predecessor or skip a sequence |
| S-05 | Complete-head CAS | Mutation requires exact full predecessor tuple and proof digest | Race candidates using same sequence but different digest/predecessor |
| S-06 | Single-winner CAS | At most one distinct candidate commits from one predecessor | Two higher-version requests race |
| S-07 | Request idempotency | Exact request retry returns same receipt and adds no event | Lose response after commit, then retry exact bytes |
| S-08 | Request collision rejection | Same ID with different digest creates no head/event mutation | Reuse request ID with changed candidate bytes |
| S-09 | Equal-version determinism | Equal version/equal digest returns `IDEMPOTENT` with zero mutation; equal version/different digest returns `VERSION_EQUIVOCATION`, transitions to `FROZEN_EQUIVOCATION`, and performs zero head/event mutation | Exercise both equal-version branches and assert the exact outcome and freeze transition |
| S-10 | Unwitnessed freeze | Local commit without qualifying external proof freezes writes and rotation admission | Crash after local CAS and before monitor quorum |
| S-11 | Proof binding | A monitor proof is accepted only for exact partition, head, policy, and quorum epoch | Replay proof for another partition or prior head |
| S-12 | No false freshness | Unavailable, stale, conflicting, or insufficient quorum never yields verified-current status | Disable quorum or provide stale checkpoint |
| S-13 | Rollback detection | Local state behind retained external checkpoint is detected and frozen | Restore all local stores to a valid stale snapshot |
| S-14 | Divergence freeze | TBFW/monitor/Registry Witness disagreement denies new admission | Present different heads at same partition/sequence |
| S-15 | Recovery non-decrement | Recovery cannot reduce floor/sequence or rewrite accepted history | Request administrative floor reset or restore decrement |
| S-16 | Revocation non-resurrection | A revoked key cannot become eligible merely by reappearing in a higher bundle | Reintroduce revoked fingerprint with new key ID |
| S-17 | No implicit trust enrollment | Bundle candidate cannot self-pin or enroll its own TBA authority | Embed a new authority key and self-sign |
| S-18 | Rotation head binding | Rotation admission references exactly one verified current bundle version and digest | Race bundle publication against rotation admission |
| S-19 | No activation by bundle publication | Bundle acceptance alone cannot activate a root; only a separate activation transition with explicit authorization and exact admitted rotation evidence can set `rootActivated` | Publish a valid bundle without activation authorization, then separately test the admitted and authorized activation path |
| S-20 | Stable outcome vocabulary | Every modeled transition returns one value from the contract/schema closed outcome set | Inject unknown or cross-language-only outcome identifier |
| S-21 | Rejection mutation safety | Invalid signature/scope/policy/CAS/proof produces zero authoritative head/event mutation | Fault each validation stage before CAS |
| S-22 | Receipt stability | A committed request receipt is immutable and exact retry returns that receipt | Retry after a newer head supersedes original event |

The model must distinguish logical mutation count from implementation-level writes. A metadata write to record an incident may be allowed only if the contract explicitly classifies it; it must never be counted as a head/event advance. The initial safety claim is zero authoritative head/event mutation on rejected candidates.

### 5.1 Core temporal invariants

For every reachable transition:

`TypeOK`

`VersionNeverDecreases`

`SequenceNeverDecreases`

`EventChainConsistent`

`SingleWinnerPerPredecessor`

`RejectedRequestDoesNotAdvanceHead`

`UnwitnessedImpliesFrozen`

`FrozenImpliesNoNewAdmission`

`VerifiedHeadImpliesMatchingExternalProof`

`RotationAdmissionImpliesExactVerifiedBundleBinding`

`RequestReceiptIsImmutable`

The TLA+ definitions must use state variables and transition relations, not prose-only assertions. If an invariant cannot be encoded in the initial abstraction, it must be listed as not yet model-checked, with the reason.

---

## 6. Liveness properties (conditional, never conflated with safety)

Liveness is not guaranteed during permanent outage, unbounded message delay, or permanent quorum loss.

The initial model may check only conditional progress under explicit assumptions:

- **L-01 Eventual witness:** if a local event is committed, monitor quorum remains available, messages are eventually delivered, and reconciliation is weakly fair, the event eventually becomes externally witnessed.
- **L-02 Eventual unfreeze:** if all authoritative heads and proofs agree and the required proof remains available, reconciliation eventually clears the corresponding recoverable freeze.
- **L-03 Exact retry termination:** an exact retry of a committed request eventually returns its immutable receipt if the request ledger and required read path remain available.

The model must not claim:
- progress under permanent monitor outage;
- progress under permanent network partition;
- progress if independent proof is unavailable;
- successful recovery from an irreconcilable or equivocated history.

Fairness assumptions must be explicit in the TLA+ specification and config. The current model uses weak fairness for each pending `Apply(op)`, `MonitorPublish(p)`, `WitnessPublish(p)`, and `Reconcile(p)` action. Its liveness configuration includes only the available `p1` partition and excludes restore/divergence fault-injection transitions; it therefore makes no progress claim under permanent outage or adversarial restore. A liveness result without these fairness and environment assumptions is invalid.

---

## 7. Quorum and checkpoint model

Let:
- `N` be the number of configured monitor members;
- `f` be the maximum number of Byzantine or otherwise untrusted members in the stated model;
- `q` be the required checkpoint quorum size.

For a classical quorum-intersection argument, the necessary intersection condition is:

`2q - N > f`

To permit a quorum despite up to `f` unavailable members:

`q <= N - f`

These inequalities are not by themselves a complete consensus protocol. They rely on explicit non-equivocation, identity/key pinning, checkpoint freshness, and durable external retention assumptions. A valid signature quorum over an old checkpoint does not establish that the checkpoint is the latest head.

The formal model must therefore represent at least:
- checkpoint identity and exact head binding;
- monitor signer set;
- quorum threshold;
- monitor epoch or equivalent freshness domain;
- proof-chain continuity or a separately justified freshness oracle;
- conflicting proofs for the same partition/sequence;
- unavailable quorum;
- compromised or colluding monitor subset within the configured bound.

The numeric values of `N`, `f`, and `q`, monitor membership, key custody, and epoch/freshness protocol are unresolved owner decisions. The model must parameterize them rather than selecting values without authorization.

---

## 8. Model-checking strategy

### 8.1 Finite abstraction

TLC explores finite state spaces. The first model must use small finite domains that preserve the concurrency and failure patterns of interest:

- one exact partition plus at least one foreign partition for scope-confusion checks;
- two competing request IDs for CAS races;
- one request ID with two possible request digests for collision checks;
- at least three bundle versions (old, current, higher);
- a small finite digest/event alphabet sufficient to distinguish equal and unequal values;
- a monitor set with parameterized quorum members and at least one unavailable/colluding member case;
- finite crash points between local commit and independent witness;
- finite restore targets representing current and stale-but-valid snapshots.

State-space reduction is allowed only if it preserves the properties under test. Every symmetry reduction, constant constraint, or bounded domain must be recorded with its justification. A bounded TLC pass is not an unbounded proof.

### 8.2 Required model-checking runs

| Run | Focus | Expected result |
|---|---|---|
| MC-01 | Type correctness and initialization | No type invariant violation |
| MC-02 | Single request, valid advance | One event and one receipt |
| MC-03 | Exact retry after lost response | Same receipt, no second event |
| MC-04 | Same ID, changed digest | Collision, no head/event mutation |
| MC-05 | Two concurrent candidates, same predecessor | At most one winner |
| MC-06 | Equal version/equal digest | Idempotent read, no event |
| MC-07 | Equal version/different digest | Outcome `VERSION_EQUIVOCATION`; next freeze state `FROZEN_EQUIVOCATION`; zero head/event mutation; no authorization or admission |
| MC-08 | Crash after local CAS | `COMMITTED_UNWITNESSED`, frozen, no admission |
| MC-09 | Monitor quorum unavailable | No verified freshness, remains frozen |
| MC-10 | Stale local restore | Rollback detected from retained external proof |
| MC-11 | Registry Witness divergence | Divergence freeze |
| MC-12 | Exact reconciliation | Unfreeze only on exact agreement |
| MC-13 | Revoked key reintroduction | Rejected; no resurrection |
| MC-14 | Rotation/publication race | Rotation binds one exact verified bundle head |
| MC-15 | Foreign partition/policy | Rejected with no cross-partition mutation |
| MC-16 | Recovery decrement | Rejected; monotonic floor retained |
| MC-17 | Superseded receipt retry | Original receipt remains immutable after a later head commit; retry is mutation-free |

To bound state-space growth, the scenarios are partitioned into five focused safety configurations (CAS/idempotency, validation, equal-version, rotation, recovery) and one separate conditional-liveness configuration. Each configuration reuses the same model and invariant set with a smaller finite operation domain.

For each run preserve the exact TLA+ module SHA, config SHA, TLC version, Java version, command, exit code, state count, distinct state count, depth, elapsed time, and complete output. A run that did not complete is not a pass.

### 8.3 Counterexample handling

For every TLC counterexample:
- retain the complete trace;
- identify the first transition violating the property;
- classify the defect as specification, assumption, or implementation mismatch;
- add a minimized regression trace to the counterexample catalog;
- do not delete the trace after a fix;
- rerun the original config and the regression config.

A counterexample that reveals an underspecified contract blocks implementation until the contract owner resolves the ambiguity.

---

## 9. Adapter and differential verification

After the formal model and contract vocabulary are stable:

1. Implement an independent reference transition function from the reviewed abstract semantics.
2. Implement the Python adapter with stateful test stores and fault injection.
3. Implement the JavaScript adapter independently with equivalent stateful test stores.
4. Feed identical canonical vectors and operation schedules to the reference model and both adapters.
5. Compare every externally observable field and the complete authoritative before/after state.
6. Run property-based sequence generation against the same state model.
7. Add deterministic replay for every minimized counterexample.

The adapters must not share mutable implementation code or language-specific outcome mappings that can hide divergence. Shared data fixtures and protocol constants are permitted; shared decision logic is not a substitute for independent implementations.

### 9.1 Required differential assertions

For every scenario, compare:
- outcome enum;
- request ID and request digest;
- receipt/event ID and event digest;
- complete head tuple;
- checkpoint proof binding and quorum identity;
- sequence and predecessor;
- logical head/event mutation count;
- frozen state and incident classification;
- current-head relation for superseded receipts;
- root-rotation admission result.

Any mismatch is a conformance failure, even if both implementations return a generally safe error.

### 9.2 Fault-injection matrix

At minimum inject:
- response loss before local commit;
- response loss after local commit;
- process crash after local commit and before checkpoint;
- process crash after checkpoint but before client response;
- duplicate delivery;
- delayed delivery;
- two concurrent CAS contenders;
- stale cache read;
- local database restore;
- request-ledger-only restore;
- journal/cache/replica restore together;
- monitor outage;
- monitor conflicting checkpoint;
- Registry Witness stale or divergent response;
- policy change during in-flight publication;
- revoked key reintroduction;
- same request ID with changed bytes.

A test double may establish adapter behavior under injected states. It does not establish provider-level durability, independent administrative control, or restore resistance.

---

## 10. Evidence matrix and acceptance gates

Each requirement must map to one or more invariants, model-checking runs, executable vectors, and operational evidence items. The evidence matrix must include these columns:

`requirementId, invariantIds, modelRunIds, fixtureVectorIds, adapterTests, providerEvidence, assumptions, status, sourceSha, artifactDigest`

No requirement is complete merely because it has a row. A row is supported only when the cited artifact exists, is tied to the exact code/model revision, and its result is valid for the claim.

### 10.1 Gate definitions

- **G0 — Baseline integrity:** parent PR refs and source file digests are pinned; no unreviewed parent change is ignored.
- **G1 — Contract consistency:** contract, JSON Schema, and fixture use one closed outcome vocabulary and one complete CAS predecessor/proof tuple.
- **G2 — Model validity:** TLA+ parses; TLC completes all required finite configurations; every modeled invariant passes; counterexamples are retained.
- **G3 — Oracle validity:** reference semantics are independent of both adapter implementations and checked against the model transitions.
- **G4 — Adapter conformance:** both language implementations pass the same vectors and differential state comparisons.
- **G5 — Provider qualification:** actual provider CAS, crash, restore, retention, and external checkpoint behavior is demonstrated with independently retained evidence.
- **G6 — Operational independence:** TBA, TBFW, monitor, and Registry Witness administrative/credential/backup/recovery boundaries are inspected and tested.

Passing G2 does not imply G4, G5, or G6. Passing G4 does not imply G5 or G6. No production authorization follows automatically from any gate.

### 10.2 Evidence statuses

Use the following statuses without collapsing them:

- `PROVEN_WITHIN_MODEL`
- `EXPERIMENTALLY_SUPPORTED`
- `FALSIFIED`
- `INCONCLUSIVE`
- `NOT_EXECUTED`
- `INVALID_EXPERIMENT`

A skipped CI job is `NOT_EXECUTED`, not a pass. A schema-valid fixture is not an executed vector. A successful TLC run proves only the properties of the exact finite model and config.

---

## 11. Repository artifact layout

The following paths are proposed deliverables on the isolated formal-specification branch. They do not exist merely by being listed here.

| Path | Single responsibility |
|---|---|
| `docs/security/mbreg1/formal-specification-verification-plan.v1.md` | This plan: scope, assumptions, claims, invariants, gates, and execution sequence |
| `docs/security/mbreg1/TBFWStateMachine.tla` | Executable TLA+ state-transition model |
| `docs/security/mbreg1/tbfw-state-machine.v1.cfg` | CAS/idempotency TLC configuration |
| `docs/security/mbreg1/tbfw-state-machine-validation.v1.cfg` | Validation and fail-closed configuration |
| `docs/security/mbreg1/tbfw-state-machine-equivalence.v1.cfg` | Equal-version/equivocation configuration |
| `docs/security/mbreg1/tbfw-state-machine-rotation.v1.cfg` | Root-rotation binding configuration |
| `docs/security/mbreg1/tbfw-state-machine-recovery.v1.cfg` | Crash, retry and restore configuration |
| `docs/security/mbreg1/tbfw-state-machine-liveness.v1.cfg` | Conditional liveness configuration |
| `docs/security/mbreg1/tbfw-invariants.v1.md` | Traceable invariant definitions, rationale, and proof boundary |
| `docs/security/mbreg1/tbfw-evidence-matrix.v1.json` | Machine-readable mapping from requirements to model/tests/evidence |
| `docs/security/mbreg1/tbfw-counterexample-catalog.v1.json` | Minimized counterexample traces and regression identifiers |
| `docs/security/mbreg1/tbfw-tlc-results.v1.json` | Exact TLC run, source/config blob hashes, state counts, and bounded result classification |

No runtime adapter or provider binding belongs in this first formal-specification deliverable.

---

## 12. Ordered implementation tasks

### Task 1: Reconcile the parent TBFW contract and fixture

**Files:**
- Modify: `docs/security/mbreg1/tbfw-provider-neutral-contract.v1.md`
- Modify: `docs/security/mbreg1/tbfw-conformance-v1.schema.json`
- Modify: `docs/security/mbreg1/tbfw-conformance-v1.json`
- Test: JSON parsing, JSON Schema 2020-12 validation, semantic fixture consistency checks

**Interfaces:**
- Consumes: PR #45 contract/schema/fixture at exact HEAD `4f61da11de12a051ac3b8167c73956ce372b8d37`, including 24 ISO vectors. File blob pins: contract `fe2a9ac0ba8d5fafad29b9de3e6d77a8feeab1b0`; schema `cc3b25ba03e0f6c799d6dc5bdf6cdcffcec1ea0c`; fixture `c8325aa59ce5caa42eae8acc0368134b4de4c215`.
- Produces: one closed 20-value outcome enum; complete `expectedHead` plus mandatory `expectedCheckpointProofDigest` and `requestDigest`; executable ISO-021..024 coverage; explicit `writeFrozen` and prior-request ledger semantics.

- [x] Add failing semantic checks for every outcome used by the fixture but absent from the contract vocabulary.
- [x] Add failing schema/fixture checks for incomplete CAS tuple and missing checkpoint-proof binding.
- [x] Add failing vector assertions for the four missing behavioral cases.
- [x] Run the focused checks and preserve their expected failure output (RED: run `49424177382`).
- [x] Update contract, schema, and fixture in one Git tree/commit `30b2daf8666e6a1f4f12f79e60a5a8872a297b4a`; follow-up receipt-chain correction in fixture commit `4f61da11de12a051ac3b8167c73956ce372b8d37`.
- [x] Run repository Python CI discovery (initial GREEN: 54 tests; run `49424538498`).
- [x] Add independent receipt-to-event-chain assertions, observe RED on `49424931540` and `49425025988`, correct ISO-023/024, and observe GREEN on exact latest head in run `49425132928` (54 tests, OK).
- [ ] Run a dedicated JSON Schema 2020-12 validator and a semantic vector-to-schema validator; these remain `NOT_EXECUTED`.
- [x] Verify all 24 vectors carry complete expected-head tuple, checkpoint-proof digest, request digest, outcome, mutation accounting, freeze state, and authorization result by focused conformance tests.
- [x] Complete independent review and reconcile any further findings; do not merge PR #45.

### Task 2: Define the executable TLA+ model

**Files:**
- Create: `docs/security/mbreg1/TBFWStateMachine.tla`
- Create: `docs/security/mbreg1/tbfw-state-machine.v1.cfg`
- Test: TLC parse and model-check runs MC-01 through MC-16

**Interfaces:**
- Consumes: reconciled Task 1 state tuple, outcome vocabulary, request semantics, and checkpoint-binding contract.
- Produces: `Init`, `Next`, `Spec`, type predicate, safety invariants, conditional liveness properties, and finite TLC configurations.

- [x] Define finite constants for partitions, requests, request digests, versions, event digests, monitors, quorum, and fault bound.
- [x] Define state variables for current head, request ledger, event history, in-flight requests, monitor proof, Registry Witness head, freeze mode, and rotation admission.
- [x] Define actions for submit, local CAS commit, monitor checkpoint, response loss/retry, collision, restore, divergence, exact reconciliation, and explicit root activation guarded by trusted authorization plus exact rotation admission.
- [x] Encode all S-01 through S-22 as state invariants or explicit transition properties.
- [x] Encode L-01 through L-03 only with documented fairness and availability assumptions.
- [x] Run TLC first on the smallest valid configuration; preserve any counterexample before changing the model.
- [x] Add targeted configs for races, crash boundary, restore, quorum outage, divergence, and explicit root-activation reachability.
- [x] Run five focused safety configurations, one conditional-liveness configuration, and one explicit root-activation reachability configuration; all seven passed on source commit `a7fedf29a08003584185d3b57e732829a87c1822` (TLC run `49543877677`).

### Task 3: Build the independent reference semantics and evidence matrix

**Files:**
- Create: `docs/security/mbreg1/tbfw-evidence-matrix.v1.json`
- Create: reference model source in a dedicated test-only path selected after repository language/tooling inspection.
- Test: deterministic transition tests and model-to-oracle trace comparisons.

**Interfaces:**
- Consumes: reviewed TLA+ transition relation and stable contract vocabulary.
- Produces: deterministic reference transition function and machine-readable requirement-to-evidence mapping.

- [ ] Add failing reference tests for each transition and each safety property.
- [ ] Implement the smallest deterministic transition function that matches the reviewed abstract model.
- [ ] Compare reference traces against TLC-generated expected transition behavior for representative traces.
- [ ] Verify that the oracle does not import Python or JavaScript adapter decision logic.
- [x] Populate evidence rows for every S- and L-property with exact run/vector/test identifiers and current status; independent reference-oracle evidence remains `NOT_EXECUTED`.
- [ ] Reject duplicate IDs, missing references, unknown statuses, and unsupported completion claims in matrix validation.

### Task 4: Execute independent A/B adapter conformance

**Files:**
- Python adapter and tests in the Security Engine repository, on a new isolated branch.
- JavaScript adapter and tests in the Cloud Connector repository, on a new isolated branch.
- Canonical fixture remains pinned to the reviewed Master_Brain commit/digest.

**Interfaces:**
- Consumes: reference semantics, canonical fixture, stable outcome enum, and exact head/checkpoint tuple.
- Produces: equivalent externally observable results and state transitions in both adapters.

- [ ] Add Python failing tests for every fixture and fault-injection scenario.
- [ ] Implement the minimum Python behavior and run focused tests.
- [ ] Add JavaScript failing tests for the identical fixture and operation schedules.
- [ ] Implement the minimum JavaScript behavior and run focused tests.
- [ ] Compare all result fields and complete before/after authoritative states against the reference oracle.
- [ ] Run generated operation sequences and replay every minimized counterexample in both languages.
- [ ] Record exact repository SHAs and CI run IDs; leave provider-level claims unproven.

### Task 5: Qualify real provider and administrative boundaries

**Files:**
- Provider-specific qualification reports and restore-drill evidence, only after explicit owner decisions and authorization.

**Interfaces:**
- Consumes: G0-G4 evidence, named provider contracts, operational principals, and recovery procedures.
- Produces: provider-specific evidence for G5 and G6; no automatic Production approval.

- [ ] Inspect the actual CAS consistency contract and test linearizability under concurrent writers.
- [ ] Run crash and restore drills for database, request ledger, journals, caches, replicas, backups, and PITR.
- [ ] Verify external monitor checkpoints survive all TBFW-controlled restore operations.
- [ ] Verify monitor quorum, non-equivocation, freshness, and key custody with independent evidence.
- [ ] Inspect administrator, credential, identity-federation, backup, billing-recovery, and emergency-recovery boundaries.
- [ ] Record unresolved failures as inconclusive or falsified; do not waive them through documentation-only assertions.

---

## 13. Unresolved owner decisions

These decisions change the actual security model and must remain explicit:

1. TBA signing authority identity, key custody/HSM, rotation, and emergency revocation.
2. TBFW owner and independent monotonic-floor authority.
3. Monitor membership, numeric `N/f/q`, non-equivocation protocol, checkpoint freshness, and quorum policy.
4. Registry Witness owner, provider, administrative boundary, and recovery model.
5. Exact canonical checkpoint proof envelope and monitor epoch semantics.
6. Trusted-time source and expiry/freshness policy.
7. Emergency recovery principals, threshold, audit retention, and evidence export.
8. Whether service availability may be sacrificed for fail-closed behavior during monitor or Witness outage.
9. Provider selection and whether separate accounts actually provide independent administrative and restore boundaries.

Until these decisions have evidence and explicit approval, provider qualification and Production activation remain blocked.

---

## 14. Exit criteria for Formal Specification v1

Formal Specification v1 is complete only when all of the following are true:

- [x] PR #45 candidate contract revision is independently reviewed by Gitar and pinned by exact SHA as the model input; PR #45 remains unmerged, so protocol adoption is still a separate gate.
- [x] TLA+ module parses with the pinned toolchain.
- [x] Every declared safety invariant is checked in the five documented finite safety configurations; S-19 is non-vacuous and is also exercised by a separate activation-reachability configuration.
- [x] Conditional liveness claims are checked under explicit fairness/availability assumptions.
- [x] The S-09 counterexample is retained and resolved; the S-19 vacuity finding and missing-Submit-fairness liveness counterexample are also resolved and covered by the current model/configs.
- [x] The finite abstraction, bounds, and excluded behaviors are documented; no symmetry reduction is used.
- [ ] Reference semantics are demonstrably independent from both adapters.
- [x] Requirement/evidence matrix is pinned to exact run and artifact identifiers.
- [x] No skipped or unexecuted run is reported as passed; provider, oracle, adapter, and organizational-independence gates remain explicitly unexecuted.
- [x] The evidence ledger distinguishes bounded model-checking results, repository tests, provider qualification, and organizational-independence evidence.

**Current execution status:** source commit `a7fedf29a08003584185d3b57e732829a87c1822` passed five bounded safety configurations, all three conditional-liveness properties, and the explicit root-activation reachability property in TLC run `49543877677`. Root CI run `49543872245` passed 66 tests. All seven TLC configurations ended with zero states on queue; exact source/config Git blob IDs and state counts are recorded in `tbfw-tlc-results.v1.json` and are asserted against the checked-out files by repository tests. This does not complete end-to-end formal conformance: the independent reference oracle and A/B adapter differential tests remain unexecuted. PR #45 and PR #47 remain Draft/unmerged; no provider provisioning, deployment, root activation, or Production change is authorized.
