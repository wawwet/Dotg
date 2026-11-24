/** Access the original Codraw kit and its bounded, fixed script entry points. */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import type { JsonValue } from "../meta/Contract.js";
import { codrawKit } from "../skills/codraw.js";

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
