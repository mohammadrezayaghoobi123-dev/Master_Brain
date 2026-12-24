import { DatabaseSync } from "node:sqlite";

const DIGEST = /^[0-9a-f]{64}(?![\s\S])/;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}(?![\s\S])/;
const PARTITION_FIELDS = ["authorityId", "protocol", "registryId", "trustDomain", "policyId"];
const HEAD_FIELDS = ["version", "sequence", "payloadDigest", "predecessorEventDigest", "eventDigest"];

export class TBFWStoreError extends Error {
  constructor(code) { super(code); this.name = "TBFWStoreError"; this.code = code; }
}

function canonical(value) {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new TBFWStoreError("INVALID_CANONICAL_NUMBER");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}
function requireDigest(value, field) {
  if (typeof value !== "string" || !DIGEST.test(value)) throw new TBFWStoreError("INVALID_" + field.toUpperCase());
}
function requireObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TBFWStoreError("INVALID_OBJECT_INPUT");
}
function partitionKey(partition) {
  requireObject(partition);
  const keys = Object.keys(partition).sort();
  if (keys.join("|") !== [...PARTITION_FIELDS].sort().join("|") ||
      partition.protocol !== "MBREG1" ||
      PARTITION_FIELDS.some(k => k !== "protocol" &&
        (typeof partition[k] !== "string" || !IDENTIFIER.test(partition[k])))) {
    throw new TBFWStoreError("INVALID_PARTITION");
  }
  return canonical(partition);
}
function safeInteger(value) { return Number.isSafeInteger(value) && !Object.is(value, -0); }
function validateFullHead(partition, head) {
  requireObject(head);
  const expected = [...PARTITION_FIELDS, ...HEAD_FIELDS].sort();
  if (Object.keys(head).sort().join("|") !== expected.join("|")) throw new TBFWStoreError("INVALID_HEAD_SHAPE");
  if (PARTITION_FIELDS.some(key => head[key] !== partition[key])) throw new TBFWStoreError("HEAD_PARTITION_MISMATCH");
  if (!safeInteger(head.sequence) || head.sequence < 0) throw new TBFWStoreError("INVALID_HEAD_SEQUENCE");
  if (!safeInteger(head.version) || head.version < 1) throw new TBFWStoreError("INVALID_HEAD_VERSION");
  requireDigest(head.payloadDigest, "payload_digest");
  requireDigest(head.predecessorEventDigest, "predecessor_event_digest");
  requireDigest(head.eventDigest, "event_digest");
}
function validateEvent(event) {
  requireObject(event);
  if (Object.keys(event).sort().join("|") !== [...HEAD_FIELDS].sort().join("|")) throw new TBFWStoreError("INVALID_EVENT_SHAPE");
  if (!safeInteger(event.sequence) || event.sequence < 0) throw new TBFWStoreError("INVALID_NEXT_SEQUENCE");
  if (!safeInteger(event.version) || event.version < 1) throw new TBFWStoreError("INVALID_NEXT_VERSION");
  requireDigest(event.payloadDigest, "payload_digest");
  requireDigest(event.predecessorEventDigest, "predecessor_event_digest");
  requireDigest(event.eventDigest, "event_digest");
}


