/**
 * Publish Codraw into the existing per-bot DSH skills directory.
 * src/codraw is the sole authored source; dist/codraw is its packaged build
 * artifact, and the per-bot directory is a disposable runtime installation.
 * This does not load another agent, create a project, or execute a script.
 */
import fs from "node:fs";
import path from "node:path";
import { findAppRoot } from "../magpie/supervisor.js";

/** One source path for both runtime skill deployment and project scaffolding. */
export function codrawKit(appRoot = findAppRoot()): string {
  // In development the source is authoritative; packaged apps ship dist/codraw.
  const source = [path.join(appRoot, "src", "codraw"), path.join(appRoot, "dist", "codraw")]
    .find((dir) => fs.existsSync(path.join(dir, "SKILL.md")));
  if (!source) throw new Error("Codraw: built-in skill source not found");
  return source;
}

export function deployCodrawSkill(skillsDir: string, appRoot = findAppRoot()): void {
  const source = codrawKit(appRoot);

  fs.mkdirSync(skillsDir, { recursive: true, mode: 0o700 });
  const staging = fs.mkdtempSync(path.join(skillsDir, ".codraw-"));
  const dest = path.join(skillsDir, "codraw");
  try {
    fs.cpSync(source, staging, { recursive: true });
    for (const required of ["SKILL.md", "references/engine.md", "scripts/capture.mjs"]) {
      if (!fs.existsSync(path.join(staging, required))) {
        throw new Error("Codraw: incomplete skill kit: " + required);
      }
    }
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(staging, dest);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}
