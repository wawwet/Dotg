/** Read-only previews for the right-hand panel. Text is cut to whole lines with the
 * total size reported; CSV reads further. HTML gets a short-lived, directory-scoped
 * capability (renewed while the tab stays open) so an opaque sandbox can load its
 * assets without receiving the console's credentials; a small script reports link
 * clicks to the panel instead of navigating inside the frame. */
import crypto from "node:crypto";
import { browserDocumentMember, browserDependencyUrls, browserAssetIds, browserParameterValues, browserTimeline, browserVideoExportAvailable, type browserAssetFile } from "../../src/codraw/core/output.js";
import fs from "node:fs";
import path from "node:path";
import type http from "node:http";
import { IMAGE_TYPES, resolveFile, sendFileRange, type FileScope, type ResolvedFile } from "./files.js";

const PREFIX = "/amb/file-preview/";
/** Markdown, code, plain text and JSON show at most this much (cut back to a whole line). */
export const TEXT_LIMIT = 2 * 1024 * 1024;
/** CSV / TSV read up to this much; the table caps rows separately. */
export const CSV_LIMIT = 10 * 1024 * 1024;
/** HTML pages and their assets. */
export const ASSET_LIMIT = 32 * 1024 * 1024;
const TTL = 60 * 60 * 1000;
const EXPORT_TTL = 5 * 60 * 1000;
export const MAX_SCENE_EXPORT_BYTES = 32 * 1024 * 1024;
const EXPORT_MEMBER = "__codraw_export";
export const MAX_SCENE_VIDEO_BYTES = 64 * 1024 * 1024;
/** Counting lines or PDF pages past this size is skipped (the panel then omits the number). */
const SCAN_LIMIT = 256 * 1024 * 1024;
const PDF_SCAN_LIMIT = 64 * 1024 * 1024;
export const TEXT_EXT = new Set(
  [
    ".txt .log .csv .tsv .json .yaml .yml .xml .js .mjs .cjs .ts .tsx .jsx .css .py .sh .sql .toml .ini .env .md .markdown",
    ".go .rs .java .kt .swift .c .h .cpp .hpp .cs .rb .php .lua .r .dart .vue .svelte .scss .less .gradle .conf .cfg .properties .jsonl .ndjson .srt .vtt",
  ].join(" ").split(" "),
);
const TEXT_NAMES = new Set(["dockerfile", "makefile"]);
const CSV_EXT = new Set([".csv", ".tsv"]);
const PREVIEW_IMAGES: Record<string, string> = { ...IMAGE_TYPES, ".svg": "image/svg+xml" };
const ASSETS: Record<string, string> = {
  ...PREVIEW_IMAGES, ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json", ".ico": "image/x-icon", ".avif": "image/avif",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wav": "audio/wav",
};
/**
 * Injected into every page served through a grant: a plain link click is reported to the panel
 * (postMessage) instead of navigating the frame, so external links open in the system browser
 * and sibling pages open as panel tabs. Same-page anchors and links the page handles itself are left alone.
 */
export const LINK_SCRIPT =
  '<script>(function(){function f(e){if(parent===window||e.defaultPrevented||(e.type==="auxclick"&&e.button!==1))return;var t=e.target,a=t&&t.closest?t.closest("a[href],area[href]"):null;if(!a)return;var h=a.getAttribute("href")||"";if(h.charAt(0)==="#")return;var u;try{u=new URL(a.href,location.href)}catch(x){return}if(!/^(https?|file):$/.test(u.protocol))return;if(u.origin===location.origin&&u.pathname===location.pathname&&u.search===location.search&&u.hash)return;e.preventDefault();parent.postMessage({amb:"preview-link",href:u.href},"*")}addEventListener("click",f);addEventListener("auxclick",f)})();</script>';

export type Encoding = "utf-8" | "utf-8-bom" | "gbk";
export interface PreviewOptions {
  /** Force a text encoding ("auto" or missing = detect). */
  encoding?: string;
}

type SceneExport = {save:(bytes:Buffer,input:unknown)=>Promise<unknown>;format:"png"|"webm";used:boolean;expires:number};
type Grant = { root: string; entry: string; scope: FileScope; expires: number } |
  { entry:string; load:()=>Promise<unknown>; asset?:(unitId:string)=>ReturnType<typeof browserAssetFile>; export?:SceneExport; expires:number };
