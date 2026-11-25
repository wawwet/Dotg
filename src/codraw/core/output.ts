/** Captured output handling for the existing Library scene, not a renderer. */
import path from "node:path";
import type { Asset } from "../../library/Asset.js";
import type { FramerRequest } from "../../tools/framer/index.js";
import type { CodrawOwner } from "./index.js";
import { sourceDigest, sourceMemberPath, validateParameterPatch, type ParameterValues, type CreativeData, type StoredOutput, type sourceStore } from "./source.js";
import { CodrawRuntime } from "./runtime.js";
import { synapseActor } from "../../synapse/Integration.js";
import { projectWorkflow } from "../../workspace/workflow/core/source.js";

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

/** Bounded WebM metadata check, not a decoder or rendering attestation. */
export function validateCapturedWebm(bytes:Buffer,width:number,height:number):void {
  const fail=():never=>{throw Error("Framer: invalid WebM or dimensions do not match composition");};
  let budget=4096;
  function vint(at:number,end:number,id=false){
    if(at>=end)return fail();
    let n=1,mask=128;
    const first=bytes[at];
    while(mask&&!(first&mask)){n++;mask>>=1;}
    if(!mask||n>(id?4:8)||at+n>end)return fail();
    let value=BigInt(id?first:first&(mask-1));
    for(let j=1;j<n;j++)value=(value<<8n)|BigInt(bytes[at+j]);
    const unknown=!id&&value===((1n<<BigInt(7*n))-1n);
    if(!unknown&&value>BigInt(Number.MAX_SAFE_INTEGER))return fail();
    return {value:Number(value),next:at+n,unknown};
  }
  function element(at:number,end:number){
    if(--budget<0)return fail();
    const id=vint(at,end,true),size=vint(id.next,end);
    if(!size.unknown&&size.value>end-size.next)return fail();
    return {id:id.value,start:size.next,end:size.unknown?end:size.next+size.value,unknown:size.unknown};
  }
  function* children(start:number,end:number){
    for(let at=start;at<end;){
      const e=element(at,end);
      if(e.unknown)return fail();
      yield e;at=e.end;
    }
  }
  function uint(e:{start:number;end:number}){
    if(e.end-e.start<1||e.end-e.start>4)return fail();
    return bytes.readUIntBE(e.start,e.end-e.start);
  }
  const header=element(0,bytes.length);
  if(header.id!==0x1a45dfa3||header.unknown)return fail();
  const types=[...children(header.start,header.end)].filter(e=>e.id===0x4282);
  if(types.length!==1||bytes.toString("ascii",types[0].start,types[0].end)!=="webm")return fail();
  const segment=element(header.end,bytes.length);
  if(segment.id!==0x18538067||segment.end!==bytes.length)return fail();
  let tracks=0,cluster=false;
  for(let at=segment.start;at<segment.end;){
    const e=element(at,segment.end);
    if(e.id===0x1f43b675){if(e.end<=e.start)return fail();cluster=true;break;}
    if(e.unknown)return fail();
    if(e.id===0x1654ae6b){
      if(++tracks!==1)return fail();
      const entries=[...children(e.start,e.end)].filter(x=>x.id===0xae);
      if(entries.length!==1)return fail();
      const fields=[...children(entries[0].start,entries[0].end)];
      const kind=fields.filter(x=>x.id===0x83),codec=fields.filter(x=>x.id===0x86),video=fields.filter(x=>x.id===0xe0);
      if(kind.length!==1||uint(kind[0])!==1||codec.length!==1||video.length!==1||
        !["V_VP8","V_VP9","V_AV1"].includes(bytes.toString("ascii",codec[0].start,codec[0].end)))return fail();
      const dims=[...children(video[0].start,video[0].end)];
      const widths=dims.filter(x=>x.id===0xb0),heights=dims.filter(x=>x.id===0xba);
      if(widths.length!==1||heights.length!==1||uint(widths[0])!==width||uint(heights[0])!==height)return fail();
    }
    at=e.end;
  }
  if(tracks!==1||!cluster)return fail();
}

