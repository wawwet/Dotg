/** Codraw's existing immutable source revisions. Library owns file identity. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { FramerComposition, FramerRuntime } from "../../tools/framer/index.js";
import type { CodrawOwner } from "./index.js";
import {validateOperations,type SourceOperation} from "./operations.js";

export const sourceDigest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
export const normalizeSource = (composition: FramerComposition, runtime: FramerRuntime, sourceHtml: string) => ({
  composition: { width: composition.width, height: composition.height, contentKind: composition.contentKind,
    ...(composition.timeline ? { timeline: { durationSeconds: composition.timeline.durationSeconds,
      fps: composition.timeline.fps } } : {}) }, runtime, sourceHtml,
});
export type SourceSnapshot = ReturnType<typeof normalizeSource>;
export type StoredOutput = { sourceRevision: string; frame: number; assetId: string; unitId: string; digest: string;
  // New outputs reference an already attached Library image; old records keep their original path.
  provenance?: "client-reported";
  // Optional for compatibility with pre-unification output records.
  settings?: { width: number; height: number; fps: number; runtime: FramerRuntime; format: "png" | "webm" };
};
export type CreativeData = { engine: "codraw"; mode: "creative"; projectPath: string;
  sourceRevision: string; revisions: string[]; outputs: StoredOutput[] };


/** Declarative view of a Source revision. It grants neither access nor runtime support. */
export interface SourceFile {
  readonly path: string;
  readonly digest: string;
  readonly bytes: number;
  readonly assetId?: string;
}
export type SourceValue = number | boolean | string;
export type SourceParameter =
  | { readonly type: "number"; readonly default: number; readonly min?: number; readonly max?: number }
  | { readonly type: "boolean"; readonly default: boolean }
  | { readonly type: "string"; readonly default: string; readonly maxLength?: number }
  | { readonly type: "color"; readonly default: string }
  | { readonly type: "enum"; readonly default: string; readonly choices: readonly string[] };
export interface SourceDefinition {
  readonly version: 1;
  readonly entry: string;
  readonly files: readonly SourceFile[];
  readonly contentKind: "2d" | "3d" | "shader" | "motion";
  readonly width: number;
  readonly height: number;
  readonly timeline?: { readonly durationSeconds: number; readonly fps: number };
  readonly parameters?: Readonly<Record<string, SourceParameter>>;
  readonly values?: Readonly<Record<string, SourceValue>>;
  readonly capabilities?: readonly string[];
  readonly dependencies?: readonly { readonly name: string; readonly version: string; readonly url?: string }[];
  readonly assets?: readonly string[];
  readonly operations?: readonly SourceOperation[];
}
type SourceAccess = {
  readonly file?: (assetId: string, digest: string, bytes: number) => boolean;
  readonly asset?: (unitId: string) => boolean;
  readonly assetKind?: (unitId:string)=>string|undefined;
};
function invalid(label: string): never { throw new Error("Codraw Source: invalid " + label); }
function record(value: unknown, allowed?: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) invalid("record");
  const result = value as Record<string, unknown>;
  for (const key of Reflect.ownKeys(result)) {
    if (typeof key !== "string" || !Object.hasOwn(Object.getOwnPropertyDescriptor(result, key)!, "value") ||
        ["__proto__", "prototype", "constructor"].includes(key) || (allowed && !allowed.includes(key))) invalid("field");
  }
  return result;
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
function finite(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
function token(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(value) &&
    !["__proto__", "constructor", "prototype"].includes(value);
}
/** A relative member path, bounded by the existing Library workspace policy. */
export function sourceMemberPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 400) return false;
  const parts = value.split("/");
  return parts.length <= 5 && parts.every(p => /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(p) &&
    !p.endsWith(".") && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p));
}
function list(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) invalid("list");
  return value as unknown[];
}
function stringValue(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && !value.includes("\0") &&
    Buffer.from(value, "utf8").toString("utf8") === value;
}
function parameterValue(p: Record<string, unknown>, value: unknown): boolean {
  if (p.type === "number") return finite(value) &&
    (p.min === undefined || value >= (p.min as number)) &&
    (p.max === undefined || value <= (p.max as number));
  if (p.type === "boolean") return typeof value === "boolean";
  if (p.type === "string") return stringValue(value, Number(p.maxLength ?? 4096));
  if (p.type === "color") return typeof value === "string" && /^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(value);
  if (p.type === "enum") return typeof value === "string" && (p.choices as string[]).includes(value);
  return false;
}
export type ParameterValues = Readonly<Record<string, SourceValue>>;

