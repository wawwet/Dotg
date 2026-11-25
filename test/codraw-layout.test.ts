import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve("src/codraw");

describe("Codraw relocation", () => {
  it("preserves the original kit and removes the old root directory", () => {
    expect(fs.existsSync(path.resolve("cincode"))).toBe(false);
    for (const filename of ["SKILL.md", "AGENTS.md", "readme.md", "LICENSE",
      "starter/index.html", "starter/camera.mjs",
      "scripts/init_film.py", "scripts/capture.mjs", "scripts/make.py",
      "templates/quick/film.html", "styles/index.json", "references/engine.md",
      "tests/test_tools.py"]) {
      expect(fs.existsSync(path.join(root, filename)), filename).toBe(true);
    }
  });

  it("uses one starter with a single frame contract and lazy dependencies", () => {
    const dir = path.join(root, "starter");
    expect(fs.readdirSync(dir).filter(name => name.endsWith(".html"))).toEqual(["index.html"]);
    const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    expect(html.match(/window\.READY\s*=/g)).toHaveLength(1);
    expect(html.match(/window\.renderFrame\s*=/g)).toHaveLength(1);
    expect(html.match(/window\.captureFrame\s*=/g)).toHaveLength(1);
    expect(html).toContain('const DEMO = false');
    expect(html).toContain('react: reactScene');
    expect(html).toContain('await loadScript("https://cdn.jsdelivr.net/npm/react@18.3.1/');
    expect(html).toContain("ReactDOM.flushSync");
    expect(html).toContain("await rasterize(svg, canvas)");
    expect(html).not.toMatch(/<script[^>]+src=/);
  });

  it("exposes the Codraw skill name while keeping upstream attribution", () => {
    expect(fs.readFileSync(path.join(root, "SKILL.md"), "utf8"))
      .toMatch(/^---\nname: codraw\n/);
    expect(fs.readFileSync(path.join(root, "readme.md"), "utf8"))
      .toContain("sarpstar/cinecode");
    expect(fs.readFileSync(path.join(root, "scripts/init_film.py"), "utf8"))
      .toContain('return "codraw"');
  });
});
