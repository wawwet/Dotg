/** Access the original Codraw kit and its bounded, fixed script entry points. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile, spawn, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import type { JsonValue } from "../meta/Contract.js";
import { codrawKit } from "../skills/codraw.js";
import { effectiveParameterValues, sourceDigest, sourceMemberPath, type CreativeData, type sourceStore, type SourceDefinition } from "./source.js";

const exec = promisify(execFile);

/** Fixed callers choose the script and args. No shell or inherited secrets. */
export function runCodrawScript(python: string, script: string, args: string[],
  cwd: string, timeout: number, extraEnv: NodeJS.ProcessEnv = {}) {
  return exec(python, [script, ...args], {
    cwd, timeout, maxBuffer: 1024 * 1024, windowsHide: true, encoding: "utf8",
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      HOME: cwd, USERPROFILE: cwd, TMPDIR: cwd, TEMP: cwd, TMP: cwd,
      PYTHONNOUSERSITE: "1", PYTHONUTF8: "1", ...extraEnv },
  });
}

type CatalogRow = Record<string, unknown>;

export type SearchFn = (kind: "sound" | "music", query: string, limit: number, script: string, python: string) => Promise<unknown>;
function publicUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return;
  try { const u = new URL(value); if (u.protocol === "https:" && !u.username && !u.password) return u.href; } catch { /* invalid URL */ }
}
function text(value: unknown, max = 300): string { return typeof value === "string" ? value.slice(0, max) : ""; }
async function searchAudio(kind: "sound" | "music", q: string, limit: number, script: string, python: string) {
  // Search only (no fetch/thumbnail for audio), fixed no-key providers, no
  // workspace paths, credentials or global Codraw history given to the process.
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-framer-search-"));
  try {
    const run = await runCodrawScript(python, script, ["search", "--q=" + q, "--type", kind,
      "--sources", kind === "sound" ? "wikimedia,openverse" : "archive,openverse",
      "--licence", "cc0,pd,cc-by", "--n", String(limit), "--max-wait", "15", "--out", "results"],
      cwd, 45_000, { CINECODE_KEYS: path.join(cwd, "keys.env"),
        CINECODE_SOUNDS_CACHE: path.join(cwd, "sounds"), CINECODE_SHOWN_SOUNDS: path.join(cwd, "shown.json") });
    const resultPath = path.join(cwd, "results", "results.json");
    if (fs.statSync(resultPath).size > 1024 * 1024) throw new Error("Framer: search result budget exceeded");
    const parsed = JSON.parse(fs.readFileSync(resultPath, "utf8"));
    if (!Array.isArray(parsed.results)) throw new Error("Framer: invalid Codraw search result");
    const results = parsed.results.slice(0, limit * 2).flatMap((r: CatalogRow) => {
      if (!r || !["cc0", "pd", "cc-by"].includes(String(r.licence))) return [];
      const page = publicUrl(r.page);
      if (!page) return [];
      return [{ id: text(r.id), source: text(r.source), title: text(r.title), creator: text(r.creator),
        licence: text(r.licence), licenceUrl: publicUrl(r.licence_url), page,
        ...(typeof r.duration === "number" && Number.isFinite(r.duration) ? { duration: r.duration } : {}) }];
    });
    return { kind, query: q, results, diagnostics: String(run.stdout).split("\n").filter(line => line.includes(": skipped (")).slice(0, 4),
      downloaded: false, note: "Search candidates only; verify the source license before importing or using media." };
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
}

export class CodrawRuntime {
  private python: string | undefined | null = null;
  private mediaTools: boolean | undefined;

  constructor(private readonly kit: () => string = codrawKit,
    private readonly search: SearchFn = searchAudio) {}

  /** Load the exact revision through the owner-scoped Source store, never eval. */
  static loadSource(store: ReturnType<typeof sourceStore>, data: CreativeData, revision: string) {
    return new LoadedSource(store.open(data, revision),store.fixtureAsset);
  }

  interpreter() {
    if (this.python === null) this.python = (process.platform === "win32" ? ["python", "py"] : ["python3", "python"])
      .find(exe => spawnSync(exe, ["-c", "import sys; assert sys.version_info >= (3, 9)"],
        { timeout: 1500, stdio: "ignore", windowsHide: true }).status === 0);
    return this.python;
  }
  sourceExists(relative: string): boolean {
    try { this.sourcePath(relative); return true; } catch { return false; }
  }

  private sourcePath(relative: string): string {
    const root = fs.realpathSync(this.kit());
    const file = fs.realpathSync(path.join(root, relative));
    if (!file.startsWith(root + path.sep) || !fs.statSync(file).isFile())
      throw new Error("Framer: invalid Codraw source");
    return file;
  }
  ffmpegAvailable() {
    return this.mediaTools ??= ["ffmpeg", "ffprobe"].every(exe =>
      spawnSync(exe, ["-version"], { timeout: 1500, stdio: "ignore", windowsHide: true }).status === 0);
  }
  read(relative: string, max = 256 * 1024): string {
    const file = this.sourcePath(relative);
    if (fs.statSync(file).size > max)
      throw new Error("Framer: invalid Codraw source");
    return fs.readFileSync(file, "utf8");
  }

  catalog(file: string, key: string, params: Readonly<Record<string, JsonValue>>) {
    const rows = JSON.parse(this.read(file))[key] as CatalogRow[];
    if (!Array.isArray(rows)) throw new Error("Framer: invalid source catalog");
    return { kind: "catalog", total: rows.length,
      items: rows.filter(row => !params.query ||
        JSON.stringify(row).toLowerCase().includes(String(params.query).toLowerCase()))
        .slice(0, Number(params.limit ?? 100)) };
  }

  style(id: string) {
    const styles = JSON.parse(this.read("styles/index.json")).styles as CatalogRow[];
    const style = styles.find(row => row.id === id);
    if (!style || typeof style.id !== "string" || !/^[a-z0-9-]+$/.test(style.id))
      throw new Error("Framer: unknown style");
    return { kind: "recipe", style, recipe: this.read("styles/" + style.id + ".md", 64 * 1024) };
  }

  audioSearch(kind: "sound" | "music", query: string, limit: number) {
    const python = this.interpreter();
    if (!python) throw new Error("Framer: Python unavailable");
    return this.search(kind, query, limit, this.sourcePath("scripts/asset_search.py"), python);
  }
}

/** A preparation plan only; execution must be admitted by the authorized shell. */
export function capturePlan(frameUnitId: string, source: { sourceRevision: string; sourcePath: string;
  composition: { width: number; height: number; timeline?: { fps: number } } },
  frame: number, count: number, out: string, outputPath: string) {
  return { frameUnitId, sourceRevision: source.sourceRevision, frame, outputPath,
    execution: "authorized-shell-required", script: "scripts/capture.mjs",
    args: ["--url", source.sourcePath, "--out", out, "--frames", String(frame), "--format", "png",
      "--params", "w=" + source.composition.width + "&h=" + source.composition.height +
        "&frames=" + count + "&fps=" + (source.composition.timeline?.fps ?? 1)],
    note: "Run the installed Codraw skill script from the bot workspace using the existing approved shell. This is a plan, not a completed render." };

}


type Dependency = NonNullable<SourceDefinition["dependencies"]>[number];
type FixtureResource = {url:string;mime:string;digest:string;bytes:number;contentBase64:string} & (
  {kind:"dependency";name:string;version:string;attempts:number} |
  {kind:"asset";unitId:string;assetId:string});
export interface FixtureResourcePolicy {
  /** Host-side admission only; never constructed from agent request fields. */
  readonly approveDependency: (dependency: Readonly<Dependency & {url:string}>) => boolean;
  /** Trusted transport injection for tests. Production uses the host fetch. */
  readonly fetch?: typeof fetch;
}

/** Initial reviewed-fixture policy: exact npm package/version and explicit JS file on these CDNs.
 * No arbitrary hosts, redirects, ranges, query options, aliases or unversioned downloads.
 */
export function pinnedDependencyUrl(dependency: Dependency): string {
  const {name,version,url}=dependency;
  if (!url || !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name) ||
      !/^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?$/i.test(version)) throw new Error("Codraw Runtime: explicit pinned dependency URL required");
  const prefixes=["https://cdn.jsdelivr.net/npm/","https://unpkg.com/"].map(p=>p+name+"@"+version+"/");
  const prefix=prefixes.find(p=>url.startsWith(p));
  const member=prefix && url.slice(prefix.length);
  if (!member || !sourceMemberPath(member) || !/\.m?js$/i.test(member) ||
      new URL(url).href!==url) throw new Error("Codraw Runtime: dependency URL does not match approved package/version policy");
  return url;
}

