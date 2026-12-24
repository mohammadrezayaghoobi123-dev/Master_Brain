"""SQLite transaction primitive for the MBREG1 TBFW Python test adapter.

This module enforces local atomicity only. It does NOT verify TBA signatures,
TBFW event signatures, monitor-quorum attestations, or provider restore safety.
Callers must verify those trust-boundary inputs before invoking this store.
"""
from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path
from typing import Any


_DIGEST = re.compile(r"^[0-9a-f]{64}$")
_MAX_SAFE_INT = 2**53 - 1


def _is_safe_int(value: Any) -> bool:
    return type(value) is int and 0 <= value <= _MAX_SAFE_INT


def _canonical(value: Any) -> str:
    return json.dumps(
        value, ensure_ascii=False, sort_keys=True,
        separators=(",", ":"), allow_nan=False,
    )


_PARTITION_FIELDS = {"authorityId", "protocol", "registryId", "trustDomain", "policyId"}
_IDENTIFIER = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_HEAD_FIELDS = {"version", "sequence", "payloadDigest", "predecessorEventDigest", "eventDigest"}


def _partition_key(partition: dict[str, Any]) -> str:
    if (not isinstance(partition, dict) or set(partition) != _PARTITION_FIELDS or
            partition.get("protocol") != "MBREG1" or
            any(not isinstance(partition[key], str) or not _IDENTIFIER.fullmatch(partition[key])
                for key in _PARTITION_FIELDS - {"protocol"})):
        raise StoreError("INVALID_PARTITION")
    return _canonical(partition)


def _validate_full_head(partition: dict[str, Any], head: dict[str, Any]) -> None:
    if not isinstance(head, dict) or set(head) != (_PARTITION_FIELDS | _HEAD_FIELDS):
        raise StoreError("INVALID_HEAD_SHAPE")
    if any(head.get(key) != partition[key] for key in _PARTITION_FIELDS):
        raise StoreError("HEAD_PARTITION_MISMATCH")
    if not _is_safe_int(head.get("sequence")):
        raise StoreError("INVALID_HEAD_SEQUENCE")
    if not _is_safe_int(head.get("version")) or head["version"] < 1:
        raise StoreError("INVALID_HEAD_VERSION")
    _digest(head.get("payloadDigest"), "payload_digest")
    _digest(head.get("predecessorEventDigest"), "predecessor_event_digest")
    _digest(head.get("eventDigest"), "event_digest")


def _validate_event(event: dict[str, Any]) -> None:
    if not isinstance(event, dict) or set(event) != _HEAD_FIELDS:
        raise StoreError("INVALID_EVENT_SHAPE")
    if not _is_safe_int(event.get("sequence")):
        raise StoreError("INVALID_NEXT_SEQUENCE")
    if not _is_safe_int(event.get("version")) or event["version"] < 1:
        raise StoreError("INVALID_NEXT_VERSION")
    _digest(event.get("payloadDigest"), "payload_digest")
    _digest(event.get("predecessorEventDigest"), "predecessor_event_digest")
    _digest(event.get("eventDigest"), "event_digest")



def _validate_protocol_event(event: dict[str, Any], partition: dict[str, Any]) -> None:
    fields = {
        "partition", "version", "payloadDigest", "sequence", "predecessorEventDigest",
        "requestId", "requestDigest", "tbaKeyId", "tbaSignatureDigest", "tbfwKeyId",
        "eventDigest", "tbfwSignature",
    }
    if not isinstance(event, dict) or set(event) != fields:
        raise StoreError("INVALID_EVENT_SHAPE")
    if event.get("partition") != partition:
        raise StoreError("HEAD_PARTITION_MISMATCH")
    if not _is_safe_int(event.get("sequence")) or event["sequence"] < 1:
        raise StoreError("INVALID_NEXT_SEQUENCE")
    if not _is_safe_int(event.get("version")) or event["version"] < 1:
        raise StoreError("INVALID_NEXT_VERSION")
    for field in ("payloadDigest", "predecessorEventDigest", "requestDigest",
                  "tbaSignatureDigest", "eventDigest"):
        _digest(event.get(field), field)
    for field in ("requestId", "tbaKeyId", "tbfwKeyId"):
        value = event.get(field)
        if not isinstance(value, str) or not value or value != value.strip():
            raise StoreError("INVALID_EVENT_IDENTITY")
    signature = event.get("tbfwSignature")
    if (not isinstance(signature, dict) or
            set(signature) != {"keyId", "algorithm", "signature"} or
            signature.get("keyId") != event["tbfwKeyId"] or
            signature.get("algorithm") != "Ed25519" or
            not isinstance(signature.get("signature"), str) or
            not re.fullmatch(r"[A-Za-z0-9_-]{86}", signature["signature"])):
        raise StoreError("INVALID_EVENT_SIGNATURE_METADATA")