/** A real standalone browser document, never an app-origin eval or a server render.
 * The HTTP sandbox (not an HTML meta tag) makes the document origin opaque.
 * Its source can still navigate itself; it is not a general network/OS sandbox.
 */
export const FRAMER_DOCUMENT_HEADERS = Object.freeze({
  "content-type": "text/html; charset=utf-8",
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=()",
  "content-security-policy": [
    "sandbox allow-scripts", "default-src 'none'", "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'", "img-src data: blob:", "font-src data:",
    "media-src data: blob:", "connect-src 'none'", "worker-src 'none'",
    "object-src 'none'", "frame-src 'none'", "base-uri 'none'",
    "form-action 'none'", "frame-ancestors 'none'",
  ].join("; "),
});

/** Reuse the existing optional READY/renderFrame hook. No app bridge, no status
 * attestation and no changes to the stored scene. Ordinary HTML draws normally.
 */
// Browser playback orchestration only: the scene retains its drawing code.
const timelineBoot=String.raw`(function(config){
  const {durationSeconds,fps,frameCount}=config.timeline;
  let frame=config.frame,playing=false,raf=null,epoch=0,anchor=0,started=0;
  let pending=Promise.resolve();
  const render=async index=>{
    if(typeof window.renderFrame!=="function") throw new Error("Codraw: timeline requires renderFrame(index)");
    await window.renderFrame(index);
    frame=index;
    return frame;
  };
  // Serialize renderFrame, including async scenes. Skip stale playback work.
  const enqueue=(index,token)=>{
    const task=pending.then(()=>token===epoch?render(index):frame);
    pending=task.catch(()=>{});
    return task;
  };
  function pause(){
    ++epoch; playing=false;
    if(raf!==null){window.cancelAnimationFrame(raf);raf=null;}
  }
  const ready=new Promise((resolve,reject)=>{
    window.addEventListener("load",async()=>{
      try{
        if(window.READY!==undefined) await window.READY;
        await render(config.frame);
        resolve(frame);
      }catch(error){reject(error);}
    },{once:true});
  });
  ready.catch(error=>window.console.error("Codraw timeline:",error));
  function schedule(token){
    if(!playing||token!==epoch)return;
    raf=window.requestAnimationFrame(async now=>{
      raf=null;
      if(!playing||token!==epoch)return;
      const index=Math.min(frameCount-1,anchor+Math.max(0,Math.floor((now-started)*fps/1000)));
      try{
        if(index!==frame)await enqueue(index,token);
        if(token!==epoch||!playing)return;
        if(frame===frameCount-1){pause();return;}
        schedule(token);
      }catch(error){
        if(token===epoch)pause();
        window.console.error("Codraw timeline:",error);
      }
    });
  }
  async function seek(index){
    if(!Number.isSafeInteger(index)||index<0||index>=frameCount)throw new RangeError("Codraw: frame outside timeline");
    pause();const token=epoch;
    await ready;
    return enqueue(index,token);
  }
  async function play(){
    if(playing)return;
    pause();const token=epoch;
    await ready;await pending;
    if(token!==epoch)return;
    if(frame===frameCount-1)return;
    anchor=frame;started=window.performance.now();playing=true;
    schedule(token);
  }
  window.CODRAW_TIMELINE=Object.freeze({
    durationSeconds,fps,frameCount,initialFrame:config.frame,ready,play,pause,seek,
    get frame(){return frame;},get playing(){return playing;}
  });
  window.addEventListener("pagehide",pause);
})`;

