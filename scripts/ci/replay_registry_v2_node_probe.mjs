import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

globalThis.crypto ??= webcrypto;
const candidateRoot = path.resolve(process.argv[2]);
const corpusPath = path.resolve(process.argv[3]);
const receiptPath = path.join(candidateRoot, "cloud-agent", "src", "replay-receipt-v2.js");
const checkpointPath = path.join(candidateRoot, "cloud-agent", "src", "replay-registry-checkpoints-v2.js");
const receipt = await import(pathToFileURL(receiptPath).href);
const checkpoints = await import(pathToFileURL(checkpointPath).href);
const corpus = JSON.parse(readFileSync(corpusPath, "utf8"));

function materialize(rawCase) {
  if (typeof rawCase.raw === "string") return rawCase.raw;
  const generator = rawCase.generator;
  if (generator?.kind === "nested-arrays") return "[".repeat(generator.depth) + "0" + "]".repeat(generator.depth);
  if (generator?.kind === "quoted-repeat") return "\"" + "x".repeat(generator.count) + "\"";
  throw new Error("Unsupported raw input generator: " + String(generator?.kind));
}

const parseResults = corpus.parse_cases.map(item => {
  try {
    const parsed = receipt.parseReplayV2Json(materialize(item));
    return { id: item.id, accepted: true, canonical_utf8: receipt.canonicalizeReplayV2(parsed) };
  } catch {
    return { id: item.id, accepted: false };
  }
});
const canonicalizationResults = corpus.canonicalization_cases.map(item => {
  try {
    return { id: item.id, accepted: true, canonical_utf8: receipt.canonicalizeReplayV2(item.value) };
  } catch {
    return { id: item.id, accepted: false };
  }
});

const fixturePath = path.join(candidateRoot, "cloud-agent", "test", "fixtures", "replay-registry-v2-golden-001.json");
const vector = JSON.parse(readFileSync(fixturePath, "utf8"));
const hashes = {
  request: await receipt.hashReplayRequestV2(vector.request_core),
  authorization: await receipt.hashReplayAuthorizationV2(vector.authorization_core),
  event: await receipt.hashReplayEventV2(vector.event_core)
};

const encoder = new TextEncoder();
const ZERO = "0".repeat(64);
const b64url = bytes => Buffer.from(bytes).toString("base64url");
const rawPublic = async key => b64url(new Uint8Array(await crypto.subtle.exportKey("raw", key)));
const digest = (domain, core) => createHash("sha256").update(encoder.encode(domain + "\0")).update(encoder.encode(receipt.canonicalizeReplayV2(core))).digest("hex");
const sign = async (privateKey, domain, hash) => {
  const message = Buffer.concat([encoder.encode(domain + "\0"), Buffer.from(hash, "hex")]);
  return b64url(new Uint8Array(await crypto.subtle.sign("Ed25519", privateKey, message)));
};
const rootPair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const rootTrust = {
  authority_id: "master-brain-policy-authority",
  signer_id: "bootstrap-root",
  key_id: "bootstrap-key-1",
  key_epoch: 1,
  public_key: await rawPublic(rootPair.publicKey)
};
const generated = {};
for (const role of ["ANCHOR", "POLICY", "WITNESS"]) {
  generated[role] = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
}
const keys = [];
for (const role of ["ANCHOR", "POLICY", "WITNESS"]) {
  keys.push({
    authority_role: role,
    signer_id: role.toLowerCase() + "-authority",
    key_id: role.toLowerCase() + "-key-1",
    algorithm: "Ed25519",
    public_key: await rawPublic(generated[role].publicKey),
    key_epoch: 1,
    activated_at_ms: 100,
    revoked_at_ms: 0
  });
}
const allowedSignatures = [];
async function makeKeyset(epoch = 1, previous = ZERO, issued = 1000) {
  const core = { schema_version: 2, authority_id: rootTrust.authority_id, keyset_epoch: epoch, previous_checkpoint_hash: previous, issued_at_ms: issued, keys };
  const checkpointHash = digest("MASTER-BRAIN-REPLAY-KEYSET-CHECKPOINT-V2", core);
  const signature = await sign(rootPair.privateKey, "MASTER-BRAIN-REPLAY-KEYSET-SIGNATURE-V2", checkpointHash);
  allowedSignatures.push({
    public_key: rootTrust.public_key,
    signature,
    message_hex: Buffer.concat([encoder.encode("MASTER-BRAIN-REPLAY-KEYSET-SIGNATURE-V2\0"), Buffer.from(checkpointHash, "hex")]).toString("hex")
  });
  return { raw: JSON.stringify({ checkpoint_core: core, checkpoint_hash: checkpointHash, signature }), core, checkpoint_hash: checkpointHash };
}
async function makeAnchor(sequence, previousEventHash, previousCheckpointHash, checkpointTime = 2000, eventHash = sequence.toString(16).padStart(64, "0")) {
  const anchorKey = keys.find(key => key.authority_role === "ANCHOR");
  const core = {
    schema_version: 2,
    namespace: "tenant-a",
    shard_map_version: "map-1",
    shard_id: "shard-1",
    sequence,
    previous_event_hash: previousEventHash,
    event_hash: eventHash,
    archive_identity: "archive://immutable/tenant-a/shard-1",
    retention_policy_id: "retention-7y",
    checkpoint_time_ms: checkpointTime,
    anchor_key_id: anchorKey.key_id,
    anchor_key_epoch: anchorKey.key_epoch,
    previous_checkpoint_hash: previousCheckpointHash
  };
  const checkpointHash = digest("MASTER-BRAIN-REPLAY-ANCHOR-CHECKPOINT-V2", core);
  const signature = await sign(generated.ANCHOR.privateKey, "MASTER-BRAIN-REPLAY-ANCHOR-SIGNATURE-V2", checkpointHash);
  allowedSignatures.push({
    public_key: anchorKey.public_key,
    signature,
    message_hex: Buffer.concat([encoder.encode("MASTER-BRAIN-REPLAY-ANCHOR-SIGNATURE-V2\0"), Buffer.from(checkpointHash, "hex")]).toString("hex")
  });
  return { raw: JSON.stringify({ checkpoint_core: core, checkpoint_hash: checkpointHash, signature }), core, checkpoint_hash: checkpointHash };
}
function tamperSignature(raw) {
  const envelope = JSON.parse(raw);
  const last = envelope.signature.at(-1);
  envelope.signature = envelope.signature.slice(0, -1) + (last === "A" ? "B" : "A");
  return JSON.stringify(envelope);
}
function keysetOutcome(result) {
  if (!result) return { accepted: false };
  return { accepted: true, idempotent: Boolean(result.idempotent), state: result.state };
}
function anchorOutcome(result) {
  if (!result) return { accepted: false };
  return { accepted: true, idempotent: Boolean(result.idempotent), state: result.state, keyset_state: result.keyset_state };
}

