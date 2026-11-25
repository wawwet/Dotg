/** Captured output handling for the existing Library scene, not a renderer. */
import type { Asset } from "../library/Asset.js";
import type { FramerRequest } from "../tools/framer/index.js";
import type { CodrawOwner } from "./index.js";
import { sourceDigest, sourceMemberPath, type CreativeData, type StoredOutput, type sourceStore } from "./source.js";
import { CodrawRuntime } from "./runtime.js";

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
  const expected = output.provenance==="client-reported" ? undefined : outputPathFor(data,output.sourceRevision,output.frame);
  const file = owner.library.getAsset(output.assetId,botId);
  if (file && file.unitId === output.unitId && file.storage === "file" && (expected===undefined || file.path===expected) && file.kind === "image")
    return file.path;
}
/** The most recently published intact file; never run source to recover it. */
function lastValidOutput(owner: CodrawOwner, botId: string, store: Store, data: CreativeData) {
  for (let i=data.outputs.length-1;i>=0;i--) {
    const output=data.outputs[i];
    try {
      const path=registeredOutput(owner,botId,data,output);
      if (!path || (output.provenance === "client-reported" && !store.hasAsset?.(output.unitId))) continue;
      const bytes=store.read(path,128*1024*1024);
      if (sourceDigest(bytes)!==output.digest) continue;
      if (output.settings) validateCapturedPng(bytes,output.settings.width,output.settings.height);
      return {...output,path,provenance:output.provenance ?? "agent-reported" as const,current:output.sourceRevision===data.sourceRevision};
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
        return (o.provenance !== "client-reported" || store.hasAsset?.(o.unitId) === true) && registeredOutput(owner,botId,data,o) !== undefined;
      } catch { return false; }
    }).map(o => ({ ...o, provenance: o.provenance ?? "agent-reported" as const })),
    lastValidOutput:lastValidOutput(owner,botId,store,data),
    };
  } finally { loaded.dispose(); }
}

/** Browser-only admission of explicit, version-pinned npm script members.
 * Source can retain other declarations for editing, but cannot open them here.
 * CSP is a browser load policy, not a hash check or a redirect-proof firewall.
 */
export function browserDependencyUrls(input:unknown):string[]|undefined {
  if(!Array.isArray(input)||input.length>32) return;
  const urls=new Set<string>();
  const versions=new Map<string,string>();
  for(const dep of input) {
    if(!dep || typeof dep.name!=="string" || typeof dep.version!=="string" ||
      typeof dep.url!=="string" || dep.url.length>2048 ||
      !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(dep.name) ||
      !/^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?$/i.test(dep.version)) return;
    const prior=versions.get(dep.name);
    if(prior!==undefined && prior!==dep.version) return;
    const prefix=["https://cdn.jsdelivr.net/npm/","https://unpkg.com/"]
      .map(base=>base+dep.name+"@"+dep.version+"/").find(base=>dep.url.startsWith(base));
    if(!prefix) return;
    const member=dep.url.slice(prefix.length);
    if(!sourceMemberPath(member)||!/\.(?:js|mjs)$/.test(member) || urls.has(dep.url)) return;
    // Reject noncanonical spellings and URL parser normalization.
    try { if(new URL(dep.url).href!==dep.url) return; } catch { return; }
    versions.set(dep.name,dep.version);
    urls.add(dep.url);
  }
  return [...urls].sort();
}

