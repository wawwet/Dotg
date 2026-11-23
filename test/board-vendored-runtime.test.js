import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { assembleRuntime, assembleViewer, validateBoardTypes } from "../scripts/build-board.mjs";

const names = ["board", "viewport", "connections", "interaction", "layout", "navigation"];
const boardStyle = new URL("../src/workspace/board/board.css", import.meta.url);
const cardStyle = new URL("../src/workspace/workflow/ui/cards.css", import.meta.url);
const boardPath = (name) => new URL("../src/workspace/board/" + name + ".ts", import.meta.url);

describe("Floorplan board source/architecture", () => {
  it("keeps six strict Board modules and delegates card ownership to Workflow", () => {
    expect(() => validateBoardTypes()).not.toThrow();
    expect(readFileSync(new URL("../src/workspace/workflow/ui/cards.ts", import.meta.url), "utf8")).toContain("export function renderCard(");
    for (const name of names) {
      const source = readFileSync(boardPath(name), "utf8");
      expect(source.length).toBeGreaterThan(200);
      expect(source).not.toMatch(/\/\/\s*@ts-(nocheck|ignore)/);
      expect(source).not.toMatch(/(?:from\s*["']|require\(["'])\.\.\/workspace\//);
      expect(source).toMatch(/export\s/);
    }
  });

  it("extracts board-only CSS and includes it in the generated runtime", () => {
    const css = readFileSync(boardStyle, "utf8") + readFileSync(cardStyle, "utf8");
    expect(css).toContain("@scope (.dotg-board)");
    expect(css).toContain(".node .card");
    expect(css).toContain(".edge .trace");
    expect(css).toContain("#viewport.anim");
    expect(css).toContain("--r-card: 20px");
    expect(css).toContain("header { position: absolute;");
    expect(css).toContain(".mi-title");
    expect(css).toContain("#tooltip");
    const runtime = assembleRuntime();
    expect(runtime).toContain("data-dotg-board-css");
    expect(runtime).toContain("src/workspace/board/board.css");
    expect(runtime).toContain("floorplanPresentation");
  });

  it("compiles those seven sources to one syntactically valid browser runtime", () => {
    const runtime = assembleRuntime();
    expect(() => new Script(runtime, { filename: "floorplan-board.js" })).not.toThrow();
    expect(runtime).toContain("src/workspace/board/board.js");
    expect(runtime).toContain("cards.floorplanPresentation");
    expect(runtime).toContain("src/workspace/board/viewport.js");
    expect(runtime).toContain("src/workspace/workflow/ui/cards.js");
    expect(runtime).not.toContain("src/workspace/board/cards.js");
    expect(runtime).not.toContain("src/board/viewport.js");
    expect(runtime).toContain("window.DotgBoard");
    expect(runtime).toContain("new ELK()");
  });

  it("preserves the reference viewer styling, selectors and licensing", () => {
    const viewer = assembleViewer();
    expect(viewer).toContain(assembleRuntime());
    for (const token of [
      "__FLOORPLAN_DATA__", "__ELK_SCRIPT__", "__GRAPH_QUERY__", "__UI_EXTENSIONS__",
      "id=\"svg\"", "id=\"viewport\"", "id=\"z-fit\"",
      ".node .card", ".edge .trace", ".fo-pad", "svg.lod-low",
    ]) expect(viewer).toContain(token);
    expect(readFileSync(new URL("../src/workspace/board/LICENSE", import.meta.url), "utf8")).toContain("MIT");
    expect(readFileSync(new URL("../src/workspace/board/vendor/elkjs-LICENSE.md", import.meta.url), "utf8").length).toBeGreaterThan(100);
  });
});
