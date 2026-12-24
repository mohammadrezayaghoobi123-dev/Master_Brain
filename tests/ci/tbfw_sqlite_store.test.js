import test from "node:test";
import { Worker } from "node:worker_threads";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { SQLiteTBFWStore, TBFWStoreError } from "../../tbfw/sqlite_store.mjs";

const PARTITION = {
  authorityId: "test-authority", protocol: "MBREG1", registryId: "test-registry",
  trustDomain: "test-domain", policyId: "test-policy"
};
const GENESIS = {
  ...PARTITION, version: 1, sequence: 0, payloadDigest: "1".repeat(64),
  predecessorEventDigest: "0".repeat(64), eventDigest: "2".repeat(64)
};
const PROOF = "3".repeat(64);
const digest = value => createHash("sha256").update(value).digest("hex");
function event(sequence = 1, predecessor = GENESIS.eventDigest, eventDigest = digest("event-" + sequence)) {
  return { sequence, version: sequence + 1, payloadDigest: digest("payload-" + sequence), predecessorEventDigest: predecessor, eventDigest };
}
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "tbfw-js-"));
  const path = join(dir, "store.sqlite");
  const store = new SQLiteTBFWStore(path);
  store.installVerifiedGenesis(PARTITION, GENESIS, PROOF);
  t.after(() => { try { store.close(); } catch {} rmSync(dir, { recursive: true, force: true }); });
  return { store, path };
}
function reserve(store, requestId = "request-1", ev = event()) {
  return store.commitPending(PARTITION, GENESIS, PROOF, requestId, digest(requestId), ev);
}


test("genesis binds exact partition and rejects invalid integer types", t => {
  const { store } = fixture(t);
  assert.throws(() => store.installVerifiedGenesis(
    PARTITION, { ...GENESIS, authorityId: "other-authority" }, digest("proof")
  ), e => e.code === "HEAD_PARTITION_MISMATCH");
  assert.throws(() => store.installVerifiedGenesis(
    PARTITION, { ...GENESIS, sequence: true }, digest("proof")
  ), e => e.code === "INVALID_HEAD_SEQUENCE");
  assert.throws(() => store.installVerifiedGenesis(
    PARTITION, { ...GENESIS, version: 0 }, digest("proof")
  ), e => e.code === "INVALID_HEAD_VERSION");
});

test("duplicate genesis is rejected", t => {
  const { store } = fixture(t);
  assert.throws(() => store.installVerifiedGenesis(PARTITION, GENESIS, PROOF),
    e => e.code === "GENESIS_ALREADY_INSTALLED");
});

test("checkpoint rejects missing and mismatched pending events", t => {
  const { store } = fixture(t);
  assert.throws(() => store.attachVerifiedCheckpoint(PARTITION, GENESIS.eventDigest, PROOF),
    e => e.code === "NO_PENDING_EVENT");
  const ev = event();
  reserve(store, "request-1", ev);
  assert.throws(() => store.attachVerifiedCheckpoint(PARTITION, digest("wrong"), PROOF),
    e => e.code === "PENDING_EVENT_MISMATCH");
  assert.equal(store.readPending(PARTITION).status, "PENDING_UNWITNESSED");
});

test("invalid request identifiers and digests cause zero mutation", t => {
  const { store } = fixture(t), ev = event();
  assert.throws(() => store.commitPending(PARTITION, GENESIS, PROOF, "", digest("r"), ev),
    e => e.code === "INVALID_REQUEST_ID");
  assert.throws(() => store.commitPending(PARTITION, GENESIS, PROOF, "request-1", "bad", ev),
    e => e.code === "INVALID_REQUEST_DIGEST");
  assert.throws(() => store.commitPending(PARTITION, GENESIS, "bad", "request-1", digest("r"), ev),
    e => e.code === "INVALID_CHECKPOINT_PROOF_DIGEST");
  assert.equal(store.readHead(PARTITION).status, "VERIFIED_HEAD");
  assert.equal(store.readPending(PARTITION).status, "NO_PENDING_EVENT");
});

test("failed event validation rolls back head and request ledger", t => {
  const { store } = fixture(t), ev = event(1, "f".repeat(64));
  assert.throws(() => reserve(store, "request-fail", ev), e => e.code === "INVALID_PREDECESSOR");
  assert.deepEqual(store.readHead(PARTITION).head, GENESIS);
  assert.equal(store.readPending(PARTITION).status, "NO_PENDING_EVENT");
});

