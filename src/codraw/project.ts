/**
 * Codraw production-project owner adapter. No second project database/graph:
 * project identity is a Library asset, files are in the owning bot workspace,
 * and the current work scope is the existing Session/Synapse graph.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Library } from "../library/Library.js";
import type { Asset } from "../library/Asset.js";
import type { Session } from "../session/session.js";
import { codrawKit } from "../skills/codraw.js";
import type { FramerComposition, FramerRequest, FramerRuntime } from "../tools/framer/index.js";
import type { Formation } from "../formation/formation.js";
import type { JsonValue } from "../meta/Contract.js";
import { synapseActor } from "../synapse/Integration.js";

export interface CodrawProject {
  readonly project: Asset;
  readonly sourceUnitId: string;
  readonly stateUnitId: string;
  readonly path: string;
  readonly mode: "quick" | "film";
  readonly sessionId: string;
}

export interface CreateCodrawProject {
  readonly botId: string;
  readonly conversationId: string;
  readonly title: string;
  readonly mode: "quick" | "film";
}

type Scaffold = { mode: string; source: string; state: string; created: string[] };
const execFileAsync = promisify(execFile);

/** A thin adapter around the original Python kit's Dotg-only scaffold mode. */
export class CodrawProjects {
  constructor(
    private readonly session: Session,
    private readonly library: Library,
    private readonly workspace: (botId: string) => string,
    private readonly kit: () => string = () => codrawKit(),
  ) {}

