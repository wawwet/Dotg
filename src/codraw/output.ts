/** Captured output handling for the existing Library scene, not a renderer. */
import type { Asset } from "../library/Asset.js";
import type { FramerRequest } from "../tools/framer/index.js";
import type { CodrawOwner } from "./project.js";
import { sourceDigest, type CreativeData, type sourceStore } from "./source.js";
import { capturePlan } from "./runtime.js";

type Store = ReturnType<typeof sourceStore>;
type Commit = (asset: Asset, data: CreativeData, expectedRevision: number) => Promise<Asset>;

export const sourceResponse = (owner: CodrawOwner, botId: string, store: Store, asset: Asset, data: CreativeData, revision = data.sourceRevision) => ({
    frameUnitId: asset.unitId, revision: asset.revision!, title: asset.name,
    currentSourceRevision: data.sourceRevision, ...store.open(data, revision),
    outputs: data.outputs.filter(o => o.sourceRevision === revision).filter(o => {
      try {
        const file = owner.library.getAsset(o.assetId, botId);
        const expected = data.projectPath + "/review/framer/" + revision + "/" + o.frame + "/" + String(o.frame).padStart(6, "0") + ".png";
        return !!file && file.unitId === o.unitId && file.storage === "file" &&
          file.path === expected && file.kind === "image";
      } catch { return false; }
    }).map(o => ({ ...o, provenance: "agent-reported" as const })),
  });

export async function capturedOutput(owner: CodrawOwner, botId: string, store: Store, asset: Asset,
  data: CreativeData, request: Extract<FramerRequest, {operation: "prepare" | "publish"}>, update: Commit) {
  if (asset.revision === undefined) throw new Error("Framer: missing asset revision");
  const { open, read, directory } = store;
  const hash = sourceDigest;
  const source = open(data, request.sourceRevision);
  // Do not send multi-file author code to the old unrestricted capture path.
  if (source.source) throw new Error("Framer: structured Source execution requires the authorized revision runtime");
  const frame = request.frame ?? 0;
  const count = source.composition.timeline ?
    Math.round(source.composition.timeline.durationSeconds * source.composition.timeline.fps) : 1;
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= count) throw new Error("Framer: frame outside timeline");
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
    return capturePlan(asset.unitId, source, frame, count, out, outputPath);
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
}