/** Exact revision members only; these are data, not a workspace directory grant. */
export function browserDocumentMember(input: unknown, requested?: string):
  {path:string; content:string; mime:string; entry:boolean} | undefined {
  if(!input || typeof input!=="object") return;
  const value=input as {
    version?:unknown; execution?:unknown; rendered?:unknown; frame?:unknown;
    entry?:unknown; files?:unknown; timeline?:unknown; parameterState?:unknown;
    dependencies?:unknown; assets?:unknown;
  };
  if(value.version!==1 || value.execution!=="browser-only" || value.rendered!==false ||
    value.frame!==0 || value.timeline!==undefined || value.parameterState!==undefined ||
    browserDependencyUrls(value.dependencies)===undefined ||
    !Array.isArray(value.assets) || value.assets.length!==0 ||
    !sourceMemberPath(value.entry) || !/\.html?$/i.test(value.entry) ||
    !Array.isArray(value.files) || !value.files.length || value.files.length>64) return;
  const target=requested??value.entry;
  if(!sourceMemberPath(target)) return;
  const names=new Set<string>();
  let total=0, result:ReturnType<typeof browserDocumentMember>;
  for(const file of value.files) {
    if(!file || !sourceMemberPath(file.path) || typeof file.content!=="string" ||
      names.has(file.path.toLowerCase()) || Buffer.byteLength(file.content,"utf8")!==file.bytes ||
      file.bytes>256*1024 || sourceDigest(file.content)!==file.digest) return;
    names.add(file.path.toLowerCase());
    total+=file.bytes;
    if(total>2*1024*1024) return;
    const entry=file.path===value.entry;
    const ext=file.path.split(".").pop()?.toLowerCase();
    const mime=entry?"text/html; charset=utf-8":
      ext==="js"||ext==="mjs"?"text/javascript; charset=utf-8":
      ext==="css"?"text/css; charset=utf-8":
      ext==="json"?"application/json; charset=utf-8":
      ext==="txt"?"text/plain; charset=utf-8":undefined;
    if(!mime) return;
    if(file.path===target) result={path:file.path,content:file.content,mime,entry};
  }
  if(!value.files.some(file=>file.path===value.entry)) return;
  return result;
}

export function browserDocumentSource(input: unknown): string | undefined {
  return browserDocumentMember(input)?.content;
}

/** Data-only preview. The client decides whether to open the isolated document. */
export function browserPreview(store:Store,data:CreativeData,request:Extract<FramerRequest,{operation:"preview"}>) {
  const loaded=CodrawRuntime.loadSource(store,data,request.sourceRevision);
  try {
    loaded.assertFrame(request.frame ?? 0);
    const result={frameUnitId:request.frameUnitId,frame:request.frame ?? 0,
      execution:"browser-only" as const,rendered:false as const,...loaded.browserSource(request.parameterValues)};
    return {...result,documentAvailable:browserDocumentSource(result)!==undefined};
  } finally {loaded.dispose();}
}

/** Register an existing, session-authorized Library image. No capture or shell plan. */
export async function capturedOutput(owner: CodrawOwner, botId: string, conversationId:string, store: Store, asset: Asset,
  data: CreativeData, request: Extract<FramerRequest, {operation:"publish"}>, update: Commit) {
  if (asset.revision===undefined) throw Error("Framer: missing asset revision");
  const loaded=CodrawRuntime.loadSource(store,data,request.sourceRevision);
  try {
    const source=loaded.readSource(),frame=request.frame??0;
    loaded.assertFrame(frame);
    if(!owner.session.hasResource(botId,conversationId,request.outputUnitId))
      throw Error("Framer: output not in active session");
    const item=owner.library.assetForUnit(botId,request.outputUnitId);
    if(!item || item.storage!=="file" || item.kind!=="image") throw Error("Framer: output unavailable");
    const bytes=store.read(item.path,128*1024*1024);
    validateCapturedPng(bytes,source.composition.width,source.composition.height);
    const digest=sourceDigest(bytes);
    const prior=data.outputs.find(x=>x.sourceRevision===source.sourceRevision && x.frame===frame && x.unitId===item.unitId && x.digest===digest);
    if(prior) return {...prior,path:item.path,provenance:prior.provenance??"agent-reported",reused:true};
    if(data.outputs.length>=128) throw Error("Framer: output limit reached");
    const entry:StoredOutput={sourceRevision:source.sourceRevision,frame,assetId:item.id,unitId:item.unitId,digest,
      provenance:"client-reported",settings:{width:source.composition.width,height:source.composition.height,
        fps:source.composition.timeline?.fps??1,runtime:source.runtime,format:"png"}};
    await update(asset,{...data,outputs:[...data.outputs,entry]},asset.revision);
    return {...entry,path:item.path,reused:false};
  } finally {loaded.dispose();}
}
