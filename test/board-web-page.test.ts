import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const file = (path: string) => new URL("../" + path, import.meta.url);
const source = (path: string): string => readFileSync(file(path), "utf8");

describe("Board and optional Workflow visual presentation", () => {
  it("serves the original generic canvas with no workflow stylesheet or iframe", () => {
    const html = source("web/ui/board/index.html");
    for (const id of ["board-app", "stage", "svg", "viewport", "context",
      "z-in", "z-out", "z-fit", "crumbs", "btn-up", "loading", "empty"]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('href="/amb/static/board/board.css"');
    expect(html).not.toContain("workflow-cards.css");
    expect(html).not.toContain('href="/amb/static/board/cards.css"');
    expect(html).toContain("/amb/static/board/main.js");
    expect(html).toContain("/amb/static/board/elk.bundled.js");
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("__FLOORPLAN_DATA__");
  });

  it("keeps Board empty and loads Workflow cards+CSS only when preview is requested", () => {
    const main = source("web/ui/board/main.js");
    expect(main).toContain('import { mountBoard } from "./engine/board.js"');
    expect(main).toContain('new URLSearchParams(location.search).get("preview") === "workflow"');
    expect(main).toContain('const graph = workflowPreview ? workflowGraph : {');
    expect(main).toContain('title: "Board", nodes: [], edges: []');
    expect(main).toContain('await import("./engine/workflow-cards.js")');
    expect(main).toContain('link.href = "/amb/static/board/workflow-cards.css"');
    expect(main).toContain('new globalThis.ELK()');
    expect(main).toContain("not a live Synapse session");
    expect(main).toContain("handle.dispose()");
    expect(main).not.toContain('from "./engine/cards.js"');
    expect(main).not.toContain("localStorage");
    expect(main).not.toContain("sessionStorage");
  });

  it("compiles six Board modules and Workflow's independently owned renderer", () => {
    const build = source("web/scripts/build.mjs");
    const nodeBuild = source("scripts/build-board.mjs");
    const worker = source("web/_worker.js");
    const webPackage = JSON.parse(source("web/package.json"));
    expect(webPackage.dependencies.typescript).toBeTruthy();
    for (const name of ["board", "viewport", "connections", "interaction", "layout", "navigation"]) {
      expect(source(`src/workspace/board/${name}.ts`)).not.toContain("../workspace/board/");
    }
    expect(existsSync(file("src/workspace/board/cards.ts"))).toBe(false);
    expect(existsSync(file("src/workspace/board/cards.css"))).toBe(false);
    expect(existsSync(file("src/workspace/workflow/ui/cards.ts"))).toBe(true);
    expect(existsSync(file("src/workspace/workflow/ui/cards.css"))).toBe(true);
    expect(build).toContain('join(engineDir, "workflow-cards.js")');
    expect(build).toContain('join(boardDir, "workflow-cards.css")');
    expect(build).toContain('join(output, "board", "index.html")');
    expect(build).toContain('join(root, "..", "src", "workspace", "board")');
    expect(nodeBuild).toContain('join(engine, "workflow-cards.js")');
    expect(nodeBuild).toContain('join(staticBoard, "workflow-cards.css")');
    expect(worker).toContain('url.pathname === "/board"');
    expect(worker).toContain('url.pathname === "/board/"');
    expect(worker).toContain('url.pathname === "/board/index.html"');
    expect(worker).toContain("return env.ASSETS.fetch(request);");
  });

  it("keeps all reference CSS values in their correct independent owner", () => {
    const board = source("src/workspace/board/board.css");
    const cards = source("src/workspace/workflow/ui/cards.css");
    const original = source("src/workspace/board/viewer.html");
    expect(board).toContain(".dotg-board");
    expect(board).toContain("@scope (.dotg-board)");
    expect(board).toContain(".edge .trace");
    expect(board).toContain(".edge .port");
    expect(board).toContain("#viewport.anim");
    expect(board).toContain(".mi-title");
    expect(cards).toContain("@scope (.dotg-board)");
    expect(cards).toContain(".node .card");
    expect(cards).toContain(".node:hover .card");
    expect(cards).toContain(".node.sel .card");
    expect(cards).toContain(".card.connector");
    expect(board).not.toContain(".node:hover .card");
    for (const rule of [
      "--r-card: 20px", "background-size: 24px 24px",
      ".node:hover .card", ".edge .trace", ".edge .port",
      "#zoom button { width: 34px; height: 34px;",
      ".mi { width: 100%; display: flex;",
    ]) {
      expect(original).toContain(rule);
      expect(board + cards).toContain(rule);
    }
    expect(source("web/ui/index.html")).not.toContain("/amb/static/css/board.css");
    const server = source("web/src/server.ts");
    const scripts = JSON.parse(source("package.json")).scripts;
    expect(server).toContain('url.pathname === "/board/"');
    expect(scripts.prestart).toContain("board:build");
    expect(scripts.predev).toContain("board:build");
  });
});