/** Native real-time recording is deliberately bounded. */
export function browserVideoExportAvailable(timeline:unknown,frame:unknown,width:unknown,height:unknown):boolean {
  const time=browserTimeline(timeline,frame);
  return !!time?.timeline&&time.frame===0&&time.timeline.durationSeconds<=60&&time.timeline.fps<=60&&
    typeof width==="number"&&typeof height==="number"&&Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&
    width>0&&height>0&&width*height<=3840*2160&&width<=4096&&height<=4096;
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
  if (file && file.unitId === output.unitId && file.storage === "file" && (expected===undefined || file.path===expected) && file.kind === (output.settings?.format==="webm"?"video":"image"))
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
      if (output.settings) (output.settings.format==="webm"?validateCapturedWebm:validateCapturedPng)(bytes,output.settings.width,output.settings.height);
      return {...output,path,provenance:output.provenance ?? "agent-reported" as const,current:output.sourceRevision===data.sourceRevision};
    } catch { /* preserve records; skip missing or changed output */ }
  }
  return null;
}

export function sourceResponse(owner: CodrawOwner, botId: string, store: Store, asset: Asset, data: CreativeData, revision = data.sourceRevision) {
  const loaded = CodrawRuntime.loadSource(store,data,revision);
  try {
    const source=loaded.readSource();
    const actor=synapseActor(botId), synapse=owner.session.synapse;
    const ids=[...new Set([asset.unitId,source.sourceUnitId,...(source.definition.assets??[])])];
    const references=ids.map(unitId=>synapse.resolve({unitId,label:unitId},actor));
    const links=synapse.linksAmong(ids,actor,2048);
    const workflow=projectWorkflow(source,{frameUnitId:asset.unitId,title:asset.name,references,links});
    return {
    frameUnitId: asset.unitId, revision: asset.revision!, title: asset.name,
    currentSourceRevision: data.sourceRevision, ...source, executionState:loaded.inspect(), workflow,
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

/** Only existing, declared Library Units can become media references. */
export function browserAssetIds(input:unknown):string[]|undefined {
  if(!Array.isArray(input)||input.length>64||
    input.some(id=>typeof id!=="string"||!/^r:[0-9a-f]{40}$/.test(id))||
    new Set(input).size!==input.length) return;
  return [...input];
}

// Inert browser media only. Never grant HTML, SVG, code or arbitrary files.
const browserMedia:Readonly<Record<string,string>>=Object.freeze({
  ".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".webp":"image/webp",
  ".gif":"image/gif",".avif":"image/avif",".bmp":"image/bmp",
  ".mp4":"video/mp4",".m4v":"video/mp4",".webm":"video/webm",".mov":"video/quicktime",
  ".wav":"audio/wav",".mp3":"audio/mpeg",".ogg":"audio/ogg",".m4a":"audio/mp4",
  ".aac":"audio/aac",".flac":"audio/flac",
});
/** Server-internal descriptor only. Library and Session remain the authorities.
 * Assets are live references, not immutable byte snapshots of the scene revision.
 */
export function browserAssetFile(owner:Pick<CodrawOwner,"library"|"session">,
  botId:string,conversationId:string,unitId:string) {
  if(!/^r:[0-9a-f]{40}$/.test(unitId)||!owner.session.hasResource(botId,conversationId,unitId)) return;
  const item=owner.library.assetForUnit(botId,unitId);
  if(!item||item.storage!=="file"||item.unitId!==unitId) return;
  const mime=browserMedia[path.extname(item.name).toLowerCase()];
  if(!mime||mime.split("/")[0]!==item.kind) return;
  const file=owner.library.resolve(botId,item.path);
  if(!file||file.size<=0) return;
  return {absolute:file.absolute,size:file.size,mime};
}

/** Effective primitive values from the existing validated revision lookup.
 * No evaluation or new parameter schema. Check transfer shape and digest.
 */
export function browserParameterValues(state:unknown):ParameterValues|undefined {
  if(state===undefined) return Object.freeze({});
  if(!state||typeof state!=="object"||Array.isArray(state)) return;
  const value=state as {mode?:unknown;values?:unknown;digest?:unknown};
  if(value.mode!=="committed"&&value.mode!=="transient") return;
  try {
    validateParameterPatch(value.values);
    if(sourceDigest(JSON.stringify(value.values))!==value.digest) return;
    return Object.freeze({...value.values});
  } catch { return; }
}

/** Same duration, FPS and frame bounds as LoadedSource.assertFrame. */
export function browserTimeline(timeline:unknown,frame:unknown=0):
  {frame:number;timeline?:{durationSeconds:number;fps:number;frameCount:number}}|undefined {
  if(typeof frame!=="number"||!Number.isSafeInteger(frame)||frame<0) return;
  if(timeline===undefined) return frame===0?{frame}:undefined;
  if(!timeline||typeof timeline!=="object"||Array.isArray(timeline)) return;
  const {durationSeconds,fps}=timeline as {durationSeconds?:unknown;fps?:unknown};
  if(typeof durationSeconds!=="number"||!Number.isFinite(durationSeconds)||durationSeconds<=0||durationSeconds>600||
    typeof fps!=="number"||!Number.isInteger(fps)||fps<1||fps>120) return;
  const frameCount=Math.round(durationSeconds*fps);
  if(frameCount<1||frame>=frameCount) return;
  return {frame,timeline:{durationSeconds,fps,frameCount}};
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
    !browserTimeline(value.timeline,value.frame) || browserParameterValues(value.parameterState)===undefined ||
    browserDependencyUrls(value.dependencies)===undefined ||
    browserAssetIds(value.assets)===undefined ||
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
export function browserPreview(owner:CodrawOwner,botId:string,conversationId:string,store:Store,data:CreativeData,request:Extract<FramerRequest,{operation:"preview"}>) {
  const loaded=CodrawRuntime.loadSource(store,data,request.sourceRevision);
  try {
    loaded.assertFrame(request.frame ?? 0);
    const result={frameUnitId:request.frameUnitId,frame:request.frame ?? 0,
      execution:"browser-only" as const,rendered:false as const,...loaded.browserSource(request.parameterValues)};
    return {...result,documentAvailable:browserDocumentSource(result)!==undefined &&
      result.assets.every(id=>browserAssetFile(owner,botId,conversationId,id)!==undefined)};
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
    const format=request.format??"png";
    if(!item || item.storage!=="file" || item.kind!==(format==="webm"?"video":"image")||
      (format==="webm"&&!/\.webm$/i.test(item.name))) throw Error("Framer: output unavailable");
    if(format==="webm"&&!browserVideoExportAvailable(source.composition.timeline,frame,source.composition.width,source.composition.height))
      throw Error("Framer: unsupported video export composition");
    const bytes=store.read(item.path,128*1024*1024);
    (format==="webm"?validateCapturedWebm:validateCapturedPng)(bytes,source.composition.width,source.composition.height);
    const digest=sourceDigest(bytes);
    const prior=data.outputs.find(x=>x.sourceRevision===source.sourceRevision && x.frame===frame && x.unitId===item.unitId && x.digest===digest && (x.settings?.format??"png")===format);
    if(prior) return {...prior,path:item.path,provenance:prior.provenance??"agent-reported",reused:true};
    if(data.outputs.length>=128) throw Error("Framer: output limit reached");
    const entry:StoredOutput={sourceRevision:source.sourceRevision,frame,assetId:item.id,unitId:item.unitId,digest,
      provenance:"client-reported",settings:{width:source.composition.width,height:source.composition.height,
        fps:source.composition.timeline?.fps??1,runtime:source.runtime,format}};
    await update(asset,{...data,outputs:[...data.outputs,entry]},asset.revision);
    return {...entry,path:item.path,reused:false};
  } finally {loaded.dispose();}
}
