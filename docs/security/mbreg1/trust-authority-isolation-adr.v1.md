# MBREG1 Trust Bundle Authority Isolation — Architecture Decision Record v1

**Status:** Proposed security architecture; test/documentation branch only.  
**Parent:** `security/mbreg1-trust-bundle-r1-20261215`  
**Decision scope:** Trust Bundle authority and monotonic bundle-version-floor trust domains.  
**Non-goals:** Provider selection, account creation, cloud provisioning, credential issuance, runtime implementation, deployment, merge, or Production activation.

## 1. Decision summary

**Preferred security target: Option 2 — a separately administered Trust Bundle authority and monotonic-floor witness domain.**

This is a conditional architecture preference, not a claim that an independent provider or operational boundary currently exists. It is preferred because the Trust Bundle authority controls which future root keys are eligible, while the MBREG1 Witness controls registry checkpoint history. Combining both trust functions under one administrator, restore domain, or credential root creates a correlated-compromise and correlated-rollback path.

Option 1 remains an acceptable constrained alternative only if evidence proves that its Trust Bundle subdomain has all of the independence properties listed in §7. A separate namespace, table, object, key ID, or API endpoint inside the same administrative and restore boundary is **not** sufficient evidence of independence.

No provider or resource is selected by this ADR. If Option 2 cannot be implemented with verifiable independent administration and durable anti-rollback evidence, the system remains fail-closed; it does not silently downgrade to an unproven Option 1.

## 2. Security objectives and trust roles

The architecture must keep three authorities conceptually distinct:

1. **Trust Bundle Authority (TBA):** signs the canonical Trust Bundle payload and controls preauthorization/revocation of root public keys.
2. **Trust Bundle Version-Floor Witness (TBFW):** establishes the latest accepted bundle version and payload digest for the exact pinned authority and scope. It must resist rollback by the TBA operator.
3. **MBREG1 Registry Witness (RW):** records append-only registry checkpoint and root-rotation events under R0. It must not be treated as the sole authority for Trust Bundle signing-key identity or bundle version freshness.

The verifier has independently pinned trust anchors and policy for each role. A signed bundle is not self-authenticating; a journal, cache, ETag, object timestamp, or local database is not an anti-rollback authority.

Required partition binding for all Trust Bundle state:
`(authorityId, protocol, registryId, trustDomain, policyId)`.

A different `rootKeyId` MUST NOT create a new version-floor partition or permit a reset.

## 3. Options evaluated

### Option 1 — Trust Bundle events in the existing MBREG1 Witness stream

Use the existing Registry Witness event stream for append-only `TRUST_BUNDLE_HEAD_ADVANCED` and revocation-related evidence, with a separately scoped Trust Bundle namespace and independently pinned TBA signing key.

**Potential benefits**
- Fewer infrastructure components and operational interfaces.
- Reuses an existing append-only event and checkpoint-verification model.
- Simpler reconciliation between root rotation and bundle-head evidence.
- Lower integration and operational complexity if the existing Witness already provides the required guarantees.

**Material risks**
- A Registry Witness administrator may be able to roll back both registry checkpoint and bundle version evidence.
- A shared restore operator or backup/PITR path may restore both trust histories to a mutually consistent but stale state.
- A compromise of the existing Witness signing key or administration plane may affect both root-rotation evidence and bundle-freshness evidence.
- Logical namespace separation can be mistaken for administrative independence.
- Correlated outage can prevent both registry continuity and trust-bundle freshness verification.

**Important:** An append-only event type does not by itself establish an independent monotonic floor. The storage, restore, signing, administrator and recovery boundaries determine the security property.

### Option 2 — Separate Trust Bundle authority and independent version-floor witness

Keep the TBA and TBFW outside the Registry Witness administrative/restore boundary. The TBFW records the exact tuple:
`(authorityId, protocol, registryId, trustDomain, policyId, version, payloadDigest, predecessorDigest, sequence)`.

The Registry Witness continues to record MBREG1 registry checkpoints and root-key rotations. The verifier requires valid proofs from both trust domains before admitting a root rotation.

**Potential benefits**
- Stronger resistance to one administrator or one restore path rolling back both trust histories.
- Clearer separation between key eligibility policy and registry history.
- Independent failure domains and recovery evidence.
- More defensible compromise analysis and audit attribution.

**Costs and risks**
- Additional availability dependency and operational complexity.
- More difficult cross-domain recovery and exact-retry semantics.
- Risk of inconsistent policy versions unless both proofs bind the same policy and scope.
- A nominally separate service may still share organization administrators, identity provider, root credentials, backup control, or emergency recovery principals.
- A separate provider does not guarantee independence if the same person or automation controls both.

## 4. Comparative threat assessment

Legend: **High** means the option can address the threat with the stated architecture if its gates are proven; **Conditional** means security depends on external evidence; **Weak** means the design leaves a material correlated failure path.

