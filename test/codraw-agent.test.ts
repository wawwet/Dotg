import fs from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { deployCodrawSkill } from "../src/skills/codraw.js";
import { readSkillZip, reservedSkill } from "../src/skills/archive.js";
import { UserSkills } from "../src/skills/service.js";
import { Store } from "../src/store/db.js";
import { skillMd, skillZip } from "./skill-fixture.js";

const kit = path.resolve("src/codraw");
const temporary: string[] = [];
const tmp = () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-codraw-"));
  temporary.push(folder);
  return folder;
};
afterEach(() => {
  for (const folder of temporary.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

function fixture(root: string, kind: "src" | "dist"): string {
  const source = path.join(root, kind, "codraw");
  fs.mkdirSync(path.join(source, "references"), { recursive: true });
  fs.mkdirSync(path.join(source, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(source, "SKILL.md"), "---\nname: codraw\ndescription: Code-driven films.\n---\nMake a film.\n");
  fs.writeFileSync(path.join(source, "references", "engine.md"), "source reference");
  fs.writeFileSync(path.join(source, "scripts", "capture.mjs"), "source script");
  return source;
}

describe("Codraw built-in skill", () => {
  it("keeps one canonical skill with no Claude Code hooks and retains original production tools", () => {
    const text = fs.readFileSync(path.join(kit, "SKILL.md"), "utf8");
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text);
    expect(frontmatter).not.toBeNull();
    const metadata = parse(frontmatter![1]) as Record<string, unknown>;
    expect(metadata.name).toBe("codraw");
    expect(metadata.hooks).toBeUndefined();
    expect(text).toContain("Dotg native skill contract");
    for (const file of ["scripts/capture.mjs", "scripts/make.py", "scripts/qc.py",
      "starter/scene.html", "references/context-protocol.md"]) {
      expect(fs.existsSync(path.join(kit, file)), file).toBe(true);
    }
  });

  it("publishes a disposable runtime installation using the existing DSH skills directory", () => {
    const root = tmp();
    const src = fixture(root, "src");
    const skillsDir = path.join(root, "dsh", "bot", "skills");
    deployCodrawSkill(skillsDir, root);
    expect(fs.readFileSync(path.join(skillsDir, "codraw", "SKILL.md"), "utf8"))
      .toBe(fs.readFileSync(path.join(src, "SKILL.md"), "utf8"));
    expect(fs.readFileSync(path.join(skillsDir, "codraw", "scripts", "capture.mjs"), "utf8"))
      .toBe("source script");
    fs.writeFileSync(path.join(skillsDir, "codraw", "stale.txt"), "discard me");
    fs.writeFileSync(path.join(src, "SKILL.md"), "---\nname: codraw\ndescription: New.\n---\nUpdated.\n");
    deployCodrawSkill(skillsDir, root);
    expect(fs.existsSync(path.join(skillsDir, "codraw", "stale.txt"))).toBe(false);
    expect(fs.readFileSync(path.join(skillsDir, "codraw", "SKILL.md"), "utf8")).toContain("Updated.");
    expect(fs.readdirSync(skillsDir)).toEqual(["codraw"]);
  });

  it("uses packaged dist/codraw when src/codraw is not shipped, and rejects an incomplete package", () => {
    const root = tmp();
    const source = fixture(root, "dist");
    const skillsDir = path.join(root, "dsh", "bot", "skills");
    deployCodrawSkill(skillsDir, root);
    expect(fs.existsSync(path.join(skillsDir, "codraw", "references", "engine.md"))).toBe(true);
    fs.rmSync(path.join(source, "scripts", "capture.mjs"));
    expect(() => deployCodrawSkill(skillsDir, root)).toThrow("incomplete skill kit");
    expect(fs.existsSync(path.join(skillsDir, "codraw", "SKILL.md"))).toBe(true);
  });

  it("reserves codraw against imported skills and does not deploy a legacy imported copy", async () => {
    expect(reservedSkill("codraw")).toBe(true);
    await expect(readSkillZip(skillZip([{ path: "SKILL.md", text: skillMd("codraw") }])))
      .rejects.toMatchObject({ code: "reserved_name" });

    const dataDir = tmp();
    const store = new Store(":memory:");
    try {
      store.createBot({ id: "bot", name: "Test" });
      const skillRoot = path.join(dataDir, "skills", "bot");
      fs.mkdirSync(skillRoot, { recursive: true });
      // Simulate a codraw user skill imported before the built-in name was reserved.
      fs.writeFileSync(path.join(skillRoot, "index.json"), JSON.stringify({
        revision: "legacy", skills: [{ name: "codraw", description: "legacy",
          digest: "legacy", enabled: true, files: 1, bytes: 10 }],
      }));
      const skills = new UserSkills(dataDir, store);
      expect(() => skills.sync("bot")).not.toThrow();
      expect(skills.applied("bot")?.has("codraw")).toBe(false);
      expect(fs.existsSync(path.join(dataDir, "dsh", "bot", "skills", "codraw"))).toBe(false);
    } finally {
      store.close();
    }
  });

  it("stages the canonical kit during the existing application build", () => {
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    expect(pkg.scripts.build).toContain("scripts/stage-codraw.mjs");
    expect(pkg.build.files).toContain("dist/**");
    expect(fs.existsSync("scripts/stage-codraw.mjs")).toBe(true);
  });
  it("documents only one agent/task authority for Dotg and preserves standalone references", () => {
    const skill = fs.readFileSync(path.join(kit, "SKILL.md"), "utf8");
    const protocol = fs.readFileSync(path.join(kit, "references", "context-protocol.md"), "utf8");
    const film = fs.readFileSync(path.join(kit, "references", "film-mode.md"), "utf8");
    const quick = fs.readFileSync(path.join(kit, "references", "quick-mode.md"), "utf8");
    expect(skill).toContain("task_start");
    expect(skill).toContain("task_report");
    expect(skill).toContain("message_bot");
    expect(skill).toContain("--dotg");
    expect(protocol).toContain("Dotg execution contract");
    expect(protocol).toContain("only outside Dotg");
    expect(protocol).toContain("own Dotg task folder");
    expect(film).toContain("**Dotg mode:**");
    expect(quick).toContain("**Dotg mode:**");
    for (const script of ["handoff.py", "usage.py", "guard.py", "hook.cjs", "snapshot.py"]) {
      expect(fs.existsSync(path.join(kit, "scripts", script)), script).toBe(true);
    }
    expect(fs.readFileSync(path.join(kit, "SKILL.md"), "utf8")).not.toMatch(/^hooks:/m);
  });

  const python = ["python3", "python"].find((name) =>
    spawnSync(name, ["--version"], { encoding: "utf8" }).status === 0,
  );

  it.skipIf(!python)("prepares Dotg-only brief text without a model, helper process or project side effects", () => {
    const cwd = tmp();
    const cmd = (kind: string, extra: string[] = []) => spawnSync(
      python!, [path.join(kit, "scripts", "brief.py"), kind, "--dotg", "--task", "Make a sound pass",
        "--writes", "audio/sfx/*", "--reads", "shots.json", "--done", "sound is checked", ...extra],
      { cwd, encoding: "utf8" },
    );
    const sound = cmd("sound");
    expect(sound.status, sound.stderr).toBe(0);
    expect(sound.stdout).toContain("task_report");
    expect(sound.stdout).toContain("references/sound.md");
    expect(sound.stdout.length).toBeLessThanOrEqual(1501);
    expect(sound.stdout).not.toContain("start it with: model");
    expect(sound.stderr).not.toContain("start it with: model");

    const kinds = cmd("list");
    expect(kinds.status, kinds.stderr).toBe(0);
    expect(kinds.stdout).toContain("sound");
    expect(kinds.stdout).not.toContain("haiku");
    expect(kinds.stdout).not.toContain("sonnet");

    const overlap = cmd("overlap");
    expect(overlap.status, overlap.stderr).toBe(0);
    expect(overlap.stdout).not.toContain("tools/brief.py wait");
    expect(fs.readdirSync(cwd)).toEqual([]);

    const reserved = cmd("sound", ["--writes", "STATE.md"]);
    expect(reserved.status).not.toBe(0);
    expect(reserved.stderr).toContain("belong to the main chat");

    const tooLong = cmd("sound", ["--task", "x".repeat(1700)]);
    expect(tooLong.status).not.toBe(0);
    expect(tooLong.stderr).toContain("exceeds 1500");

    const standalone = spawnSync(python!, [path.join(kit, "scripts", "brief.py"), "list"],
      { cwd, encoding: "utf8" });
    expect(standalone.status, standalone.stderr).toBe(0);
    expect(standalone.stdout).toContain("sonnet");
  });

  it.skipIf(!python)("formats every Codraw task kind in Dotg's 1500-character task_start limit", () => {
    const cwd = tmp();
    const list = spawnSync(python!, [path.join(kit, "scripts", "brief.py"), "list", "--dotg"],
      { cwd, encoding: "utf8" });
    expect(list.status).toBe(0);
    const kinds = list.stdout.trim().split("\n").map((s) => s.trim().split(/\s+/)[0]);
    expect(kinds.length).toBeGreaterThan(10);
    for (const kind of kinds) {
      const result = spawnSync(python!, [
        path.join(kit, "scripts", "brief.py"), kind, "--dotg",
        "--task", "Make an approved production pass", "--writes", "review/output.md",
        "--reads", "shots.json", "--done", "one verified artifact",
      ], { cwd, encoding: "utf8" });
      expect(result.status, `${kind}: ${result.stderr}`).toBe(0);
      expect(result.stdout.length, kind).toBeLessThanOrEqual(1501);
    }
  });

});
