/** Captured output handling for the existing Library scene, not a renderer. */
import type { Asset } from "../library/Asset.js";
import type { FramerRequest } from "../tools/framer/index.js";
import type { CodrawOwner } from "./project.js";
import { sourceDigest, type CreativeData, type sourceStore } from "./source.js";
import { CodrawRuntime } from "./runtime.js";

type Store = ReturnType<typeof sourceStore>;
type Commit = (asset: Asset, data: CreativeData, expectedRevision: number) => Promise<Asset>;

export function sourceResponse(owner: CodrawOwner, botId: string, store: Store, asset: Asset, data: CreativeData, revision = data.sourceRevision) {
  const loaded = CodrawRuntime.loadSource(store,data,revision);
  try {
    return {
    frameUnitId: asset.unitId, revision: asset.revision!, title: asset.name,
    currentSourceRevision: data.sourceRevision, ...loaded.readSource(), executionState:loaded.inspect(),
    outputs: data.outputs.filter(o => o.sourceRevision === revision).filter(o => {
      try {
        const file = owner.library.getAsset(o.assetId, botId);
        const expected = data.projectPath + "/review/framer/" + revision + "/" + o.frame + "/" + String(o.frame).padStart(6, "0") + ".png";
        return !!file && file.unitId === o.unitId && file.storage === "file" &&
          file.path === expected && file.kind === "image";
      } catch { return false; }
    }).map(o => ({ ...o, provenance: "agent-reported" as const })),
    };
  } finally { loaded.dispose(); }
}

export async function capturedOutput(owner: CodrawOwner, botId: string, store: Store, asset: Asset,
  data: CreativeData, request: Extract<FramerRequest, {operation: "prepare" | "publish"}>, update: Commit) {
  if (asset.revision === undefined) throw new Error("Framer: missing asset revision");
  const { read, directory } = store;
  const hash = sourceDigest;
  const loaded = CodrawRuntime.loadSource(store,data,request.sourceRevision);
  try {
    const source = loaded.readSource();
    // No automatic/unisolated execution or agent-reported publish for structured Sources.
    if (source.source) loaded.requireExecution("capture");
    const frame = request.frame ?? 0;
    loaded.assertFrame(frame);
    const out = data.projectPath + "/review/framer/" + source.sourceRevision + "/" + frame;
    const outputPath = out + "/" + String(frame).padStart(6, "0") + ".png";
    const priorOutput = data.outputs.find(o => o.sourceRevision === source.sourceRevision && o.frame === frame);
    if (priorOutput) {
      const file = owner.library.getAsset(priorOutput.assetId, botId);
      if (!file || file.path !== outputPath || file.unitId !== priorOutput.unitId ||
          hash(read(outputPath, 128 * 1024 * 1024)) !== priorOutput.digest)
        throw new Error("Framer: published output changed or is unavailable");
      return { ...priorOutput, path: outputPath, provenance: "agent-reported", reused: true };
    }
    if (request.operation === "prepare") {
      directory(out, true);
      return loaded.legacyCapturePlan(asset.unitId,frame,out,outputPath);
    }
    // Agent-produced media is an attachment with reported provenance, not a
    // cryptographic attestation that an isolated renderer executed the source.
    const bytes = read(outputPath, 128 * 1024 * 1024);
    if (bytes.length < 33 || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
        bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR" ||
        bytes.readUInt32BE(16) !== source.composition.width || bytes.readUInt32BE(20) !== source.composition.height)
      throw new Error("Framer: PNG dimensions or header do not match composition");
    const item = owner.library.index(botId, outputPath);
    if (!item || item.kind !== "image") throw new Error("Framer: output unavailable");
    const digest = hash(bytes);
    const entry = { sourceRevision: source.sourceRevision, frame, assetId: item.id, unitId: item.unitId, digest };
    if (data.outputs.length >= 128) throw new Error("Framer: output limit reached");
    await update(asset, { ...data, outputs: [...data.outputs, entry] }, asset.revision);
    return { ...entry, path: outputPath, provenance: "agent-reported", reused: false };
  } finally { loaded.dispose(); }
}