const k1 = await makeKeyset();
const k1Result = await checkpoints.verifyKeysetCheckpointV2(k1.raw, rootTrust);
const k1State = k1Result.state;
const k2 = await makeKeyset(2, k1.checkpoint_hash, 1100);
const k2Result = await checkpoints.verifyKeysetCheckpointV2(k2.raw, rootTrust, k1State);
const k2State = k2Result.state;
const k3 = await makeKeyset(3, k2.checkpoint_hash, 1200);
const k2Fork = await makeKeyset(2, k1.checkpoint_hash, 1101);
async function keysetCase(id, raw, previousState) {
  const result = await checkpoints.verifyKeysetCheckpointV2(raw, rootTrust, previousState);
  return { id, raw, previous_state: previousState, expected: keysetOutcome(result) };
}
const keysetCases = [
  await keysetCase("keyset-genesis", k1.raw, null),
  await keysetCase("keyset-idempotent-retry", k1.raw, k1State),
  await keysetCase("keyset-next-epoch", k2.raw, k1State),
  await keysetCase("keyset-rollback", k1.raw, k2State),
  await keysetCase("keyset-sequence-gap", k3.raw, k1State),
  await keysetCase("keyset-same-epoch-fork", k2Fork.raw, k2State),
  await keysetCase("keyset-tampered-signature", tamperSignature(k2.raw), k1State)
];

const a1 = await makeAnchor(1, ZERO, ZERO);
const a1Result = await checkpoints.verifyAnchorCheckpointV2(a1.raw, k1.raw, rootTrust);
const a1State = a1Result.state;
const a2 = await makeAnchor(2, a1.core.event_hash, a1.checkpoint_hash, 2100);
const a2Result = await checkpoints.verifyAnchorCheckpointV2(a2.raw, k1.raw, rootTrust, k1State, a1State);
const a2State = a2Result.state;
const a3 = await makeAnchor(3, a2.core.event_hash, a2.checkpoint_hash, 2200);
const a2Fork = await makeAnchor(2, a1.core.event_hash, a1.checkpoint_hash, 2101, "f".repeat(64));
async function anchorCase(id, raw, previousKeysetState, previousAnchorState) {
  const result = await checkpoints.verifyAnchorCheckpointV2(raw, k1.raw, rootTrust, previousKeysetState, previousAnchorState);
  return { id, raw, raw_keyset: k1.raw, previous_keyset_state: previousKeysetState, previous_anchor_state: previousAnchorState, expected: anchorOutcome(result) };
}
const anchorCases = [
  await anchorCase("anchor-genesis", a1.raw, null, null),
  await anchorCase("anchor-idempotent-retry", a1.raw, k1State, a1State),
  await anchorCase("anchor-next-sequence", a2.raw, k1State, a1State),
  await anchorCase("anchor-rollback", a1.raw, k1State, a2State),
  await anchorCase("anchor-sequence-gap", a3.raw, k1State, a1State),
  await anchorCase("anchor-fork", a2Fork.raw, k1State, a2State),
  await anchorCase("anchor-tampered-signature", tamperSignature(a2.raw), k1State, a1State)
];

process.stdout.write(JSON.stringify({
  fixture_id: vector.vector_id,
  hashes,
  parse_results: parseResults,
  canonicalization_results: canonicalizationResults,
  checkpoints: { root: rootTrust, allowed_signatures: allowedSignatures, keyset_cases: keysetCases, anchor_cases: anchorCases }
}));
