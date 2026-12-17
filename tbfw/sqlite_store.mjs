import { DatabaseSync } from "node:sqlite";

const DIGEST = /^[0-9a-f]{64}(?![\\s\\S])/;
const IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}(?![\\s\\S])/;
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
        "UPDATE tbfw_heads SET head_json=?,state='COMMITTED_UNWITNESSED',checkpoint_proof_digest=NULL WHERE partition_key=?"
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
}
