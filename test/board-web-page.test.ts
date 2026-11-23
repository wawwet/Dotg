import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

function source(path: string): string {
  return readFileSync(new URL("../" + path, import.meta.url), "utf8");
}

describe("/board/ workspace page", () => {
  it("has its own page with the exact typed Board mount points and no iframe", () => {
    const html = source("web/ui/board/index.html");
    for (const id of ["board-app", "stage", "svg", "viewport", "context",
      "z-in", "z-out", "z-fit", "crumbs", "btn-up", "loading", "empty"]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('id="tooltip"');
    expect(html).toContain('id="ctxmenu"');
    expect(html).toContain('class="btn icon" id="btn-up"');
    expect(html).toContain('<svg class="i" viewBox="0 0 24 24">');
    expect(html).not.toContain('id="boards-header"');
    expect(html).not.toContain('boards-preview-label');
    expect(html).toContain("/amb/static/board/board.css");
    expect(html).toContain("/amb/static/board/cards.css");
    expect(html).toContain("/amb/static/board/main.js");
    expect(html).toContain("/amb/static/board/elk.bundled.js");
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("__FLOORPLAN_DATA__");
  });

  it("uses the canonical typed Board, with clearly marked example input only", () => {
    const main = source("web/ui/board/main.js");
    expect(main).toContain('import { mountBoard } from "./engine/board.js"');
    expect(main).toContain('import { floorplanPresentation } from "./engine/cards.js"');
    expect(main).toContain('import { workflowPresentation } from "./engine/workflow-cards.js"');
    expect(main).toContain('new URLSearchParams(location.search).get("preview") === "workflow"');
    expect(main).toContain("Reference styles only.");
    expect(main).toContain("new globalThis.ELK()");
    expect(main).toContain("presentation: floorplanPresentation");
    expect(main).toContain("not a live Synapse session");
    expect(main).toContain("handle.dispose()");
    expect(main).toContain('const empty = document.querySelector("#empty")');
    expect(main).toContain('host?.classList.add("wk")');
    expect(main).not.toContain("localStorage");
    expect(main).not.toContain("sessionStorage");
  });

  it("builds only seven TS engine modules from the relocated workspace Board", () => {
    const build = source("web/scripts/build.mjs");
    const worker = source("web/_worker.js");
    expect(build).toContain("const boardModules = [");
    const webPackage = JSON.parse(source("web/package.json"));
    expect(webPackage.dependencies.typescript).toBeTruthy();
    for (const name of ["board", "viewport", "cards", "connections", "interaction", "layout", "navigation"])
      expect(source(`src/workspace/board/${name}.ts`)).not.toContain("../workspace/board/");
    expect(build).toContain('join(output, "board", "index.html")');
    expect(build).toContain('const boardDir = join(output, "amb", "static", "board")');
    expect(build).toContain('join(engineDir, "workflow-cards.js")');
    expect(build).toContain('from "../../board/cards.js"');
    expect(worker).toContain('url.pathname === "/board"');
    expect(worker).toContain('url.pathname === "/board/"');
    expect(worker).toContain('url.pathname === "/board/index.html"');
    expect(worker).toContain("return env.ASSETS.fetch(request);");
    expect(worker).not.toContain('target.pathname = "/board/index.html"');
    expect(build).toContain('join(root, "..", "src", "workspace", "board")');
  });

  it("keeps original, scoped board styles separate from the app stylesheet", () => {
    const css = source("src/workspace/board/board.css");
    const cards = source("src/workspace/board/cards.css");
    expect(css).toContain(".dotg-board");
    expect(css).toContain("@scope (.dotg-board)");
    expect(cards).toContain(".node .card");
    expect(css).toContain(".edge .trace");
    expect(css).toContain("#viewport.anim");
    expect(css).toContain(".mi-title");
    expect(css).toContain("@keyframes dotg-board-menuIn");
    expect(cards).toContain(".node .card");
    expect(css).toContain(".edge .port");
    expect(css).not.toContain("#boards-header");
    expect(css).not.toContain(".boards-preview-label");
    const original = source("src/workspace/board/viewer.html");
    for (const rule of [
      "--r-card: 20px", "background-size: 24px 24px",
      ".node:hover .card", ".edge .trace", ".edge .port",
      "#zoom button { width: 34px; height: 34px;",
      ".mi { width: 100%; display: flex;",
    ]) {
      expect(original).toContain(rule);
      expect((css + cards)).toContain(rule);
    }
    expect(source("web/ui/index.html")).not.toContain("/amb/static/css/board.css");
    const nodeServer = source("web/src/server.ts");
    const packageScripts = JSON.parse(source("package.json")).scripts;
    expect(nodeServer).toContain('url.pathname === "/board/"');
    expect(nodeServer).toContain('path.join(uiDir, "board", "index.html")');
    expect(packageScripts.prestart).toContain("board:build");
    expect(packageScripts.predev).toContain("board:build");
    expect(source("scripts/build-board.mjs")).toContain("stageBrowserBoard()");
    expect(source("scripts/build-board.mjs")).toContain('join(engine, "workflow-cards.js")');

  });
});