test("installs pinned genesis and reports absent floor as UNKNOWN", t => {
  const { store } = fixture(t);
  assert.equal(store.readHead(PARTITION).status, "VERIFIED_HEAD");
  const empty = new SQLiteTBFWStore(":memory:");
  try { assert.deepEqual(empty.readHead(PARTITION), { status: "UNKNOWN", head: null }); }
  finally { empty.close(); }
});

test("pending event is never exposed as verified head", t => {
  const { store } = fixture(t);
  assert.equal(reserve(store).status, "COMMITTED_UNWITNESSED");
  assert.equal(store.readHead(PARTITION).status, "UNKNOWN");
  const snapshot = store.load(PARTITION);
  assert.equal(snapshot.headStatus, "UNKNOWN");
  assert.equal(snapshot.headState, "COMMITTED_UNWITNESSED");
  assert.equal(snapshot.head, null);
  assert.equal(snapshot.unwitnessedHead.eventDigest, event().eventDigest);
  assert.equal(snapshot.checkpointProofDigest, null);
  assert.equal(snapshot.predecessorCheckpointProofDigest, PROOF);
  assert.equal(store.readPending(PARTITION).status, "PENDING_UNWITNESSED");
});

test("checkpoint promotes only the exact pending event", t => {
  const { store } = fixture(t), ev = event();
  reserve(store, "request-1", ev);
  assert.equal(store.attachVerifiedCheckpoint(PARTITION, ev.eventDigest, digest("proof")).status, "WITNESSED");
  assert.deepEqual(store.readHead(PARTITION).head, { ...PARTITION, ...ev });
  const snapshot = store.load(PARTITION);
  assert.equal(snapshot.headStatus, "VERIFIED_HEAD");
  assert.equal(snapshot.headState, "WITNESSED");
  assert.deepEqual(snapshot.head, { ...PARTITION, ...ev });
  assert.equal(snapshot.unwitnessedHead, null);
  assert.equal(snapshot.predecessorCheckpointProofDigest, null);
});

test("pending state survives close/reopen and remains non-authoritative until witness", t => {
  const { store, path } = fixture(t), ev = event();
  reserve(store, "recovery", ev);
  store.close();
  const reopened = new SQLiteTBFWStore(path);
  try {
    assert.equal(reopened.readHead(PARTITION).status, "UNKNOWN");
    assert.equal(reopened.load(PARTITION).head, null);
    assert.equal(reopened.load(PARTITION).headStatus, "UNKNOWN");
    assert.equal(reopened.readPending(PARTITION).requestId, "recovery");
    reopened.attachVerifiedCheckpoint(PARTITION, ev.eventDigest, digest("recovered-proof"));
    assert.deepEqual(reopened.readHead(PARTITION).head, { ...PARTITION, ...ev });
  } finally { reopened.close(); }
});

test("witnessed state survives close/reopen", t => {
  const { store, path } = fixture(t), ev = event(), proof = digest("proof");
  reserve(store, "request-1", ev);
  store.attachVerifiedCheckpoint(PARTITION, ev.eventDigest, proof);
  store.close();
  const reopened = new SQLiteTBFWStore(path);
  try {
    assert.equal(reopened.readHead(PARTITION).checkpointProofDigest, proof);
    assert.deepEqual(reopened.readHead(PARTITION).head, { ...PARTITION, ...ev });
  } finally { reopened.close(); }
});

test("exact retry after witness returns immutable receipt without head rewind", t => {
  const { store } = fixture(t), ev = event();
  const first = reserve(store, "request-1", ev);
  store.attachVerifiedCheckpoint(PARTITION, ev.eventDigest, digest("proof"));
  const retry = reserve(store, "request-1", ev);
  assert.deepEqual(retry, first);
  assert.deepEqual(store.readHead(PARTITION).head, { ...PARTITION, ...ev });
});

test("same request ID with changed digest is rejected without mutation", t => {
  const { store } = fixture(t);
  reserve(store);
  assert.throws(() => store.commitPending(
    PARTITION, GENESIS, PROOF, "request-1", digest("changed"), event()
  ), e => e instanceof TBFWStoreError && e.code === "REQUEST_ID_COLLISION");
  assert.equal(store.readPending(PARTITION).requestId, "request-1");
});

test("checkpoint proof digest is part of complete CAS precondition", t => {
  const { store } = fixture(t);
  assert.throws(() => store.commitPending(
    PARTITION, GENESIS, "0".repeat(64), "request-1", digest("r1"), event()
  ), e => e.code === "CAS_CONFLICT");
});