/** Shape check only. Constraints belong to the selected Source revision. */
export function validateParameterPatch(input: unknown): asserts input is ParameterValues {
  const patch=record(input);
  const keys=Object.keys(patch);
  if (!keys.length || keys.length>64) invalid("parameter patch");
  for(const [id,value] of Object.entries(patch)) {
    if (!token(id) || !(finite(value)||typeof value==="boolean"||stringValue(value,4096)))
      invalid("parameter value");
  }
}

/** Shared by committed edits and ephemeral inputs. Definition must already be validated. */
export function effectiveParameterValues(definition: SourceDefinition, patch?: unknown): ParameterValues {
  if (patch!==undefined) validateParameterPatch(patch);
  const overrides=patch as ParameterValues | undefined;
  const parameters=definition.parameters ?? {};
  if (overrides && Object.keys(overrides).some(id=>!Object.hasOwn(parameters,id))) invalid("unknown parameter");
  return Object.freeze(Object.fromEntries(Object.entries(parameters).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([id,param])=>{
    const value=overrides && Object.hasOwn(overrides,id) ? overrides[id] :
      definition.values && Object.hasOwn(definition.values,id) ? definition.values[id] : param.default;
    if (!parameterValue(param as unknown as Record<string,unknown>,value)) invalid("parameter value");
    return [id,value] as const;
  })));
}

/** Validate data only. References must be checked by the admitted owner, never by declaration. */
export function validateSourceDefinition(input: unknown, access: SourceAccess = {}): asserts input is SourceDefinition {
  const s = record(input, ["version","entry","files","contentKind","width","height","timeline",
    "parameters","values","capabilities","dependencies","assets","operations"]);
  if (s.version !== 1 || !sourceMemberPath(s.entry)) invalid("entry");
  if (!integer(s.width,1,8192) || !integer(s.height,1,8192) || Number(s.width)*Number(s.height)>33_554_432)
    invalid("dimensions");
  if (typeof s.contentKind !== "string" || !["2d","3d","shader","motion"].includes(s.contentKind))
    invalid("content kind");
  const members = new Set<string>();
  let bytes = 0;
  for (const raw of list(s.files,64)) {
    const f = record(raw,["path","digest","bytes","assetId"]);
    if (!sourceMemberPath(f.path) || typeof f.digest !== "string" || !/^[a-f0-9]{64}$/.test(f.digest) ||
        !integer(f.bytes,0,256*1024)) invalid("file");
    const member = String(f.path).toLowerCase();
    if (members.has(member) || [...members].some(p => p.startsWith(member+"/") || member.startsWith(p+"/")))
      invalid("duplicate or conflicting file path");
    members.add(member);
    bytes += Number(f.bytes);
    if (f.assetId !== undefined &&
        (typeof f.assetId !== "string" || !/^a:[a-f0-9]{40}$/.test(f.assetId) ||
          !access.file?.(f.assetId, String(f.digest), Number(f.bytes)))) invalid("unauthorized file");
  }
  if (bytes > 2*1024*1024 || !(s.files as SourceFile[]).some(f => f.path === s.entry)) invalid("file membership");
  if (s.timeline !== undefined) {
    const t = record(s.timeline,["durationSeconds","fps"]);
    if (!finite(t.durationSeconds) || t.durationSeconds <= 0 || t.durationSeconds > 600 ||
        !integer(t.fps,1,120) || Math.round(Number(t.durationSeconds)*Number(t.fps))<1) invalid("timeline");
  }
  const parameters = record(s.parameters ?? {});
  const values = record(s.values ?? {});
  if (Object.keys(parameters).length > 64) invalid("parameter count");
  for (const [id, raw] of Object.entries(parameters)) {
    if (!token(id)) invalid("parameter ID");
    const p = record(raw);
    const allowed = p.type === "number" ? ["type","default","min","max"] :
      p.type === "string" ? ["type","default","maxLength"] :
      p.type === "enum" ? ["type","default","choices"] : ["type","default"];
    record(p,allowed);
    if (p.type === "number" && ((p.min !== undefined && !finite(p.min)) ||
        (p.max !== undefined && !finite(p.max)) ||
        (finite(p.min) && finite(p.max) && p.min > p.max))) invalid("parameter bounds");
    if (p.type === "string" && p.maxLength !== undefined && !integer(p.maxLength,0,4096)) invalid("parameter length");
    if (p.type === "enum") {
      const choices = list(p.choices,64);
      if (!choices.length || choices.some(c => !stringValue(c,256)) || new Set(choices).size !== choices.length)
        invalid("parameter choices");
    }
    if (!parameterValue(p,p.default) || (Object.hasOwn(values,id) && !parameterValue(p,values[id]))) invalid("parameter value");
  }
  if (Object.keys(values).some(id => !Object.hasOwn(parameters,id))) invalid("unknown parameter");
  const capabilities = list(s.capabilities ?? [],32);
  if (capabilities.some(c => !token(c)) || new Set(capabilities).size !== capabilities.length ||
      (s.timeline === undefined && capabilities.some(c => ["play","pause","seek"].includes(String(c))))) invalid("capability");
  const names = new Map<string,{version:string;urls:Set<string>}>();
  for (const raw of list(s.dependencies ?? [],32)) {
    const d = record(raw,["name","version","url"]);
    if (typeof d.name !== "string" || !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(d.name) ||
        d.name.length > 128 || typeof d.version !== "string" ||
        !/^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/i.test(d.version) || d.version.length > 80)
      invalid("dependency");
    if (d.url !== undefined) {
      if (!stringValue(d.url,2048)) invalid("dependency URL");
      let url: URL;
      try { url = new URL(String(d.url)); } catch { return invalid("dependency URL"); }
      if (url.protocol !== "https:" || url.username || url.password) invalid("dependency URL");
    }
    // Explicit transitive modules of one package may share its exact version.
    // Mixing versions or duplicating URLs remains invalid.
    const name=String(d.name), version=String(d.version), member=String(d.url ?? "");
    const prior=names.get(name);
    if (prior) {
      if (prior.version!==version || !member || prior.urls.has("") || prior.urls.has(member))
        invalid("duplicate or conflicting dependency");
      prior.urls.add(member);
    } else names.set(name,{version,urls:new Set([member])});
  }
  const assets = list(s.assets ?? [],64);
  if (new Set(assets).size !== assets.length || assets.some(id =>
      typeof id !== "string" || !/^r:[a-f0-9]{40}$/.test(id) || !access.asset?.(id))) invalid("unauthorized asset");
  if(s.operations!==undefined)validateOperations(s.operations,assets as string[],access.assetKind);
}