async function downloadFixtureDependency(url:string,maxBytes:number,deadline:number,transport:typeof fetch) {
  if (maxBytes<=0) throw new Error("Codraw Runtime: resource budget exceeded");
  let attempts=0;
  while (attempts<3 && Date.now()<deadline) {
    attempts++;
    const signal=AbortSignal.timeout(Math.max(1,Math.min(10000,deadline-Date.now())));
    let response: Response;
    try {
      response=await transport(url,{method:"GET",redirect:"manual",credentials:"omit",cache:"no-store",signal,
        headers:{Accept:"text/javascript, application/javascript"}});
    } catch {
      if (attempts<3 && Date.now()<deadline) continue;
      throw new Error("Codraw Runtime: dependency transport failed after "+attempts+" attempts");
    }
    if ([408,429,500,502,503,504].includes(response.status)) {
      await response.body?.cancel().catch(()=>{});
      if (attempts<3 && Date.now()<deadline) continue;
      throw new Error("Codraw Runtime: dependency unavailable after "+attempts+" attempts (HTTP "+response.status+")");
    }
    const mime=response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    const length=response.headers.get("content-length");
    if (response.status!==200 || response.redirected || (response.url && response.url!==url) ||
        !["text/javascript","application/javascript","application/ecmascript","text/ecmascript"].includes(mime ?? "") ||
        !response.body || (length!==null && (!/^\d+$/.test(length)||Number(length)>maxBytes))) {
      await response.body?.cancel().catch(()=>{});
      throw new Error("Codraw Runtime: dependency response denied");
    }
    const reader=response.body.getReader(), chunks:Buffer[]=[];
    let size=0;
    try {
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        size+=value.byteLength;
        if (size>maxBytes) throw new Error("Codraw Runtime: dependency byte budget exceeded");
        chunks.push(Buffer.from(value));
      }
    } catch (error) {
      // Budget and malformed content are permanent failures, never retried.
      await reader.cancel().catch(()=>{});
      if (error instanceof Error && error.message==="Codraw Runtime: dependency byte budget exceeded") throw error;
      if (attempts<3 && Date.now()<deadline) continue;
      throw new Error("Codraw Runtime: dependency body failed after "+attempts+" attempts");
    } finally { reader.releaseLock(); }
    const bytes=Buffer.concat(chunks,size), content=bytes.toString("utf8");
    if (!size || !content.trim() || content.includes("\0") || !Buffer.from(content,"utf8").equals(bytes))
      throw new Error("Codraw Runtime: invalid dependency content");
    if (Date.now()>=deadline) throw new Error("Codraw Runtime: dependency deadline exceeded");
    return {bytes,attempts};
  }
  throw new Error("Codraw Runtime: dependency deadline exceeded");
}

