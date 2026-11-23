import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
const path = (p: string) => new URL("../" + p, import.meta.url);
const read = (p: string): string => readFileSync(path(p), "utf8");

describe("free Board, independent Workflow card owner", () => {
  it("keeps the /board/ stage empty and excludes any Workflow card assets", () => {
    const html = read("web/ui/board/index.html");
    const js = read("web/ui/board/main.js");
    for (const id of ["board-app", "stage", "svg", "viewport",
      "z-in", "z-out", "z-fit", "crumbs", "loading", "empty"]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('href="/amb/static/board/board.css"');
    expect(html).not.toContain("elk.bundled.js");
    expect(html).not.toContain("workflow-cards.css");
    expect(html).not.toContain("<iframe");
    expect(js).toContain('const graph = { title: "Board", nodes: [], edges: [] };');
    expect(js).toContain("mountBoard(host, graph)");
    expect(js.toLowerCase()).not.toContain("workflow");
    expect(js).not.toContain("ELK");
  });

  it("keeps Workflow-owned cards available for opt-in overlays", () => {
    const html = read("web/ui/workflow/index.html");
    const js = read("web/ui/workflow/main.js");
    expect(html).toContain('/amb/static/workflow/cards.css');
    expect(html).not.toContain("elk.bundled.js");
    expect(js).toContain('import { workflowPresentation } from "./cards.js"');
    expect(js).toContain("mountBoard(host, workflowGraph");
    expect(js).not.toContain("ELK");
    expect(existsSync(path("src/workspace/board/cards.ts"))).toBe(false);
    expect(existsSync(path("src/workspace/board/cards.css"))).toBe(false);
    expect(existsSync(path("src/workspace/workflow/ui/cards.ts"))).toBe(true);
    expect(existsSync(path("src/workspace/workflow/ui/cards.css"))).toBe(true);
  });

  it("compiles typed free-Board modules and removes vendored ELK", () => {
    const build = read("web/scripts/build.mjs");
    const local = read("scripts/build-board.mjs");
    expect(build).toContain("boardTypeScript.getPreEmitDiagnostics(boardProgram)");
    expect(build).toContain('join(engineDir, name + ".js")');
    expect(build).toContain('join(workflowAssetsDir, "cards.js")');
    expect(build).toContain('join(workflowAssetsDir, "cards.css")');
    expect(local).toContain("stageBrowserBoard()");
    expect(local).not.toContain("new ELK()");
    expect(build).not.toContain('cp(join(workspaceBoardRoot, "vendor"');
    expect(existsSync(path("src/workspace/board/vendor/elk.bundled.js"))).toBe(false);
    expect(existsSync(path("src/workspace/board/vendor/elkjs-LICENSE.md"))).toBe(false);
    expect(read("src/workspace/board/layout.ts")).toContain("readonly BoardNode");
    expect(read("src/workspace/board/layout.ts")).not.toContain("elk.algorithm");
    expect(read("src/workspace/board/board.ts")).toContain("readonly onMove?:");
  });

  it("preserves the exact original CSS colors, canvas grid and card rules", () => {
    const board = read("src/workspace/board/board.css");
    const cards = read("src/workspace/workflow/ui/cards.css");
    const reference = read("src/workspace/board/viewer.html");
    for (const rule of ["--r-card: 20px", ".edge .trace",
      "background-size: 24px 24px", "#zoom button { width: 34px; height: 34px;"]) {
      expect(board).toContain(rule);
      expect(reference).toContain(rule);
    }
    for (const rule of [".node .card", ".node:hover .card", ".node.sel .card"]) {
      expect(cards).toContain(rule);
      expect(reference).toContain(rule);
    }
    expect(board).not.toContain(".node:hover .card");
  });
});
