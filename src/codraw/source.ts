/** Codraw's existing immutable source revisions. Library owns file identity. */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { FramerComposition, FramerRuntime } from "../tools/framer/index.js";
import type { CodrawOwner } from "./project.js";

export const sourceDigest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
export const normalizeSource = (composition: FramerComposition, runtime: FramerRuntime, sourceHtml: string) => ({
  composition: { width: composition.width, height: composition.height, contentKind: composition.contentKind,
    ...(composition.timeline ? { timeline: { durationSeconds: composition.timeline.durationSeconds,
      fps: composition.timeline.fps } } : {}) }, runtime, sourceHtml,
});
export type SourceSnapshot = ReturnType<typeof normalizeSource>;
export type StoredOutput = { sourceRevision: string; frame: number; assetId: string; unitId: string; digest: string };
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
}
type SourceAccess = {
  readonly file?: (assetId: string, digest: string, bytes: number) => boolean;
  readonly asset?: (unitId: string) => boolean;
};
const invalid = (label: string): never => { throw new Error("Codraw Source: invalid " + label); };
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
/** Validate data only. References must be checked by the admitted owner, never by declaration. */
export function validateSourceDefinition(input: unknown, access: SourceAccess = {}): asserts input is SourceDefinition {
  const s = record(input, ["version","entry","files","contentKind","width","height","timeline",
    "parameters","values","capabilities","dependencies","assets"]);
  if (s.version !== 1 || !sourceMemberPath(s.entry)) invalid("entry");
  if (!integer(s.width,1,8192) || !integer(s.height,1,8192) || Number(s.width)*Number(s.height)>33_554_432)
    invalid("dimensions");
  if (!["2d","3d","shader","motion"].includes(String(s.contentKind)) || typeof s.contentKind !== "string")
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
  const names = new Set<string>();
  for (const raw of list(s.dependencies ?? [],32)) {
    const d = record(raw,["name","version","url"]);
    if (typeof d.name !== "string" || !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(d.name) ||
        d.name.length > 128 || names.has(d.name) || typeof d.version !== "string" ||
        !/^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/i.test(d.version) || d.version.length > 80)
      invalid("dependency");
    names.add(String(d.name));
    if (d.url !== undefined) {
      if (!stringValue(d.url,2048)) invalid("dependency URL");
      let url: URL;
      try { url = new URL(String(d.url)); } catch { return invalid("dependency URL"); }
      if (url.protocol !== "https:" || url.username || url.password) invalid("dependency URL");
    }
  }
  const assets = list(s.assets ?? [],64);
  if (new Set(assets).size !== assets.length || assets.some(id =>
      typeof id !== "string" || !/^r:[a-f0-9]{40}$/.test(id) || !access.asset?.(id))) invalid("unauthorized asset");
}

export function sourceStore(owner: CodrawOwner, botId: string, validate: (input: unknown) => void) {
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
  const save = (projectPath: string, snapshot: SourceSnapshot) => {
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
    const sourcePath = data.projectPath + "/source/" + revision + ".html";
    const sourceHtml = read(sourcePath, 256 * 1024).toString("utf8");
    const spec = JSON.parse(read(data.projectPath + "/source/" + revision + ".json", 16384).toString("utf8")) as Omit<SourceSnapshot, "sourceHtml">;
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
    return { ...snapshot, sourceRevision: revision, sourcePath, sourceUnitId: source.unitId, definition,
      artifact: { assetId: source.id, revision, digest, mediaType: "text/html" } };
  };

  return { directory, read, save, open };
}