function validateProtocolEvent(event, partition) {
  requireObject(event);
  const fields = [
    "partition", "version", "payloadDigest", "sequence", "predecessorEventDigest",
    "requestId", "requestDigest", "tbaKeyId", "tbaSignatureDigest", "tbfwKeyId",
    "eventDigest", "tbfwSignature"
  ].sort();
  if (Object.keys(event).sort().join("|") !== fields.join("|")) {
    throw new TBFWStoreError("INVALID_EVENT_SHAPE");
  }
  if (canonical(event.partition) !== canonical(partition)) {
    throw new TBFWStoreError("HEAD_PARTITION_MISMATCH");
  }
  if (!safeInteger(event.sequence) || event.sequence < 1) {
    throw new TBFWStoreError("INVALID_NEXT_SEQUENCE");
  }
  if (!safeInteger(event.version) || event.version < 1) {
    throw new TBFWStoreError("INVALID_NEXT_VERSION");
  }
  for (const field of ["payloadDigest", "predecessorEventDigest", "requestDigest",
    "tbaSignatureDigest", "eventDigest"]) requireDigest(event[field], field);
  for (const field of ["requestId", "tbaKeyId", "tbfwKeyId"]) {
    if (typeof event[field] !== "string" || !event[field] || event[field].trim() !== event[field]) {
      throw new TBFWStoreError("INVALID_EVENT_IDENTITY");
    }
  }
  const signature = event.tbfwSignature;
  if (!signature || typeof signature !== "object" || Array.isArray(signature) ||
      Object.keys(signature).sort().join("|") !== ["algorithm", "keyId", "signature"].sort().join("|") ||
      signature.keyId !== event.tbfwKeyId || signature.algorithm !== "Ed25519" ||
      typeof signature.signature !== "string" || !/^[A-Za-z0-9_-]{86}(?![\s\S])/.test(signature.signature)) {
    throw new TBFWStoreError("INVALID_EVENT_SIGNATURE_METADATA");
  }
}

export class SQLiteTBFWStore {
  constructor(database) {
    this.database = database;
    this.db = new DatabaseSync(database);
    this.db.exec("PRAGMA busy_timeout = 10000");
    if (database !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL");
      this.db.exec("PRAGMA synchronous = FULL");
    }
    this.db.exec(`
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
    `);
  }
  close() { this.db.close(); }

  installVerifiedGenesis(partition, head, checkpointProofDigest) {
    requireDigest(checkpointProofDigest, "checkpoint_proof_digest");
    const key = partitionKey(partition);
    validateFullHead(partition, head);
    try {
      this.db.prepare("INSERT INTO tbfw_heads VALUES (?, ?, 'WITNESSED', ?)").run(
        key, canonical(head), checkpointProofDigest
      );
    } catch (error) {
      if (String(error.message).includes("UNIQUE")) throw new TBFWStoreError("GENESIS_ALREADY_INSTALLED");
      throw error;
    }
  }

  readHead(partition) {
    const row = this.db.prepare(
      "SELECT head_json,state,checkpoint_proof_digest FROM tbfw_heads WHERE partition_key=?"
    ).get(partitionKey(partition));
    if (!row || row.state !== "WITNESSED") return { status: "UNKNOWN", head: null };
    return {
      status: "VERIFIED_HEAD",
      head: JSON.parse(row.head_json),
      checkpointProofDigest: row.checkpoint_proof_digest
    };
  }

  readPending(partition) {
    const key = partitionKey(partition);
    const row = this.db.prepare(
      "SELECT head_json,state FROM tbfw_heads WHERE partition_key=?"
    ).get(key);
    if (!row || row.state !== "COMMITTED_UNWITNESSED") return { status: "NO_PENDING_EVENT" };
    const head = JSON.parse(row.head_json);
    const requests = this.db.prepare(
      "SELECT request_id,request_digest,receipt_json FROM tbfw_requests WHERE partition_key=?"
    ).all(key);
    for (const request of requests) {
      const receipt = JSON.parse(request.receipt_json);
      if (receipt?.event?.eventDigest === head.eventDigest) {
        return {
          status: "PENDING_UNWITNESSED",
          head,
          requestId: request.request_id,
          requestDigest: request.request_digest
        };
      }
    }
    throw new TBFWStoreError("PENDING_REQUEST_RECORD_MISSING");
  }