| Threat / property | Option 1: shared Witness stream | Option 2: separate authority + TBFW |
|---|---|---|
| Registry Witness administrator compromise | Weak unless a separately controlled TBFW exists | High only with independently administered TBFW |
| Single restore/PITR rollback | Weak if one restore domain covers both | High only with separate immutable/monotonic recovery evidence |
| TBA signing-key compromise | Conditional; pinning and revocation still required | Conditional; separation does not cure TBA compromise |
| Bundle version rollback | Conditional on Witness monotonicity and restore resistance | High only if TBFW proves monotonic head independently |
| Bundle equivocation at same version | Detectable if the exact version/digest tuple is witnessed | Detectable if TBFW enforces one digest per authority/scope/version |
| Registry checkpoint rollback | Existing RW controls apply; bundle history may share fate | RW controls apply independently of TBFW |
| Cross-domain policy/scope confusion | Conditional; exact tuple binding required | Conditional; exact tuple binding required in both proofs |
| One service outage | Simpler dependency but shared blast radius | More dependencies; fail-closed availability cost |
| Operational complexity | Lower | Higher |
| Correlated administrator/credential compromise | High unless independently separated | Lower only when independence is evidenced, not assumed |

This table is an architectural threat analysis, not empirical proof of either implementation.

## 5. Required protocol for either option

Before a bundle can authorize root-rotation admission, the verifier MUST:

1. Verify the bundle signature using the independently pinned TBA key and exact domain-separated canonical payload bytes.
2. Reject duplicate JSON members, unknown fields, ambiguous encodings, unsafe numbers, invalid key material, and semantic uniqueness violations before any durable mutation.
3. Verify exact authority, protocol, registry, trust-domain and policy binding.
4. Verify bundle validity, key validity, status, algorithm, fingerprint, and exact preauthorization semantics.
5. Obtain an independently verifiable current version-floor proof for the exact partition.
6. Enforce: lower version = rollback rejection; equal version/same digest = idempotent; equal version/different digest = equivocation rejection; higher valid version = one atomic head advance.
7. Bind the R0 rotation statement to the exact verified bundle version and payload digest.
8. Require independent old-key authorization, new-key proof of possession, and separately authorized administrative approval as required by R0.
9. Freeze authorization on missing, stale, unavailable, divergent, revoked, expired, or uncertain evidence. No stale-cache fallback.
10. Ensure failed validation or failed CAS does not mutate the durable version floor.

A version-floor advance must be a compare-and-swap over the exact predecessor tuple. Retries with identical bytes are idempotent. Same version with different bytes is permanent equivocation for that partition and requires privileged incident handling; it must not be resolved by overwriting the digest.

## 6. Failure, restore, and adversarial scenarios

Both options must be evaluated against these scenarios before runtime adoption:

- TBA signing key compromised; attacker publishes a higher-version bundle containing an attacker-controlled root.
- TBA operator and Witness operator collude or share the same administrator identity.
- One administrator restores a database, object store, or backup to an earlier but internally consistent state.
- A stale replica or cache serves an older bundle after a newer head was accepted.
- Same bundle version is presented with a different payload digest.
- A valid higher-version bundle is presented with a wrong scope or policy.
- Revocation is published but one verifier or cache does not observe it.
- TBFW is unavailable after a bundle signature verifies.
- A successful CAS response is lost; exact retry must return the same head, not append a second logical advance.
- Two different higher-version candidates race from the same predecessor; at most one may win.
- Registry Witness is restored behind a previously committed root rotation.
- Trust Bundle floor and Registry Witness are restored to different generations.
- All local journals and ordinary backups are restored together; external evidence must still reveal rollback.
- Emergency recovery operator attempts to reset the floor or re-enroll an old root key.
- Policy version changes during an in-flight bundle publication or root rotation.

Expected behavior for every uncertain or divergent case: **deny new authorization, preserve evidence, raise a stable incident classification, and require explicit reconciliation against independently retained proof.**

## 7. Independence proof gates

Option 1 may be accepted only if all of the following are demonstrated with inspectable evidence:

- Distinct administrative principals for TBA, Trust Bundle floor, and Registry Witness; no shared owner with unilateral write/reset power.
- Distinct credential roots and rotation/revocation paths; no single token or workload identity can mutate both trust domains.
- Distinct backup, restore, PITR, retention, and deletion authorities.
- An externally retained monotonic checkpoint or equivalent proof that survives rollback of the shared Witness storage.
- Independent verification of the latest bundle version/digest, including detection of restore to a valid but stale snapshot.
- Quorum or independent monitor topology whose members are not all controlled by the same administrator.
- A tested recovery procedure that cannot lower a version floor, rewrite a historical digest, or silently re-enroll a revoked key.
- Documented outage/freshness SLO and fail-closed verifier behavior.

If any item is absent, Option 1 is not proven independent and cannot be promoted as equivalent to Option 2.