/** Author input: complete membership, not a patch against mutable files. */
export type SourceInput = Omit<SourceDefinition, "version" | "files" | "width" | "height" | "contentKind" | "timeline"> & {
  readonly files: readonly { readonly path: string; readonly content: string }[];
};
type BundleSnapshot = SourceSnapshot & { source: SourceInput; definition: SourceDefinition };

/** A transient edit contract, not another persisted source format. Offsets are
 * UTF-16, exactly as returned by Workflow read; all ranges refer to the OLD member. */
export interface SourceSpanEdit {
  readonly file:string;readonly memberDigest:string;readonly start:number;readonly end:number;
  readonly expected:string;readonly replacement:string;
}
export interface SourceMediaOutput {
  readonly operationUnitId: string;
  readonly outputUnitId: string;
  /** Legacy single source reference; mutually exclusive with inputUnitIds. */
  readonly inputUnitId?: string;
  /** Explicit source references to verify, not a claim of complete provider lineage. */
  readonly inputUnitIds?: readonly string[];
}

export function sourceMediaInputs(output: SourceMediaOutput): readonly string[] {
  return output.inputUnitIds ??
    (output.inputUnitId === undefined ? [] : [output.inputUnitId]);
}
export interface SourcePatch {
  readonly workId:string;readonly sourceRevision:string;readonly edits:readonly SourceSpanEdit[];
  readonly mediaOutputs?:readonly SourceMediaOutput[];
}
export function validateSourcePatch(value:unknown):asserts value is SourcePatch{
  const p=record(value,["workId","sourceRevision","edits","mediaOutputs"]);
  if(typeof p.workId!=="string"||!p.workId||p.workId.length>200||/[\x00-\x1f]/.test(p.workId)||
    typeof p.sourceRevision!=="string"||!/^[a-f0-9]{64}$/.test(p.sourceRevision))invalid("source patch identity");
  const edits=list(p.edits,32);if(!edits.length)invalid("empty source patch");
  let budget=0;
  for(const raw of edits){
    const e=record(raw,["file","memberDigest","start","end","expected","replacement"]);
    if(!sourceMemberPath(e.file)||typeof e.memberDigest!=="string"||!/^[a-f0-9]{64}$/.test(e.memberDigest)||
      !integer(e.start,0,256*1024)||!integer(e.end,e.start,256*1024)||
      !stringValue(e.expected,256*1024)||!stringValue(e.replacement,256*1024)||
      e.expected.length!==e.end-e.start||e.expected===e.replacement)invalid("source span edit");
    budget+=Buffer.byteLength(e.expected)+Buffer.byteLength(e.replacement);
  }
  if(budget>512*1024)invalid("source patch budget");
  const seen = new Set<string>();
  for (const raw of list(p.mediaOutputs ?? [], 16)) {
    const m = record(raw, [
      "operationUnitId",
      "inputUnitId",
      "inputUnitIds",
      "outputUnitId"
    ]);
    if (m.inputUnitId !== undefined && m.inputUnitIds !== undefined)
      invalid("media output reference");

    const inputs = m.inputUnitIds !== undefined
      ? list(m.inputUnitIds, 16)
      : m.inputUnitId === undefined
        ? []
        : [m.inputUnitId];
    const ids = [m.operationUnitId, m.outputUnitId, ...inputs];
    if (ids.some(id => typeof id !== "string" || !/^r:[a-f0-9]{40}$/.test(id)) ||
        new Set(ids).size !== ids.length ||
        seen.has(String(m.outputUnitId)))
      invalid("media output reference");
    seen.add(String(m.outputUnitId));
  }
}
/** Validate every edit before applying any change. Never resolve arbitrary disk
 * paths or change source membership, metadata, parameters or old assets. */
