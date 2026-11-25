/** Shared creative contracts. No filesystem, subprocesses, state or renderer.
 * The same definitions drive discovery, parameter validation and dispatch.
 */
import type { JsonValue } from "../../meta/Contract.js";
import type { CodrawRuntime } from "../../codraw/core/index.js";

export type Field = Readonly<{ type: "string" | "number" | "boolean" | "array"; description: string;
  required?: boolean; choices?: readonly string[]; min?: number; max?: number;
  maxLength?: number; integer?: boolean; items?: Readonly<Record<string, Field>> }>;
export type Parameters = Readonly<Record<string, JsonValue>>;
type Execution = Pick<CodrawRuntime, "catalog" | "style" | "audioSearch"> & {
  media: (operation: "measure" | "beats" | "mix" | "master", params: Parameters) => Promise<unknown>;
};
type Definition = {
  id: string;
  group: string;
  label: string;
  description: string;
  source: readonly string[];
  parameters: Readonly<Record<string, Field>>;
  result: string;
  runtimes?: readonly string[];
  temporal?: boolean;
  requires?: readonly string[];
};

export type Capability = Readonly<Definition & (
  | { mode: "direct"; access: "read" | "write" | "network";
      run: (context: Execution, params: Parameters) => unknown | Promise<unknown> }
  | { mode: "authoring" | "pending"; access?: never; run?: never }
)>;

const str = (description: string, required = false, choices?: readonly string[]): Field =>
  ({ type: "string", description, required, ...(choices ? { choices } : {}) });
const num = (description: string, min?: number, max?: number): Field =>
  ({ type: "number", description, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) });
const query = { query: str("Search words"), limit: { ...num("Maximum results", 1, 100), integer: true } };
const search = { query: { ...str("Sound or music search terms", true), maxLength: 200 }, limit: { ...num("Results per source", 1, 8), integer: true } };
const author = (id: string, group: string, label: string, description: string, source: string[],
  parameters: Record<string, Field> = {}, extra: Pick<Capability, "runtimes" | "temporal" | "requires"> = {}): Capability =>
  ({ id, group, label, description, source, parameters, mode: "authoring", result: "authoring-selection", ...extra });

const pending = (id: string, group: string, label: string, description: string, source: string[], requires: string[]): Capability =>
  ({ id, group, label, description, source, requires, mode: "pending", parameters: {}, result: "not-integrated" });

const direct = (id: string, group: string, label: string, description: string,
  source: string[], parameters: Record<string, Field>, result: string,
  run: NonNullable<Capability["run"]>, access: "read" | "write" | "network" = "read",
  requires: string[] = []): Capability =>
  ({ id, group, label, description, source, parameters, mode: "direct", result, run, access, requires });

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
export const CAPS: readonly Capability[] = [
  // References
  author("references.study", "References", "Study references", "Use authorized references as creative guidance, not copied content",
    ["references/assets-and-licences.md", "references/reference-video.md"], { brief: str("What to study", true) }),
  direct("references.measure", "References", "Measure visual reference", "Measure a session-linked PNG or JPEG using Codraw's original color analysis",
    ["scripts/direction.py"], { unitId: unit }, "reference-measurement",
    (c, p) => c.media("measure", p), "read", ["python3", "ffmpeg", "ffprobe"]),

  // Style
  direct("style.list", "Style", "Styles", "Search the original Codraw style recipes", ["styles/index.json"], query, "catalog",
    (c, p) => c.catalog("styles/index.json", "styles", p)),
  direct("style.read", "Style", "Style recipe", "Read a recipe and its original rendering guidance",
    ["styles/index.json"], { id: str("Style ID returned by style.list", true) }, "recipe",
    (c, p) => c.style(String(p.id))),

  // Drawing
  author("drawing.shapes", "Drawing", "Shapes and paths", "Draw, paint and morph geometry using native scene code",
    ["templates/quick/film.html", "starter/index.html"], { brief: str("Drawing instructions", true) }, { runtimes: ["canvas2d", "p5", "svg", "react", "shader"] }),
  author("drawing.characters", "Drawing", "Characters", "Build characters, expressions, poses and actions",
    ["templates/quick/film.html", "references/characters.md"], { brief: str("Character design", true) }),
  author("drawing.model", "Drawing", "3D model", "Create geometry and compose a 3D scene with Three.js",
    ["starter/index.html", "references/engine.md"], { brief: str("Scene instructions", true) }, three),

  // Materials
  author("materials.shading", "Materials", "Shading", "Codraw material shading and surface parameters", lookSource,
    { shading: str("Material shading", true, ["pbr", "toon", "unlit"]), roughness: num("PBR roughness", 0, 1),
      steps: num("Toon steps", 2) }, three),

  // Lighting
  author("lighting.setup", "Lighting", "Lighting", "Codraw light direction, intensity, sky fill and exposure", lookSource,
    { azimuthDeg: num("Azimuth degrees", -180, 180), elevationDeg: num("Elevation degrees", -90, 90),
      intensity: num("Key light intensity", 0), ambient: num("Ambient fill", 0),
      exposure: num("Exposure multiplier", 0), fog: num("Fog density", 0) }, three),

  // Effects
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

  // Camera
  author("camera.move", "Camera", "Camera movement", "Choose a Codraw camera function and specify motion in the scene",
    camera, { move: str("Camera move", true, ["dolly", "truck", "crane", "pan", "tilt", "orbit", "zoom", "dollyZoom", "pushTo", "fpv", "handheld", "rackFocus", "retime"]),
      brief: str("Target, values, duration and easing", true) }, { ...three, temporal: true }),

  // Motion
  author("motion.animate", "Motion", "Animate", "Easing, spring, anticipation, stagger, arcs and transitions",
    quick, { brief: str("Animation instructions", true) }, { temporal: true }),

  // Typography
  direct("typography.fonts", "Typography", "Fonts", "Search the bundled font catalog",
    ["references/type-library.json"], query, "catalog", (c, p) => c.catalog("references/type-library.json", "fonts", p)),
  direct("typography.pairings", "Typography", "Font pairings", "Search original font combinations",
    ["references/type-library.json"], query, "catalog", (c, p) => c.catalog("references/type-library.json", "pairings", p)),
  author("typography.layout", "Typography", "Text layout", "Use Codraw typography roles and reveal/motion functions",
    ["starter/type.mjs", "references/typography.md"], { brief: str("Text, font roles and placement", true) }),

  // Sound
  direct("sound.search", "Sound", "Search sounds", "Search open audio collections using Codraw; no media download",
    ["scripts/asset_search.py"], search, "licensed-search-results",
    (c, p) => c.audioSearch("sound", String(p.query), Number(p.limit ?? 6)), "network", ["python3", "network"]),
  direct("music.search", "Sound", "Search music", "Search open music collections using Codraw; no media download",
    ["scripts/asset_search.py"], search, "licensed-search-results",
    (c, p) => c.audioSearch("music", String(p.query), Number(p.limit ?? 6)), "network", ["python3", "network"]),
  author("sound.compose", "Sound", "Compose sound", "Create original music, Foley and effects using Web Audio functions",
    ["templates/quick/film.html", "references/sound.md"], { brief: str("Sound design instructions", true) }, { temporal: true }),
  direct("sound.mix", "Sound", "Mix audio", "Mix owned PCM WAV layers into a new 48 kHz stereo Library asset",
    ["scripts/mix.py"], { duration, layers }, "audio-asset",
    (c, p) => c.media("mix", p), "write", ["python3", "ffmpeg", "ffprobe"]),
  direct("sound.master", "Sound", "Master audio", "Normalize an owned PCM WAV to the chosen loudness using Codraw",
    ["scripts/master_audio.py"], { unitId: unit, lufs: num("Target LUFS", -24, -10) }, "audio-asset",
    (c, p) => c.media("master", p), "write", ["python3", "ffmpeg", "ffprobe"]),
  direct("sound.beats", "Sound", "Beat analysis", "Measure tempo and beat/downbeat grid from an owned PCM WAV",
    ["scripts/beat_grid.py"], { unitId: unit }, "beat-grid",
    (c, p) => c.media("beats", p), "read", ["python3", "ffmpeg", "ffprobe"]),

  // Production
  author("production.capture", "Production", "Capture still", "Capture in a browser; publish an existing session-linked Library PNG",
    ["references/engine.md"], { brief: str("Capture request", true) }),
];