// Only an explicit authenticated export grant receives this browser capture hook.
const videoExportBoot=String.raw`(async function(maxBytes){
  const timeline=window.CODRAW_TIMELINE;
  if(!timeline||!window.MediaRecorder)throw Error("WebM recording is unavailable");
  await timeline.ready;
  const canvases=window.document.querySelectorAll("canvas");
  if(canvases.length!==1||typeof canvases[0].captureStream!=="function")
    throw Error("Video export needs a single capture-capable canvas");
  const mime=["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"].find(type=>window.MediaRecorder.isTypeSupported(type));
  if(!mime)throw Error("WebM encoder unavailable");
  const stream=canvases[0].captureStream(0);
  const track=stream.getVideoTracks()[0];
  let recorder,timer,failure,total=0;
  const chunks=[];
  const cancel=()=>{failure=Error("Video recording interrupted");if(recorder&&recorder.state!=="inactive")recorder.stop();};
  const visibility=()=>{if(window.document.hidden)cancel();};
  const wait=ms=>new Promise(resolve=>window.setTimeout(resolve,ms));
  try{
    if(!track||typeof track.requestFrame!=="function")throw Error("Manual canvas capture unavailable");
    if(window.document.hidden)throw Error("Keep the export tab visible");
    recorder=new window.MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:6000000});
    const stopped=new Promise((resolve,reject)=>{
      recorder.ondataavailable=event=>{
        if(!event.data.size)return;
        total+=event.data.size;
        if(total>maxBytes){failure=Error("Video exceeds export limit");if(recorder.state!=="inactive")recorder.stop();return;}
        if(!failure)chunks.push(event.data);
      };
      recorder.onerror=event=>{failure=event.error||Error("Video encoder failed");reject(failure);};
      recorder.onstop=()=>failure?reject(failure):resolve();
    });
    stopped.catch(()=>{});
    window.addEventListener("pagehide",cancel,{once:true});
    window.document.addEventListener("visibilitychange",visibility);
    timer=window.setTimeout(cancel,120000);
    await timeline.seek(0);
    if(failure)throw failure;
    recorder.start(1000);
    const interval=1000/timeline.fps;
    for(let index=0;index<timeline.frameCount;index++){
      const start=window.performance.now();
      if(failure||recorder.state!=="recording")throw failure||Error("Recording stopped");
      await timeline.seek(index);
      if(failure)throw failure;
      track.requestFrame();
      await wait(Math.max(0,interval-(window.performance.now()-start)));
    }
    if(failure)throw failure;
    recorder.stop();await stopped;
    if(failure||!total)throw failure||Error("Empty recording");
    return new window.Blob(chunks,{type:"video/webm"});
  }finally{
    window.clearTimeout(timer);
    window.removeEventListener("pagehide",cancel);
    window.document.removeEventListener("visibilitychange",visibility);
    if(recorder&&recorder.state!=="inactive")recorder.stop();
    stream.getTracks().forEach(track=>track.stop());
  }
})`;

const exportBoot=String.raw`(function(url,frame,maxBytes,format,recordVideo){
  const capture=async()=>{
    if(window.CODRAW_TIMELINE){
      await window.CODRAW_TIMELINE.ready;
      await window.CODRAW_TIMELINE.seek(frame);
    }else await window.CODRAW_READY;
    let png;
    if(format==="webm")png=await recordVideo(maxBytes);
    else if(typeof window.captureFrame==="function"){
      const value=await window.captureFrame(frame,"image/png");
      if(value instanceof window.Blob)png=value;
      else if(typeof value==="string"&&value.startsWith("data:image/png;base64,")){
        if(value.length>Math.ceil(maxBytes*4/3)+64)throw Error("PNG exceeds export limit");
        const raw=window.atob(value.slice("data:image/png;base64,".length));
        const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
        png=new window.Blob([bytes],{type:"image/png"});
      }else throw Error("captureFrame must return a PNG Blob or data URL");
    }else{
      const canvases=window.document.querySelectorAll("canvas");
      if(canvases.length!==1)throw Error("Provide captureFrame for scenes without exactly one canvas");
      png=await new Promise((resolve,reject)=>{
        canvases[0].toBlob(blob=>blob?resolve(blob):reject(Error("Canvas export failed")),"image/png");
      });
    }
    if(!png||png.type!==(format==="webm"?"video/webm":"image/png")||png.size<1||png.size>maxBytes)throw Error("Invalid or oversized export");
    const response=await window.fetch(url,{method:"POST",credentials:"omit",referrerPolicy:"no-referrer",
      headers:{"content-type":"application/octet-stream"},body:png});
    if(!response.ok)throw Error("Export failed; check Library before retrying");
    return response.json();
  };
  window.CODRAW_EXPORT=capture();
  window.CODRAW_EXPORT.then(()=>{window.document.title="Codraw — "+format.toUpperCase()+" saved";},
    error=>{window.document.title="Codraw — export failed";window.console.error("Codraw export:",error);});
})`;

