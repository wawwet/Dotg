/** Captured output handling for the existing Library scene, not a renderer. */
import type { Asset } from "../library/Asset.js";
import type { FramerRequest } from "../tools/framer/index.js";
import type { CodrawOwner } from "./index.js";
import { sourceDigest, type CreativeData, type StoredOutput, type sourceStore } from "./source.js";
import { CodrawRuntime, type ReviewedRevisionPolicy } from "./runtime.js";

type Store = ReturnType<typeof sourceStore>;
type Commit = (asset: Asset, data: CreativeData, expectedRevision: number) => Promise<Asset>;

/** Validate the PNG container (not a renderer attestation or a pixel decode). */
export function validateCapturedPng(bytes: Buffer, width: number, height: number): void {
  const fail = () => { throw new Error("Framer: invalid PNG or dimensions do not match composition"); };
  if (bytes.length < 57 || !bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) fail();
  let offset = 8, chunks = 0, hasData = false;
  while (offset + 12 <= bytes.length && ++chunks <= 10000) {
    const size = bytes.readUInt32BE(offset), end = offset + 12 + size;
    if (end > bytes.length) fail();
    const tag = bytes.toString("ascii",offset+4,offset+8);
    if (!/^[A-Za-z]{4}$/.test(tag)) fail();
    if (chunks === 1) {
      if (tag !== "IHDR" || size !== 13 ||
          bytes.readUInt32BE(offset+8) !== width || bytes.readUInt32BE(offset+12) !== height) fail();
    } else if (tag === "IHDR") fail();
    if (tag === "IDAT" && size > 0) hasData = true;
    if (tag === "IEND") {
      if (size !== 0 || !hasData || end !== bytes.length) fail();
      return;
    }
    offset = end;
  }
  fail();
}

function outputPathFor(data: CreativeData, revision: string, frame: number): string {
  return data.projectPath + "/review/framer/" + revision + "/" + frame + "/" +
    String(frame).padStart(6,"0") + ".png";
}
function registeredOutput(owner: CodrawOwner, botId: string, data: CreativeData, output: StoredOutput): string | undefined {
  if (!output || !data.revisions.includes(output.sourceRevision) ||
      !/^[a-f0-9]{64}$/.test(output.sourceRevision) || !Number.isSafeInteger(output.frame) || output.frame < 0 ||
      !/^[a-f0-9]{64}$/.test(output.digest)) return;
  const expected = outputPathFor(data,output.sourceRevision,output.frame);
  const file = owner.library.getAsset(output.assetId,botId);
  if (file && file.unitId === output.unitId && file.storage === "file" && file.path === expected && file.kind === "image")
    return expected;
}
/** The most recently published intact file; never run source to recover it. */
function lastValidOutput(owner: CodrawOwner, botId: string, store: Store, data: CreativeData) {
  for (let i=data.outputs.length-1;i>=0;i--) {
    const output=data.outputs[i];
    try {
      const path=registeredOutput(owner,botId,data,output);
      if (!path) continue;
      const bytes=store.read(path,128*1024*1024);
      if (sourceDigest(bytes)!==output.digest) continue;
      if (output.settings) validateCapturedPng(bytes,output.settings.width,output.settings.height);
      return {...output,path,provenance:"agent-reported" as const,current:output.sourceRevision===data.sourceRevision};
    } catch { /* preserve records; skip missing or changed output */ }
  }
  return null;
}

export function sourceResponse(owner: CodrawOwner, botId: string, store: Store, asset: Asset, data: CreativeData, revision = data.sourceRevision) {
  const loaded = CodrawRuntime.loadSource(store,data,revision);
  try {
    return {
    frameUnitId: asset.unitId, revision: asset.revision!, title: asset.name,
    currentSourceRevision: data.sourceRevision, ...loaded.readSource(), executionState:loaded.inspect(),
    outputs: data.outputs.filter(o => o.sourceRevision === revision).filter(o => {
      try {
        return registeredOutput(owner,botId,data,o) !== undefined;
      } catch { return false; }
    }).map(o => ({ ...o, provenance: "agent-reported" as const })),
    lastValidOutput:lastValidOutput(owner,botId,store,data),
    };
  } finally { loaded.dispose(); }
}

/** Explicit production request, blocked before any download, launch or write. */
export function requestExecution(store:Store,data:CreativeData,
  request:Extract<FramerRequest,{operation:"render"|"preview"}>):never {
  const loaded=CodrawRuntime.loadSource(store,data,request.sourceRevision);
  try {
    loaded.assertFrame(request.frame ?? 0);
    if(request.operation==="preview") loaded.parameterState(request.parameterValues);
    return loaded.requireExecution(request.operation==="preview"?"initialize":"render");
  } finally { loaded.dispose(); }
}

/** Reviewed results are verified in memory, never published to Library. */
export async function reviewedOutput(owner:CodrawOwner,botId:string,conversationId:string,sessionId:string,
  store:Store,asset:Asset,data:CreativeData,request:Extract<FramerRequest,{operation:"render"}>,
  policy:ReviewedRevisionPolicy,signal?:AbortSignal) {
  if(policy.botId!==botId||policy.sessionId!==sessionId||policy.sourceRevision!==request.sourceRevision)
    throw Error("Codraw Runtime: reviewed scope mismatch");
  const loaded=CodrawRuntime.loadSource(store,data,request.sourceRevision);
  try {
    const result=await loaded.renderReviewed(owner.kit(),policy,request.frame??0,signal);
    const fresh=owner.library.getAsset(asset.id,botId);
    if(signal?.aborted||owner.session.current(botId,conversationId).id!==sessionId||
        !owner.session.hasResource(botId,conversationId,asset.unitId)||fresh?.revision!==asset.revision)
      throw Error("Codraw Runtime: reviewed scope changed or cancelled");
    const source=store.open(data,request.sourceRevision);
    if(result.sourceRevision!==source.sourceRevision||result.frame!==(request.frame??0)||
        sourceDigest(result.png)!==result.digest) throw Error("Codraw Runtime: reviewed output mismatch");
    validateCapturedPng(result.png,source.composition.width,source.composition.height);
    return {...result,frameUnitId:asset.unitId,published:false as const};
  } finally {loaded.dispose();}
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
    const outputPath = outputPathFor(data,source.sourceRevision,frame);
    const priorOutput = data.outputs.find(o => o.sourceRevision === source.sourceRevision && o.frame === frame);
    if (priorOutput) {
      if (registeredOutput(owner,botId,data,priorOutput) !== outputPath ||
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
    validateCapturedPng(bytes,source.composition.width,source.composition.height);
    const item = owner.library.index(botId, outputPath);
    if (!item || item.kind !== "image") throw new Error("Framer: output unavailable");
    const digest = hash(bytes);
    const entry: StoredOutput = { sourceRevision: source.sourceRevision, frame, assetId: item.id, unitId: item.unitId, digest,
      settings:{width:source.composition.width,height:source.composition.height,
        fps:source.composition.timeline?.fps ?? 1,runtime:source.runtime,format:"png"} };
    if (data.outputs.length >= 128) throw new Error("Framer: output limit reached");
    await update(asset, { ...data, outputs: [...data.outputs, entry] }, asset.revision);
    return { ...entry, path: outputPath, provenance: "agent-reported", reused: false };
  } finally { loaded.dispose(); }
}