/** Host configuration, never accepted from Source or Framer request data.
 * runtimeRoot is an administrator-provisioned, dedicated Linux runtime image
 * (Node, Chromium, shared libraries/fonts; no application data or credentials).
 */
export interface FixtureIsolationPolicy {
  readonly runtimeRoot: string;
  readonly cgroupRoot: string;
  readonly nodePath: string;
  readonly chromePath: string;
  readonly deadlineMs: number;
  readonly pidsMax: number;
  readonly outputMaxBytes: number;
}
const FIXTURE_MEMORY = 512*1024*1024;
const FIXTURE_PACKAGE_MAX = 16*1024*1024;
const BWRAP_PATHS = ["/usr/bin/bwrap","/usr/local/bin/bwrap","/bin/bwrap"] as const;
function isolationError(reason:string): never {
  throw new Error("Codraw Runtime: isolation unavailable: "+reason);
}

/** No environment flag or self-reported CDP limit is an execution grant. */
export function fixtureIsolationPreflight(policy:FixtureIsolationPolicy) {
  if (process.platform!=="linux") isolationError("Linux host containment required");
  if (!policy || !Number.isSafeInteger(policy.deadlineMs)||policy.deadlineMs<1||policy.deadlineMs>120000||
      !Number.isSafeInteger(policy.pidsMax)||policy.pidsMax<1||
      !Number.isSafeInteger(policy.outputMaxBytes)||policy.outputMaxBytes<1||policy.outputMaxBytes>128*1024*1024)
    isolationError("invalid host limits");
  const bwrap=BWRAP_PATHS.find(file=>{try{fs.accessSync(file,fs.constants.X_OK);return fs.statSync(file).isFile();}catch{return false;}});
  if (!bwrap) isolationError("Bubblewrap missing");
  let root:string,group:string;
  try{
    root=fs.realpathSync(policy.runtimeRoot);
    group=fs.realpathSync(policy.cgroupRoot);
    if(root==="/"||!fs.statSync(root).isDirectory()||!group.startsWith("/sys/fs/cgroup/")||
        !fs.statSync(group).isDirectory()) isolationError("dedicated runtime and delegated cgroup required");
    for(const dir of ["tmp","run","proc","dev","input","output"]){
      const file=path.join(root,dir);
      if(!fs.lstatSync(file).isDirectory()||fs.realpathSync(file)!==file) isolationError("invalid runtime mountpoint");
    }
    for(const executable of [policy.nodePath,policy.chromePath]){
      if(typeof executable!=="string"||!/^\/[A-Za-z0-9._/-]+$/.test(executable)||
          executable.split("/").some(x=>x===".."||x===".")||executable.includes("//"))
        isolationError("invalid runtime executable path");
      const actual=fs.realpathSync(path.join(root,executable));
      if(!actual.startsWith(root+path.sep)||!fs.statSync(actual).isFile()) isolationError("runtime executable unavailable");
      fs.accessSync(actual,fs.constants.X_OK);
    }
    const controllers=fs.readFileSync(path.join(group,"cgroup.subtree_control"),"utf8").trim().split(/\s+/);
    if(!controllers.includes("memory")||!controllers.includes("pids")) isolationError("memory and pids controllers not delegated");
    fs.accessSync(group,fs.constants.W_OK|fs.constants.X_OK);
  }catch(error){
    if(error instanceof Error && error.message.startsWith("Codraw Runtime: isolation unavailable:")) throw error;
    isolationError("runtime image or cgroup delegation unavailable");
  }
  return {bwrap,root,group};
}
type FixturePackage = ReturnType<LoadedSource["fixtureResources"]> |
  Awaited<ReturnType<LoadedSource["resolveFixtureResources"]>>;