export function framerDocumentHtml(source:string,assetUrls:Readonly<Record<string,string>>={},parameterState?:unknown,timeline?:unknown,frame:unknown=0,exportUrl?:string,exportFormat:"png"|"webm"="png") {
  const values=browserParameterValues(parameterState);
  if(values===undefined) throw Error("Invalid browser parameter state");
  // Embed data as a JSON expression; no value can terminate the script element.
  const safeJson=(value:unknown)=>JSON.stringify(value).replace(/</g,"\\u003c")
    .replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029");
  const assets=safeJson(assetUrls), parameters=safeJson(values);
  const temporal=browserTimeline(timeline,frame);
  if(!temporal)throw Error("Invalid browser timeline");
  const playback=temporal.timeline
    ? timelineBoot+"("+safeJson(temporal)+");"
    : "window.CODRAW_READY=new Promise((resolve,reject)=>window.addEventListener('load',async()=>{try{if(window.READY!==undefined)await window.READY;if(typeof window.renderFrame==='function')await window.renderFrame(0);resolve();}catch(error){reject(error);}},{once:true}));window.CODRAW_READY.catch(error=>window.console.error('Codraw:',error));";
  const boot="<script>window.CODRAW_ASSETS=Object.freeze("+assets+");window.CODRAW_PARAMETERS=Object.freeze("+parameters+");"+playback+(exportUrl?exportBoot+"("+safeJson(exportUrl)+","+temporal.frame+","+(exportFormat==="webm"?MAX_SCENE_VIDEO_BYTES:MAX_SCENE_EXPORT_BYTES)+","+safeJson(exportFormat)+","+(exportFormat==="webm"?videoExportBoot:"null")+");":"")+"</script>";
  const doctype=/^\uFEFF?\s*<!doctype html\s*>/i.exec(source);
  return doctype ? source.slice(0,doctype[0].length)+boot+source.slice(doctype[0].length) : "<!doctype html>"+boot+source;
}


/** Pages forwards its own public origin; direct Node requests use their Host.
 * Only a parsed HTTP(S) origin is ever included in the capability-scoped CSP.
 */
function sceneOrigin(req:http.IncomingMessage):string {
  const forwarded=req.headers["x-dotg-preview-origin"];
  const raw=typeof forwarded==="string"?forwarded:
    ((req.socket as {encrypted?:boolean}).encrypted?"https://":"http://")+(req.headers.host||"localhost");
  const url=new URL(raw);
  if(!["http:","https:"].includes(url.protocol)||url.username||url.password||
    url.pathname!=="/"||url.search||url.hash) throw Error("Invalid preview origin");
  return url.origin;
}

export function sceneDocumentHeaders(origin:string,key:string,mime:string,dependencies:unknown=[]):Record<string,string> {
  const urls=browserDependencyUrls(dependencies);
  if(!urls) throw Error("Invalid browser dependencies");
  const prefix=origin+PREFIX+key+"/";
  const scripts=[prefix,...urls].join(" ");
  return {...FRAMER_DOCUMENT_HEADERS,"content-type":mime,
    "cross-origin-resource-policy":"cross-origin","access-control-allow-origin":"*",
    "content-security-policy":FRAMER_DOCUMENT_HEADERS["content-security-policy"]
      .replace("script-src 'unsafe-inline'","script-src 'unsafe-inline' "+scripts)
      .replace("style-src 'unsafe-inline'","style-src 'unsafe-inline' "+prefix)
      .replace("img-src data: blob:","img-src data: blob: "+prefix)
      .replace("media-src data: blob:","media-src data: blob: "+prefix)
      .replace("connect-src 'none'","connect-src "+prefix)};
}

const inside = (file: string, root: string) => {
  const rel = path.relative(root, file);
  return !path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep);
};

let gbkDecoder: TextDecoder | null | undefined;
function gbk(fatal: boolean): TextDecoder | null {
  if (gbkDecoder === undefined) {
    try { gbkDecoder = new TextDecoder("gbk"); } catch { gbkDecoder = null; }
  }
  if (!gbkDecoder) return null;
  return fatal ? new TextDecoder("gbk", { fatal: true }) : gbkDecoder;
}