Option 2 may be accepted only if the same controls are demonstrated across the separate TBA, TBFW, and Registry Witness domains. Separate vendor names or cloud accounts alone are not sufficient: shared organization super-admins, identity federation, billing recovery, automation credentials, and backup operators must be assessed.

## 8. Required conformance and red-team test matrix

The shared language-neutral fixture must include at least:

| ID | Test | Required assertion |
|---|---|---|
| ISO-001 | Valid signed bundle + current floor proof | Accept exact scope and digest only |
| ISO-002 | Bundle self-signs with embedded unpinned authority | Reject; zero mutation |
| ISO-003 | TBA signature tampered | Reject; zero mutation |
| ISO-004 | Lower version after higher head accepted | Rollback classification; zero mutation |
| ISO-005 | Equal version, different digest | Equivocation classification; freeze |
| ISO-006 | Two higher versions race from same predecessor | Exactly one CAS winner |
| ISO-007 | CAS commits but response is lost | Exact retry returns same logical head |
| ISO-008 | Shared-Witness snapshot restored behind external evidence | Detect rollback; freeze |
| ISO-009 | Separate TBFW restored behind independent checkpoint | Detect rollback; freeze |
| ISO-010 | Same admin can mutate both purported domains | Independence gate fails |
| ISO-011 | Shared credential can mutate both domains | Independence gate fails |
| ISO-012 | Stale cache after revocation | Reject; no fallback |
| ISO-013 | TBFW unavailable or proof uncertain | Fail closed; no floor initialization |
| ISO-014 | Wrong scope/policy with valid signature | Reject; zero mutation |
| ISO-015 | Registry Witness and TBFW disagree | Freeze; reconciliation required |
| ISO-016 | Recovery attempts floor decrement | Reject and preserve evidence |
| ISO-017 | Revoked key reintroduced at higher bundle version | Reject under revocation policy |
| ISO-018 | Concurrent publication and root rotation | Rotation binds one exact verified bundle head |
| ISO-019 | Correlated restore of all local state | Independent proof detects rollback |
| ISO-020 | Monitor quorum colludes or becomes unavailable | No false freshness claim; fail closed |

Each executable test must assert before/after durable state, exact version/digest, proof identity, mutation count, authorization result, and incident classification. Declarative vectors are not execution evidence. Test doubles are not evidence of provider restore resistance.

## 9. Implementation boundary and integration sequence

If the independence gates are met, the implementation sequence is:

- **I0 — Evidence inventory:** map administrators, identities, credentials, storage, backups, restore controls, signing keys, monitors, and recovery principals.
- **I1 — Provider-neutral TBFW interface:** define read-head and CAS-advance contracts with exact partition and predecessor binding.
- **I2 — Independent proof envelope:** define canonical signed head/checkpoint proof and key pinning.
- **I3 — A/B adapters:** implement Python and JavaScript adapters against the same vectors; no production provider binding.
- **I4 — Fault injection:** execute crash, lost response, replay, race, stale cache, restore, revocation and equivocation cases.
- **I5 — Cross-repository conformance:** MBREG1 verifier, Security Engine, and Cloud Connector must consume the same canonical vectors and stable classifications.
- **I6 — Operational proof:** only after explicit owner decisions, independently verify restore drills, key custody, quorum, monitoring, and incident response.

No stage may silently advance to provider provisioning, deployment, merge, or Production activation.

## 10. Open owner decisions

The following are not resolved by this ADR:

- Who owns and controls the TBA signing identity and its private-key custody/HSM.
- Which principals can publish, revoke, recover, and approve emergency Trust Bundle changes.
- Who owns the TBFW and what independently retained evidence makes its floor rollback-resistant.
- Whether a quorum is required, its membership, and how monitor independence is audited.
- Revocation propagation and freshness SLOs.
- Audit retention, evidence export, and incident response authority.
- Whether operational availability can tolerate fail-closed behavior during TBFW outages.

These are blocking decisions, not implementation details to guess.

## 11. Decision and exit criteria

**Decision:** Option 2 is the preferred security target because it reduces correlated administrative and restore failure, provided the separation is real and evidenced. Option 1 is a conditional cost/complexity fallback only after every independence proof gate in §7 passes. If neither option passes, no Trust Bundle runtime is authorized.

**R1/R2 exit criteria:**
- [ ] Trust roles and exact partition are independently pinned.
- [ ] Administrative, credential, storage, backup, restore, and recovery boundaries are evidenced.
- [ ] Version-floor CAS and external rollback evidence are specified.
- [ ] A/B conformance vectors and expected classifications are shared.
- [ ] Fault-injection tests prove zero mutation on rejected candidates.
- [ ] Restore drills detect stale-but-valid snapshots.
- [ ] Owner decisions are recorded and explicitly approved.
- [ ] No unresolved critical review findings remain.

**Current result:** Architecture comparison and conditional preference documented. No empirical independence proof, executable test, runtime implementation, provider selection, resource, credential, deployment, merge, or Production change is claimed.
