"""Independent, pure-Python TBFW transition model.

This module models the post-cryptographic-verification state transition boundary.
It does not verify TBA signatures, monitor attestations, provider independence,
or production restore resistance. It intentionally imports no adapter code.
"""
from __future__ import annotations

from copy import deepcopy
from hashlib import sha256
import json


def _canonical(value: object) -> bytes:
    return json.dumps(
        value, ensure_ascii=False, sort_keys=True,
        separators=(",", ":"), allow_nan=False,
    ).encode("utf-8")


def _digest(domain: str, value: object) -> str:
    return sha256(domain.encode("ascii") + b"\x00" + _canonical(value)).hexdigest()


def initial_state(head: dict, checkpoint_proof_digest: str) -> dict:
    """Return a fresh verified state for one exact partition."""
    return {
        "verified_head": deepcopy(head),
        "checkpoint_proof_digest": checkpoint_proof_digest,
        "requests": {},
        "pending": None,
        "write_frozen": False,
    }


def _result(state: dict, outcome: str, mutation_count: int = 0, **extra: object) -> dict:
    return {
        "outcome": outcome,
        "logical_mutation_count": mutation_count,
        "authorization_allowed": False,
        "state": state,
        **extra,
    }


def advance(state: dict, request: dict, evidence: dict) -> dict:
    """Evaluate one request and return a new state plus a stable classification.

    'evidence' is supplied by independently implemented cryptographic and
    operational verifiers. Missing evidence is never treated as positive.
    """
    next_state = deepcopy(state)
    head = next_state["verified_head"]
    candidate = request["candidate"]

    if not evidence.get("independence_ok", False):
        return _result(next_state, "INDEPENDENCE_GATE_FAILED", fail_closed=True)
    if not evidence.get("authority_pinned", False):
        return _result(next_state, "AUTHORITY_UNPINNED", fail_closed=True)
    if not evidence.get("signature_valid", False):
        return _result(next_state, "SIGNATURE_INVALID", fail_closed=True)
    if not evidence.get("scope_policy_match", False):
        return _result(next_state, "SCOPE_POLICY_MISMATCH", fail_closed=True)
    if not evidence.get("floor_available", False):
        return _result(next_state, "FLOOR_UNAVAILABLE", fail_closed=True)
    if not evidence.get("freshness_proven", False):
        return _result(next_state, "FRESHNESS_PROOF_UNAVAILABLE", fail_closed=True)
    if evidence.get("divergence", False):
        next_state["write_frozen"] = True
        return _result(next_state, "DIVERGENCE", fail_closed=True)
    if evidence.get("rollback_detected", False):
        next_state["write_frozen"] = True
        return _result(next_state, "ROLLBACK_DETECTED", fail_closed=True)

    recovery_target = request.get("recoveryTarget")
    if recovery_target is not None and (
        recovery_target["version"] < head["version"]
        or recovery_target["sequence"] < head["sequence"]
    ):
        return _result(next_state, "RECOVERY_DECREMENT_REJECTED", fail_closed=True)

    request_id = request["requestId"]
    request_digest = request["requestDigest"]
    prior = next_state["requests"].get(request_id)
    if prior is not None:
        if prior["request_digest"] != request_digest:
            return _result(
                next_state, "REQUEST_ID_COLLISION", same_receipt=False,
                verified_current_head=True, fail_closed=True,
            )
        if head["sequence"] > prior["receipt"]["head"]["sequence"]:
            return _result(
                next_state, "COMMITTED_SUPERSEDED",
                same_receipt=True, original_receipt=deepcopy(prior["receipt"]),
                current_head=deepcopy(head),
                after_commit_status=prior["receipt"].get("status"),
                original_receipt_preserved=True, verified_current_head=True,
                fail_closed=False,
            )
        return _result(
            next_state, "IDEMPOTENT_RETRY", same_receipt=True,
            original_receipt=deepcopy(prior["receipt"]),
            after_commit_status=prior["receipt"].get("status"),
            verified_current_head=True, fail_closed=False,
        )

    pending = next_state["pending"]
    if pending is not None:
        if pending["request_id"] != request_id or pending["request_digest"] != request_digest:
            return _result(next_state, "COMMITTED_UNWITNESSED", fail_closed=True,
                           partition_write_frozen=True)
        if evidence.get("monitor_event_digest") == pending["head"]["eventDigest"]:
            proof_digest = evidence.get("monitor_proof_digest")
            if not evidence.get("monitor_proof_valid", False) or not (
                isinstance(proof_digest, str)
                and len(proof_digest) == 64
                and all(char in "0123456789abcdef" for char in proof_digest)
            ):
                return _result(next_state, "COMMITTED_UNWITNESSED", fail_closed=True,
                               partition_write_frozen=True)
            next_state["verified_head"] = deepcopy(pending["head"])
            next_state["checkpoint_proof_digest"] = evidence["monitor_proof_digest"]
            witnessed_receipt = deepcopy(pending["receipt"])
            witnessed_receipt["status"] = "WITNESSED"
            next_state["requests"][request_id] = {
                "request_digest": request_digest, "receipt": witnessed_receipt
            }
            next_state["pending"] = None
            next_state["write_frozen"] = False
            return _result(next_state, "IDEMPOTENT_RETRY", same_receipt=True,
                           reconciled=True, after_commit_status="WITNESSED",
                           verified_current_head=True, fail_closed=False)
        if evidence.get("monitor_event_digest") == pending["predecessor_event_digest"]:
            return _result(next_state, "COMMITTED_UNWITNESSED", fail_closed=True,
                           partition_write_frozen=True)
        next_state["write_frozen"] = True
        return _result(next_state, "DIVERGENCE", fail_closed=True)

    if next_state["write_frozen"]:
        return _result(next_state, "UNKNOWN", fail_closed=True)

    if request["partition"] != {
        key: head[key] for key in ("authorityId", "protocol", "registryId", "trustDomain", "policyId")
    }:
        return _result(next_state, "SCOPE_POLICY_MISMATCH", fail_closed=True)

    if request["expectedHead"] != head or request["expectedCheckpointProofDigest"] != next_state["checkpoint_proof_digest"]:
        return _result(next_state, "CAS_CONFLICT", fail_closed=True)

    rotation_reference = request.get("rotationReference")
    if rotation_reference is not None and (
        rotation_reference["bundleVersion"] != head["version"]
        or rotation_reference["bundleDigest"] != head["payloadDigest"]
    ):
        return _result(next_state, "EXACT_HEAD_BINDING_REQUIRED", fail_closed=True)

    if evidence.get("revoked_key", False):
        return _result(next_state, "REVOKED_KEY_REJECTED", fail_closed=True)

    if candidate["version"] < head["version"]:
        return _result(next_state, "VERSION_ROLLBACK", fail_closed=True)
    if candidate["version"] == head["version"]:
        if candidate["payloadDigest"] == head["payloadDigest"]:
            # The request ID is new and has no committed receipt. Do not
            # misrepresent an unchanged head as a replay of a prior request.
            if evidence.get("head_witnessed", False):
                return _result(
                    next_state, "IDEMPOTENT", same_receipt=True,
                    after_commit_status="WITNESSED", verified_current_head=True,
                    fail_closed=False,
                )
            return _result(
                next_state, "IDEMPOTENT_NO_RECEIPT",
                same_receipt=False, fail_closed=False,
            )
        next_state["write_frozen"] = True
        return _result(next_state, "VERSION_EQUIVOCATION", fail_closed=True)

    event = {
        "partition": request["partition"],
        "version": candidate["version"],
        "payloadDigest": candidate["payloadDigest"],
        "sequence": head["sequence"] + 1,
        "predecessorEventDigest": head["eventDigest"],
        "requestId": request_id,
        "requestDigest": request_digest,
    }
    # Deliberately non-normative model identity. The real adapter uses
    # MBREG1-TBFW-EVENT-V1 over its full signed event base. This oracle's
    # REFERENCE-EVENT domain must never be treated as a protocol digest or
    # used for byte-for-byte adapter parity; it isolates transition semantics.
    event_digest = _digest("MBREG1-TBFW-REFERENCE-EVENT-V1", event)
    new_head = {
        **request["partition"],
        "version": candidate["version"],
        "payloadDigest": candidate["payloadDigest"],
        "sequence": head["sequence"] + 1,
        "predecessorEventDigest": head["eventDigest"],
        "eventDigest": event_digest,
    }
    receipt = {
        "requestId": request_id,
        "requestDigest": request_digest,
        "head": deepcopy(new_head),
        "status": "WITNESSED",
    }

    if not evidence.get("monitor_available", False):
        receipt["status"] = "COMMITTED_UNWITNESSED"
        next_state["pending"] = {
            "request_id": request_id,
            "request_digest": request_digest,
            "head": deepcopy(new_head),
            "receipt": deepcopy(receipt),
            "predecessor_event_digest": head["eventDigest"],
        }
        next_state["write_frozen"] = True
        return _result(next_state, "COMMITTED_UNWITNESSED", 1,
                       after_commit_status="COMMITTED_UNWITNESSED",
                       partition_write_frozen=True, verified_current_head=False,
                       fail_closed=True)

    proof_digest = evidence.get("monitor_proof_digest")
    if not evidence.get("monitor_proof_valid", False) or not (
        isinstance(proof_digest, str)
        and len(proof_digest) == 64
        and all(char in "0123456789abcdef" for char in proof_digest)
    ):
        next_state["pending"] = {
            "request_id": request_id,
            "request_digest": request_digest,
            "head": deepcopy(new_head),
            "receipt": deepcopy(receipt),
            "predecessor_event_digest": head["eventDigest"],
        }
        next_state["write_frozen"] = True
        return _result(next_state, "COMMITTED_UNWITNESSED", 1,
                       after_commit_status="COMMITTED_UNWITNESSED",
                       partition_write_frozen=True, verified_current_head=False)

    next_state["verified_head"] = deepcopy(new_head)
    next_state["checkpoint_proof_digest"] = proof_digest
    next_state["requests"][request_id] = {
        "request_digest": request_digest, "receipt": deepcopy(receipt)
    }
    return _result(next_state, "ACCEPTED", 1, receipt=receipt,
                   after_commit_status="WITNESSED", fail_closed=False)