/** Decode the single pipe envelope only after process-group cleanup. */
export function decodeFixtureEnvelope(bytes:Buffer,maxBytes:number) {
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>128*1024*1024||
      bytes.length>Math.ceil(maxBytes/3)*4+1024*1024) throw Error("Codraw Runtime: fixture output budget exceeded");
  const envelope=JSON.parse(bytes.toString("utf8"));
  if(!envelope||typeof envelope!=="object"||Object.keys(envelope).length!==2||
      !Object.hasOwn(envelope,"report")||!envelope.report||typeof envelope.report!=="object"||
      typeof envelope.png!=="string"||envelope.png.length>Math.ceil(maxBytes/3)*4)
    throw Error("Codraw Runtime: invalid fixture envelope");
  if(Buffer.byteLength(JSON.stringify(envelope.report),"utf8")>1024*1024)
    throw Error("Codraw Runtime: fixture report budget exceeded");
  const png=Buffer.from(envelope.png,"base64");
  if(!png.length||png.length>maxBytes||png.toString("base64")!==envelope.png)
    throw Error("Codraw Runtime: invalid fixture output encoding");
  return {report:envelope.report,png};
}

/**
 * Reviewed fixtures ONLY. Reuses the existing capture script and Bubblewrap,
 * with a per-run delegated cgroup. Nothing in this path publishes to Library.
 * The trusted bootstrap waits for one byte; it cannot launch the sandbox until
 * the parent has enrolled it in the resource-limited cgroup.
 */
