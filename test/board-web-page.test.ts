import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
const path = (p: string) => new URL("../" + p, import.meta.url);
const read = (p: string): string => readFileSync(path(p), "utf8");

describe("one Board owner with optional card presentations", () => {
  it("keeps the /board/ stage empty and optional card rendering unmounted", () => {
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
    expect(js).toContain("mountBoard(host, graph, {");
    expect(js.toLowerCase()).not.toContain("workflow");
    expect(js).not.toContain("ELK");
  });

  it("compiles typed free-Board modules and removes vendored ELK", () => {
    const build = read("web/scripts/build.mjs");
    const local = read("scripts/build-board.mjs");
    expect(build).toContain("boardTypeScript.getPreEmitDiagnostics(boardProgram)");
    expect(existsSync(path("web/ui/workflow/index.html"))).toBe(false);
    expect(existsSync(path("web/ui/workflow/main.js"))).toBe(false);
    expect(existsSync(path("src/workspace/board/cards.ts"))).toBe(true);
    expect(existsSync(path("src/workspace/board/cards.css"))).toBe(true);
    expect(existsSync(path("src/workspace/workflow"))).toBe(false);
    expect(build).toContain('join(engineDir, name + ".js")');
    expect(build).toContain('join(boardDir, "cards.js")');
    expect(build).toContain('join(boardDir, "cards.css")');
    expect(local).toContain("stageBrowserBoard()");
    expect(local).not.toContain("new ELK()");
    expect(build).not.toContain('cp(join(workspaceBoardRoot, "vendor"');
    expect(existsSync(path("src/workspace/board/vendor/elk.bundled.js"))).toBe(false);
    expect(existsSync(path("src/workspace/board/vendor/elkjs-LICENSE.md"))).toBe(false);
    expect(read("src/workspace/board/layout.ts")).toContain("readonly BoardNode");
    expect(read("src/workspace/board/layout.ts")).not.toContain("elk.algorithm");
    expect(read("src/workspace/board/board.ts")).toContain("readonly onMove?:");
    expect(read("src/workspace/board/board.ts")).toContain("setPresentation(presentation: BoardPresentation): void;");
    expect(read("src/workspace/board/board.ts")).toContain("navigation.setFloorplan(next.floorplan === true)");
    expect(read("src/workspace/board/navigation.ts")).toContain("setFloorplan(on: boolean)");
  });

  it("uses one universal selection overlay and one lower-right handle", () => {
    const board = read("src/workspace/board/board.ts");
    const input = read("src/workspace/board/interaction.ts");
    const css = read("src/workspace/board/board.css");
    expect(board).toContain('outline.setAttribute("class", "board-selection-outline")');
    expect(board).toContain('grip.dataset.boardResize = selection');
    expect(board).toContain('grip.setAttribute("transform",');
    expect(board).toContain('corner.setAttribute("d", cornerBrace(radius, camera.state.k))');
    expect(board).toContain('hit.setAttribute("d", cornerBrace(radius, camera.state.k))');
    expect(board).toContain('Math.min(20, node.width / 8, node.height / 8)');
    expect(board).toContain('Math.min(12, node.width / 2, node.height / 2)');
    expect(board).toContain('const center = (1 - radius) * k;');
    expect(board).toContain('const edge = k + 3;');
    expect(board).toContain('const outerRadius = radius * k + 3;');
    expect(board).toContain('activeGripCorner?.setAttribute("d", path)');
    expect(board).toContain('activeGripHit?.setAttribute("d", path)');
    expect(board).toContain('anchor.setAttribute("transform",');
    expect(board).toContain('grip.setAttribute("transform", `scale(${1 / camera.state.k})`)');
    expect(board).toContain('activeGrip?.setAttribute("transform", `scale(${1 / transform.k})`)');
    expect(board).toContain("anchor.append(grip)");
    expect(board).toContain('hit.setAttribute("class", "board-resize-hit")');
    expect(board).toContain("showSelectionFrame(next)");
    expect(board).toContain("resize: resizeNode");
    expect(board).toContain("readonly onResize?:");
    expect(board).toContain("contentLayers.set(node.id, content)");
    expect(input).toContain('readonly resize: (id: string, delta: Point, phase: DragPhase) => void;');
    expect(input).toContain('callbacks.isSelected(nodeId)');
    expect(input).toContain('const mode: DragMode =');
    const viewport = read("src/workspace/board/viewport.ts");
    expect(viewport).toContain("private readonly onTransform?: (transform: Transform) => void");
    expect(viewport).toContain("this.onTransform?.(this.t)");
    expect(board).not.toContain("M-12,-12 H-5 Q12,-12 12,5 V12");
    expect(css).toContain(".board-selection-outline");
    expect(css).toContain(".board-resize-corner");
    expect(css).toContain(".board-resize-hit");
    expect(css).toContain("stroke: var(--text-3);");
    expect(css).toContain("stroke: var(--text-3);");
    expect(css).toContain("stroke-width: 1;");
    expect(css).toContain("stroke-width: 2;");
    expect(css).toContain("stroke-width: 22;");
    expect(css).toContain("pointer-events: stroke;");
    expect(css).not.toContain("#ffd326");
    expect(css).toContain("cursor: nwse-resize");
    expect(css).not.toContain(".board-resize-top-left");
    expect(read("web/ui/board/main.js")).toContain("mountBoard(host, graph, {");
  });

  it("mounts four transparent navigation tools without introducing a new engine", () => {
    const nav = read("src/workspace/board/navigation.ts");
    const board = read("src/workspace/board/board.ts");
    const css = read("src/workspace/board/board.css");
    expect(nav).toContain("export function mountBoardToolbar");
    expect(nav).toContain('toolbar.id = "board-toolbar"');
    for (const key of ['key: "add"', 'key: "select"', 'key: "agent"', 'key: "presets"']) {
      expect(nav).toContain(key);
    }
    expect(nav).not.toContain('key: "pan"');
    expect(nav).not.toContain('key: "scissors"');
    expect(nav).toContain("else button.disabled = true");
    expect(board).toContain("mountBoardToolbar(stage, {");
    expect(board).toContain("removeToolbar();");
    expect(css).toContain("var(--composer-next-surface-bg, rgba(33, 33, 33, .28))");
    expect(css).toContain("var(--site-card-blur, blur(40px))");
    expect(css).toContain("width: 44px");
    expect(css).toContain("height: 44px");
  });

  it("opens the eight-item Assets menu from Plus using the same glass surface", () => {
    const nav = read("src/workspace/board/navigation.ts");
    const board = read("src/workspace/board/board.ts");
    const css = read("src/workspace/board/board.css");
    expect(nav).toContain('menu.id = "board-asset-menu"');
    expect(nav).toContain('button.setAttribute("aria-haspopup", "menu")');
    expect(nav).toContain('button.setAttribute("aria-expanded", "false")');
    expect(nav).toContain('{ key: "add", label: "New Node", run: openAssets }');
    for (const asset of [
      '"text", label: "Text"', '"image", label: "Image"',
      '"audio", label: "Audio"', '"video", label: "Video"',
      '"3d-object", label: "3D Object"', '"style", label: "Style"',
      '"moodboard", label: "Moodboard"', '"number", label: "Number"',
    ]) expect(nav).toContain(asset);
    expect(nav).not.toContain("Kling Element");
    expect(nav).toContain("actions.add?.(asset.kind)");
    expect(nav).toContain('document.addEventListener("pointerdown", onOutside, true)');
    expect(nav).toContain('document.addEventListener("keydown", onKey, true)');
    expect(board).toContain("readonly onAdd?: (kind: BoardAssetKind, position: Point) => void;");
    expect(css).toContain("#board-asset-menu");
    expect(css).toContain("var(--composer-next-surface-bg, rgba(33, 33, 33, .28))");
    expect(css).toContain("var(--site-card-blur, blur(40px))");
    expect(css).toContain("height: 34px");
    expect(css).toContain("max-height: 340px");
    expect(css).toContain("width: 200px");
    expect(css).toContain("font-size: 13px");
    expect(nav).toContain("toolbarRect = toolbar.getBoundingClientRect()");
    expect(nav).toContain("menu.style.width = Math.min(toolbarRect.width");
    expect(nav).toContain("toolbarRect.top - stageRect.top - menu.offsetHeight - 8");
  });

  it("adds real native assets through the original Board and Library paths", () => {
    const board = read("src/workspace/board/board.ts");
    const main = read("web/ui/board/main.js");
    const presentation = read("web/ui/board/assets.js");
    const input = read("src/workspace/board/interaction.ts");
    const css = read("src/workspace/board/board.css");

    expect(board).toContain("readonly onAdd?: (kind: BoardAssetKind, position: Point) => void;");
    expect(board).toContain("x: (rect.width / 2 - view.x) / view.k");
    expect(main).toContain("nativeAssetPresentation(");
    expect(main).toContain("presentation: nativeAssetPresentation(");
    expect(main).toContain("handle.setGraph(currentGraph)");
    expect(main).toContain("handle.select(node.id)");
    expect(main).toContain("onMove: (node, position)");
    expect(main).toContain("onResize: (node, size)");
    expect(main).toContain("URL.createObjectURL(file)");
    expect(main).toContain("uploadLibraryFileTransport(botId, file, navigator.language)");
    expect(main).toContain("libraryFileUrl(item.id)");
    expect(main).toContain('const graph = { title: "Board", nodes: [], edges: [] };');
    expect(main).not.toContain("localStorage");
    expect(main).not.toContain("indexedDB");

    for (const kind of ['text:', 'image:', 'audio:', 'video:', '"3d-object":', 'style:', 'moodboard:', 'number:'])
      expect(presentation + main).toContain(kind);
    for (const tag of ['"img"', '"video"', '"audio"', '"textarea"', '"input"'])
      expect(presentation).toContain(tag);
    expect(presentation).toContain("document.createElementNS(SVG_NS, \"foreignObject\")");
    expect(presentation).toContain("player.controls = true");
    expect(input).toContain("[data-board-control]");
    expect(css).toContain(".board-native-player");
    expect(css).toContain(".board-native-moodboard-grid");
  });

  it("boots the standalone Board without loading the Preact app runtime", () => {
    const main = read("web/ui/board/main.js");
    const transport = read("web/ui/lib/library-transport.js");
    const regularLibrary = read("web/ui/lib/library.js");
    const assets = read("web/ui/board/assets.js");
    const html = read("web/ui/board/index.html");

    expect(html).toContain('/amb/static/board/main.js');
    expect(main).toContain('import { mountBoard } from "./engine/board.js"');
    expect(main).toContain('from "../lib/library-transport.js"');
    expect(main).not.toContain('from "../lib/api.js"');
    expect(main).not.toContain('from "../lib/library.js"');
    expect(main).toContain('mountBoard(host, graph, {');
    expect(main).toContain("presentation: nativeAssetPresentation(");
    expect(transport).toContain('from "./runtime.js"');
    expect(transport).not.toContain("i18n.js");
    expect(transport).not.toContain("preact");
    expect(assets).not.toContain("preact");
    expect(regularLibrary).toContain('from "./library-transport.js"');
    expect(regularLibrary).toContain("getLang()");
  });

  it("applies the creative card reference only to the existing board presentation", () => {
    const board = read("src/workspace/board/board.css");
    const assets = read("web/ui/board/assets.js");
    expect(board).toContain("--node-card: #141416");
    expect(board).toContain("--node-card-border: #1d1d1e");
    expect(board).toContain("--node-radius: 12px");
    expect(board).toContain("stroke-width: 2.5px");
    expect(board).toContain(".board-native-header");
    expect(assets).toContain("wrapper.append(assetHeader(kind, node.label))");
  });

  it("preserves the exact original CSS colors, canvas grid and card rules", () => {
    const board = read("src/workspace/board/board.css");
    const cards = read("src/workspace/board/cards.css");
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