// Source inventory only: never included in the selectable capabilities.
export const UNINTEGRATED: readonly Capability[] = [
  pending("references.video", "References", "Analyze video reference", "Measure cuts, rhythm, color and sound",
    ["scripts/ref_video.py"], ["python3", "ffmpeg", "owned-reference-inputs"]),
  pending("assets.search", "Assets", "Search visual assets", "Search images, footage, HDRI, textures and typography; preserve licensing",
    ["scripts/asset_search.py", "scripts/type_refs.py"], ["python3", "network", "isolated-downloads"]),
  pending("assets.import", "Assets", "Import selected asset", "Download a selected licensed result into the existing Library",
    ["scripts/asset_search.py"], ["python3", "network", "library-import"]),
  pending("typography.measure", "Typography", "Analyze type reference", "Estimate hierarchy, alignment, tracking and contrast",
    ["scripts/type_extract.py"], ["python3", "ffmpeg", "owned-reference-inputs"]),
  pending("typography.search", "Typography", "Search external fonts", "Find additional open-license fonts and resolve pinned roles",
    ["scripts/fonts.py"], ["python3", "network", "scoped-cache"]),
  pending("sound.effects", "Sound", "Sound library", "Search and download the original Kenney sound packs",
    ["scripts/sounds.py"], ["python3", "ffmpeg", "network", "scoped-cache"]),
  pending("sound.instruments", "Sound", "Instrument samples", "Retrieve recorded CC0 instrument samples",
    ["scripts/samples.py"], ["python3", "ffmpeg", "network", "download-approval"]),
  pending("voice.generate", "Voice", "Voiceover", "Generate or audition narration through the configured provider",
    ["scripts/tts.py"], ["python3", "ffmpeg", "authorized-provider"]),
  pending("voice.treat", "Voice", "Voice effects", "Apply medium, room and voice treatments",
    ["scripts/voice_treat.py"], ["python3", "ffmpeg", "owned-audio-inputs"]),
  pending("voice.captions", "Typography", "Timed captions", "Build kinetic captions from word timestamps",
    ["scripts/captions.py"], ["python3", "transcript"]),
  pending("format.reuse", "Format", "Reuse creative language", "Reuse look, type, rhythm and sound without reusing content",
    ["scripts/formats.py"], ["dotg-owned-format-storage"]),
  pending("production.video", "Production", "Render video", "Render drafts, final films and sound-only changes",
    ["scripts/make.py", "scripts/animatic.py"], ["python3", "ffmpeg", "isolated-renderer"]),
  pending("production.edit", "Production", "Edit footage", "Plan transcript-based footage cuts",
    ["scripts/footage_cut.py"], ["python3", "transcript", "owned-video-inputs"]),
  pending("quality.inspect", "Quality", "Quality checks", "Check visual and audio quality, cuts, freezes, loops, and motion",
    ["scripts/qc.py", "scripts/scene_check.py", "scripts/validate_shots.py", "scripts/words_check.py"], ["python3", "ffmpeg", "owned-output-inputs"]),
];