export async function runIsolatedFixture(kit:string,fixture:FixturePackage,policy:FixtureIsolationPolicy,
  signal?:AbortSignal,frame=0) {
  const total=fixture.timeline?Math.round(fixture.timeline.durationSeconds*fixture.timeline.fps):1;
  if(!Number.isSafeInteger(frame)||frame<0||frame>=total) throw Error("Codraw Runtime: frame outside timeline");
  if(signal?.aborted) throw Error("Codraw Runtime: cancelled");
  const {bwrap,root,group}=fixtureIsolationPreflight(policy);
  const encoded=JSON.stringify(fixture);
  if(Buffer.byteLength(encoded,"utf8")>FIXTURE_PACKAGE_MAX) throw Error("Codraw Runtime: fixture package budget exceeded");
  const script=fs.realpathSync(path.join(kit,"scripts","capture.mjs"));
  if(!script.startsWith(fs.realpathSync(kit)+path.sep)) isolationError("invalid capture script");
  const stage=fs.mkdtempSync(path.join(os.tmpdir(),"dotg-codraw-isolated-"));
  const input=path.join(stage,"input");
  let cg:string|undefined,child:ReturnType<typeof spawn>|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined,onAbort:(()=>void)|undefined;
  let outcome:Promise<{code:number|null;signal:NodeJS.Signals|null}>|undefined;
  let ownedGroup=false, enrolled=false, released=false, failure:string|undefined;
  const stop=(reason:string)=>{
    failure??=reason;
    // Before release, only the trusted bootstrap can exist. After release
    // every descendant inherits the cgroup; kill the whole group, not a PID.
    if(!released) child?.kill("SIGKILL");
    if(cg&&enrolled){try{fs.writeFileSync(path.join(cg,"cgroup.kill"),"1");}catch{child?.kill("SIGKILL");}}
  };
  const drain=async()=>{
    if(!cg)return;
    fs.writeFileSync(path.join(cg,"cgroup.kill"),"1");
    for(let n=0;n<100;n++){
      if(/^populated 0$/m.test(fs.readFileSync(path.join(cg,"cgroup.events"),"utf8"))) return;
      await new Promise<void>(resolve=>setTimeout(resolve,50));
    }
    throw Error("Codraw Runtime: cgroup cleanup did not complete");
  };
  try{
    fs.mkdirSync(input,{mode:0o700});
    fs.copyFileSync(script,path.join(input,"capture.mjs"),fs.constants.COPYFILE_EXCL);
    fs.writeFileSync(path.join(input,"fixture.json"),encoded,{flag:"wx",mode:0o600});
    // mkdtemp supplies a fresh name; cgroupfs does not support mkdtemp itself.
    cg=path.join(group,path.basename(stage));
    fs.mkdirSync(cg);
    ownedGroup=true;
    const writeLimit=(name:string,value:string)=>{
      const file=path.join(cg!,name);
      fs.writeFileSync(file,value);
      if(fs.readFileSync(file,"utf8").trim()!==value) isolationError("cgroup limit not enforced: "+name);
    };
    writeLimit("memory.max",String(FIXTURE_MEMORY));
    writeLimit("memory.swap.max","0");
    writeLimit("memory.oom.group","1");
    writeLimit("pids.max",String(policy.pidsMax));
    fs.accessSync(path.join(cg,"cgroup.kill"),fs.constants.W_OK);
    const argv=[bwrap,"--unshare-all","--die-with-parent","--new-session","--cap-drop","ALL","--clearenv",
      "--ro-bind",root,"/","--proc","/proc","--dev","/dev","--tmpfs","/tmp","--tmpfs","/run",
      "--ro-bind",input,"/input","--tmpfs","/output",
      "--setenv","HOME","/tmp","--setenv","TMPDIR","/tmp","--setenv","PATH","/usr/bin:/bin",
      "--setenv","LANG","C.UTF-8","--setenv","CHROME_PATH",policy.chromePath,"--chdir","/output",
      "--",policy.nodePath,"/input/capture.mjs","--revision-fixture","/input/fixture.json",
      "--fixture-stdout","--fixture-frame",String(frame)];
    const bootstrap='const fs=require("node:fs");const cp=require("node:child_process");'+
      'const b=Buffer.alloc(1);if(fs.readSync(0,b,0,1,null)!==1||b[0]!==1)process.exit(125);'+
      'const r=cp.spawnSync(process.argv[1],process.argv.slice(2),{stdio:"inherit",env:{}});'+
      'process.exit(r.status===null?125:r.status);';
    child=spawn(process.execPath,["-e",bootstrap,...argv],{env:{},stdio:["pipe","pipe","pipe"],windowsHide:true});
    outcome=new Promise((resolve,reject)=>{
      child!.once("error",reject);
      child!.once("close",(code,signal)=>resolve({code,signal}));
    });
    // Prevent an unhandled rejection if admission fails before awaiting close.
    void outcome.catch(()=>{});
    let logs=0,outputBytes=0;
    const chunks:Buffer[]=[];
    const maxEnvelope=Math.ceil(policy.outputMaxBytes/3)*4+1024*1024;
    child.stdout?.on("data",(chunk:Buffer)=>{
      if(failure)return;
      outputBytes+=chunk.length;
      if(outputBytes>maxEnvelope){chunks.length=0;stop("fixture output budget exceeded");}
      else chunks.push(chunk);
    });
    child.stderr?.on("data",(chunk:Buffer)=>{
      logs+=chunk.length;if(logs>1024*1024)stop("fixture diagnostic budget exceeded");
    });
    child.stdin?.on("error",()=>stop("bootstrap pipe failed"));
    if(!child.pid) isolationError("bootstrap could not start");
    fs.writeFileSync(path.join(cg,"cgroup.procs"),String(child.pid));
    enrolled=true;
    if(!fs.readFileSync(path.join(cg,"cgroup.procs"),"utf8").split(/\s+/).includes(String(child.pid)))
      isolationError("bootstrap enrollment failed");
    onAbort=()=>stop("cancelled");
    signal?.addEventListener("abort",onAbort,{once:true});
    timer=setTimeout(()=>stop("fixture deadline exceeded"),policy.deadlineMs);
    if(signal?.aborted)stop("cancelled");
    if(failure) throw Error("Codraw Runtime: "+failure);
    released=true;
    child.stdin!.end(Buffer.from([1]));
    const exit=await outcome;
    await drain();
    const memoryEvents=fs.readFileSync(path.join(cg,"memory.events"),"utf8");
    if(/^oom_kill [1-9]\d*$/m.test(memoryEvents)) throw Error("Codraw Runtime: fixture memory limit exceeded");
    if(failure)throw Error("Codraw Runtime: "+failure);
    if(exit.code!==0)throw Error("Codraw Runtime: isolated fixture failed");
    const {report,png}=decodeFixtureEnvelope(Buffer.concat(chunks,outputBytes),policy.outputMaxBytes);
    if(report?.state!=="done"||report.sourceRevision!==fixture.sourceRevision) throw Error("Codraw Runtime: fixture report mismatch");
    // No path from the runner report is trusted, and no file is published.
    const reportedFrame=fixture.timeline?report.playback?.frame:0;
    if(reportedFrame!==frame) throw Error("Codraw Runtime: fixture frame mismatch");
    if(png.length<24||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||
        png.readUInt32BE(16)!==fixture.width||png.readUInt32BE(20)!==fixture.height)
      throw Error("Codraw Runtime: invalid fixture PNG dimensions");
    return {sourceRevision:fixture.sourceRevision,frame,png,digest:sourceDigest(png),
      inputDigest:sourceDigest(encoded),parameterDigest:fixture.parameterState?.digest ?? sourceDigest("{}"),
      isolation:{backend:"bubblewrap-cgroup-v2" as const,memoryMax:FIXTURE_MEMORY,deadlineMs:policy.deadlineMs,
        pidsMax:policy.pidsMax},provenance:"reviewed-fixture" as const};
  }finally{
    if(timer)clearTimeout(timer);
    if(onAbort)signal?.removeEventListener("abort",onAbort);
    if(!released){
      child?.kill("SIGKILL");
      // No untrusted process can have started before the release byte.
      await outcome?.catch(()=>undefined);
    }
    // Only touch a group created by this invocation. A failed mkdir must not
    // kill another group's processes. Before enrollment there is nothing to drain.
    try{
      if(cg&&ownedGroup){
        if(enrolled)await drain();
        fs.rmdirSync(cg);
        ownedGroup=false;
      }
    }finally{
      // Preserve staging if group cleanup could not be confirmed.
      if(!ownedGroup)fs.rmSync(stage,{recursive:true,force:true});
    }
  }
}


