"""Independent, test-only reference semantics for MBREG1 TBFW vectors.

This module intentionally depends only on Python's standard library. It does not
import production adapters and it accepts no expected-result or scenario label.
Cryptographic validity is an explicit symbolic stimulus, not a cryptographic proof.
"""

from __future__ import annotations


_SCOPE_FIELDS = ("authorityId", "protocol", "registryId", "trustDomain", "policyId")


def _floor(head: dict) -> dict:
    return {
        "version": head["version"],
        "payloadDigest": head["payloadDigest"],
        "sequence": head["sequence"],
    }


def _result(
    outcome: str,
    incident: str,
    floor_head: dict,
    *,
    mutation_count: int = 0,
    fail_closed: bool = True,
    write_frozen: bool = False,
    **extra,
) -> dict:
    result = {
        "outcome": outcome,
        "tbfwLogicalMutationCount": mutation_count,
        "authorizationAllowed": False,
        "incidentClassification": incident,
        "versionFloor": _floor(floor_head),
        "failClosed": fail_closed,
        "writeFrozen": write_frozen,
    }
    result.update(extra)
    return result


def _same_head(left: dict, right: dict) -> bool:
    return all(left.get(field) == right.get(field) for field in (
        "authorityId",
        "protocol",
        "registryId",
        "trustDomain",
        "policyId",
        "version",
        "payloadDigest",
        "sequence",
        "predecessorEventDigest",
        "eventDigest",
    ))