test("version must strictly increase and sequence must increment exactly once", t => {
  const { store } = fixture(t);
  assert.throws(() => store.commitPending(
    PARTITION, GENESIS, PROOF, "request-1", digest("r1"), { ...event(), version: 1 }
  ), e => e.code === "INVALID_NEXT_VERSION");
  assert.throws(() => store.commitPending(
    PARTITION, GENESIS, PROOF, "request-2", digest("r2"), { ...event(), sequence: 2 }
  ), e => e.code === "INVALID_NEXT_SEQUENCE");
});

test("boolean values cannot masquerade as integer sequence/version", t => {
  const { store } = fixture(t);
  assert.throws(() => store.commitPending(
    PARTITION, GENESIS, PROOF, "request-1", digest("r1"), { ...event(), sequence: true }
  ), e => e.code === "INVALID_NEXT_SEQUENCE");
  assert.throws(() => store.commitPending(
    PARTITION, GENESIS, PROOF, "request-2", digest("r2"), { ...event(), version: true }
  ), e => e.code === "INVALID_NEXT_VERSION");
});

test("invalid predecessor and non-exact partition are rejected", t => {
  const { store } = fixture(t);
  assert.throws(() => store.commitPending(
    PARTITION, GENESIS, PROOF, "request-1", digest("r1"), event(1, "f".repeat(64))
  ), e => e.code === "INVALID_PREDECESSOR");
  assert.throws(() => store.readHead({ ...PARTITION, rootKeyId: "must-not-scope" }),
    e => e.code === "INVALID_PARTITION");
});


