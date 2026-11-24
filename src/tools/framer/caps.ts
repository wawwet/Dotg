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
import type { CodrawProjects } from "../../codraw/project.js";
import type { JsonValue } from "../../meta/Contract.js";

type Mode = "direct" | "authoring" | "pending";
type Field = Readonly<{ type: "string" | "number" | "boolean" | "array"; description: string;
  required?: boolean; choices?: readonly string[]; min?: number; max?: number;
  maxLength?: number; integer?: boolean; items?: Readonly<Record<string, Field>> }>;
type Parameters = Readonly<Record<string, JsonValue>>;
type Scope = { botId: string; conversationId: string; codraw: CodrawProjects };
type Execution = { read: (file: string, max?: number) => string;
  audioSearch: (kind: "sound" | "music", q: string, limit: number) => Promise<unknown>;
  media: (operation: "measure" | "beats" | "mix" | "master", params: Parameters) => Promise<unknown> };
type Capability = Readonly<{ id: string; group: string; label: string; description: string;
  source: readonly string[]; mode: Mode; parameters: Readonly<Record<string, Field>>;
  result: string; runtimes?: readonly string[]; temporal?: boolean;
  requires?: readonly string[]; access?: "read" | "write" | "network";
  run?: (context: Execution, params: Parameters) => unknown | Promise<unknown> }>;

const str = (description: string, required = false, choices?: readonly string[]): Field =>
  ({ type: "string", description, required, ...(choices ? { choices } : {}) });
const num = (description: string, min?: number, max?: number): Field =>
  ({ type: "number", description, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) });
const query = { query: str("Search words"), limit: { ...num("Maximum results", 1, 100), integer: true } };
const search = { query: { ...str("Sound or music search terms", true), maxLength: 200 }, limit: { ...num("Results per source", 1, 8), integer: true } };
const entry = (id: string, group: string, label: string, description: string, mode: Mode,
  source: readonly string[], parameters: Record<string, Field>, result: string,
  extra: Pick<Capability, "runtimes" | "temporal" | "requires"> = {}): Capability =>
  ({ id, group, label, description, source, mode, parameters, result, ...extra });
const author = (id: string, group: string, label: string, description: string, source: string[],
  fields: Record<string, Field> = {}, extra: Pick<Capability, "runtimes" | "temporal" | "requires"> = {}) =>
  entry(id, group, label, description, "authoring", source, fields, "authoring-selection", extra);
const pending = (id: string, group: string, label: string, description: string, source: string[], requires: string[]) =>
  entry(id, group, label, description, "pending", source, {}, "not-integrated", { requires });
const direct = (id: string, group: string, label: string, description: string,
  source: string[], parameters: Record<string, Field>, result: string,
  run: NonNullable<Capability["run"]>, access: "read" | "write" | "network" = "read",
  requires: string[] = []): Capability => ({
    ...entry(id, group, label, description, "direct", source, parameters, result, { requires }),
    access, run,
  });
type CatalogRow = Record<string, unknown>;
const catalogRows = (context: Execution, file: string, key: string, p: Parameters) => {
  const rows = JSON.parse(context.read(file))[key] as CatalogRow[];
  if (!Array.isArray(rows)) throw new Error("Framer: invalid source catalog");
  return { kind: "catalog", total: rows.length,
    items: rows.filter(row => !p.query || JSON.stringify(row).toLowerCase().includes(String(p.query).toLowerCase()))
      .slice(0, Number(p.limit ?? 100)) };
};
const unit = str("Session-linked Library resource Unit ID", true);
const duration = { ...num("Duration in seconds", 0.1, 120), required: true };
const layers: Field = { type: "array", description: "Timed WAV layers from the active session", required: true,
  min: 1, max: 8, items: {
    unitId: unit, at: num("Start in seconds", 0, 120), gainDb: num("Gain in dB", -60, 12),
    pan: num("Stereo pan", -1, 1), length: num("Layer length in seconds", 0.01, 120),
    loop: { type: "boolean", description: "Repeat the source for the given length" },
    fadeIn: num("Fade in seconds", 0, 120), fadeOut: num("Fade out seconds", 0, 120),
    bus: str("Audio bus", false, ["dialogue", "foley", "sfx", "ambience", "music"]),
  } };
const lookSource = ["starter/looks.mjs", "references/looks.md"];
const quick = ["templates/quick/film.html", "references/motion.md"];
const camera = ["starter/camera.mjs", "references/camera-moves.md"];
const three = { runtimes: ["three"] };
const effect = (id: string, label: string, fields: Record<string, Field>) =>
  author("effects." + id, "Effects", label, "Codraw buildLook postprocessing parameter " + id,
    lookSource, fields, three);