/** Host-only admission for reviewed tests, not production execution approval. */
export interface ReviewedRevisionPolicy {
  readonly botId:string;
  readonly sessionId:string;
  readonly sourceRevision:string;
  readonly isolation:FixtureIsolationPolicy;
  readonly resources:FixtureResourcePolicy;
  readonly approveInputs:(input:Readonly<{sourceRevision:string;inputDigest:string;frame:number}>)=>boolean;
}

type OpenedSource = ReturnType<ReturnType<typeof sourceStore>["open"]>;
export type RuntimeOperation = "load" | "initialize" | "render" | "update" | "resize" |
  "play" | "pause" | "seek" | "inspect" | "dispose" | "capture" | "audio";
const temporalOperations = new Set<string>(["play","pause","seek"]);
const baseOperations = ["load","render","inspect","dispose"] as const;

/**
 * One ephemeral, verified Source revision, in the trusted host. This is NOT
 * a browser session. The existing capture runner will be adapted in Phase 4.
 * No author code, filesystem lookup, network request or subprocess is performed
 * by this handle. Disposal only releases the host's snapshot, not stored files.
 */
export class LoadedSource {
  private snapshot: OpenedSource | undefined;
  private readonly revision: string;
  constructor(source: OpenedSource, private readonly readAsset?: ReturnType<typeof sourceStore>["fixtureAsset"]) {
    this.snapshot = structuredClone(source);
    this.revision = source.sourceRevision;
  }

  private current(): OpenedSource {
    if (!this.snapshot) throw new Error("Codraw Runtime: disposed");
    return this.snapshot;
  }

  /** Trusted host only; callers cannot mutate the loaded snapshot. */
  readSource(): OpenedSource { return structuredClone(this.current()); }

  /** Resolve exact revision membership, not an arbitrary workspace path. */
  member(relative: string): string {
    const source = this.current();
    if (!sourceMemberPath(relative)) throw new Error("Codraw Runtime: invalid member path");
    const declared = source.definition.files.find(f => f.path === relative);
    const content = source.source
      ? source.source.files.find(f => f.path === relative)?.content
      : relative === source.definition.entry ? source.sourceHtml : undefined;
    if (!declared || content === undefined) throw new Error("Codraw Runtime: undeclared member");
    if (Buffer.byteLength(content,"utf8") !== declared.bytes || sourceDigest(content) !== declared.digest)
      throw new Error("Codraw Runtime: member integrity failure");
    return content;
  }