test("protocol compareAndSwap returns false for stale witnessed and unwitnessed heads", t => {
  const dir = mkdtempSync(join(tmpdir(), "tbfw-protocol-cas-"));
  const makeStore = name => {
    const store = new SQLiteTBFWStore(join(dir, name));
    store.installVerifiedGenesis(PARTITION, GENESIS, PROOF);
    return store;
  };
  const makeProtocolEvent = (requestId, requestDigest, version, sequence, predecessor, label) => ({
    partition: { ...PARTITION },
    version,
    payloadDigest: digest(label + "-payload"),
    sequence,
    predecessorEventDigest: predecessor,
    requestId,
    requestDigest,
    tbaKeyId: "tba-test-key",
    tbaSignatureDigest: digest(label + "-tba-signature"),
    tbfwKeyId: "tbfw-test-key",
    eventDigest: digest(label + "-event"),
    tbfwSignature: {
      keyId: "tbfw-test-key",
      algorithm: "Ed25519",
      signature: "A".repeat(86)
    }
  });
  const pendingStore = makeStore("pending.sqlite");
  const witnessedStore = makeStore("witnessed.sqlite");
  t.after(() => {
    pendingStore.close();
    witnessedStore.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const firstDigest = digest("first-request");
  const firstEvent = makeProtocolEvent(
    "first-request", firstDigest, 2, 1, GENESIS.eventDigest, "first"
  );
  assert.equal(pendingStore.compareAndSwap(
    PARTITION, GENESIS, PROOF, firstEvent, "first-request", firstDigest
  ), true);
  const secondDigest = digest("second-request");
  const secondEvent = makeProtocolEvent(
    "second-request", secondDigest, 3, 2, firstEvent.eventDigest, "second"
  );
  assert.equal(pendingStore.compareAndSwap(
    PARTITION, GENESIS, PROOF, secondEvent, "second-request", secondDigest
  ), false);
  assert.equal(pendingStore.readPending(PARTITION).head.eventDigest, firstEvent.eventDigest);

  assert.equal(witnessedStore.compareAndSwap(
    PARTITION, GENESIS, PROOF, firstEvent, "first-request", firstDigest
  ), true);
  const proof = {
    partition: { ...PARTITION },
    sequence: 1,
    eventDigest: firstEvent.eventDigest,
    proofDigest: digest("first-proof")
  };
  assert.equal(witnessedStore.markWitnessed(
    PARTITION, "first-request", firstEvent.eventDigest, proof
  ), true);
  assert.equal(witnessedStore.compareAndSwap(
    PARTITION, GENESIS, PROOF, secondEvent, "second-request", secondDigest
  ), false);
  assert.equal(witnessedStore.readHead(PARTITION).head.eventDigest, firstEvent.eventDigest);
});

test("Security Engine protocol preserves full pending proof, event, and durable freeze across restart", t => {
  const { store, path } = fixture(t);
  const requestDigest = digest("protocol-request");
  const ev = {
    partition: { ...PARTITION },
    version: 2,
    payloadDigest: digest("protocol-payload"),
    sequence: 1,
    predecessorEventDigest: GENESIS.eventDigest,
    requestId: "protocol-request",
    requestDigest,
    tbaKeyId: "tba-test-key",
    tbaSignatureDigest: digest("tba-signature"),
    tbfwKeyId: "tbfw-test-key",
    eventDigest: digest("protocol-event"),
    tbfwSignature: {
      keyId: "tbfw-test-key",
      algorithm: "Ed25519",
      signature: "A".repeat(86)
    }
  };
  assert.equal(store.compareAndSwap(
    PARTITION, GENESIS, PROOF, ev, "protocol-request", requestDigest
  ), true);
  const invalidSignatureStore = new SQLiteTBFWStore(":memory:");
  try {
    const malformed = { ...ev, tbfwSignature: { ...ev.tbfwSignature, signature: ev.tbfwSignature.signature + "X" } };
    assert.throws(() => invalidSignatureStore.compareAndSwap(
      PARTITION, GENESIS, PROOF, malformed, "protocol-request", requestDigest
    ), error => error.code === "INVALID_EVENT_SIGNATURE_METADATA");
  } finally {
    invalidSignatureStore.close();
  }
  const pending = store.load(PARTITION);
  assert.equal(pending.requests["protocol-request"].status, "COMMITTED_UNWITNESSED");
  assert.deepEqual(pending.requests["protocol-request"].receipt, {
    receiptId: ev.eventDigest, event: ev, status: "COMMITTED_UNWITNESSED"
  });
  assert.equal(pending.head, null);
  assert.equal(pending.headStatus, "UNKNOWN");
  assert.equal(pending.headState, "COMMITTED_UNWITNESSED");
  assert.equal(pending.unwitnessedHead.eventDigest, ev.eventDigest);
  assert.equal(pending.checkpointProofDigest, null);
  assert.equal(pending.predecessorCheckpointProofDigest, PROOF);
  assert.deepEqual(pending.pending.event, ev);
  assert.deepEqual(pending.pending.expectedHead, GENESIS);
  assert.equal(pending.pending.expectedCheckpointProofDigest, PROOF);
  assert.equal(pending.pending.status, "COMMITTED_UNWITNESSED");

  store.freeze(PARTITION, "monitor quorum unavailable");
  store.close();
  const reopened = new SQLiteTBFWStore(path);
  try {
    const frozen = reopened.load(PARTITION);
    assert.equal(frozen.frozen, true);
    assert.equal(frozen.freezeReason, "monitor quorum unavailable");
    assert.equal(frozen.head, null);
    assert.equal(frozen.headStatus, "UNKNOWN");
    assert.equal(frozen.checkpointProofDigest, null);
    assert.equal(frozen.predecessorCheckpointProofDigest, PROOF);
    assert.deepEqual(frozen.pending.event, ev);
    const proof = {
      eventDigest: ev.eventDigest,
      sequence: ev.sequence,
      partition: { ...PARTITION },
      proofDigest: digest("protocol-monitor-proof")
    };
    assert.equal(reopened.markWitnessed(
      PARTITION, "protocol-request", ev.eventDigest, proof
    ), true);
    const witnessed = reopened.load(PARTITION);
    assert.equal(witnessed.pending, null);
    assert.equal(witnessed.headStatus, "VERIFIED_HEAD");
    assert.equal(witnessed.headState, "WITNESSED");
    assert.equal(witnessed.head.eventDigest, ev.eventDigest);
    assert.equal(witnessed.unwitnessedHead, null);
    assert.equal(witnessed.frozen, false);
    assert.equal(witnessed.freezeReason, null);
    assert.equal(witnessed.checkpointProofDigest, proof.proofDigest);
    assert.equal(witnessed.requests["protocol-request"].status, "WITNESSED");
    assert.deepEqual(witnessed.requests["protocol-request"].receipt.event, ev);
  } finally {
    reopened.close();
  }
});


test("concurrent writers contend on one SQLite write lock across worker threads", async t => {
  const { store, path } = fixture(t);
  const gate = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT);
  const sharedGate = new Int32Array(gate);
  const workers = [0, 1].map(index => new Worker(
    new URL("./tbfw_sqlite_writer.worker.mjs", import.meta.url),
    {
      workerData: {
        database: path,
        partition: PARTITION,
        expectedHead: GENESIS,
        expectedCheckpointProofDigest: PROOF,
        requestId: "worker-" + index,
        requestDigest: digest("worker-" + index),
        event: event(1, GENESIS.eventDigest, digest("worker-event-" + index)),
        gate
      }
    }
  ));
  t.after(() => Promise.all(workers.map(worker => worker.terminate())));
  let resolveReady, resolveAttempting, resolveResults, rejectFailure;
  const readyPromise = new Promise(resolve => { resolveReady = resolve; });
  const attemptingPromise = new Promise(resolve => { resolveAttempting = resolve; });
  const resultsPromise = new Promise(resolve => { resolveResults = resolve; });
  const failurePromise = new Promise((resolve, reject) => { rejectFailure = reject; });
  // Attach a handler immediately; each phase races this shared failure channel.
  failurePromise.catch(() => {});
  const waitFor = promise => Promise.race([promise, failurePromise]);
  let ready = 0, attempting = 0;
  const outcomes = [];
  let failed = false;
  const fail = error => {
    if (failed) return;
    failed = true;
    rejectFailure(error);
  };
  for (const worker of workers) {
    let resultPublished = false;
    worker.on("message", message => {
      if (message.type === "ready" && ++ready === workers.length) resolveReady();
      else if (message.type === "attempting" && ++attempting === workers.length) resolveAttempting();
      else if (message.type === "result") {
        resultPublished = true;
        outcomes.push(message.value);
        if (outcomes.length === workers.length) resolveResults(outcomes);
      }
    });
    worker.on("error", fail);
    worker.on("exit", code => {
      if (code !== 0) fail(new Error("SQLite writer worker exited with code " + code));
      else if (!resultPublished) fail(new Error("SQLite writer worker exited before publishing its result"));
    });
  }
  let transactionOpen = false;
  try {
    await waitFor(readyPromise);
    store.db.exec("BEGIN IMMEDIATE");
    transactionOpen = true;
    Atomics.store(sharedGate, 0, 1);
    Atomics.notify(sharedGate, 0, workers.length);
    await waitFor(attemptingPromise);
    await new Promise(resolve => setTimeout(resolve, 50));
    store.db.exec("COMMIT");
    transactionOpen = false;
    const results = await waitFor(resultsPromise);
    assert.equal(results.filter(x => x === "COMMITTED_UNWITNESSED").length, 1);
    assert.equal(results.filter(x => x === "FLOOR_UNAVAILABLE" || x === "CAS_CONFLICT").length, 1);
  } finally {
    if (transactionOpen) store.db.exec("ROLLBACK");
  }
});


test("load returns one consistent snapshot during concurrent witness finalization", t => {
  const { store, path } = fixture(t);
  const requestId = "snapshot-request";
  const requestDigest = digest(requestId);
  const ev = {
    partition: { ...PARTITION },
    version: 2,
    payloadDigest: digest("snapshot-payload"),
    sequence: 1,
    predecessorEventDigest: GENESIS.eventDigest,
    requestId,
    requestDigest,
    tbaKeyId: "tba-test-key",
    tbaSignatureDigest: digest("snapshot-tba-signature"),
    tbfwKeyId: "tbfw-test-key",
    eventDigest: digest("snapshot-event"),
    tbfwSignature: {
      keyId: "tbfw-test-key",
      algorithm: "Ed25519",
      signature: "A".repeat(86)
    }
  };
  assert.equal(store.compareAndSwap(
    PARTITION, GENESIS, PROOF, ev, requestId, requestDigest
  ), true);
  const second = new SQLiteTBFWStore(path);
  const proof = {
    partition: { ...PARTITION },
    sequence: 1,
    eventDigest: ev.eventDigest,
    proofDigest: digest("snapshot-monitor-proof")
  };
  let fired = false;
  const rawDb = store.db;
  store.db = new Proxy(rawDb, {
    get(target, property) {
      if (property === "prepare") {
        return sql => {
          const statement = target.prepare(sql);
          if (sql.startsWith("SELECT request_id")) {
            return new Proxy(statement, {
              get(stmt, key) {
                if (key === "all") {
                  return (...args) => {
                    if (!fired) {
                      fired = true;
                      second.markWitnessed(PARTITION, requestId, ev.eventDigest, proof);
                    }
                    return stmt.all(...args);
                  };
                }
                const value = Reflect.get(stmt, key, stmt);
                return typeof value === "function" ? value.bind(stmt) : value;
              }
            });
          }
          return statement;
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
  let snapshot;
  try {
    snapshot = store.load(PARTITION);
  } finally {
    store.db = rawDb;
    second.close();
  }
  assert.equal(fired, true);
  assert.equal(snapshot.requests[requestId].status, "COMMITTED_UNWITNESSED");
  assert.ok(snapshot.pending);
  assert.equal(snapshot.head, null);
  assert.equal(snapshot.headStatus, "UNKNOWN");
  assert.equal(snapshot.checkpointProofDigest, null);
  assert.equal(snapshot.predecessorCheckpointProofDigest, PROOF);
});

