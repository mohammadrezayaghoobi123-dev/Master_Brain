import { parentPort, workerData } from "node:worker_threads";
import { SQLiteTBFWStore } from "../../tbfw/sqlite_store.mjs";

const gate = new Int32Array(workerData.gate);
const store = new SQLiteTBFWStore(workerData.database);
try {
  parentPort.postMessage({ type: "ready" });
  const waitResult = Atomics.wait(gate, 0, 0, 15000);
  if (waitResult === "timed-out") throw new Error("writer barrier timed out");
  try {
    const receipt = store.commitPending(
      workerData.partition,
      workerData.expectedHead,
      workerData.expectedCheckpointProofDigest,
      workerData.requestId,
      workerData.requestDigest,
      workerData.event
    );
    parentPort.postMessage({ type: "result", value: receipt.status });
  } catch (error) {
    if (typeof error.code !== "string") throw error;
    parentPort.postMessage({ type: "result", value: error.code });
  }
} finally {
  store.close();
}
