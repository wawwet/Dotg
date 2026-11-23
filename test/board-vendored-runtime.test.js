import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { assembleRuntime, assembleViewer, validateBoardTypes } from "../scripts/build-board.mjs";

const files = ["board", "viewport", "cards", "connections", "interaction", "layout", "navigation"];

describe("Floorplan board: seven real TypeScript modules", () => {
  it("typechecks every module with strict TypeScript and no disabled checks", () => {
    expect(() => validateBoardTypes()).not.toThrow();
    for (const name of files) {
      const source = readFileSync(new URL("../src/board/" + name + ".ts", import.meta.url), "utf8");
      expect(source.length).toBeGreaterThan(200);
      expect(source).not.toMatch(/\/\/\s*@ts-(nocheck|ignore)/);
      expect(source).toMatch(/export\s/);
    }
  });

  it("bundles the seven TS modules and the shared canonical viewport into one valid script", () => {
    const runtime = assembleRuntime();
    expect(() => new Script(runtime, { filename: "dotg-board.js" })).not.toThrow();
    expect(runtime).toContain("src/board/board.js");
    expect(runtime).toContain("src/board/viewport.js");
    expect(runtime).toContain("src/workspace/board/viewport.js");
    expect(runtime).toContain("window.DotgBoard");
    expect(runtime).not.toContain("/*__BOARD_MODULES__*/");
  });

  it("generates a viewer from the TypeScript runtime without modifying ELK licensing or template placeholders", () => {
    const viewer = assembleViewer();
    expect(viewer).toContain(assembleRuntime());
    for (const token of ["__FLOORPLAN_DATA__", "__ELK_SCRIPT__", "__GRAPH_QUERY__"])
      expect(viewer).toContain(token);
    expect(readFileSync(new URL("../src/board/LICENSE", import.meta.url), "utf8")).toContain("MIT");
    expect(readFileSync(new URL("../src/board/vendor/elkjs-LICENSE.md", import.meta.url), "utf8").length).toBeGreaterThan(100);
  });
});
