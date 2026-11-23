import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const file = (path: string) => new URL("../" + path, import.meta.url);
const source = (path: string): string => readFileSync(file(path), "utf8");

describe("independent Board and Workflow pages", () => {
  it("always keeps the core /board/ empty, without a Workflow query mode", () => {
    const html = source("web/ui/board/index.html");
    const main = source("web/ui/board/main.js");
    for (const id of ["board-app", "stage", "svg", "viewport", "context",
      "z-in", "z-out", "z-fit", "crumbs", "btn-up", "loading", "empty"]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('href="/amb/static/board/board.css"');
    expect(html).toContain('/amb/static/board/main.js');
    expect(html).not.toContain("workflow");
    expect(html).not.toContain("<iframe");
    expect(main).toContain('import { mountBoard } from "./engine/board.js"');
    expect(main).toContain('const graph = { title: "Board", nodes: [], edges: [] };');
    expect(main).toContain("mountBoard(host, graph, { layout: new globalThis.ELK() })");
    expect(main.toLowerCase()).not.toContain("workflow");
    expect(main).not.toContain("URLSearchParams");
    expect(main).not.toContain("localStorage");
    expect(main).not.toContain("sessionStorage");
  });

  it("mounts Workflow on /workflow/ with the shared Board core and original cards", () => {
    const html = source("web/ui/workflow/index.html");
    const main = source("web/ui/workflow/main.js");
    expect(html).toContain('<title>Workflow · Dotg</title>');
    expect(html).toContain('href="/amb/static/board/board.css"');
    expect(html).toContain('href="/amb/static/workflow/cards.css"');
    expect(html).toContain('src="/amb/static/workflow/main.js"');
    expect(html).toContain('src="/amb/static/board/elk.bundled.js"');
    expect(html).not.toContain("<iframe");
    expect(main).toContain('import { mountBoard } from "../board/engine/board.js"');
    expect(main).toContain('import { workflowPresentation } from "./cards.js"');
    expect(main).toContain("mountBoard(host, workflowGraph");
    expect(main).toContain("This is not a live Synapse session or execution.");
    expect(main).toContain("handle.dispose()");
    expect(main).not.toContain("localStorage");
  });

  it("publishes both pages independently on Pages and the Node web server", () => {
    const build = source("web/scripts/build.mjs");
    const nodeBuild = source("scripts/build-board.mjs");
    const server = source("web/src/server.ts");
    const worker = source("web/_worker.js");
    for (const page of ["board", "workflow"]) {
      expect(build).toContain(`join(output, "${page}", "index.html")`);
      expect(server).toContain(`url.pathname === "/${page}/"`);
      expect(worker).toContain(`url.pathname === "/${page}/"`);
    }
    expect(build).toContain('join(workflowAssetsDir, "cards.js")');
    expect(build).toContain('join(workflowAssetsDir, "cards.css")');
    expect(nodeBuild).toContain('join(staticWorkflow, "cards.js")');
    expect(nodeBuild).toContain('join(staticWorkflow, "cards.css")');
    expect(build).toContain('rm(join(engineDir, "workflow-cards.js")');
    expect(build).toContain('rm(join(boardDir, "workflow-cards.css")');
    expect(build).toContain('boardMain.includes(\'workflowGraph\')');
    expect(build).toContain('workflowHtml.includes(\'/amb/static/workflow/main.js\')');
    expect(existsSync(file("src/workspace/board/cards.ts"))).toBe(false);
    expect(existsSync(file("src/workspace/board/cards.css"))).toBe(false);
    expect(existsSync(file("src/workspace/workflow/ui/cards.ts"))).toBe(true);
    expect(existsSync(file("src/workspace/workflow/ui/cards.css"))).toBe(true);
    const packageScripts = JSON.parse(source("package.json")).scripts;
    expect(packageScripts.prestart).toContain("board:build");
    expect(packageScripts.predev).toContain("board:build");
  });

  it("retains the original complete Board and card CSS without a visual fork", () => {
    const board = source("src/workspace/board/board.css");
    const cards = source("src/workspace/workflow/ui/cards.css");
    const original = source("src/workspace/board/viewer.html");
    expect(board).toContain(".dotg-board");
    expect(board).toContain("@scope (.dotg-board)");
    expect(board).toContain(".edge .trace");
    expect(board).toContain(".edge .port");
    expect(board).toContain("#viewport.anim");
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
  });
});