export function applySourcePatch(source:SourceInput,patch:SourcePatch):SourceInput{
  validateSourcePatch(patch);
  const groups=new Map<string,SourceSpanEdit[]>();
  for(const e of patch.edits){const rows=groups.get(e.file)??[];rows.push(e);groups.set(e.file,rows);}
  for(const [file,rows] of groups){
    const member=source.files.find(f=>f.path===file);
    if(!member)invalid("source patch member");
    const sorted=[...rows].sort((a,b)=>a.start-b.start||a.end-b.end);
    const digest=sourceDigest(member.content);
    for(let i=0;i<sorted.length;i++){
      const e=sorted[i],prior=sorted[i-1];
      if(e.memberDigest!==digest||e.end>member.content.length||member.content.slice(e.start,e.end)!==e.expected)invalid("stale source span");
      if(prior&&(e.start<prior.end||e.start===prior.start))invalid("overlapping source spans");
    }
  }
  const files=source.files.map(member=>{
    const edits=groups.get(member.path);
    if(!edits)return member;
    let content=member.content;
    for(const e of [...edits].sort((a,b)=>b.start-a.start))content=content.slice(0,e.start)+e.replacement+content.slice(e.end);
    if(!stringValue(content,256*1024)||Buffer.byteLength(content)>256*1024)invalid("patched member");
    return {...member,content};
  });
  const outputs=(patch.mediaOutputs??[]).map(m=>m.outputUnitId);
  return {...source,files,...(outputs.length?{assets:[...new Set([...(source.assets??[]),...outputs])]}:{})};
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return "{" + Object.keys(obj).sort().map(k => JSON.stringify(k) + ":" + canonical(obj[k])).join(",") + "}";
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) invalid("non-JSON value");
  return encoded;
}

/** Build a validated revision from content, never from caller-supplied digests. */
export function normalizeBundle(composition: FramerComposition, runtime: FramerRuntime,
  input: unknown, access: SourceAccess = {}): BundleSnapshot {
  const raw = record(input, ["entry","files","parameters","values","capabilities","dependencies","assets","operations"]);
  const files = list(raw.files,64).map(item => {
    const f = record(item, ["path","content"]);
    if (!sourceMemberPath(f.path) || !stringValue(f.content,256*1024) ||
        Buffer.byteLength(f.content,"utf8") > 256*1024) invalid("file content");
    return { path: f.path, content: f.content };
  }).sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const entry = raw.entry;
  if (typeof entry !== "string" || !/\.html?$/i.test(entry)) invalid("browser entry");
  const entryFile = files.find(f => f.path === entry);
  if (!entryFile?.content.trim()) invalid("entry content");
  // Reject case-ambiguous directory prefixes as well as duplicate file paths.
  const prefixes = new Map<string,string>();
  for (const f of files) {
    const parts = f.path.split("/");
    for (let i=1; i<=parts.length; i++) {
      const prefix = parts.slice(0,i).join("/"), key = prefix.toLowerCase();
      if (prefixes.has(key) && prefixes.get(key) !== prefix) invalid("ambiguous path casing");
      prefixes.set(key,prefix);
    }
  }
  const snapshot = normalizeSource(composition,runtime,entryFile.content);
  const { files: _files, ...metadata } = raw;
  const definition: unknown = { version: 1, ...metadata, ...snapshot.composition,
    files: files.map(f => ({ path:f.path, digest:sourceDigest(f.content), bytes:Buffer.byteLength(f.content,"utf8") })) };
  validateSourceDefinition(definition,access);
  // Defaults become explicit effective values in the committed revision.
  const values = effectiveParameterValues(definition);
  const effective = definition.parameters === undefined ? definition : { ...definition, values };
  const { version: _version, width: _width, height: _height, contentKind: _kind, timeline: _timeline,
    files: _members, ...settings } = effective;
  const source: SourceInput = { ...settings, files };
  return { ...snapshot, source, definition: effective };
}

