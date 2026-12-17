import { parentPort, workerData } from "node:worker_threads";
import { SQLiteTBFWStore } from "../../tbfw/sqlite_store.mjs";

const gate = new Int32Array(workerData.gate);
const store = new SQLiteTBFWStore(workerData.database);
let result;
try {
  parentPort.postMessage({ type: "ready" });
  const waitResult = Atomics.wait(gate, 0, 0, 15000);
  if (waitResult === "timed-out") throw new Error("writer barrier timed out");
  parentPort.postMessage({ type: "attempting" });
  try {
    const receipt = store.commitPending(
      workerData.partition,
      workerData.expectedHead,
      workerData.expectedCheckpointProofDigest,
      workerData.requestId,
      workerData.requestDigest,
      workerData.event
    );
    result = receipt.status;
  } catch (error) {
    if (typeof error.code !== "string") throw error;
    result = error.code;
  }
} finally {
  store.close();
}
parentPort.postMessage({ type: "result", value: result });