def _digest(value: str, field: str) -> None:
    if not isinstance(value, str) or not _DIGEST.fullmatch(value):
        raise StoreError("INVALID_" + field.upper())


class StoreError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class SQLiteTBFWStore:
    """Linearizable per-database CAS using SQLite BEGIN IMMEDIATE."""

    def __init__(self, database: str | Path):
        self.database = str(database)
        self._connection = sqlite3.connect(
            self.database, timeout=10, isolation_level=None,
            check_same_thread=False,
        )
        self._connection.row_factory = sqlite3.Row
        self._connection.execute("PRAGMA busy_timeout = 10000")
        if self.database != ":memory:":
            self._connection.execute("PRAGMA journal_mode = WAL")
            self._connection.execute("PRAGMA synchronous = FULL")
        self._connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS tbfw_heads (
                partition_key TEXT PRIMARY KEY,
                head_json TEXT NOT NULL,
                state TEXT NOT NULL CHECK(state IN ('WITNESSED','COMMITTED_UNWITNESSED')),
                checkpoint_proof_digest TEXT
            );
            CREATE TABLE IF NOT EXISTS tbfw_requests (
                partition_key TEXT NOT NULL,
                request_id TEXT NOT NULL,
                request_digest TEXT NOT NULL,
                receipt_json TEXT NOT NULL,
                PRIMARY KEY(partition_key, request_id)
            );
            CREATE TABLE IF NOT EXISTS tbfw_pending (
                partition_key TEXT PRIMARY KEY,
                pending_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tbfw_partition_state (
                partition_key TEXT PRIMARY KEY,
                frozen INTEGER NOT NULL CHECK(frozen IN (0,1)),
                freeze_reason TEXT
            );
            """
        )

    def close(self) -> None:
        self._connection.close()

    def install_verified_genesis(
        self, partition: dict[str, Any], head: dict[str, Any],
        checkpoint_proof_digest: str,
    ) -> None:
        """Install only after caller independently verifies the pinned genesis proof."""
        _digest(checkpoint_proof_digest, "checkpoint_proof_digest")
        key = _partition_key(partition)
        _validate_full_head(partition, head)
        encoded = _canonical(head)
        with self._connection:
            try:
                self._connection.execute(
                    "INSERT INTO tbfw_heads VALUES (?, ?, 'WITNESSED', ?)",
                    (key, encoded, checkpoint_proof_digest),
                )
            except sqlite3.IntegrityError as exc:
                raise StoreError("GENESIS_ALREADY_INSTALLED") from exc

    def read_head(self, partition: dict[str, Any]) -> dict[str, Any]:
        row = self._connection.execute(
            "SELECT head_json,state,checkpoint_proof_digest FROM tbfw_heads WHERE partition_key=?",
            (_partition_key(partition),),
        ).fetchone()
        if row is None or row["state"] != "WITNESSED":
            return {"status": "UNKNOWN", "head": None}
        return {
            "status": "VERIFIED_HEAD",
            "head": json.loads(row["head_json"]),
            "checkpointProofDigest": row["checkpoint_proof_digest"],
        }


    def read_pending(self, partition: dict[str, Any]) -> dict[str, Any]:
        """Return crash-recovery material, explicitly not a trusted/verified head."""
        key = _partition_key(partition)
        row = self._connection.execute(
            "SELECT head_json,state FROM tbfw_heads WHERE partition_key=?", (key,)
        ).fetchone()
        if row is None or row["state"] != "COMMITTED_UNWITNESSED":
            return {"status": "NO_PENDING_EVENT"}
        head = json.loads(row["head_json"])
        requests = self._connection.execute(
            "SELECT request_id,request_digest,receipt_json FROM tbfw_requests "
            "WHERE partition_key=?", (key,)
        ).fetchall()
        for request in requests:
            receipt = json.loads(request["receipt_json"])
            if receipt.get("event", {}).get("eventDigest") == head.get("eventDigest"):
                return {
                    "status": "PENDING_UNWITNESSED",
                    "head": head,
                    "requestId": request["request_id"],
                    "requestDigest": request["request_digest"],
                }
        raise StoreError("PENDING_REQUEST_RECORD_MISSING")

    def commit_pending(
        self, partition: dict[str, Any], expected_head: dict[str, Any],
        expected_checkpoint_proof_digest: str,
        request_id: str, request_digest: str, event: dict[str, Any],
    ) -> dict[str, Any]:
        """Atomically reserve one event; it remains non-authoritative until witnessed."""
        if not isinstance(partition, dict) or not isinstance(expected_head, dict) or not isinstance(event, dict):
            raise StoreError("INVALID_OBJECT_INPUT")
        if not isinstance(request_id, str) or not request_id:
            raise StoreError("INVALID_REQUEST_ID")
        _digest(request_digest, "request_digest")
        _digest(expected_checkpoint_proof_digest, "checkpoint_proof_digest")
        key = _partition_key(partition)
        _validate_full_head(partition, expected_head)
        _validate_event(event)
        expected = _canonical(expected_head)
        full_head = {**partition, **event}
        event_json = _canonical(full_head)
        db = self._connection
        db.execute("BEGIN IMMEDIATE")
        try:
            prior = db.execute(
                "SELECT request_digest,receipt_json FROM tbfw_requests "
                "WHERE partition_key=? AND request_id=?",
                (key, request_id),
            ).fetchone()
            if prior is not None:
                if prior["request_digest"] != request_digest:
                    raise StoreError("REQUEST_ID_COLLISION")
                db.execute("COMMIT")
                return json.loads(prior["receipt_json"])

            current = db.execute(
                "SELECT head_json,state,checkpoint_proof_digest FROM tbfw_heads WHERE partition_key=?",
                (key,),
            ).fetchone()
            if current is None or current["state"] != "WITNESSED":
                raise StoreError("FLOOR_UNAVAILABLE")
            if (current["head_json"] != expected or
                    current["checkpoint_proof_digest"] != expected_checkpoint_proof_digest):
                raise StoreError("CAS_CONFLICT")

            current_head = json.loads(current["head_json"])
            if (not _is_safe_int(event.get("sequence")) or
                    event.get("sequence") != current_head.get("sequence", -1) + 1):
                raise StoreError("INVALID_NEXT_SEQUENCE")
            if (not _is_safe_int(event.get("version")) or
                    event["version"] <= current_head.get("version", 0)):
                raise StoreError("INVALID_NEXT_VERSION")
            if event.get("predecessorEventDigest") != current_head.get("eventDigest"):
                raise StoreError("INVALID_PREDECESSOR")

            receipt = {
                "status": "COMMITTED_UNWITNESSED",
                "requestId": request_id,
                "requestDigest": request_digest,
                "event": event,
            }
            db.execute(
                "UPDATE tbfw_heads SET head_json=?,state='COMMITTED_UNWITNESSED' "
                "WHERE partition_key=?",
                (event_json, key),
            )
            db.execute(
                "INSERT INTO tbfw_requests VALUES (?, ?, ?, ?)",
                (key, request_id, request_digest, _canonical(receipt)),
            )
            db.execute("COMMIT")
            return receipt
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise

    def attach_verified_checkpoint(
        self, partition: dict[str, Any], event_digest: str,
        checkpoint_proof_digest: str,
    ) -> dict[str, Any]:
        """Finalize only after caller independently verifies the exact monitor proof."""
        _digest(event_digest, "event_digest")
        _digest(checkpoint_proof_digest, "checkpoint_proof_digest")
        key = _partition_key(partition)
        db = self._connection
        db.execute("BEGIN IMMEDIATE")
        try:
            row = db.execute(
                "SELECT head_json,state FROM tbfw_heads WHERE partition_key=?",
                (key,),
            ).fetchone()
            if row is None or row["state"] != "COMMITTED_UNWITNESSED":
                raise StoreError("NO_PENDING_EVENT")
            head = json.loads(row["head_json"])
            if head.get("eventDigest") != event_digest:
                raise StoreError("PENDING_EVENT_MISMATCH")
            db.execute(
                "UPDATE tbfw_heads SET state='WITNESSED',checkpoint_proof_digest=? "
                "WHERE partition_key=?",
                (checkpoint_proof_digest, key),
            )
            db.execute("COMMIT")
            return {"status": "WITNESSED", "head": head}
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise

    def load(self, partition: dict[str, Any]) -> dict[str, Any]:
        """Return one transactionally consistent Security Engine store snapshot.

        Head, request ledger, pending recovery data, and freeze state must all
        describe the same database instant, even while another connection
        finalizes a witness receipt.
        """
        key = _partition_key(partition)
        self._connection.execute("BEGIN")
        try:
            row = self._connection.execute(
                "SELECT head_json,state,checkpoint_proof_digest FROM tbfw_heads WHERE partition_key=?",
                (key,),
            ).fetchone()
            if row is None:
                raise StoreError("FLOOR_UNAVAILABLE")
            _digest(row["checkpoint_proof_digest"], "checkpoint_proof_digest")
            stored_head = json.loads(row["head_json"])
            head_state = row["state"]
            is_witnessed = head_state == "WITNESSED"
            requests: dict[str, Any] = {}
            for item in self._connection.execute(
                "SELECT request_id,request_digest,receipt_json FROM tbfw_requests WHERE partition_key=?",
                (key,),
            ).fetchall():
                stored = json.loads(item["receipt_json"])
                logical_receipt = stored.get("receipt") if isinstance(stored.get("receipt"), dict) else stored
                requests[item["request_id"]] = {
                    "requestDigest": item["request_digest"],
                    "status": stored.get("status"),
                    "receipt": logical_receipt,
                }
            pending_row = self._connection.execute(
                "SELECT pending_json FROM tbfw_pending WHERE partition_key=?", (key,)
            ).fetchone()
            state_row = self._connection.execute(
                "SELECT frozen,freeze_reason FROM tbfw_partition_state WHERE partition_key=?",
                (key,),
            ).fetchone()
            snapshot = {
                # Never expose an unwitnessed reservation as the current head.
                "head": stored_head if is_witnessed else None,
                "headStatus": "VERIFIED_HEAD" if is_witnessed else "UNKNOWN",
                "headState": head_state,
                "unwitnessedHead": None if is_witnessed else stored_head,
                "checkpointProofDigest": row["checkpoint_proof_digest"] if is_witnessed else None,
                "predecessorCheckpointProofDigest": None if is_witnessed else row["checkpoint_proof_digest"],
                "requests": requests,
                "pending": json.loads(pending_row["pending_json"]) if pending_row else None,
                "frozen": bool(state_row["frozen"]) if state_row else False,
                "freezeReason": state_row["freeze_reason"] if state_row else None,
            }
            self._connection.execute("COMMIT")
            return snapshot
        except Exception:
            if self._connection.in_transaction:
                self._connection.execute("ROLLBACK")
            raise

    def compare_and_swap(
        self, partition: dict[str, Any], expected_head: dict[str, Any],
        expected_proof_digest: str, event: dict[str, Any],
        request_id: str, request_digest: str,
    ) -> bool:
        """Implement the Security Engine TbfwStore atomic reservation contract."""
        if not isinstance(partition, dict) or not isinstance(expected_head, dict) or not isinstance(event, dict):
            raise StoreError("INVALID_OBJECT_INPUT")
        if not isinstance(request_id, str) or not request_id or request_id != request_id.strip():
            raise StoreError("INVALID_REQUEST_ID")
        _digest(request_digest, "request_digest")
        _digest(expected_proof_digest, "checkpoint_proof_digest")
        key = _partition_key(partition)
        _validate_full_head(partition, expected_head)
        _validate_protocol_event(event, partition)
        if event["requestId"] != request_id or event["requestDigest"] != request_digest:
            raise StoreError("EVENT_REQUEST_BINDING_MISMATCH")
        db = self._connection
        db.execute("BEGIN IMMEDIATE")
        try:
            prior = db.execute(
                "SELECT request_digest FROM tbfw_requests WHERE partition_key=? AND request_id=?",
                (key, request_id),
            ).fetchone()
            if prior is not None:
                if prior["request_digest"] != request_digest:
                    raise StoreError("REQUEST_ID_COLLISION")
                db.execute("COMMIT")
                return False
            current = db.execute(
                "SELECT head_json,state,checkpoint_proof_digest FROM tbfw_heads WHERE partition_key=?",
                (key,),
            ).fetchone()
            if current is None:
                raise StoreError("FLOOR_UNAVAILABLE")
            if current["head_json"] != _canonical(expected_head) or current["checkpoint_proof_digest"] != expected_proof_digest:
                # A stale expected tuple is an ordinary CAS conflict even
                # when a competing writer has reserved an unwitnessed head.
                db.execute("ROLLBACK")
                return False
            if current["state"] != "WITNESSED":
                raise StoreError("FLOOR_UNAVAILABLE")
            frozen = db.execute(
                "SELECT frozen FROM tbfw_partition_state WHERE partition_key=?", (key,)
            ).fetchone()
            if frozen is not None and frozen["frozen"]:
                raise StoreError("PARTITION_FROZEN")
            current_head = json.loads(current["head_json"])
            if event["sequence"] != current_head["sequence"] + 1:
                raise StoreError("INVALID_NEXT_SEQUENCE")
            if event["version"] <= current_head["version"]:
                raise StoreError("INVALID_NEXT_VERSION")
            if event["predecessorEventDigest"] != current_head["eventDigest"]:
                raise StoreError("INVALID_PREDECESSOR")
            head = {
                **partition,
                "version": event["version"],
                "payloadDigest": event["payloadDigest"],
                "sequence": event["sequence"],
                "predecessorEventDigest": event["predecessorEventDigest"],
                "eventDigest": event["eventDigest"],
            }
            receipt = {
                "receiptId": event["eventDigest"],
                "event": event,
                "status": "COMMITTED_UNWITNESSED",
            }
            pending = {
                "event": event,
                "requestId": request_id,
                "requestDigest": request_digest,
                "expectedHead": expected_head,
                "expectedCheckpointProofDigest": expected_proof_digest,
                "status": "COMMITTED_UNWITNESSED",
                "receipt": receipt,
            }
            db.execute(
                "UPDATE tbfw_heads SET head_json=?,state='COMMITTED_UNWITNESSED' WHERE partition_key=?",
                (_canonical(head), key),
            )
            db.execute(
                "INSERT INTO tbfw_requests VALUES (?, ?, ?, ?)",
                (key, request_id, request_digest, _canonical({
                    "requestId": request_id, "requestDigest": request_digest,
                    "status": "COMMITTED_UNWITNESSED", "receipt": receipt,
                    "event": event,
                })),
            )
            db.execute(
                "INSERT INTO tbfw_pending VALUES (?, ?)",
                (key, _canonical(pending)),
            )
            db.execute("COMMIT")
            return True
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise

    def mark_witnessed(
        self, partition: dict[str, Any], request_id: str,
        event_digest: str, proof: dict[str, Any],
    ) -> bool:
        """Atomically attach the verified proof and finalize the pending request."""
        if not isinstance(request_id, str) or not request_id:
            raise StoreError("INVALID_REQUEST_ID")
        _digest(event_digest, "event_digest")
        if not isinstance(proof, dict):
            raise StoreError("INVALID_MONITOR_PROOF")
        proof_digest = proof.get("proofDigest")
        _digest(proof_digest, "monitor_proof_digest")
        key = _partition_key(partition)
        db = self._connection
        db.execute("BEGIN IMMEDIATE")
        try:
            row = db.execute(
                "SELECT head_json,state FROM tbfw_heads WHERE partition_key=?", (key,)
            ).fetchone()
            pending_row = db.execute(
                "SELECT pending_json FROM tbfw_pending WHERE partition_key=?", (key,)
            ).fetchone()
            if row is None or row["state"] != "COMMITTED_UNWITNESSED" or pending_row is None:
                raise StoreError("NO_PENDING_EVENT")
            pending = json.loads(pending_row["pending_json"])
            event = pending["event"]
            if pending["requestId"] != request_id or event["eventDigest"] != event_digest:
                raise StoreError("PENDING_EVENT_MISMATCH")
            if (proof.get("eventDigest") != event_digest or
                    proof.get("sequence") != event["sequence"] or
                    proof.get("partition") != partition):
                raise StoreError("MONITOR_PROOF_BINDING_MISMATCH")
            head = json.loads(row["head_json"])
            if head["eventDigest"] != event_digest:
                raise StoreError("PENDING_EVENT_MISMATCH")
            request_row = db.execute(
                "SELECT request_digest,receipt_json FROM tbfw_requests WHERE partition_key=? AND request_id=?",
                (key, request_id),
            ).fetchone()
            if request_row is None or request_row["request_digest"] != pending["requestDigest"]:
                raise StoreError("PENDING_REQUEST_RECORD_MISSING")
            stored = json.loads(request_row["receipt_json"])
            receipt = stored.get("receipt")
            if not isinstance(receipt, dict) or receipt.get("event") != event:
                raise StoreError("PENDING_RECEIPT_MISMATCH")
            receipt = {**receipt, "status": "WITNESSED", "monitorProof": proof}
            stored.update({"status": "WITNESSED", "receipt": receipt})
            db.execute(
                "UPDATE tbfw_heads SET state='WITNESSED',checkpoint_proof_digest=? WHERE partition_key=?",
                (proof_digest, key),
            )
            db.execute(
                "UPDATE tbfw_requests SET receipt_json=? WHERE partition_key=? AND request_id=?",
                (_canonical(stored), key, request_id),
            )
            db.execute("DELETE FROM tbfw_pending WHERE partition_key=?", (key,))
            db.execute(
                "INSERT INTO tbfw_partition_state(partition_key,frozen,freeze_reason) VALUES (?,0,NULL) "
                "ON CONFLICT(partition_key) DO UPDATE SET frozen=0,freeze_reason=NULL",
                (key,),
            )
            db.execute("COMMIT")
            return True
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise

    def freeze(self, partition: dict[str, Any], reason: str) -> None:
        """Persist a fail-closed partition freeze and its diagnostic reason."""
        key = _partition_key(partition)
        if not isinstance(reason, str) or not reason or reason != reason.strip():
            raise StoreError("INVALID_FREEZE_REASON")
        with self._connection:
            self._connection.execute(
                "INSERT INTO tbfw_partition_state(partition_key,frozen,freeze_reason) VALUES (?,1,?) "
                "ON CONFLICT(partition_key) DO UPDATE SET frozen=1,freeze_reason=excluded.freeze_reason",
                (key, reason),
            )
