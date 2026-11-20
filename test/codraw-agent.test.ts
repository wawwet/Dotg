import fs from "node:fs";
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
});