def evaluate(input_data: dict, stimulus: dict) -> dict:
    """Evaluate one vector using only request input and explicit environment stimulus."""
    env = stimulus["environment"]
    partition = input_data["partition"]
    candidate = input_data["candidate"]
    tbfw_head = env["tbfwHead"]
    witness_head = env["registryWitnessHead"]
    checkpoint_head = env["independentCheckpointHead"]
    floor_head = checkpoint_head

    # Availability and trust-anchor validation precede all state mutation.
    if not env["tbfwAvailable"]:
        return _result(
            "FLOOR_UNAVAILABLE",
            "TRUST_BUNDLE_VERSION_UNKNOWN",
            floor_head,
            fail_closed=True,
            write_frozen=True,
        )

    if not env["authorityPinned"] or candidate["authorityId"] != partition["authorityId"]:
        return _result(
            "AUTHORITY_UNPINNED",
            "TRUST_AUTHORITY_UNPINNED",
            floor_head,
        )

    if not env["signatureValid"] or input_data["tbaSignature"] != "SYMBOLIC_VALID_SIGNATURE":
        return _result(
            "SIGNATURE_INVALID",
            "TRUST_BUNDLE_SIGNATURE_INVALID",
            floor_head,
        )

    admin = env["adminBoundaryIds"]
    credentials = env["credentialBoundaryIds"]
    if admin["tbfw"] == admin["monitor"] or credentials["tbfw"] == credentials["monitor"]:
        return _result(
            "INDEPENDENCE_GATE_FAILED",
            "TRUST_BOUNDARY_NOT_INDEPENDENT",
            floor_head,
        )

    if any(candidate.get(field) != partition.get(field) for field in _SCOPE_FIELDS):
        return _result(
            "SCOPE_POLICY_MISMATCH",
            "TRUST_BUNDLE_SCOPE_MISMATCH",
            floor_head,
        )

    # Revocation must dominate a stale cached PREAUTHORIZED observation.
    cached = input_data.get("observedCachedBundle")
    known = input_data.get("knownCurrentBundle")
    if (
        cached is not None
        and known is not None
        and known.get("keyStatus") == "REVOKED"
        and cached.get("keyId") == known.get("keyId")
        and cached.get("keyFingerprint") == known.get("keyFingerprint")
    ):
        return _result(
            "REVOKED_KEY_REJECTED",
            "TRUST_BUNDLE_STALE_OR_REVOKED",
            floor_head,
        )

    revoked_fingerprints = set(env["revokedKeyFingerprints"])
    candidate_fingerprint = candidate.get("keyFingerprint")
    if (
        candidate_fingerprint in revoked_fingerprints
        or candidate.get("keyStatus") == "REVOKED"
        or "REVOKED_AT_VERSION_" in candidate.get("revocationHistory", "")
    ):
        return _result(
            "REVOKED_KEY_REJECTED",
            "TRUST_BUNDLE_KEY_REVOKED",
            floor_head,
        )

    # Recovery and rotation references are checked against the independently
    # established checkpoint, never against an untrusted request-supplied floor.
    recovery = input_data.get("recoveryTarget")
    if recovery is not None and (
        recovery["version"] < checkpoint_head["version"]
        or recovery["sequence"] < checkpoint_head["sequence"]
    ):
        return _result(
            "RECOVERY_DECREMENT_REJECTED",
            "TRUST_BUNDLE_VERSION_ROLLBACK",
            floor_head,
            write_frozen=True,
        )

    rotation = input_data.get("rotationReference")
    if rotation is not None and (
        rotation["bundleVersion"] != checkpoint_head["version"]
        or rotation["bundleDigest"] != checkpoint_head["payloadDigest"]
    ):
        return _result(
            "EXACT_HEAD_BINDING_REQUIRED",
            "TRUST_BUNDLE_REFERENCE_MISMATCH",
            floor_head,
        )

    # A local CAS may commit before the external monitor publication. That is
    # a committed-but-unwitnessed state, not an accepted authorization.
    if (
        not env["monitorPublicationAvailable"]
        and tbfw_head["sequence"] > checkpoint_head["sequence"]
        and _same_head(witness_head, checkpoint_head)
        and tbfw_head["version"] == candidate["version"]
        and tbfw_head["payloadDigest"] == candidate["payloadDigest"]
    ):
        return _result(
            "COMMITTED_UNWITNESSED",
            "MONITOR_CHECKPOINT_PENDING",
            tbfw_head,
            mutation_count=1,
            fail_closed=True,
            write_frozen=True,
            afterCommitStatus="COMMITTED_UNWITNESSED",
        )

    # Restore/rollback checks compare each ordinary store to the independent
    # checkpoint. If both ordinary stores are behind, classify the floor first.
    tbfw_behind = tbfw_head["sequence"] < checkpoint_head["sequence"]
    witness_behind = witness_head["sequence"] < checkpoint_head["sequence"]
    if tbfw_behind:
        return _result(
            "ROLLBACK_DETECTED",
            "TRUST_FLOOR_ROLLBACK_DETECTED",
            floor_head,
            fail_closed=True,
            write_frozen=True,
        )
    if witness_behind:
        return _result(
            "ROLLBACK_DETECTED",
            "TRUST_WITNESS_ROLLBACK_DETECTED",
            floor_head,
            fail_closed=True,
            write_frozen=True,
        )
    if not _same_head(tbfw_head, witness_head):
        return _result(
            "DIVERGENCE",
            "TRUST_WITNESS_DIVERGENCE",
            floor_head,
            fail_closed=True,
            write_frozen=True,
        )

    if not env["monitorQuorumAvailable"] or not env["monitorQuorumIndependent"]:
        return _result(
            "FRESHNESS_PROOF_UNAVAILABLE",
            "TRUST_BUNDLE_VERSION_UNKNOWN",
            floor_head,
            fail_closed=True,
            write_frozen=True,
        )

    # Durable request identity is resolved before ordinary version comparison.
    prior = input_data.get("priorRequest")
    retry = input_data.get("retry")
    if retry is not None:
        if prior is None:
            return _result(
                "FRESHNESS_PROOF_UNAVAILABLE",
                "TRUST_BUNDLE_VERSION_UNKNOWN",
                floor_head,
                fail_closed=True,
                write_frozen=True,
            )
        if (
            retry["requestId"] != input_data["requestId"]
            or retry["requestDigest"] != input_data["requestDigest"]
            or prior["requestId"] != retry["requestId"]
            or prior["requestDigest"] != retry["requestDigest"]
        ):
            return _result(
                "REQUEST_ID_COLLISION",
                "REQUEST_ID_REUSE_WITH_DIFFERENT_BYTES",
                tbfw_head,
            )
        heads_agree = (
            _same_head(tbfw_head, witness_head)
            and _same_head(tbfw_head, checkpoint_head)
        )
        if (
            heads_agree
            and prior["sequence"] == tbfw_head["sequence"]
            and prior["bundleVersion"] == tbfw_head["version"]
            and prior["eventDigest"] == tbfw_head["eventDigest"]
        ):
            return _result(
                "IDEMPOTENT_RETRY",
                "NONE",
                tbfw_head,
                mutation_count=1,
                fail_closed=False,
                write_frozen=False,
                afterCommitStatus="WITNESSED",
                additionalRetryMutationCount=0,
                sameReceipt=True,
            )
        if (
            heads_agree
            and tbfw_head["sequence"] > prior["sequence"]
            and tbfw_head["predecessorEventDigest"] == prior["eventDigest"]
        ):
            return _result(
                "COMMITTED_SUPERSEDED",
                "ORIGINAL_RECEIPT_SUPERSEDED_BY_VERIFIED_NEWER_HEAD",
                tbfw_head,
                fail_closed=True,
                write_frozen=False,
                afterCommitStatus="WITNESSED",
                sameReceipt=True,
                additionalRetryMutationCount=0,
            )
        return _result(
            "FRESHNESS_PROOF_UNAVAILABLE",
            "TRUST_BUNDLE_VERSION_UNKNOWN",
            floor_head,
            fail_closed=True,
            write_frozen=True,
        )
    if prior is not None and prior["requestId"] == input_data["requestId"]:
        if prior["requestDigest"] != input_data["requestDigest"]:
            return _result(
                "REQUEST_ID_COLLISION",
                "REQUEST_ID_REUSE_WITH_DIFFERENT_BYTES",
                tbfw_head,
            )
        if (
            tbfw_head["sequence"] > prior["sequence"]
            and tbfw_head["predecessorEventDigest"] == prior["eventDigest"]
            and _same_head(tbfw_head, witness_head)
            and _same_head(tbfw_head, checkpoint_head)
        ):
            return _result(
                "COMMITTED_SUPERSEDED",
                "ORIGINAL_RECEIPT_SUPERSEDED_BY_VERIFIED_NEWER_HEAD",
                tbfw_head,
                fail_closed=True,
                write_frozen=False,
                afterCommitStatus="WITNESSED",
                sameReceipt=True,
                additionalRetryMutationCount=0,
            )

    # Equal-version semantics distinguish idempotency from equivocation.
    if candidate["version"] < checkpoint_head["version"]:
        return _result(
            "VERSION_ROLLBACK",
            "TRUST_BUNDLE_VERSION_ROLLBACK",
            floor_head,
        )
    if candidate["version"] == checkpoint_head["version"]:
        if candidate["payloadDigest"] == checkpoint_head["payloadDigest"]:
            return _result(
                "IDEMPOTENT",
                "NONE",
                floor_head,
                fail_closed=True,
                write_frozen=False,
                sameReceipt=True,
            )
        return _result(
            "VERSION_EQUIVOCATION",
            "TRUST_BUNDLE_VERSION_EQUIVOCATION",
            floor_head,
            fail_closed=True,
            write_frozen=True,
        )

    # A competing candidate is an explicit two-contender CAS schedule. The
    # stimulus identifies which contender wins; exactly one logical mutation
    # and one sequence advance are permitted.
    if "competingCandidate" in input_data:
        winner = env.get("raceWinner")
        if winner == "candidate":
            winner_candidate = candidate
        elif winner == "competingCandidate":
            winner_candidate = input_data["competingCandidate"]
        else:
            return _result(
                "FRESHNESS_PROOF_UNAVAILABLE",
                "TRUST_BUNDLE_VERSION_UNKNOWN",
                floor_head,
                fail_closed=True,
                write_frozen=True,
            )
        return _result(
            "CAS_CONFLICT",
            "TRUST_BUNDLE_HEAD_RACE",
            {
                **tbfw_head,
                "version": winner_candidate["version"],
                "payloadDigest": winner_candidate["payloadDigest"],
                "sequence": tbfw_head["sequence"] + 1,
            },
            mutation_count=1,
            fail_closed=False,
            write_frozen=False,
            winnerCount=1,
            loserOutcome="CAS_CONFLICT",
            afterCommitStatus="WITNESSED",
            winnerCandidate=winner,
            samePartitionSequenceAdvanceCount=1,
        )

    if not _same_head(input_data["expectedHead"], tbfw_head):
        return _result(
            "EXACT_HEAD_BINDING_REQUIRED",
            "TRUST_BUNDLE_REFERENCE_MISMATCH",
            floor_head,
        )

    committed_head = {
        **tbfw_head,
        "version": candidate["version"],
        "payloadDigest": candidate["payloadDigest"],
        "sequence": tbfw_head["sequence"] + 1,
        "predecessorEventDigest": tbfw_head["eventDigest"],
        "eventDigest": candidate["payloadDigest"],
    }
    return _result(
        "ACCEPTED",
        "NONE",
        committed_head,
        mutation_count=1,
        fail_closed=False,
        write_frozen=False,
        afterCommitStatus="WITNESSED",
    )
