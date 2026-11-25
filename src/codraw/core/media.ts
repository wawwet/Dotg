/** Authorized media snapshots and original Codraw analysis/mixing scripts. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import type { JsonValue } from "../../meta/Contract.js";
import type { CodrawOwner } from "./index.js";
import { runCodrawScript } from "./runtime.js";

export async function processMedia(owner: CodrawOwner, botId: string, conversationId: string, operation: "measure" | "beats" | "mix" | "master",
  params: Readonly<Record<string, JsonValue>>, python: string) {
  const scope = owner.session.current(botId, conversationId);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-codraw-media-"));
  const inputs: { unitId: string; digest: string }[] = [];
  let budget = 64 * 1024 * 1024;
  const input = (unitId: unknown, kind: "audio" | "image") => {
    if (typeof unitId !== "string" || !/^r:[0-9a-f]{40}$/.test(unitId) ||
      !owner.session.hasResource(botId, conversationId, unitId)) throw new Error("Framer: input not in active session");
    const asset = owner.library.assetForUnit(botId, unitId);
    const file = asset?.storage === "file" && asset.kind === kind ? owner.library.resolve(botId, asset.path) : undefined;
    if (!file || file.size < 12 || file.size > budget) throw new Error("Framer: invalid media input or byte budget exceeded");
    const fd = fs.openSync(file.absolute, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    let bytes: Buffer;
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size !== file.size) throw new Error("Framer: input changed");
      bytes = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < bytes.length) {
        const n = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
        if (!n) throw new Error("Framer: input changed");
        offset += n;
      }
    } finally { fs.closeSync(fd); }
    budget -= bytes.length;
    // Restrict native decoding to ordinary PNG/JPEG and bounded PCM WAV.
    const ext = kind === "audio" ? pcmWave(bytes) :
      bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? "png" :
      bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? "jpg" : undefined;
    if (!ext) throw new Error("Framer: use PNG/JPEG references or PCM WAV audio");
    const name = "input-" + inputs.length + "." + ext;
    fs.writeFileSync(path.join(cwd, name), bytes, { flag: "wx", mode: 0o600 });
    inputs.push({ unitId, digest: createHash("sha256").update(bytes).digest("hex") });
    return name;
  };
  const execute = async (script: "direction.py" | "beat_grid.py" | "mix.py" | "master_audio.py", args: string[]) => {
    const root = fs.realpathSync(owner.kit());
    const file = fs.realpathSync(path.join(root, "scripts", script));
    if (!file.startsWith(root + path.sep)) throw new Error("Framer: unsafe kit source");
    try {
      await runCodrawScript(python, file, args, cwd, 60_000);
    } catch { throw new Error("Framer: Codraw " + script + " failed or exceeded its execution budget"); }
  };
  const report = (relative: string) => {
    const file = path.join(cwd, relative);
    if (fs.statSync(file).size > 1024 * 1024) throw new Error("Framer: result budget exceeded");
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  };
  try {
    if (operation === "measure") {
      await execute("direction.py", ["measure", input(params.unitId, "image"), "--out", "direction"]);
      const { measured, per_still, words, look_patch } = report("direction/direction.json");
      return { kind: "reference-measurement", inputs, measured, perStill: per_still, words, lookPatch: look_patch };
    }
    if (operation === "beats") {
      await execute("beat_grid.py", [input(params.unitId, "audio"), "--json", "beats.json"]);
      const { audio: _audio, ...grid } = report("beats.json");
      return { kind: "beat-grid", inputs, grid };
    }
    if (operation === "mix") {
      const duration = Number(params.duration);
      const layers = params.layers;
      if (!Array.isArray(layers) || layers.length < 1 || layers.length > 8 || !Number.isFinite(duration) ||
        duration < 0.1 || duration > 120) throw new Error("Framer: invalid mix");
      const plan = layers.map(raw => {
        const layer = raw as Readonly<Record<string, JsonValue>>;
        const at = Number(layer.at ?? 0), length = Number(layer.length ?? duration - at);
        if (at >= duration || length <= 0 || length > duration - at + 1e-8 ||
          Number(layer.fadeIn ?? 0) + Number(layer.fadeOut ?? 0) > length)
          throw new Error("Framer: layer outside mix duration");
        return { file: input(layer.unitId, "audio"), at, length, gain_db: layer.gainDb ?? 0,
          pan: layer.pan ?? 0, loop: layer.loop ?? false, fade_in: layer.fadeIn ?? 0,
          fade_out: layer.fadeOut ?? 0, bus: layer.bus ?? "sfx" };
      });
      fs.writeFileSync(path.join(cwd, "mix.json"), JSON.stringify({ duration, layers: plan, out: "output.wav" }));
      await execute("mix.py", ["mix.json"]);
    } else if (operation === "master") {
      await execute("master_audio.py", [input(params.unitId, "audio"), "output.wav", "--I", String(params.lufs ?? -14), "--limit"]);
    } else throw new Error("Framer: unknown media operation");
    // Recheck the active scope before publishing asynchronous results.
    if (owner.session.current(botId, conversationId).id !== scope.id ||
      inputs.some(item => !owner.session.hasResource(botId, conversationId, item.unitId)))
      throw new Error("Framer: session or input authorization changed during production");
    const bytes = fs.readFileSync(path.join(cwd, "output.wav"));
    if (!pcmWave(bytes) || bytes.length > 40 * 1024 * 1024) throw new Error("Framer: invalid audio result");
    const { relative, target } = owner.allocate(botId, conversationId);
    const expected = path.join(fs.realpathSync(owner.workspace(botId)), relative);
    if (target !== expected) throw new Error("Framer: unsafe output directory");
    fs.mkdirSync(target, { mode: 0o700 });
    const name = operation === "mix" ? "mix.wav" : "master.wav";
    fs.writeFileSync(path.join(target, name), bytes, { flag: "wx", mode: 0o600 });
    const outputPath = relative + "/" + name;
    const item = owner.library.index(botId, outputPath);
    if (!item || item.kind !== "audio") throw new Error("Framer: audio could not be indexed");
    owner.session.attach(botId, conversationId, { unitId: item.unitId, label: name });
    return { kind: "audio-asset", operation, assetId: item.id, unitId: item.unitId, path: outputPath,
      digest: createHash("sha256").update(bytes).digest("hex"), inputs };
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
}

/** Bounded PCM only. Reject compressed/playlist-like or malformed inputs before FFmpeg. */
function pcmWave(bytes: Buffer): "wav" | undefined {
  if (bytes.length < 44 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE" ||
    bytes.readUInt32LE(4) + 8 !== bytes.length) return;
  let format: { rate: number; align: number } | undefined;
  let data = 0;
  for (let i = 12; i + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(i + 4), start = i + 8, end = start + size;
    if (end > bytes.length) return;
    const tag = bytes.toString("ascii", i, i + 4);
    if (tag === "fmt ") {
      if (format || size < 16) return;
      const type = bytes.readUInt16LE(start), channels = bytes.readUInt16LE(start + 2);
      const rate = bytes.readUInt32LE(start + 4), align = bytes.readUInt16LE(start + 12), bits = bytes.readUInt16LE(start + 14);
      // FFmpeg writes WAVE_FORMAT_EXTENSIBLE for 24-bit PCM; verify PCM subformat GUID.
      const pcm = type === 1 || (type === 65534 && size >= 40 &&
        bytes.subarray(start + 24, start + 40).equals(Buffer.from([1,0,0,0,0,0,16,0,128,0,0,170,0,56,155,113])));
      if (!pcm || channels < 1 || channels > 2 || rate < 8000 || rate > 48000 ||
        ![8,16,24,32].includes(bits) || align !== channels * bits / 8 ||
        bytes.readUInt32LE(start + 8) !== rate * align) return;
      format = { rate, align };
    } else if (tag === "data") {
      if (data || !size) return;
      data = size;
    }
    i = end + (size & 1);
  }
  if (!format || data === 0 || data % format.align !== 0 || data / (format.rate * format.align) > 120) return;
  return "wav";
}