/** UTF-8 (with or without BOM) or GBK; `want` forces one. Undecodable bytes become U+FFFD. */
export function decodeText(buf: Buffer, want?: string): { text: string; encoding: Encoding; detected: Encoding } {
  const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const utf8 = (b: Buffer) => new TextDecoder("utf-8").decode(b);
  let detected: Encoding = bom ? "utf-8-bom" : "utf-8";
  let gbkText: string | undefined;
  if (!bom) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      try {
        const d = gbk(true);
        if (d) { gbkText = d.decode(buf); detected = "gbk"; }
      } catch { /* neither: show UTF-8 with replacement characters */ }
    }
  }
  const choice: Encoding = want === "gbk" ? (gbk(false) ? "gbk" : detected) : want === "utf-8" ? (bom ? "utf-8-bom" : "utf-8") : detected;
  if (choice === "gbk") return { text: gbkText ?? gbk(false)!.decode(buf), encoding: "gbk", detected };
  return { text: utf8(bom ? buf.subarray(3) : buf), encoding: choice, detected };
}

/** Whole lines only: drop a trailing partial line (both UTF-8 and GBK never use 0x0A inside a character). */
export function cutToLine(buf: Buffer): Buffer {
  const nl = buf.lastIndexOf(0x0a);
  return nl >= 0 ? buf.subarray(0, nl + 1) : buf;
}

async function countLines(file: string, size: number): Promise<number | undefined> {
  if (size > SCAN_LIMIT) return undefined;
  let n = 0;
  let last = 0x0a;
  for await (const chunk of fs.createReadStream(file, { highWaterMark: 1 << 20 }) as AsyncIterable<Buffer>) {
    let i = -1;
    while ((i = chunk.indexOf(0x0a, i + 1)) !== -1) n++;
    if (chunk.length) last = chunk[chunk.length - 1];
  }
  return last === 0x0a ? n : n + 1;
}

/** Page count from the page tree (/Type /Pages … /Count n), else counted /Type /Page objects; undefined when unreadable. */
export function pdfPages(buf: Buffer): number | undefined {
  const s = buf.toString("latin1");
  let best = 0;
  const count = /\/Count\s+(\d+)/g;
  for (let m; (m = count.exec(s)); ) {
    const open = s.lastIndexOf("<<", m.index);
    const close = s.indexOf(">>", m.index);
    const dict = s.slice(open < 0 ? Math.max(0, m.index - 512) : open, close < 0 ? m.index + 512 : close);
    if (/\/Type\s*\/Pages\b/.test(dict)) best = Math.max(best, Number(m[1]));
  }
  if (!best) best = (s.match(/\/Type\s*\/Page(?![A-Za-z])/g) || []).length;
  return best > 0 && best < 1_000_000 ? best : undefined;
}

/** Plain text when it has no NUL byte; files without an extension (LICENSE, .gitignore) are sniffed this way. */
const looksBinary = (buf: Buffer) => buf.subarray(0, 8192).includes(0);

async function readHead(file: string, limit: number): Promise<{ buf: Buffer; truncated: boolean }> {
  const handle = await fs.promises.open(file, "r");
  try {
    // Bound the read even if the agent grows the file after it was resolved.
    const buf = Buffer.alloc(limit + 1);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    if (bytesRead > limit) return { buf: cutToLine(buf.subarray(0, limit)), truncated: true };
    return { buf: buf.subarray(0, bytesRead), truncated: false };
  } finally { await handle.close(); }
}

/** How the panel shows a file name: markdown / text / … are decided by the panel from the extension. */
export function isTextName(name: string): boolean {
  const lower = name.toLowerCase();
  return TEXT_EXT.has(path.extname(lower)) || TEXT_NAMES.has(lower);
}

export class FilePreviews {
  private grants = new Map<string, Grant>();

