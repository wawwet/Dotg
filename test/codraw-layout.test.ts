import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve("src/codraw");

describe("Codraw relocation", () => {
  it("preserves the original kit and removes the old root directory", () => {
    expect(fs.existsSync(path.resolve("cincode"))).toBe(false);
    for (const filename of ["SKILL.md", "AGENTS.md", "README.en.md", "LICENSE",
      "starter/scene.html", "starter/index.html", "starter/camera.mjs",
      "scripts/init_film.py", "scripts/capture.mjs", "scripts/make.py",
      "templates/quick/film.html", "styles/index.json", "references/engine.md",
      "tests/test_tools.py"]) {
      expect(fs.existsSync(path.join(root, filename)), filename).toBe(true);
    }
  });

  it("exposes the Codraw skill name while keeping upstream attribution", () => {
    expect(fs.readFileSync(path.join(root, "SKILL.md"), "utf8"))
      .toMatch(/^---\nname: codraw\n/);
    expect(fs.readFileSync(path.join(root, "README.en.md"), "utf8"))
      .toContain("sarpstar/cinecode");
    expect(fs.readFileSync(path.join(root, "scripts/init_film.py"), "utf8"))
      .toContain('return "codraw"');
  });
});
