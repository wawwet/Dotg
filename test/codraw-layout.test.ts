import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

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

  it("keeps all eight TypeScript implementation files inside core only", () => {
    const expected = ["index.ts", "media.ts", "operations.ts", "output.ts", "query.ts", "request.ts", "runtime.ts", "source.ts"];
    expect(fs.readdirSync(path.join(root, "core")).filter(name => name.endsWith(".ts")).sort()).toEqual(expected);
    expect(fs.readdirSync(root).filter(name => name.endsWith(".ts"))).toEqual([]);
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

  it("renders and captures through one async frame queue without eager dependencies", async () => {
    const html = fs.readFileSync(path.join(root, "starter/index.html"), "utf8");
    const js = html.match(/<script type="module">([\s\S]*?)<\/script>/)![1];
    const calls: string[] = [];
    const canvas = { width: 0, height: 0, getContext: () => ({
      setTransform() {}, clearRect() { calls.push("draw"); }, fillRect() {}
    }), toDataURL: (mime: string) => { calls.push("capture"); return "data:" + mime; } };
    const window: any = {};
    const document = {
      getElementById: () => ({ appendChild() {} }),
      createElement: (tag: string) => { expect(tag).toBe("canvas"); return canvas; },
      fonts: { ready: Promise.resolve() }
    };
    vm.runInNewContext(js, { window, document, URLSearchParams, location: {
      search: "?engine=canvas2d&w=32&h=24&fps=12&frames=3&capture=1"
    } });
    expect(await window.READY).toMatchObject({ width: 32, height: 24, fps: 12, frames: 3 });
    await Promise.all([window.renderFrame(2), window.captureFrame(0), window.renderFrame(1)]);
    expect(calls).toEqual(["draw", "draw", "draw", "capture", "draw"]);
    await expect(window.renderFrame(3)).rejects.toThrow("frame index");
    expect(await window.captureFrame(0)).toBe("data:image/png");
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
