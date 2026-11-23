import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { assembleRuntime, assembleViewer } from "../scripts/build-board.mjs";

const runtime = assembleRuntime();
const viewer = readFileSync(new URL("../src/board/viewer.html", import.meta.url), "utf8");

describe("Floorplan board source split", () => {
  it("has seven authoritative source files and an up-to-date original viewer", () => {
    expect(assembleViewer()).toBe(viewer);
    for (const name of ["board", "viewport", "cards", "connections", "interaction", "layout", "navigation"]) {
      const file = new URL("../src/board/" + name + ".ts", import.meta.url);
      expect(readFileSync(file, "utf8").length).toBeGreaterThan(100);
      expect(existsSync(new URL("../src/board/runtime/" + name + ".js", import.meta.url))).toBe(false);
    }
  });

  it("keeps the original single-IIFE runtime syntactically valid", () => {
    expect(() => new Script(runtime, { filename: "floorplan-board.js" })).not.toThrow();
    expect(runtime).toContain("const elk = new ELK()");
    expect(runtime).toContain("window.Floorplan = Object.freeze(");
    expect(runtime).toContain("const fingers = new Map()");
    expect(runtime).toContain("svg.classList.toggle('lod-low'");
  });

  it("does not change the template injection or vendor licenses", () => {
    for (const placeholder of ["__FLOORPLAN_DATA__", "__ELK_SCRIPT__", "__GRAPH_QUERY__", "__UI_EXTENSIONS__"]) {
      expect(viewer).toContain(placeholder);
    }
    expect(viewer).toContain("<!-- DOTG_BOARD_RUNTIME_START -->");
    expect(viewer).toContain("<!-- DOTG_BOARD_RUNTIME_END -->");
    expect(viewer).toContain(runtime);
    expect(readFileSync(new URL("../src/board/LICENSE", import.meta.url), "utf8")).toContain("MIT");
    expect(readFileSync(new URL("../src/board/vendor/elkjs-LICENSE.md", import.meta.url), "utf8").length).toBeGreaterThan(100);
  });
});