const CATALOG: readonly Capability[] = [
  direct("style.list", "Style", "Styles", "Search the original Codraw style recipes", ["styles/index.json"], query, "catalog",
    (c, p) => catalogRows(c, "styles/index.json", "styles", p)),
  direct("style.read", "Style", "Style recipe", "Read a recipe and its original rendering guidance",
    ["styles/index.json"], { id: str("Style ID returned by style.list", true) }, "recipe", (c, p) => {
      const styles = JSON.parse(c.read("styles/index.json")).styles as CatalogRow[];
      const style = styles.find(row => row.id === p.id);
      if (!style || typeof style.id !== "string" || !/^[a-z0-9-]+$/.test(style.id)) throw new Error("Framer: unknown style");
      return { kind: "recipe", style, recipe: c.read("styles/" + style.id + ".md", 64 * 1024) };
    }),
  direct("typography.fonts", "Typography", "Fonts", "Search the bundled font catalog",
    ["references/type-library.json"], query, "catalog", (c, p) => catalogRows(c, "references/type-library.json", "fonts", p)),
  direct("typography.pairings", "Typography", "Font pairings", "Search original font combinations",
    ["references/type-library.json"], query, "catalog", (c, p) => catalogRows(c, "references/type-library.json", "pairings", p)),
  direct("sound.search", "Sound", "Search sounds", "Search open audio collections using Codraw; no media download",
    ["scripts/asset_search.py"], search, "licensed-search-results",
    (c, p) => c.audioSearch("sound", String(p.query), Number(p.limit ?? 6)), "network", ["python3", "network"]),
  direct("music.search", "Sound", "Search music", "Search open music collections using Codraw; no media download",
    ["scripts/asset_search.py"], search, "licensed-search-results",
    (c, p) => c.audioSearch("music", String(p.query), Number(p.limit ?? 6)), "network", ["python3", "network"]),
  author("references.study", "References", "Study references", "Use authorized references as creative guidance, not copied content",
    ["references/assets-and-licences.md", "references/reference-video.md"], { brief: str("What to study", true) }),
  direct("references.measure", "References", "Measure visual reference", "Measure a session-linked PNG or JPEG using Codraw's original color analysis",
    ["scripts/direction.py"], { unitId: unit }, "reference-measurement",
    (c, p) => c.media("measure", p), "read", ["python3", "ffmpeg", "ffprobe"]),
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
  effect("dof", "Depth of field", { focus: num("Focus distance", 0), range: num("Focus range", 0), bokeh: num("Bokeh scale", 0) }),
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
  direct("sound.mix", "Sound", "Mix audio", "Mix owned PCM WAV layers into a new 48 kHz stereo Library asset",
    ["scripts/mix.py"], { duration, layers }, "audio-asset",
    (c, p) => c.media("mix", p), "write", ["python3", "ffmpeg", "ffprobe"]),
  direct("sound.master", "Sound", "Master audio", "Normalize an owned PCM WAV to the chosen loudness using Codraw",
    ["scripts/master_audio.py"], { unitId: unit, lufs: num("Target LUFS", -24, -10) }, "audio-asset",
    (c, p) => c.media("master", p), "write", ["python3", "ffmpeg", "ffprobe"]),
  direct("sound.beats", "Sound", "Beat analysis", "Measure tempo and beat/downbeat grid from an owned PCM WAV",
    ["scripts/beat_grid.py"], { unitId: unit }, "beat-grid",
    (c, p) => c.media("beats", p), "read", ["python3", "ffmpeg", "ffprobe"]),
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
function validate(fields: Readonly<Record<string, Field>>, raw: unknown): Parameters {
  const input = object(raw === undefined ? {} : raw);
  const result: Record<string, JsonValue> = Object.create(null);
  for (const key of Object.keys(input)) if (!Object.hasOwn(fields, key))
    throw new Error("Framer: unknown parameter " + key);
  for (const [key, field] of Object.entries(fields)) {
    const v = input[key];
    if (v === undefined) { if (field.required) throw new Error("Framer: missing " + key); continue; }
    if (field.type === "array") {
      if (!Array.isArray(v) || v.length < (field.min ?? 0) || v.length > (field.max ?? 16) || !field.items)
        throw new Error("Framer: invalid " + key);
      result[key] = v.map(item => validate(field.items!, item));
      continue;
    }
    if (typeof v !== field.type) throw new Error("Framer: invalid " + key);
    if (typeof v === "string" && (!v.trim() || v.length > (field.maxLength ?? 2000) ||
      /[\x00-\x1f]/.test(v) || (field.choices && !field.choices.includes(v)))) throw new Error("Framer: invalid " + key);
    if (typeof v === "number" && (!Number.isFinite(v) || (field.min !== undefined && v < field.min) ||
      (field.max !== undefined && v > field.max) || (field.integer && !Number.isSafeInteger(v))))
      throw new Error("Framer: invalid " + key);
    result[key] = v as string | number | boolean;
  }
  return Object.freeze(result);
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
export function capabilityAccess(input: unknown): "read" | "write" | "network" {
  const r = capabilityRequest(input);
  return r?.operation === "use" ? (CATALOG.find(c => c.id === r.capabilityId)?.access ?? "read") : "read";
}
export function isNetworkCapability(input: unknown): boolean { return capabilityAccess(input) === "network"; }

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
    return { kind, query: q, results, diagnostics: String(run.stdout).split("\n").filter(line => line.includes(": skipped (")).slice(0, 4),
      downloaded: false, note: "Search candidates only; verify the source license before importing or using media." };
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
}
export class FramerCapabilities {
  private python: string | undefined | null = null;
  private mediaTools: boolean | undefined;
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
  private ffmpegAvailable() {
    return this.mediaTools ??= ["ffmpeg", "ffprobe"].every(exe =>
      spawnSync(exe, ["-version"], { timeout: 1500, stdio: "ignore", windowsHide: true }).status === 0);
  }
  private view(cap: Capability) {
    const installed = cap.source.every(file => this.sourceExists(file));
    const missing = cap.requires?.includes("python3") && cap.mode === "direct" && !this.interpreter();
    const missingMedia = cap.mode === "direct" && cap.requires?.includes("ffmpeg") && !this.ffmpegAvailable();
    const availability = !installed ? "missing-source" : cap.mode === "pending" ? "not-integrated" :
      missing ? "missing-python" : missingMedia ? "missing-ffmpeg" :
      cap.mode === "authoring" ? "authoring" : cap.run ? "available" : "not-integrated";
    const { run: _run, ...description } = cap;
    return { ...description, availability, executable: availability === "available",
      selectable: availability === "available" || availability === "authoring" };
  }
  private read(relative: string, max = 256 * 1024): string {
    const root = fs.realpathSync(this.kit());
    const file = fs.realpathSync(path.join(root, relative));
    if (!file.startsWith(root + path.sep) || !fs.statSync(file).isFile() || fs.statSync(file).size > max)
      throw new Error("Framer: invalid Codraw source");
    return fs.readFileSync(file, "utf8");
  }
  discover(group?: string) {
    const selected = CATALOG.filter(c => !group || c.group === group);
    return { capabilities: selected.filter(c => c.mode !== "pending").map(c => this.view(c)),
      unintegrated: selected.filter(c => c.mode === "pending").map(c => this.view(c)) };
  }
  async invoke(request: FramerCapabilityRequest, scope?: Scope) {
    if (request.operation === "discover") return this.discover(request.group);
    const cap = CATALOG.find(c => c.id === request.capabilityId);
    if (!cap) throw new Error("Framer: unknown capability");
    const definition = this.view(cap);
    if (request.operation === "describe") return definition;
    const p = validate(cap.parameters, request.parameters);
    if (!definition.selectable) throw new Error("Framer: capability " + definition.availability);
    if (cap.mode === "authoring") {
      const references = cap.source.filter(file => file.startsWith("references/") && file.endsWith(".md"))
        .map(file => ({ source: file, guidance: this.read(file, 64 * 1024) }));
      return { kind: "authoring-selection", capabilityId: cap.id, parameters: p, source: cap.source, references,
        applied: false, note: "Use the original Codraw guidance in the scene and commit through Framer.edit. No scene has changed." };
    }
    if (!cap.run) throw new Error("Framer: no execution handler");
    return cap.run({
      read: (file, max) => this.read(file, max),
      audioSearch: (kind, q, limit) => {
        const python = this.interpreter();
        if (!python) throw new Error("Framer: Python unavailable");
        return this.search(kind, q, limit, path.join(this.kit(), "scripts/asset_search.py"), python);
      },
      media: (operation, params) => {
        const python = this.interpreter();
        if (!scope || !python) throw new Error("Framer: owned session required");
        return scope.codraw.media(scope.botId, scope.conversationId, operation, params, python);
      },
    }, p);
  }
}
