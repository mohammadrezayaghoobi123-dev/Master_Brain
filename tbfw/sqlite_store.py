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
                "UPDATE tbfw_heads SET head_json=?,state='COMMITTED_UNWITNESSED',"
                "checkpoint_proof_digest=NULL WHERE partition_key=?",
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
