/**
 * Codraw as a FrameToolSource for the existing Board/Frames host.
 *
 * A production source is executable HTML and is NEVER executed inside Dotg's
 * privileged UI origin. Only already-rendered image/video files are exposed;
 * they are displayed by the browser's native Canvas2D/video elements.
 * Rendering remains in Codraw's authorized production tools, not here.
 */
import fs from "node:fs";
import path from "node:path";
import type { Library } from "../library/Library.js";
import type { Asset } from "../library/Asset.js";
import type { FrameTarget, FrameTool, FrameToolSource } from "../workspace/frames.js";

const PROJECT = /^codraw\/[0-9a-f]{40}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MEDIA = /\.(?:png|jpe?g|webp|mp4|webm)$/i;
const VIDEO = /\.(?:mp4|webm)$/i;
const MAX_FILES = 80;
const MAX_BYTES = 200 * 1024 * 1024;
const tool: FrameTool = Object.freeze({
  id: "codraw.preview", version: 1,
  capabilities: Object.freeze(["codraw.media.list"]),
  accepts: Object.freeze(["scene"]), runtime: "codraw", category: "read",
  inputSchema: Object.freeze({ type: "object", additionalProperties: false,
    properties: { limit: { type: "integer", minimum: 1, maximum: MAX_FILES } } }),
});

export interface CodrawPreview {
  readonly id: string;
  readonly name: string;
  readonly kind: "image" | "video";
  readonly modifiedAt: number;
}

/** Check real, owner-backed resources; a metadata label is never a permission. */
function projectRoot(library: Library, target: FrameTarget): string | undefined {
  const { asset } = target;
  const properties = asset.properties;
  if (asset.kind !== "scene" || asset.storage !== "meta" || target.contentKind !== "scene" ||
      properties.engine !== "codraw" || (properties.mode !== "film" && properties.mode !== "quick") ||
      typeof properties.projectPath !== "string" || !PROJECT.test(properties.projectPath) ||
      typeof properties.sourcePath !== "string" || typeof properties.statePath !== "string" ||
      properties.statePath !== properties.projectPath + "/STATE.md" ||
      properties.sourcePath !== properties.projectPath +
        (properties.mode === "quick" ? "/film.html" : "/engine/scene.html") ||
      !asset.sourceUnitId) return;
  const source = library.assetForUnit(asset.botId, asset.sourceUnitId);
  if (!source || source.storage !== "file" || source.path !== properties.sourcePath ||
      !library.resolve(asset.botId, properties.statePath)) return;
  return properties.projectPath;
}

function inputLimit(input: unknown): number {
  if (input === undefined) return 40;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Codraw: invalid preview request");
  const args = input as Record<string, unknown>;
  if (Object.keys(args).some(k => k !== "limit") ||
      (args.limit !== undefined &&
       (!Number.isSafeInteger(args.limit) || Number(args.limit) < 1 || Number(args.limit) > MAX_FILES)))
    throw new Error("Codraw: invalid preview limit");
  return args.limit === undefined ? 40 : Number(args.limit);
}

/** No frame bytes or execution are retained: the Library owns the file index. */
export function codrawFrameTools(library: Library): FrameToolSource {
  const available = (target: FrameTarget): boolean => projectRoot(library, target) !== undefined;

  function previews(target: FrameTarget, limit: number): readonly CodrawPreview[] {
    const relative = projectRoot(library, target);
    if (!relative) throw new Error("Codraw: unavailable or revoked project");
    const output: CodrawPreview[] = [];
    const root = target.asset.botId;
    // Bounded, known production directories, at most one nested shot folder.
    // Never follow symlinks; owner checks are repeated at Library.index().
    const collect = (dir: string, deep = false): void => {
      if (output.length >= MAX_FILES) return;
      const base = path.join(relative, dir).replace(/\\/g, "/");
      const absoluteRoot = library.resolve(root, relative + "/STATE.md")?.absolute;
      if (!absoluteRoot) return;
      const folder = path.resolve(path.dirname(absoluteRoot), dir);
      let entries: fs.Dirent[];
      try {
        if (!fs.statSync(folder).isDirectory() || fs.lstatSync(folder).isSymbolicLink()) return;
        entries = fs.readdirSync(folder, { withFileTypes: true }).slice(0, 300);
      } catch { return; }
      for (const entry of entries) {
        if (output.length >= MAX_FILES) break;
        if (entry.isDirectory() && !deep && !entry.isSymbolicLink()) {
          collect(dir + "/" + entry.name, true);
          continue;
        }
        if (!entry.isFile() || entry.isSymbolicLink() || !MEDIA.test(entry.name)) continue;
        // An unrelated malformed or unreadable render must not hide the
        // remaining valid previews. Library verifies the real file owner.
        let item;
        try { item = library.index(root, base + "/" + entry.name); }
        catch { continue; }
        if (!item || item.size > MAX_BYTES) continue;
        output.push({ id: item.id, name: dir + "/" + entry.name,
          kind: VIDEO.test(entry.name) ? "video" : "image", modifiedAt: item.modifiedAt });
      }
    };
    collect("renders");
    collect("review");
    collect("frames");
    // Prefer finished video, followed by newer preview frames.
    return Object.freeze(output.sort((a, b) =>
      Number(b.kind === "video") - Number(a.kind === "video") ||
      b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name)).slice(0, limit));
  }

  return {
    list: (target) => available(target) ? Object.freeze([tool]) : Object.freeze([]),
    supports: (target, selected) => selected.id === tool.id && available(target),
    allow: (target, selected, capability) =>
      selected.id === tool.id && capability === "codraw.media.list" && available(target),
    validate: (target, selected, capability, input) => {
      if (selected.id !== tool.id || capability !== "codraw.media.list" || !available(target))
        throw new Error("Codraw: unavailable preview capability");
      inputLimit(input);
    },
    mount: async (target, selected) => {
      if (selected.id !== tool.id || !available(target))
        throw new Error("Codraw: unavailable project");
      return {
        async invoke(capability, input) {
          if (capability !== "codraw.media.list") throw new Error("Codraw: unsupported capability");
          return { items: previews(target, inputLimit(input)) };
        },
        async release() { /* no runtime to unload or second renderer */ },
      };
    },
  };
}
