/** One capability catalog for Agent and UI. Definitions describe the original
 * Codraw implementation; only direct handlers below may execute from the host.
 * Authoring selections are data, not a promise that arbitrary HTML was changed.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { codrawKit } from "../../skills/codraw.js";

type Mode = "direct" | "authoring" | "pending";
type Field = Readonly<{ type: "string" | "number" | "boolean"; description: string;
  required?: boolean; choices?: readonly string[]; min?: number; max?: number }>;
type Capability = Readonly<{ id: string; group: string; label: string; description: string;
  source: readonly string[]; mode: Mode; parameters: Readonly<Record<string, Field>>;
  result: string; runtimes?: readonly string[]; temporal?: boolean;
  requires?: readonly string[] }>;

const str = (description: string, required = false, choices?: readonly string[]): Field =>
  ({ type: "string", description, required, ...(choices ? { choices } : {}) });
const num = (description: string, min?: number, max?: number): Field =>
  ({ type: "number", description, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) });
const query = { query: str("Search words"), limit: num("Maximum results", 1, 100) };
const search = { query: str("Sound or music search terms", true), limit: num("Results per source", 1, 8) };
const entry = (id: string, group: string, label: string, description: string, mode: Mode,
  source: readonly string[], parameters: Record<string, Field>, result: string,
  extra: Pick<Capability, "runtimes" | "temporal" | "requires"> = {}): Capability =>
  ({ id, group, label, description, source, mode, parameters, result, ...extra });
const author = (id: string, group: string, label: string, description: string, source: string[],
  fields: Record<string, Field> = {}, extra: Pick<Capability, "runtimes" | "temporal" | "requires"> = {}) =>
  entry(id, group, label, description, "authoring", source, fields, "authoring-selection", extra);
const pending = (id: string, group: string, label: string, description: string, source: string[], requires: string[]) =>
  entry(id, group, label, description, "pending", source, {}, "not-integrated", { requires });
const lookSource = ["starter/looks.mjs", "references/looks.md"];
const quick = ["templates/quick/film.html", "references/motion.md"];
const camera = ["starter/camera.mjs", "references/camera-moves.md"];
const three = { runtimes: ["three"] };
const effect = (id: string, label: string, fields: Record<string, Field>) =>
  author("effects." + id, "Effects", label, "Codraw buildLook postprocessing parameter " + id,
    lookSource, fields, three);
const CATALOG: readonly Capability[] = [
  entry("style.list", "Style", "Styles", "Search the original Codraw style recipes", "direct", ["styles/index.json"], query, "catalog"),
  entry("style.read", "Style", "Style recipe", "Read a recipe and its original rendering guidance", "direct",
    ["styles/index.json"], { id: str("Style ID returned by style.list", true) }, "recipe"),
  entry("typography.fonts", "Typography", "Fonts", "Search the bundled font catalog", "direct",
    ["references/type-library.json"], query, "catalog"),
  entry("typography.pairings", "Typography", "Font pairings", "Search original font combinations", "direct",
    ["references/type-library.json"], query, "catalog"),
  entry("sound.search", "Sound", "Search sounds", "Search open audio collections using Codraw; no media download",
    "direct", ["scripts/asset_search.py"], search, "licensed-search-results", { requires: ["python3", "network"] }),
  entry("music.search", "Sound", "Search music", "Search open music collections using Codraw; no media download",
    "direct", ["scripts/asset_search.py"], search, "licensed-search-results", { requires: ["python3", "network"] }),
  author("references.study", "References", "Study references", "Use authorized references as creative guidance, not copied content",
    ["references/assets-and-licences.md", "references/reference-video.md"], { brief: str("What to study", true) }),
  pending("references.measure", "References", "Measure visual references", "Measure palette, contrast, saturation and light",
    ["scripts/direction.py"], ["python3", "ffmpeg", "owned-reference-inputs"]),
  pending("references.video", "References", "Analyze video reference", "Measure cuts, rhythm, color and sound",
    ["scripts/ref_video.py"], ["python3", "ffmpeg", "owned-reference-inputs"]),
  pending("assets.search", "Assets", "Search visual assets", "Search images, footage, HDRI, textures and typography; preserve licensing",
    ["scripts/asset_search.py", "scripts/type_refs.py"], ["python3", "network", "isolated-downloads"]),
  pending("assets.import", "Assets", "Import selected asset", "Download a selected licensed result into the existing Library",
    ["scripts/asset_search.py"], ["python3", "network", "library-import"]),
  author("drawing.shapes", "Drawing", "Shapes and paths", "Draw, paint and morph geometry using native scene code",
    ["templates/quick/film.html", "starter/p5.html"], { brief: str("Drawing instructions", true) }, { runtimes: ["canvas2d", "p5"] }),
  author("drawing.characters", "Drawing", "Characters", "Build characters, expressions, poses and actions",
    ["templates/quick/film.html", "references/characters.md"], { brief: str("Character design", true) }),
  author("drawing.model", "Drawing", "3D model", "Create geometry and compose a 3D scene with Three.js",
    ["starter/scene.html", "references/engine.md"], { brief: str("Scene instructions", true) }, three),
  author("materials.shading", "Materials", "Shading", "Codraw material shading and surface parameters", lookSource,
    { shading: str("Material shading", true, ["pbr", "toon", "unlit"]), roughness: num("PBR roughness", 0, 1),
      steps: num("Toon steps", 2) }, three),
  author("lighting.setup", "Lighting", "Lighting", "Codraw light direction, intensity, sky fill and exposure", lookSource,
    { azimuthDeg: num("Azimuth degrees", -180, 180), elevationDeg: num("Elevation degrees", -90, 90),
      intensity: num("Key light intensity", 0), ambient: num("Ambient fill", 0),
      exposure: num("Exposure multiplier", 0), fog: num("Fog density", 0) }, three),
  effect("bloom", "Bloom", { threshold: num("Luminance threshold", 0, 1), smoothing: num("Smoothing", 0, 1),
    intensity: num("Intensity", 0), radius: num("Radius", 0, 1) }),
  effect("chromatic", "Chromatic aberration", { pixels: num("Pixels at 1080p", 0) }),
  effect("dof", "Depth of field", { focus: num("Focus distance", 0), focalLength: num("Focal length", 0), bokehScale: num("Bokeh scale", 0) }),
  effect("tiltShift", "Tilt shift", { focusArea: num("Focus area", 0, 1), feather: num("Feather", 0, 1) }),
  effect("grain", "Film grain", { intensity: num("Intensity", 0), size: num("Grain size", 0), chroma: num("Color grain", 0, 1), hold: num("Frames to hold", 1) }),
  effect("vignette", "Vignette", { offset: num("Offset", 0, 1), darkness: num("Darkness", 0, 1) }),
  effect("pixelation", "Pixelation", { granularity: num("Pixel size", 1) }),
  effect("scanline", "Scanlines", { density: num("Density", 0), opacity: num("Opacity", 0, 1) }),
  effect("outline", "Outline", { color: str("Outline color"), strength: num("Strength", 0) }),
  effect("dotScreen", "Halftone", { scale: num("Scale", 0), angle: num("Angle in radians"), opacity: num("Opacity", 0, 1) }),
  effect("tone", "Tone mapping", { mode: str("Tone curve", true, ["AGX", "ACES_FILMIC", "NEUTRAL", "NONE"]) }),
  effect("grade", "Color grading", { hue: num("Hue in radians"), saturation: num("Saturation", -1, 1),
    brightness: num("Brightness", -1, 1), contrast: num("Contrast", -1, 1) }),
  author("effects.custom", "Effects", "Custom effects", "Author a scene-specific shader or Canvas effect", ["references/engine.md", "starter/looks.mjs"], { brief: str("Effect instructions", true) }),
  author("camera.move", "Camera", "Camera movement", "Choose a Codraw camera function and specify motion in the scene",
    camera, { move: str("Camera move", true, ["dolly", "truck", "crane", "pan", "tilt", "orbit", "zoom", "dollyZoom", "pushTo", "fpv", "handheld", "rackFocus", "retime"]),
      brief: str("Target, values, duration and easing", true) }, { ...three, temporal: true }),
  author("motion.animate", "Motion", "Animate", "Easing, spring, anticipation, stagger, arcs and transitions",
    quick, { brief: str("Animation instructions", true) }, { temporal: true }),
  author("typography.layout", "Typography", "Text layout", "Use Codraw typography roles and reveal/motion functions",
    ["starter/type.mjs", "references/typography.md"], { brief: str("Text, font roles and placement", true) }),
  pending("typography.measure", "Typography", "Analyze type reference", "Estimate hierarchy, alignment, tracking and contrast",
    ["scripts/type_extract.py"], ["python3", "ffmpeg", "owned-reference-inputs"]),
  pending("typography.search", "Typography", "Search external fonts", "Find additional open-license fonts and resolve pinned roles",
    ["scripts/fonts.py"], ["python3", "network", "scoped-cache"]),
  author("sound.compose", "Sound", "Compose sound", "Create original music, Foley and effects using Web Audio functions",
    ["templates/quick/film.html", "references/sound.md"], { brief: str("Sound design instructions", true) }, { temporal: true }),
  pending("sound.effects", "Sound", "Sound library", "Search and download the original Kenney sound packs",
    ["scripts/sounds.py"], ["python3", "ffmpeg", "network", "scoped-cache"]),
  pending("sound.instruments", "Sound", "Instrument samples", "Retrieve recorded CC0 instrument samples",
    ["scripts/samples.py"], ["python3", "ffmpeg", "network", "download-approval"]),
  pending("sound.mix", "Sound", "Mix and master", "Mix timed layers with gain, pan, trim and fades; master loudness",
    ["scripts/mix.py", "scripts/master_audio.py"], ["python3", "ffmpeg", "owned-audio-inputs"]),
  pending("sound.beats", "Sound", "Beat analysis", "Measure tempo and beat/downbeat grid",
    ["scripts/beat_grid.py", "scripts/lyrics_align.py"], ["python3", "ffmpeg", "owned-audio-inputs"]),
  pending("voice.generate", "Voice", "Voiceover", "Generate or audition narration through the configured provider",
    ["scripts/tts.py"], ["python3", "ffmpeg", "authorized-provider"]),
  pending("voice.treat", "Voice", "Voice effects", "Apply medium, room and voice treatments",
    ["scripts/voice_treat.py"], ["python3", "ffmpeg", "owned-audio-inputs"]),
  pending("voice.captions", "Typography", "Timed captions", "Build kinetic captions from word timestamps",
    ["scripts/captions.py"], ["python3", "transcript"]),
  pending("format.reuse", "Format", "Reuse creative language", "Reuse look, type, rhythm and sound without reusing content",
    ["scripts/formats.py"], ["dotg-owned-format-storage"]),
  author("production.capture", "Production", "Capture still", "Use the existing Framer prepare/publish path and Codraw capture",
    ["scripts/capture.mjs", "references/engine.md"], { brief: str("Capture request", true) }),
  pending("production.video", "Production", "Render video", "Render drafts, final films and sound-only changes",
    ["scripts/make.py", "scripts/animatic.py"], ["python3", "ffmpeg", "isolated-renderer"]),
  pending("production.edit", "Production", "Edit footage", "Plan transcript-based footage cuts",
    ["scripts/footage_cut.py"], ["python3", "transcript", "owned-video-inputs"]),
  pending("quality.inspect", "Quality", "Quality checks", "Check visual and audio quality, cuts, freezes, loops, and motion",
    ["scripts/qc.py", "scripts/scene_check.py", "scripts/validate_shots.py", "scripts/words_check.py"], ["python3", "ffmpeg", "owned-output-inputs"]),
];
const exec = promisify(execFile);
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null))
    throw new Error("Framer: invalid capability parameters");
  return value as Record<string, unknown>;
};
function validate(cap: Capability, raw: unknown): Record<string, string | number | boolean> {
  const input = object(raw ?? {});
  const result: Record<string, string | number | boolean> = Object.create(null);
  for (const key of Object.keys(input)) if (!Object.hasOwn(cap.parameters, key))
    throw new Error("Framer: unknown parameter " + key);
  for (const [key, field] of Object.entries(cap.parameters)) {
    const v = input[key];
    if (v === undefined) { if (field.required) throw new Error("Framer: missing " + key); continue; }
    if (typeof v !== field.type) throw new Error("Framer: invalid " + key);
    if (typeof v === "string" && (!v.trim() || v.length > 2000 || /[\x00-\x1f]/.test(v) ||
      (field.choices && !field.choices.includes(v)))) throw new Error("Framer: invalid " + key);
    if (typeof v === "number" && (!Number.isFinite(v) ||
      (field.min !== undefined && v < field.min) || (field.max !== undefined && v > field.max) ||
      (key === "limit" && !Number.isSafeInteger(v)))) throw new Error("Framer: invalid " + key);
    result[key] = v as string | number | boolean;
  }
  return result;
}
export type FramerCapabilityRequest =
  | { operation: "discover"; group?: string }
  | { operation: "describe"; capabilityId: string }
  | { operation: "use"; capabilityId: string; parameters?: unknown };
export function capabilityRequest(input: unknown): FramerCapabilityRequest | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const op = (input as Record<string, unknown>).operation;
  if (op !== "discover" && op !== "describe" && op !== "use") return;
  const v = object(input);
  const keys = op === "discover" ? ["operation", "group"] :
    op === "describe" ? ["operation", "capabilityId"] : ["operation", "capabilityId", "parameters"];
  if (Object.keys(v).some(k => !keys.includes(k))) throw new Error("Framer: unexpected capability field");
  if (op === "discover") {
    if (v.group !== undefined && (typeof v.group !== "string" || v.group.length > 40))
      throw new Error("Framer: invalid group");
  } else if (typeof v.capabilityId !== "string" || v.capabilityId.length > 80) {
    throw new Error("Framer: invalid capability ID");
  }
  return v as unknown as FramerCapabilityRequest;
}
export function isNetworkCapability(input: unknown): boolean {
  const r = capabilityRequest(input);
  return r?.operation === "use" && !!CATALOG.find(c => c.id === r.capabilityId)?.requires?.includes("network") &&
    CATALOG.find(c => c.id === r.capabilityId)?.mode === "direct";
}

type CatalogRow = Record<string, unknown>;
type SearchFn = (kind: "sound" | "music", query: string, limit: number, script: string, python: string) => Promise<unknown>;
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
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      HOME: cwd, USERPROFILE: cwd, TMPDIR: cwd, TEMP: cwd, TMP: cwd,
      PYTHONNOUSERSITE: "1", PYTHONUTF8: "1", CINECODE_KEYS: path.join(cwd, "keys.env"),
      CINECODE_SOUNDS_CACHE: path.join(cwd, "sounds"), CINECODE_SHOWN_SOUNDS: path.join(cwd, "shown.json") };
    const run = await exec(python, [script, "search", "--q=" + q, "--type", kind,
      "--sources", kind === "sound" ? "wikimedia,openverse" : "archive,openverse",
      "--licence", "cc0,pd,cc-by", "--n", String(limit), "--max-wait", "15", "--out", "results"],
      { cwd, env, timeout: 45_000, maxBuffer: 1024 * 1024, windowsHide: true });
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
    return { kind, query: q, results, diagnostics: run.stdout.split("\n").filter(line => line.includes(": skipped (")).slice(0, 4),
      downloaded: false, note: "Search candidates only; verify the source license before importing or using media." };
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
}
export class FramerCapabilities {
  private python: string | undefined | null = null;
  constructor(private readonly kit: () => string = codrawKit, private readonly search: SearchFn = searchAudio) {}
  private interpreter() {
    if (this.python === null) this.python = (process.platform === "win32" ? ["python", "py"] : ["python3", "python"])
      .find(exe => spawnSync(exe, ["-c", "import sys; assert sys.version_info >= (3, 9)"],
        { timeout: 1500, stdio: "ignore", windowsHide: true }).status === 0);
    return this.python;
  }
  private sourceExists(relative: string): boolean {
    try { return fs.statSync(path.join(this.kit(), relative)).isFile(); } catch { return false; }
  }
  private view(cap: Capability) {
    const installed = cap.source.every(file => this.sourceExists(file));
    const missing = cap.requires?.includes("python3") && cap.mode === "direct" && !this.interpreter();
    const availability = !installed ? "missing-source" : cap.mode === "pending" ? "not-integrated" :
      missing ? "missing-python" : cap.mode === "authoring" ? "authoring" : "available";
    return { ...cap, availability, executable: availability === "available", selectable: availability === "available" || availability === "authoring" };
  }
  private read(relative: string, max = 256 * 1024): string {
    const root = fs.realpathSync(this.kit());
    const file = fs.realpathSync(path.join(root, relative));
    if (!file.startsWith(root + path.sep) || !fs.statSync(file).isFile() || fs.statSync(file).size > max)
      throw new Error("Framer: invalid Codraw source");
    return fs.readFileSync(file, "utf8");
  }
  discover(group?: string) {
    return { capabilities: CATALOG.filter(c => !group || c.group === group).map(c => this.view(c)) };
  }
  async invoke(request: FramerCapabilityRequest) {
    if (request.operation === "discover") return this.discover(request.group);
    const cap = CATALOG.find(c => c.id === request.capabilityId);
    if (!cap) throw new Error("Framer: unknown capability");
    const definition = this.view(cap);
    if (request.operation === "describe") return definition;
    const p = validate(cap, request.parameters);
    if (!definition.selectable) throw new Error("Framer: capability " + definition.availability);
    if (cap.mode === "authoring") return { kind: "authoring-selection", capabilityId: cap.id, parameters: p,
      source: cap.source, applied: false, note: "Use this selection when authoring the scene, then commit through Framer.edit. Not an applied effect or rendered result." };
    const filter = (rows: CatalogRow[]) => rows.filter(r => !p.query ||
      JSON.stringify(r).toLowerCase().includes(String(p.query).toLowerCase())).slice(0, Number(p.limit ?? 100));
    if (cap.id.startsWith("style.")) {
      const styles = JSON.parse(this.read("styles/index.json")).styles as CatalogRow[];
      if (cap.id === "style.list") return { kind: "catalog", items: filter(styles) };
      const style = styles.find(s => s.id === p.id);
      if (!style || typeof style.id !== "string" || !/^[a-z0-9-]+$/.test(style.id)) throw new Error("Framer: unknown style");
      return { kind: "recipe", style, recipe: this.read("styles/" + style.id + ".md", 64 * 1024) };
    }
    if (cap.id.startsWith("typography.")) {
      const d = JSON.parse(this.read("references/type-library.json"));
      const rows = cap.id === "typography.fonts" ? d.fonts : d.pairings;
      return { kind: "catalog", items: filter(rows) };
    }
    if (cap.id === "sound.search" || cap.id === "music.search") {
      if (String(p.query).length > 200) throw new Error("Framer: audio query too long");
      const python = this.interpreter();
      if (!python) throw new Error("Framer: Python unavailable");
      return this.search(cap.id === "sound.search" ? "sound" : "music", String(p.query), Number(p.limit ?? 6),
        path.join(this.kit(), "scripts/asset_search.py"), python);
    }
    throw new Error("Framer: no direct handler for capability");
  }
}