  commitPending(partition, expectedHead, expectedCheckpointProofDigest, requestId, requestDigest, event) {
    requireObject(partition); requireObject(expectedHead); requireObject(event);
    if (typeof requestId !== "string" || requestId.length === 0) throw new TBFWStoreError("INVALID_REQUEST_ID");
    requireDigest(requestDigest, "request_digest");
    requireDigest(expectedCheckpointProofDigest, "checkpoint_proof_digest");
    const key = partitionKey(partition);
    validateFullHead(partition, expectedHead);
    validateEvent(event);
    const expected = canonical(expectedHead);
    const fullHead = { ...partition, ...event };
    const eventJson = canonical(fullHead);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const prior = this.db.prepare(
        "SELECT request_digest,receipt_json FROM tbfw_requests WHERE partition_key=? AND request_id=?"
      ).get(key, requestId);
      if (prior) {
        if (prior.request_digest !== requestDigest) throw new TBFWStoreError("REQUEST_ID_COLLISION");
        this.db.exec("COMMIT");
        return JSON.parse(prior.receipt_json);
      }
      const current = this.db.prepare(
        "SELECT head_json,state,checkpoint_proof_digest FROM tbfw_heads WHERE partition_key=?"
      ).get(key);
      if (!current || current.state !== "WITNESSED") throw new TBFWStoreError("FLOOR_UNAVAILABLE");
      if (current.head_json !== expected || current.checkpoint_proof_digest !== expectedCheckpointProofDigest) {
        throw new TBFWStoreError("CAS_CONFLICT");
      }
      const currentHead = JSON.parse(current.head_json);
      if (!safeInteger(event.sequence) || event.sequence !== currentHead.sequence + 1) {
        throw new TBFWStoreError("INVALID_NEXT_SEQUENCE");
      }
      if (!safeInteger(event.version) || event.version <= currentHead.version) {
        throw new TBFWStoreError("INVALID_NEXT_VERSION");
      }
      if (event.predecessorEventDigest !== currentHead.eventDigest) {
        throw new TBFWStoreError("INVALID_PREDECESSOR");
      }
      const receipt = {
        status: "COMMITTED_UNWITNESSED", requestId, requestDigest, event
      };
      this.db.prepare(
        "UPDATE tbfw_heads SET head_json=?,state='COMMITTED_UNWITNESSED' WHERE partition_key=?"
      ).run(eventJson, key);
      this.db.prepare("INSERT INTO tbfw_requests VALUES (?, ?, ?, ?)").run(
        key, requestId, requestDigest, canonical(receipt)
      );
      this.db.exec("COMMIT");
      return receipt;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  attachVerifiedCheckpoint(partition, eventDigest, checkpointProofDigest) {
    const key = partitionKey(partition);
    requireDigest(eventDigest, "event_digest");
    requireDigest(checkpointProofDigest, "checkpoint_proof_digest");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare(
        "SELECT head_json,state FROM tbfw_heads WHERE partition_key=?"
      ).get(key);
      if (!row || row.state !== "COMMITTED_UNWITNESSED") throw new TBFWStoreError("NO_PENDING_EVENT");
      const head = JSON.parse(row.head_json);
      if (head.eventDigest !== eventDigest) throw new TBFWStoreError("PENDING_EVENT_MISMATCH");
      this.db.prepare(
        "UPDATE tbfw_heads SET state='WITNESSED',checkpoint_proof_digest=? WHERE partition_key=?"
      ).run(checkpointProofDigest, key);
      this.db.exec("COMMIT");
      return { status: "WITNESSED", head };
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  load(partition) {
    const key = partitionKey(partition);
    this.db.exec("BEGIN");
    try {
      const row = this.db.prepare(
        "SELECT head_json,state,checkpoint_proof_digest FROM tbfw_heads WHERE partition_key=?"
      ).get(key);
      if (!row) throw new TBFWStoreError("FLOOR_UNAVAILABLE");
      requireDigest(row.checkpoint_proof_digest, "checkpoint_proof_digest");
      const storedHead = JSON.parse(row.head_json);
      const isWitnessed = row.state === "WITNESSED";
      const requests = {};
      for (const item of this.db.prepare(
        "SELECT request_id,request_digest,receipt_json FROM tbfw_requests WHERE partition_key=?"
      ).all(key)) {
        const stored = JSON.parse(item.receipt_json);
        const logicalReceipt = stored.receipt && typeof stored.receipt === "object" ? stored.receipt : stored;
        requests[item.request_id] = {
          requestDigest: item.request_digest,
          status: stored.status,
          receipt: logicalReceipt
        };
      }
      const pendingRow = this.db.prepare(
        "SELECT pending_json FROM tbfw_pending WHERE partition_key=?"
      ).get(key);
      const stateRow = this.db.prepare(
        "SELECT frozen,freeze_reason FROM tbfw_partition_state WHERE partition_key=?"
      ).get(key);
      const snapshot = {
        // Never expose an unwitnessed reservation as the current head.
        head: isWitnessed ? storedHead : null,
        headStatus: isWitnessed ? "VERIFIED_HEAD" : "UNKNOWN",
        headState: row.state,
        unwitnessedHead: isWitnessed ? null : storedHead,
        checkpointProofDigest: isWitnessed ? row.checkpoint_proof_digest : null,
        predecessorCheckpointProofDigest: isWitnessed ? null : row.checkpoint_proof_digest,
        requests,
        pending: pendingRow ? JSON.parse(pendingRow.pending_json) : null,
        frozen: stateRow ? stateRow.frozen === 1 : false,
        freezeReason: stateRow ? stateRow.freeze_reason : null
      };
      this.db.exec("COMMIT");
      return snapshot;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  compareAndSwap(partition, expectedHead, expectedProofDigest, event, requestId, requestDigest) {
    requireObject(partition); requireObject(expectedHead); requireObject(event);
    if (typeof requestId !== "string" || !requestId || requestId.trim() !== requestId) {
      throw new TBFWStoreError("INVALID_REQUEST_ID");
    }
    requireDigest(requestDigest, "request_digest");
    requireDigest(expectedProofDigest, "checkpoint_proof_digest");
    const key = partitionKey(partition);
    validateFullHead(partition, expectedHead);
    validateProtocolEvent(event, partition);
    if (event.requestId !== requestId || event.requestDigest !== requestDigest) {
      throw new TBFWStoreError("EVENT_REQUEST_BINDING_MISMATCH");
    }
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const prior = this.db.prepare(
        "SELECT request_digest FROM tbfw_requests WHERE partition_key=? AND request_id=?"
      ).get(key, requestId);
      if (prior) {
        if (prior.request_digest !== requestDigest) throw new TBFWStoreError("REQUEST_ID_COLLISION");
        this.db.exec("COMMIT");
        return false;
      }
      const current = this.db.prepare(
        "SELECT head_json,state,checkpoint_proof_digest FROM tbfw_heads WHERE partition_key=?"
      ).get(key);
      if (!current) throw new TBFWStoreError("FLOOR_UNAVAILABLE");
      if (current.head_json !== canonical(expectedHead) ||
          current.checkpoint_proof_digest !== expectedProofDigest) {
        // A stale expected tuple is an ordinary CAS conflict even when a
        // competing writer has reserved an unwitnessed successor.
        this.db.exec("ROLLBACK");
        return false;
      }
      if (current.state !== "WITNESSED") throw new TBFWStoreError("FLOOR_UNAVAILABLE");
      const frozen = this.db.prepare(
        "SELECT frozen FROM tbfw_partition_state WHERE partition_key=?"
      ).get(key);
      if (frozen?.frozen === 1) throw new TBFWStoreError("PARTITION_FROZEN");
      const currentHead = JSON.parse(current.head_json);
      if (event.sequence !== currentHead.sequence + 1) {
        throw new TBFWStoreError("INVALID_NEXT_SEQUENCE");
      }
      if (event.version <= currentHead.version) {
        throw new TBFWStoreError("INVALID_NEXT_VERSION");
      }
      if (event.predecessorEventDigest !== currentHead.eventDigest) {
        throw new TBFWStoreError("INVALID_PREDECESSOR");
      }
      const head = {
        ...partition,
        version: event.version,
        payloadDigest: event.payloadDigest,
        sequence: event.sequence,
        predecessorEventDigest: event.predecessorEventDigest,
        eventDigest: event.eventDigest
      };
      const receipt = { receiptId: event.eventDigest, event, status: "COMMITTED_UNWITNESSED" };
      const pending = {
        event, requestId, requestDigest, expectedHead,
        expectedCheckpointProofDigest: expectedProofDigest,
        status: "COMMITTED_UNWITNESSED", receipt
      };
      this.db.prepare(
        "UPDATE tbfw_heads SET head_json=?,state='COMMITTED_UNWITNESSED' WHERE partition_key=?"
      ).run(canonical(head), key);
      this.db.prepare("INSERT INTO tbfw_requests VALUES (?, ?, ?, ?)").run(
        key, requestId, requestDigest, canonical({
          requestId, requestDigest, status: "COMMITTED_UNWITNESSED", receipt, event
        })
      );
      this.db.prepare("INSERT INTO tbfw_pending VALUES (?, ?)").run(key, canonical(pending));
      this.db.exec("COMMIT");
      return true;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  markWitnessed(partition, requestId, eventDigest, proof) {
    if (typeof requestId !== "string" || !requestId) throw new TBFWStoreError("INVALID_REQUEST_ID");
    requireDigest(eventDigest, "event_digest");
    requireObject(proof);
    const proofDigest = proof.proofDigest;
    requireDigest(proofDigest, "monitor_proof_digest");
    const key = partitionKey(partition);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare(
        "SELECT head_json,state FROM tbfw_heads WHERE partition_key=?"
      ).get(key);
      const pendingRow = this.db.prepare(
        "SELECT pending_json FROM tbfw_pending WHERE partition_key=?"
      ).get(key);
      if (!row || row.state !== "COMMITTED_UNWITNESSED" || !pendingRow) {
        throw new TBFWStoreError("NO_PENDING_EVENT");
      }
      const pending = JSON.parse(pendingRow.pending_json);
      const event = pending.event;
      if (pending.requestId !== requestId || event.eventDigest !== eventDigest) {
        throw new TBFWStoreError("PENDING_EVENT_MISMATCH");
      }
      if (proof.eventDigest !== eventDigest || proof.sequence !== event.sequence ||
          canonical(proof.partition) !== canonical(partition)) {
        throw new TBFWStoreError("MONITOR_PROOF_BINDING_MISMATCH");
      }
      const head = JSON.parse(row.head_json);
      if (head.eventDigest !== eventDigest) throw new TBFWStoreError("PENDING_EVENT_MISMATCH");
      const requestRow = this.db.prepare(
        "SELECT request_digest,receipt_json FROM tbfw_requests WHERE partition_key=? AND request_id=?"
      ).get(key, requestId);
      if (!requestRow || requestRow.request_digest !== pending.requestDigest) {
        throw new TBFWStoreError("PENDING_REQUEST_RECORD_MISSING");
      }
      const stored = JSON.parse(requestRow.receipt_json);
      if (!stored.receipt || canonical(stored.receipt.event) !== canonical(event)) {
        throw new TBFWStoreError("PENDING_RECEIPT_MISMATCH");
      }
      const receipt = { ...stored.receipt, status: "WITNESSED", monitorProof: proof };
      stored.status = "WITNESSED";
      stored.receipt = receipt;
      this.db.prepare(
        "UPDATE tbfw_heads SET state='WITNESSED',checkpoint_proof_digest=? WHERE partition_key=?"
      ).run(proofDigest, key);
      this.db.prepare(
        "UPDATE tbfw_requests SET receipt_json=? WHERE partition_key=? AND request_id=?"
      ).run(canonical(stored), key, requestId);
      this.db.prepare("DELETE FROM tbfw_pending WHERE partition_key=?").run(key);
      this.db.prepare(
        "INSERT INTO tbfw_partition_state(partition_key,frozen,freeze_reason) VALUES (?,0,NULL) " +
        "ON CONFLICT(partition_key) DO UPDATE SET frozen=0,freeze_reason=NULL"
      ).run(key);
      this.db.exec("COMMIT");
      return true;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  freeze(partition, reason) {
    const key = partitionKey(partition);
    if (typeof reason !== "string" || !reason || reason.trim() !== reason) {
      throw new TBFWStoreError("INVALID_FREEZE_REASON");
    }
    this.db.prepare(
      "INSERT INTO tbfw_partition_state(partition_key,frozen,freeze_reason) VALUES (?,1,?) " +
      "ON CONFLICT(partition_key) DO UPDATE SET frozen=1,freeze_reason=excluded.freeze_reason"
    ).run(key, reason);
  }
}
