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
    return { ...snapshot, sourceRevision: revision, sourcePath, sourceUnitId: source.unitId,
      artifact: { assetId: source.id, revision, digest: hash(sourceHtml), mediaType: "text/html" } };
  };

  return { directory, read, save, open };
}