  async describe(file: ResolvedFile, scope: FileScope, opts: PreviewOptions = {}) {
    const name = path.basename(file.path);
    const ext = path.extname(name).toLowerCase();
    // Size and time come from the read itself: the agent may have rewritten the file since it was resolved.
    let st: fs.Stats;
    try { st = await fs.promises.stat(file.path); } catch { st = { size: file.size, mtimeMs: file.mtimeMs } as fs.Stats; }
    const meta = { name, path: file.path, size: st.size, mtimeMs: st.mtimeMs };
    if (st.size === 0) return { ...meta, kind: "empty" };
    if (PREVIEW_IMAGES[ext]) return { ...meta, kind: "image" };
    if (ext === ".pdf") {
      let pages: number | undefined;
      if (st.size <= PDF_SCAN_LIMIT) {
        try { pages = pdfPages(await fs.promises.readFile(file.path)); } catch { pages = undefined; }
      }
      return { ...meta, kind: "pdf", ...(pages ? { pages } : {}) };
    }
    if (ext === ".html" || ext === ".htm") {
      if (st.size > ASSET_LIMIT) return { ...meta, kind: "tooLarge", limit: ASSET_LIMIT };
      const { buf, truncated } = await readHead(file.path, TEXT_LIMIT);
      const decoded = decodeText(buf, opts.encoding);
      return { ...meta, kind: "html", url: this.grant(file.path, scope), ...decoded, truncated };
    }
    const sniff = !ext || !isTextName(name);
    if (sniff && ext) return { ...meta, kind: "unsupported" };
    const { buf, truncated } = await readHead(file.path, CSV_EXT.has(ext) ? CSV_LIMIT : TEXT_LIMIT);
    if (looksBinary(buf)) return { ...meta, kind: "unsupported" };
    const decoded = decodeText(buf, opts.encoding);
    const totalLines = truncated ? await countLines(file.path, st.size).catch(() => undefined) : undefined;
    return { ...meta, kind: "text", ...decoded, truncated, ...(totalLines ? { totalLines } : {}) };
  }

  private nextKey():string {
    const now = Date.now();
    for (const [key, grant] of this.grants) if (grant.expires <= now) this.grants.delete(key);
    while (this.grants.size >= 64) this.grants.delete(this.grants.keys().next().value!);
    return crypto.randomBytes(24).toString("base64url");
  }

  private grant(entry: string, scope: FileScope): string {
    const key=this.nextKey();
    this.grants.set(key, { root: path.dirname(entry), entry, scope, expires: Date.now() + TTL });
    return `${PREFIX}${key}/${encodeURIComponent(path.basename(entry))}`;
  }

  /** Scene grants share the existing expiry and capacity; no files are copied.
   * Every member request rechecks the session and the committed revision. */
  sceneGrant(input:unknown,load:()=>Promise<unknown>,asset?:(unitId:string)=>ReturnType<typeof browserAssetFile>,save?:SceneExport["save"],format:"png"|"webm"="png"):string|undefined {
    const entry=browserDocumentMember(input);
    if(!entry) return;
    const ids=browserAssetIds((input as {assets:unknown}).assets)!;
    if(ids.length && (!asset||ids.some(id=>!asset(id)))) return;
    const key=this.nextKey();
    if(save&&(input as {parameterState?:{mode?:string}}).parameterState?.mode==="transient")return;
    const scene=input as {timeline?:unknown;frame?:unknown;width?:unknown;height?:unknown};
    if(save&&format==="webm"&&!browserVideoExportAvailable(scene.timeline,scene.frame,scene.width,scene.height))return;
    this.grants.set(key,{entry:entry.path,load,asset,expires:Date.now()+TTL,
      ...(save?{export:{save,format,used:false,expires:Date.now()+EXPORT_TTL}}:{})});
    return PREFIX+key+"/"+entry.path.split("/").map(encodeURIComponent).join("/");
  }

  /** Keep an open page's asset grant alive (the panel calls this while the tab stays open). */
  renew(url: unknown): boolean {
    if (typeof url !== "string") return false;
    let pathname: string;
    try { pathname = new URL(url, "http://localhost").pathname; } catch { return false; }
    if (!pathname.startsWith(PREFIX)) return false;
    const grant = this.grants.get(pathname.slice(PREFIX.length).split("/")[0]);
    if (!grant || grant.expires <= Date.now() || "load" in grant) return false;
    grant.expires = Date.now() + TTL;
    return true;
  }