/** Validate the request shape. Owner access is checked again by sourceStore. */
export function validateSourceInput(input: unknown, composition?: FramerComposition): asserts input is SourceInput {
  // Edit may omit composition: actual dimensions/timeline are validated with the prior revision.
  const raw = record(input);
  const fallback: FramerComposition = { width:1,height:1,contentKind:"2d",
    ...(Array.isArray(raw.capabilities) && raw.capabilities.some(c => ["play","pause","seek"].includes(c))
      ? {timeline:{durationSeconds:1,fps:1}} : {}) };
  normalizeBundle(composition ?? fallback,"canvas2d",input,{asset:()=>true});
}

export function sourceStore(owner: CodrawOwner, botId: string, conversationId: string,
  validate: (input: unknown) => void) {
  const access: SourceAccess = { asset: unitId =>
    owner.session.hasResource(botId,conversationId,unitId) && !!owner.library.assetForUnit(botId,unitId),
    assetKind:unitId=>owner.session.hasResource(botId,conversationId,unitId)?owner.library.assetForUnit(botId,unitId)?.kind:undefined };
  const bundle = (composition: FramerComposition, runtime: FramerRuntime, input: unknown) =>
    normalizeBundle(composition,runtime,input,access);
  const hash = sourceDigest;
  const root = () => fs.realpathSync(owner.workspace(botId));
  const directory = (relative: string, create = false): string => {
    const base = root();
    // Only the canonical project and fixed descendants assembled by the host.
    const absolute = path.resolve(base, relative);
    if (!absolute.startsWith(base + path.sep)) throw new Error("Framer: unsafe path");
    let cursor = base;
    for (const part of relative.split("/")) {
      if (!part || part === "." || part === ".." || part.includes("\\")) throw new Error("Framer: unsafe path");
      cursor = path.join(cursor, part);
      if (create && !fs.existsSync(cursor)) fs.mkdirSync(cursor, { mode: 0o700 });
      const stat = fs.lstatSync(cursor);
      if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(cursor) !== cursor)
        throw new Error("Framer: unsafe directory");
    }
    return absolute;
  };
  const read = (relative: string, maxBytes: number) => {
    const file = owner.library.resolve(botId, relative);
    if (!file || file.size > maxBytes) throw new Error("Framer: source or output unavailable");
    directory(path.posix.dirname(relative));
    const bytes = fs.readFileSync(file.absolute);
    if (bytes.length > maxBytes) throw new Error("Framer: file budget exceeded");
    return bytes;
  };
  const write = (relative: string, content: string) => {
    const dir = directory(path.posix.dirname(relative), true);
    const file = path.join(dir, path.posix.basename(relative));
    try { fs.writeFileSync(file, content, { flag: "wx", mode: 0o600 }); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (!read(relative, 512 * 1024).equals(Buffer.from(content)))
        throw new Error("Framer: immutable source collision");
    }
  };
  const save = (projectPath: string, snapshot: SourceSnapshot | BundleSnapshot) => {
    if ("source" in snapshot) {
      // A single manifest is authoritative. All member bytes are covered by
      // the digest of that manifest, and paths stay relative to its entry.
      const spec = { version:1, composition:snapshot.composition, runtime:snapshot.runtime,
        definition:snapshot.definition };
      const manifest = canonical(spec);
      if (Buffer.byteLength(manifest,"utf8") > 512*1024) invalid("manifest budget");
      const revision = hash(manifest), base = projectPath + "/source/" + revision;
      for (const file of snapshot.source.files) write(base + "/" + file.path,file.content);
      write(base + ".json",manifest);
      const sourcePath = base + "/" + snapshot.source.entry;
      const source = owner.library.index(botId,sourcePath);
      if (!source) throw new Error("Framer: could not index source");
      // Register each real member with the existing Library provider.
      for (const file of snapshot.source.files) {
        if (!owner.library.index(botId,base + "/" + file.path)) invalid("source member unavailable");
      }
      return { revision, sourcePath, sourceUnitId:source.unitId,
        artifact:{assetId:source.id,revision,digest:hash(snapshot.sourceHtml),mediaType:"text/html"} };
    }
    const { sourceHtml, ...spec } = snapshot;
    const manifest = JSON.stringify(spec);
    const revision = hash(JSON.stringify(snapshot));
    const sourcePath = projectPath + "/source/" + revision + ".html";
    write(sourcePath, sourceHtml);
    write(projectPath + "/source/" + revision + ".json", manifest);
    const source = owner.library.index(botId, sourcePath);
    if (!source) throw new Error("Framer: could not index source");
    return { revision, sourcePath, sourceUnitId: source.unitId,
      artifact: { assetId: source.id, revision, digest: hash(sourceHtml), mediaType: "text/html" } };
  };
  const open = (data: CreativeData, revision: string) => {
    if (!data.revisions.includes(revision)) throw new Error("Framer: unknown committed revision");
    const base = data.projectPath + "/source/" + revision;
    const manifest = read(base + ".json",512*1024).toString("utf8");
    const parsed = record(JSON.parse(manifest));
    if (parsed.version === 1) {
      if (hash(manifest) !== revision || canonical(parsed) !== manifest) invalid("source revision has changed");
      const spec = record(parsed,["version","composition","runtime","definition"]);
      const definition = spec.definition;
      validateSourceDefinition(definition,access);
      const files = definition.files.map(f => {
        const bytes = read(base + "/" + f.path,256*1024);
        if (bytes.length !== f.bytes || hash(bytes) !== f.digest) invalid("source revision has changed");
        const content = bytes.toString("utf8");
        if (!Buffer.from(content,"utf8").equals(bytes)) invalid("source encoding");
        return { path:f.path, content };
      });
      const { version:_version, width:_width, height:_height, contentKind:_kind, timeline:_timeline,
        files:_members, ...settings } = definition;
      const input = { ...settings,files };
      const entry = files.find(f => f.path === definition.entry);
      validate({operation:"create",title:"Stored scene",composition:spec.composition,runtime:spec.runtime,source:input});
      const snapshot = bundle(spec.composition as FramerComposition,spec.runtime as FramerRuntime,input);
      if (!entry || canonical(snapshot.definition) !== canonical(definition)) invalid("source definition changed");
      const sourcePath = base + "/" + definition.entry;
      const source = owner.library.index(botId,sourcePath);
      if (!source) invalid("source unavailable");
      return { ...snapshot, sourceRevision:revision,sourcePath,sourceUnitId:source.unitId,
        artifact:{assetId:source.id,revision,digest:hash(entry.content),mediaType:"text/html"} };
    }
    const sourcePath = base + ".html";
    const sourceHtml = read(sourcePath, 256 * 1024).toString("utf8");
    const spec = parsed as unknown as Omit<SourceSnapshot, "sourceHtml">;
    validate({ operation: "create", title: "Stored scene", composition: spec.composition, runtime: spec.runtime, sourceHtml });
    const snapshot = normalizeSource(spec.composition, spec.runtime, sourceHtml);
    if (hash(JSON.stringify(snapshot)) !== revision) throw new Error("Framer: source revision has changed");
    const source = owner.library.index(botId, sourcePath);
    if (!source) throw new Error("Framer: source unavailable");
    const digest = hash(sourceHtml), bytes = Buffer.byteLength(sourceHtml, "utf8");
    // Present the legacy manifest through the new contract without rewriting its
    // original on-disk serialization or changing any committed revision ID.
    const definition: SourceDefinition = { version: 1, entry: "index.html",
      files: [{ path: "index.html", assetId: source.id, digest, bytes }],
      ...snapshot.composition };
    validateSourceDefinition(definition, { file: (id, expectedDigest, size) =>
      id === source.id && expectedDigest === digest && size === bytes });
    return { ...snapshot, source: undefined, sourceRevision: revision, sourcePath, sourceUnitId: source.unitId, definition,
      artifact: { assetId: source.id, revision, digest, mediaType: "text/html" } };
  };

  return { directory, read, save, open, bundle, hasAsset: access.asset };
}