  async create(input: CreateCodrawProject): Promise<CodrawProject> {
    const { botId, conversationId, mode } = input;
    const title = input.title?.trim();
    if (!title || title.length > 160 || [...title].some(c => c.charCodeAt(0) < 32))
      throw new Error("Codraw: invalid title");
    if (mode !== "quick" && mode !== "film") throw new Error("Codraw: invalid production mode");

    const { scope, ownedRoot, relative, target } = this.allocate(botId, conversationId);

    const script = path.join(this.kit(), "scripts", "init_film.py");
    if (!fs.statSync(script).isFile()) throw new Error("Codraw: missing project initializer");
    const args = [script, target, "--dotg", "--workspace", ownedRoot, "--title", title,
      ...(mode === "quick" ? ["--quick"] : [])];

    // Python only scaffolds the original film templates. It does NOT persist
    // identity, manage a session, authorize access, or run an agent.
    let result: Scaffold;
    let ran = false;
    try {
      let output: string | undefined;
      for (const interpreter of (process.platform === "win32" ? ["py", "python"] : ["python3", "python"])) {
        try {
          const run = await execFileAsync(interpreter, args, {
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
      ran = true;
    } catch (error) {
      // This path is a freshly generated UUID inside the verified bot workspace;
      // never remove the parent, the workspace, or any previously existing film.
      if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
      throw error;
    }

    // Register only owner-backed actual files, then create one declarative
    // Library scene asset referencing their canonical Synapse identity.
    // Once indexing begins, preserve files even if a database call fails.
    if (!ran) throw new Error("Codraw: incomplete initialization");
    const sourcePath = relative + "/" + result.source;
    const statePath = relative + "/" + result.state;
    const source = this.library.index(botId, sourcePath);
    const state = this.library.index(botId, statePath);
    if (!source || !state) throw new Error("Codraw: production files could not be indexed");
    const project = this.library.createAsset(botId, {
      name: title, kind: "scene",
      properties: { engine: "codraw", mode, projectPath: relative,
        sourcePath, statePath },
      sourceUnitId: source.unitId,
    });
    this.session.attach(botId, conversationId, { unitId: project.unitId, label: title });
    this.session.attach(botId, conversationId, { unitId: source.unitId, label: result.source });
    this.session.attach(botId, conversationId, { unitId: state.unitId, label: result.state });

    // The project belongs to Library and is attached to the canonical Session.
    // It does not create a second spatial placement or board graph.
    return Object.freeze({
      project, sourceUnitId: source.unitId, stateUnitId: state.unitId,
      path: relative, mode, sessionId: scope.id,
    });
  }
  /** Shared allocator; creative scenes do not scaffold an unrelated film. */
  private allocate(botId: string, conversationId: string) {
    // Conversation must actually belong to this bot. DSH session IDs and
    // caller-supplied work scope IDs are not trusted as authorization tokens.
    const scope = this.session.current(botId, conversationId);
    const workspace = this.workspace(botId);
    fs.mkdirSync(workspace, { recursive: true, mode: 0o700 });
    const ownedRoot = fs.realpathSync(workspace);
    const relative = path.posix.join("codraw", scope.id.slice(2), randomUUID());
    const parent = path.join(ownedRoot, "codraw", scope.id.slice(2));
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    const actualParent = fs.realpathSync(parent);
    if (!actualParent.startsWith(ownedRoot + path.sep))
      throw new Error("Codraw: unsafe project parent");
    const target = path.join(actualParent, path.basename(relative));
    if (fs.existsSync(target)) throw new Error("Codraw: project already exists");
    return { scope, ownedRoot, relative, target };
  }

  /** Source snapshots contain only the submitted HTML + composition/runtime.
   * External dependencies are not claimed to be frozen by this revision.
   * Source is never executed in this host. Codraw capture remains an explicit
   * operation in the already permission-gated agent shell.
   */
  async creative(botId: string, conversationId: string, request: FramerRequest, formation: Formation, validate: (input: unknown) => void) {
    const scope = this.session.current(botId, conversationId);
    const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
    const normalize = (composition: FramerComposition, runtime: FramerRuntime, sourceHtml: string) => ({
      composition: { width: composition.width, height: composition.height, contentKind: composition.contentKind,
        ...(composition.timeline ? { timeline: { durationSeconds: composition.timeline.durationSeconds,
          fps: composition.timeline.fps } } : {}) }, runtime, sourceHtml,
    });
    type Snapshot = ReturnType<typeof normalize>;
    type StoredOutput = { sourceRevision: string; frame: number; assetId: string; unitId: string; digest: string };
    type CreativeData = { engine: "codraw"; mode: "creative"; projectPath: string;
      sourceRevision: string; revisions: string[]; outputs: StoredOutput[] };

    const root = () => fs.realpathSync(this.workspace(botId));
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
      const file = this.library.resolve(botId, relative);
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
    const save = (projectPath: string, snapshot: Snapshot) => {
      const { sourceHtml, ...spec } = snapshot;
      const manifest = JSON.stringify(spec);
      const revision = hash(JSON.stringify(snapshot));
      const sourcePath = projectPath + "/source/" + revision + ".html";
      write(sourcePath, sourceHtml);
      write(projectPath + "/source/" + revision + ".json", manifest);
      const source = this.library.index(botId, sourcePath);
      if (!source) throw new Error("Framer: could not index source");
      return { revision, sourcePath, sourceUnitId: source.unitId,
        artifact: { assetId: source.id, revision, digest: hash(sourceHtml), mediaType: "text/html" } };
    };
    const open = (data: CreativeData, revision: string) => {
      if (!data.revisions.includes(revision)) throw new Error("Framer: unknown committed revision");
      const sourcePath = data.projectPath + "/source/" + revision + ".html";
      const sourceHtml = read(sourcePath, 256 * 1024).toString("utf8");
      const spec = JSON.parse(read(data.projectPath + "/source/" + revision + ".json", 16384).toString("utf8")) as Omit<Snapshot, "sourceHtml">;
      validate({ operation: "create", title: "Stored scene", composition: spec.composition, runtime: spec.runtime, sourceHtml });
      const snapshot = normalize(spec.composition, spec.runtime, sourceHtml);
      if (hash(JSON.stringify(snapshot)) !== revision) throw new Error("Framer: source revision has changed");
      const source = this.library.index(botId, sourcePath);
      if (!source) throw new Error("Framer: source unavailable");
      return { ...snapshot, sourceRevision: revision, sourcePath, sourceUnitId: source.unitId,
        artifact: { assetId: source.id, revision, digest: hash(sourceHtml), mediaType: "text/html" } };
    };
    const response = (asset: Asset, data: CreativeData, revision = data.sourceRevision) => ({
      frameUnitId: asset.unitId, revision: asset.revision!, title: asset.name,
      currentSourceRevision: data.sourceRevision, ...open(data, revision),
      outputs: data.outputs.filter(o => o.sourceRevision === revision).filter(o => {
        try {
          const file = this.library.getAsset(o.assetId, botId);
          const expected = data.projectPath + "/review/framer/" + revision + "/" + o.frame + "/" + String(o.frame).padStart(6, "0") + ".png";
          return !!file && file.unitId === o.unitId && file.storage === "file" &&
            file.path === expected && file.kind === "image";
        } catch { return false; }
      }).map(o => ({ ...o, provenance: "agent-reported" as const })),
    });
    const update = async (asset: Asset, data: CreativeData, expectedRevision: number) => {
      await formation.apply({ targetUnitId: asset.unitId, kind: "asset.update", expectedRevision,
        input: { patch: { properties: data as unknown as JsonValue } } }, synapseActor(botId));
      const fresh = this.library.getAsset(asset.id, botId);
      if (!fresh) throw new Error("Framer: committed asset unavailable");
      return fresh;
    };

    if (request.operation === "create") {
      const { relative, target } = this.allocate(botId, conversationId);
      // Shared allocator verifies owner root; use exclusive creation.
      fs.mkdirSync(target, { mode: 0o700 });
      const initial = save(relative, normalize(request.composition, request.runtime, request.sourceHtml));
      const data: CreativeData = { engine: "codraw", mode: "creative", projectPath: relative,
        sourceRevision: initial.revision, revisions: [initial.revision], outputs: [] };
      const asset = this.library.createAsset(botId, { name: request.title.trim(), kind: "scene",
        properties: data as unknown as Readonly<Record<string, JsonValue>> });
      this.session.attach(botId, conversationId, { unitId: asset.unitId, label: asset.name });
      return response(asset, data);
    }

    const asset = this.library.assetForUnit(botId, request.frameUnitId);
    const data = asset?.properties as unknown as CreativeData | undefined;
    const prefix = "codraw/" + scope.id.slice(2) + "/";
    if (!asset || asset.storage !== "meta" || asset.kind !== "scene" || asset.revision === undefined ||
        !data || data.engine !== "codraw" || data.mode !== "creative" ||
        typeof data.projectPath !== "string" || !data.projectPath.startsWith(prefix) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(data.projectPath.slice(prefix.length)) ||
        !Array.isArray(data.revisions) || !data.revisions.every(r => typeof r === "string" && /^[a-f0-9]{64}$/.test(r)) ||
        !data.revisions.includes(data.sourceRevision) || !Array.isArray(data.outputs) ||
        !this.session.hasResource(botId, conversationId, asset.unitId))
      throw new Error("Framer: unavailable or unauthorized creative scene");

    if (request.operation === "inspect") return response(asset, data, request.sourceRevision);
    if (request.operation === "edit") {
      if (asset.revision !== request.expectedRevision) throw new Error("Framer: stale revision");
      const prior = open(data, data.sourceRevision);
      const next = save(data.projectPath, normalize(request.composition ?? prior.composition,
        request.runtime ?? prior.runtime, request.sourceHtml ?? prior.sourceHtml));
      if (next.revision === data.sourceRevision) return response(asset, data);
      const revisions = data.revisions.includes(next.revision) ? data.revisions : [...data.revisions, next.revision];
      if (revisions.length > 128) throw new Error("Framer: revision limit reached");
      const changed = { ...data, sourceRevision: next.revision, revisions };
      return response(await update(asset, changed, request.expectedRevision), changed);
    }

    const source = open(data, request.sourceRevision);
    const frame = request.frame ?? 0;
    const count = source.composition.timeline ?
      Math.round(source.composition.timeline.durationSeconds * source.composition.timeline.fps) : 1;
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= count) throw new Error("Framer: frame outside timeline");
    const out = data.projectPath + "/review/framer/" + source.sourceRevision + "/" + frame;
    const outputPath = out + "/" + String(frame).padStart(6, "0") + ".png";
    const priorOutput = data.outputs.find(o => o.sourceRevision === source.sourceRevision && o.frame === frame);
    if (priorOutput) {
      const file = this.library.getAsset(priorOutput.assetId, botId);
      if (!file || file.path !== outputPath || file.unitId !== priorOutput.unitId ||
          hash(read(outputPath, 128 * 1024 * 1024)) !== priorOutput.digest)
        throw new Error("Framer: published output changed or is unavailable");
      return { ...priorOutput, path: outputPath, provenance: "agent-reported", reused: true };
    }
    if (request.operation === "prepare") {
      directory(out, true);
      return { frameUnitId: asset.unitId, sourceRevision: source.sourceRevision, frame, outputPath,
        execution: "authorized-shell-required", script: "scripts/capture.mjs",
        args: ["--url", source.sourcePath, "--out", out, "--frames", String(frame), "--format", "png",
          "--params", "w=" + source.composition.width + "&h=" + source.composition.height +
            "&frames=" + count + "&fps=" + (source.composition.timeline?.fps ?? 1)],
        note: "Run the installed Codraw skill script from the bot workspace using the existing approved shell. This is a plan, not a completed render." };
    }
    // Agent-produced media is an attachment with reported provenance, not a
    // cryptographic attestation that an isolated renderer executed the source.
    const bytes = read(outputPath, 128 * 1024 * 1024);
    if (bytes.length < 33 || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
        bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR" ||
        bytes.readUInt32BE(16) !== source.composition.width || bytes.readUInt32BE(20) !== source.composition.height)
      throw new Error("Framer: PNG dimensions or header do not match composition");
    const item = this.library.index(botId, outputPath);
    if (!item || item.kind !== "image") throw new Error("Framer: output unavailable");
    const digest = hash(bytes);
    const entry = { sourceRevision: source.sourceRevision, frame, assetId: item.id, unitId: item.unitId, digest };
    if (data.outputs.length >= 128) throw new Error("Framer: output limit reached");
    await update(asset, { ...data, outputs: [...data.outputs, entry] }, asset.revision);
    return { ...entry, path: outputPath, provenance: "agent-reported", reused: false };
  }

  /** Execute only fixed Codraw media operations over authorized input snapshots.
   * No caller path, filter string, shell command or arbitrary URL is accepted.
   * Media assets are committed through the existing Library/Session owner.
   */
  async media(botId: string, conversationId: string, operation: "measure" | "beats" | "mix" | "master",
    params: Readonly<Record<string, JsonValue>>, python: string) {
    const scope = this.session.current(botId, conversationId);
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-codraw-media-"));
    const inputs: { unitId: string; digest: string }[] = [];
    let budget = 64 * 1024 * 1024;
    const input = (unitId: unknown, kind: "audio" | "image") => {
      if (typeof unitId !== "string" || !/^r:[0-9a-f]{40}$/.test(unitId) ||
        !this.session.hasResource(botId, conversationId, unitId)) throw new Error("Framer: input not in active session");
      const asset = this.library.assetForUnit(botId, unitId);
      const file = asset?.storage === "file" && asset.kind === kind ? this.library.resolve(botId, asset.path) : undefined;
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
      const root = fs.realpathSync(this.kit());
      const file = fs.realpathSync(path.join(root, "scripts", script));
      if (!file.startsWith(root + path.sep)) throw new Error("Framer: unsafe kit source");
      try {
        await execFileAsync(python, [file, ...args], { cwd, timeout: 60_000, maxBuffer: 1024 * 1024,
          windowsHide: true, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
            HOME: cwd, USERPROFILE: cwd, TMPDIR: cwd, TEMP: cwd, TMP: cwd, PYTHONUTF8: "1", PYTHONNOUSERSITE: "1" } });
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
      if (this.session.current(botId, conversationId).id !== scope.id ||
        inputs.some(item => !this.session.hasResource(botId, conversationId, item.unitId)))
        throw new Error("Framer: session or input authorization changed during production");
      const bytes = fs.readFileSync(path.join(cwd, "output.wav"));
      if (!pcmWave(bytes) || bytes.length > 40 * 1024 * 1024) throw new Error("Framer: invalid audio result");
      const { relative, target } = this.allocate(botId, conversationId);
      const expected = path.join(fs.realpathSync(this.workspace(botId)), relative);
      if (target !== expected) throw new Error("Framer: unsafe output directory");
      fs.mkdirSync(target, { mode: 0o700 });
      const name = operation === "mix" ? "mix.wav" : "master.wav";
      fs.writeFileSync(path.join(target, name), bytes, { flag: "wx", mode: 0o600 });
      const outputPath = relative + "/" + name;
      const item = this.library.index(botId, outputPath);
      if (!item || item.kind !== "audio") throw new Error("Framer: audio could not be indexed");
      this.session.attach(botId, conversationId, { unitId: item.unitId, label: name });
      return { kind: "audio-asset", operation, assetId: item.id, unitId: item.unitId, path: outputPath,
        digest: createHash("sha256").update(bytes).digest("hex"), inputs };
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  }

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