  static isAssetRequest(req: http.IncomingMessage, url: URL) {
    if(!url.pathname.startsWith(PREFIX))return false;
    if(req.method==="GET"||req.method==="HEAD")return true;
    return (req.method==="POST"||req.method==="OPTIONS")&&!url.search&&
      /^[A-Za-z0-9_-]{32}\/__codraw_export$/.test(url.pathname.slice(PREFIX.length));
  }

  serve(req: http.IncomingMessage, res: http.ServerResponse, url: URL): boolean {
    if (!FilePreviews.isAssetRequest(req, url)) return false;
    const fail = () => { if (!res.headersSent) res.writeHead(404, { "cache-control": "no-store" }).end("not found"); else res.destroy(); return true; };
    const [key, ...parts] = url.pathname.slice(PREFIX.length).split("/");
    const grant = this.grants.get(key);
    if (!grant || grant.expires <= Date.now()) { this.grants.delete(key); return fail(); }
    let rel: string;
    try { rel = parts.map(decodeURIComponent).join("/"); } catch { return fail(); }
    if (!rel || rel.includes("\\") || rel.includes("\0") || rel.split("/").some((p) => p === ".." || p === ".") || path.isAbsolute(rel)) return fail();
    if(rel===EXPORT_MEMBER || req.method==="POST" || req.method==="OPTIONS"){
      const ticket="load" in grant?grant.export:undefined;
      if(rel!==EXPORT_MEMBER||!ticket||ticket.used||ticket.expires<=Date.now()||req.headers.origin!=="null")return fail();
      const headers={"access-control-allow-origin":"null","cache-control":"no-store",
        "x-content-type-options":"nosniff","content-type":"application/json; charset=utf-8",
        "content-security-policy":"sandbox; default-src 'none'"};
      if(req.method==="OPTIONS"){
        if(req.headers["access-control-request-method"]!=="POST"||
          String(req.headers["access-control-request-headers"]??"").toLowerCase().trim()!=="content-type")return fail();
        res.writeHead(204,{...headers,"access-control-allow-methods":"POST","access-control-allow-headers":"content-type"}).end();
        return true;
      }
      const maxBytes=ticket.format==="webm"?MAX_SCENE_VIDEO_BYTES:MAX_SCENE_EXPORT_BYTES;
      if(req.method!=="POST"||req.headers["content-type"]!=="application/octet-stream"||
        Number(req.headers["content-length"]??0)>maxBytes)return fail();
      // Consume before any asynchronous work, including failures. Never retry
      // a write implicitly or let normal preview grants publish.
      ticket.used=true;
      const load=(grant as Extract<Grant,{load:()=>Promise<unknown>}>).load;
      void (async()=>{
        try{
          const chunks:Buffer[]=[];let total=0;
          for await(const chunk of req){
            const bytes=Buffer.from(chunk);total+=bytes.length;
            if(total>maxBytes)throw Error("Export too large");
            chunks.push(bytes);
          }
          if(this.grants.get(key)!==grant||ticket.expires<=Date.now())throw Error("Export expired");
          const input=await load();
          if(this.grants.get(key)!==grant||ticket.expires<=Date.now()||
            !browserDocumentMember(input)||(input as {documentAvailable?:boolean}).documentAvailable!==true||
            (input as {parameterState?:{mode?:string}}).parameterState?.mode==="transient")throw Error("Export unavailable");
          const result=await ticket.save(Buffer.concat(chunks,total),input);
          res.writeHead(201,headers).end(JSON.stringify(result));
        }catch{
          if(!res.headersSent)res.writeHead(400,headers).end(JSON.stringify({error:"Export failed; check Library before retrying"}));
          else res.destroy();
        }
      })();
      return true;
    }
    if("load" in grant) {
      // A capability authorizes only this verified revision. Never resolve an
      // arbitrary filesystem path or reuse browser credentials inside the scene.
      grant.load().then(input=>{
        if(this.grants.get(key)!==grant || grant.expires<=Date.now()) return fail();
        const entry=browserDocumentMember(input);
        if(!entry|| (input as {documentAvailable?:boolean}).documentAvailable===false) return fail();
        const ids=browserAssetIds((input as {assets:unknown}).assets)!;
        if(rel.startsWith("__codraw_assets/")) {
          const id=rel.slice("__codraw_assets/".length);
          if(!ids.includes(id)) return fail();
          const file=grant.asset?.(id);
          if(!file) return fail();
          // Keep media inert, even if it is navigated to as a document.
          sendFileRange(req,res,file.absolute,file.size,{
            "content-type":file.mime,"content-security-policy":"sandbox; default-src 'none'",
            "x-content-type-options":"nosniff","cache-control":"private, no-store",
            "access-control-allow-origin":"*","cross-origin-resource-policy":"cross-origin",
            "referrer-policy":"no-referrer",
          });
          return;
        }
        const member=browserDocumentMember(input,rel);
        if(!member) return fail();
        const headers=sceneDocumentHeaders(sceneOrigin(req),key,member.mime,(input as {dependencies:unknown}).dependencies);
        const urls=Object.fromEntries(ids.map(id=>[id,PREFIX+key+"/__codraw_assets/"+encodeURIComponent(id)]));
        const scene=input as {parameterState?:unknown;timeline?:unknown;frame:number};
        const exportUrl=grant.export&&!grant.export.used&&grant.export.expires>Date.now()?PREFIX+key+"/"+EXPORT_MEMBER:undefined;
        const body=member.entry?framerDocumentHtml(member.content,urls,scene.parameterState,scene.timeline,scene.frame,exportUrl,grant.export?.format):member.content;
        res.writeHead(200,headers);
        res.end(req.method==="HEAD"?undefined:body);
      }).catch(fail);
      return true;
    }
    const file = resolveFile(path.join(grant.root, rel), grant.scope);
    if (!file || !inside(file.path, grant.root) || file.size > ASSET_LIMIT) return fail();
    // Delivered files outside the workspace do not grant access to their siblings.
    let workspace: string;
    try { workspace = fs.realpathSync(grant.scope.workspace); } catch { return fail(); }
    if (!inside(grant.entry, workspace) && file.path !== grant.entry) return fail();
    const mime = ASSETS[path.extname(file.path).toLowerCase()];
    if (!mime) return fail();
    const host = req.headers.host || "localhost";
    const sources = [`http://${host}${PREFIX}${key}/`, `https://${host}${PREFIX}${key}/`].join(" ");
    const headers: Record<string, string> = {
      "content-type": mime, "cache-control": "no-store",
      "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      // No cookies, console API access, parent access, popups, forms or nested frames.
      "content-security-policy": `sandbox allow-scripts; default-src 'none'; script-src ${sources} https: 'unsafe-inline'; style-src ${sources} https: 'unsafe-inline'; img-src ${sources} https: data: blob:; font-src ${sources} https: data:; media-src ${sources} blob:; connect-src ${sources}; frame-src 'none'; object-src 'none'; base-uri ${sources}; form-action 'none'; frame-ancestors 'self'`,
      // ES modules and fetch() inside the opaque sandbox use CORS without credentials.
      "access-control-allow-origin": "*",
    };
    if (mime.startsWith("text/html")) {
      fs.promises.readFile(file.path).then((body) => {
        const page = withLinkScript(body);
        headers["content-length"] = String(page.length);
        res.writeHead(200, headers);
        res.end(req.method === "HEAD" ? undefined : page);
      }, fail);
      return true;
    }
    headers["content-length"] = String(file.size);
    if (req.method === "HEAD") { res.writeHead(200, headers).end(); return true; }
    const stream = fs.createReadStream(file.path);
    stream.once("open", () => { res.writeHead(200, headers); stream.pipe(res); });
    stream.once("error", fail);
    res.once("close", () => stream.destroy());
    return true;
  }
}

/** The link script goes right after <head> (or <html>, or the doctype) so the page stays in standards mode. */
export function withLinkScript(body: Buffer): Buffer {
  const head = body.subarray(0, 65536).toString("latin1");
  const m = /<head\b[^>]*>/i.exec(head) || /<html\b[^>]*>/i.exec(head) || /<!doctype[^>]*>/i.exec(head);
  const bom = body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf ? 3 : 0;
  const at = m ? m.index + m[0].length : bom;
  return Buffer.concat([body.subarray(0, at), Buffer.from(LINK_SCRIPT, "latin1"), body.subarray(at)]);
}