  /** Transfer data only, no workspace paths, credentials or execution grant. */
  private fixtureBase(patch?: unknown) {
    const source = this.current(), definition = source.definition;
    const parameterState=this.parameterState(patch);
    return {version:1 as const,sourceRevision:source.sourceRevision,entry:definition.entry,
      width:definition.width,height:definition.height,
      ...(definition.timeline ? {timeline:{...definition.timeline},
        temporalCapabilities:(definition.capabilities ?? []).filter(op=>temporalOperations.has(op))} : {}),
      ...(Object.keys(parameterState.values).length ? {parameterState} : {}),
      files:definition.files.map(f=>({path:f.path,digest:f.digest,bytes:f.bytes,content:this.member(f.path)}))};
  }

  /** Initial inputs only; no live renderer or revision mutation. */
  parameterState(patch?: unknown) {
    const values=effectiveParameterValues(this.current().definition,patch);
    return {mode:patch===undefined ? "committed" as const : "transient" as const,
      values,digest:sourceDigest(JSON.stringify(values))};
  }

  /** Keep the original synchronous self-contained fixture contract. */
  fixtureResources(patch?: unknown) {
    const base=this.fixtureBase(patch), definition=this.current().definition;
    if (definition.dependencies?.length || definition.assets?.length)
      throw new Error("Codraw Runtime: use the trusted resource resolver");
    return base;
  }

  /** Only trusted host callers supply approval. A Source declaration is not permission.
   * No browser is started here; the result is an ephemeral reviewed-fixture package.
   */
  async resolveFixtureResources(policy: FixtureResourcePolicy, patch?: unknown) {
    const base=this.fixtureBase(patch), definition=this.current().definition;
    const deadline=Date.now()+30000;
    let remaining=8*1024*1024-base.files.reduce((sum,f)=>sum+f.bytes,0)-
      (base.parameterState ? Buffer.byteLength(JSON.stringify(base.parameterState.values),"utf8") : 0);
    const resources: FixtureResource[]=[];
    const urls=new Set<string>();
    const admitted=(definition.dependencies ?? []).map(dependency=>{
      const url=pinnedDependencyUrl(dependency);
      if (urls.has(url)) throw new Error("Codraw Runtime: duplicate dependency URL");
      urls.add(url);
      if (policy.approveDependency(Object.freeze({...dependency,url}))!==true)
        throw new Error("Codraw Runtime: dependency not authorized: "+dependency.name+"@"+dependency.version);
      return {...dependency,url};
    });
    // Complete admission before making any network request.
    for (const dependency of admitted) {
      const {url}=dependency;
      const resolved=await downloadFixtureDependency(url,Math.min(remaining,2*1024*1024),deadline,policy.fetch ?? fetch);
      remaining-=resolved.bytes.length;
      resources.push({kind:"dependency",name:dependency.name,version:dependency.version,url,
        mime:"text/javascript; charset=utf-8",digest:sourceDigest(resolved.bytes),bytes:resolved.bytes.length,
        contentBase64:resolved.bytes.toString("base64"),attempts:resolved.attempts});
    }
    // Resolve assets last, rechecking their Session/Synapse authority after any network work.
    for (const unitId of definition.assets ?? []) {
      if (!this.readAsset) throw new Error("Codraw Runtime: Library resource resolver unavailable");
      if (remaining<=0 || Date.now()>=deadline) throw new Error("Codraw Runtime: resource budget exceeded");
      const asset=this.readAsset(unitId,Math.min(remaining,4*1024*1024));
      remaining-=asset.bytes.length;
      resources.push({kind:"asset",unitId,assetId:asset.assetId,
        url:"https://codraw.invalid/__codraw_assets/"+unitId.slice(2),
        mime:asset.mime,digest:sourceDigest(asset.bytes),bytes:asset.bytes.length,contentBase64:asset.bytes.toString("base64")});
    }
    this.current(); // reject a handle disposed during resolution
    if (Date.now()>=deadline) throw new Error("Codraw Runtime: resource deadline exceeded");
    const packageData={...base,resources};
    if (Buffer.byteLength(JSON.stringify(packageData),"utf8")>16*1024*1024)
      throw new Error("Codraw Runtime: fixture package budget exceeded");
    return packageData;
  }

  inspect() {
    if (!this.snapshot) return { sourceRevision:this.revision, state:"disposed" as const,
      declared:[] as string[], verified:[] as string[], available:[] as string[],
      execution:"unavailable" as const, diagnostics:[] as string[] };
    const source = this.snapshot;
    const declared = [...new Set([...baseOperations, ...(source.definition.capabilities ?? [])])]
      .filter(op => source.definition.timeline !== undefined || !temporalOperations.has(op));
    return { sourceRevision:this.revision, state:"loaded" as const, declared,
      // 'verified' means verified in an executing renderer, not an author declaration.
      verified:[] as string[], available:["load","inspect","dispose"],
      execution:"unavailable" as const,
      diagnostics:["Authorized isolated execution is not integrated; no Source code has run."] };
  }

  /** Host review composes the existing resource resolver and runner. */
  async renderReviewed(kit:string,policy:ReviewedRevisionPolicy,frame:number,signal?:AbortSignal) {
    this.assertFrame(frame);
    if(policy.sourceRevision!==this.current().sourceRevision) throw Error("Codraw Runtime: reviewed revision mismatch");
    if(signal?.aborted) throw Error("Codraw Runtime: cancelled");
    fixtureIsolationPreflight(policy.isolation);
    const fixture=await this.resolveFixtureResources(policy.resources);
    if(signal?.aborted) throw Error("Codraw Runtime: cancelled");
    this.current();
    const inputDigest=sourceDigest(JSON.stringify(fixture));
    if(policy.approveInputs(Object.freeze({sourceRevision:fixture.sourceRevision,inputDigest,frame}))!==true)
      throw Error("Codraw Runtime: reviewed inputs not admitted");
    return runIsolatedFixture(kit,fixture,policy.isolation,signal,frame);
  }

  /** Production gate: do not misrepresent a load as an executable preview. */
  requireExecution(operation: RuntimeOperation): never {
    const source = this.current();
    if (temporalOperations.has(operation) && !source.definition.timeline)
      throw new Error("Codraw Runtime: temporal operation on static Source");
    throw new Error("Codraw Runtime: " + operation + " requires the authorized revision runtime");
  }

  /** Preserve only the pre-existing manual legacy still capture contract. */
  legacyCapturePlan(frameUnitId: string, frame: number, out: string, outputPath: string) {
    const source = this.current();
    if (source.source) this.requireExecution("capture");
    this.assertFrame(frame);
    return capturePlan(frameUnitId,source,frame,this.frameCount(),out,outputPath);
  }

  frameCount(): number {
    const timeline = this.current().composition.timeline;
    return timeline ? Math.round(timeline.durationSeconds * timeline.fps) : 1;
  }

  assertFrame(frame: number): void {
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= this.frameCount())
      throw new Error("Framer: frame outside timeline");
  }

  /** Idempotent: never deletes committed Source files or Library assets. */
  dispose(): void { this.snapshot = undefined; }
}

/** Existing production scaffold; never runs author-provided source. */
export async function scaffoldProduction(kit: string, target: string, ownedRoot: string,
  title: string, mode: "quick" | "film"): Promise<{ mode: string; source: string; state: string; created: string[] }> {
  type Scaffold = { mode: string; source: string; state: string; created: string[] };
  const script = path.join(kit, "scripts", "init_film.py");
  if (!fs.statSync(script).isFile()) throw new Error("Codraw: missing project initializer");
  const args = [script, target, "--dotg", "--workspace", ownedRoot, "--title", title,
    ...(mode === "quick" ? ["--quick"] : [])];

  // Python only scaffolds the original film templates. It does NOT persist
  // identity, manage a session, authorize access, or run an agent.
  let result: Scaffold;
  try {
    let output: string | undefined;
    for (const interpreter of (process.platform === "win32" ? ["py", "python"] : ["python3", "python"])) {
      try {
        const run = await exec(interpreter, args, {
          cwd: ownedRoot, timeout: 30_000, maxBuffer: 1024 * 1024,
          encoding: "utf8", windowsHide: true,
        });
        output = String(run.stdout);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    if (!output) throw new Error("Codraw: Python 3 is required for project initialization");
    result = JSON.parse(output) as Scaffold;
    if (result.mode !== mode ||
      result.source !== (mode === "quick" ? "film.html" : "engine/scene.html") ||
      result.state !== "STATE.md" || !Array.isArray(result.created)) {
      throw new Error("Codraw: invalid initializer output");
    }
  } catch (error) {
    // This path is a freshly generated UUID inside the verified bot workspace;
    // never remove the parent, the workspace, or any previously existing film.
    if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    throw error;
  }

  return result;
}
