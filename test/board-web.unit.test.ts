import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Session } from "../src/session/session.js";
import { Library } from "../src/library/Library.js";
import { Board } from "../src/workspace/board/board.js";
import { Frames } from "../src/workspace/frames.js";
import { drawingTools } from "../src/tools/drawing/index.js";
import { boardRoutes } from "../web/src/routes/board.js";
import type { WebContext } from "../web/src/http.js";

const closed: Array<() => void> = [];
afterEach(() => { for (const f of closed.splice(0)) f(); });

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-board-web-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, refs, workspace);
  const session = new Session(store, synapse);
  const board = new Board(store, synapse, session, library);
  const frames = new Frames(board, library, synapse, drawingTools(library, synapse));
  const route = boardRoutes({ app: { store, board, library, frames } } as unknown as WebContext);
  closed.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  async function request(method: string, pathname: string, body?: Record<string, unknown>) {
    const req = {
      headers: { "content-type": "application/json" },
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); },
    } as unknown as IncomingMessage;
    let status = 0;
    let payload = "";
    const res = {
      writeHead(code: number) { status = code; return this; },
      end(value?: string) { payload = value || ""; return this; },
    } as unknown as ServerResponse;
    const url = new URL("http://localhost/amb/api" + pathname);
    const result = await route(req, res, url, url.pathname.slice("/amb/api/".length).split("/").filter(Boolean), pathname, method);
    return { status, body: payload ? JSON.parse(payload) : null, result };
  }
  return { root, workspace, store, library, board, session, frames, request };
}

describe("real Board web API", () => {
  it("serves a read-only empty board without inventing a conversation or resource", async () => {
    const { request, store } = setup();
    const empty = await request("GET", "/board?bot=one");
    expect(empty.status).toBe(200);
    expect(empty.body).toMatchObject({ board: null, conversationId: "one:web:console", placements: [], assets: [] });
    expect(store.getConversation("one:web:console")).toBeUndefined();
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM meta_units").get()).toMatchObject({ n: 0 });
    await expect(request("GET", "/board?bot=not-a-bot")).rejects.toThrow("Bot not found");
  });

  it("binds to the real chat Session and supports file plus frame placements with Library metadata", async () => {
    const { request, library, workspace, store } = setup();
    const file = path.join(workspace("one"), "media", "real.png");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "real bytes");
    const image = library.index("one", "media/real.png")!;
    const frame = library.createAsset("one", { name: "3D frame", kind: "frame",
      properties: { renderer: "three" }, capabilities: ["render", "camera"] });
    const opened = await request("POST", "/board", { botId: "one" });
    expect(opened.status).toBe(200);
    expect(opened.body.board.conversationId).toBe("one:web:console");
    const bounds = { x: -20, y: 100, width: 400, height: 240, zIndex: 2 };
    const first = await request("POST", "/board/placements", {
      botId: "one", assetId: image.id, rect: bounds,
    });
    expect(first.status).toBe(201);
    const second = await request("POST", "/board/placements", {
      botId: "one", assetId: frame.id, rect: { ...bounds, zIndex: 3 },
    });
    expect(second.status).toBe(201);
    const page = await request("GET", "/board?bot=one");
    expect(page.status).toBe(200);
    expect(page.body.placements).toHaveLength(2);
    expect(page.body.assets.map((a: { unitId: string }) => a.unitId)).toEqual(
      expect.arrayContaining([image.unitId, frame.unitId]));
    expect(page.body.assets.map((a: { storage: string }) => a.storage).sort()).toEqual(["file", "meta"]);
    expect(page.body.board.id).toBe(opened.body.board.id);
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM library_files").get()).toMatchObject({ n: 1 });
    expect(fs.readFileSync(file, "utf8")).toBe("real bytes");

    const changed = await request("PATCH", "/board/placements/" +
      encodeURIComponent(first.body.placement.id), {
      botId: "one", patch: { x: -200 }, expectedRevision: first.body.placement.revision,
    });
    expect(changed.status).toBe(200);
    expect(changed.body.placement.x).toBe(-200);
    await expect(request("PATCH", "/board/placements/" +
      encodeURIComponent(first.body.placement.id), {
      botId: "one", patch: { x: 0 }, expectedRevision: first.body.placement.revision,
    })).rejects.toThrow("stale");

    const removed = await request("DELETE", "/board/placements/" +
      encodeURIComponent(first.body.placement.id), {
      botId: "one", expectedRevision: changed.body.placement.revision,
    });
    expect(removed.status).toBe(200);
    expect((await request("GET", "/board?bot=one")).body.placements).toHaveLength(1);
    expect(library.getAsset(image.id, "one")?.unitId).toBe(image.unitId);
  });

  it("adds an untyped Frame to Library and the active session Board without presuming tools", async () => {
    const { request, library, store, board, session, frames } = setup();
    const rect = { x: -60, y: 40, width: 480, height: 304, zIndex: 0 };
    // No conversation or Board exists yet. The first Add Frame creates both.
    const first = await request("POST", "/board/frames", {
      botId: "one", name: "Drawing", rect,
    });
    expect(first.status).toBe(201);
    expect(store.getConversation("one:web:console")?.botId).toBe("one");
    expect(first.body.asset).toMatchObject({
      name: "Drawing", kind: "frame", storage: "meta",
      properties: {},
    });
    expect(Object.keys(first.body.asset.properties)).toEqual([]);
    expect(first.body.asset.properties.contentKind).toBeUndefined();
    expect(first.body.asset.properties.width).toBeUndefined();
    expect(first.body.asset.properties.drawing).toBeUndefined();
    expect(first.body.placement).toMatchObject({
      resourceUnitId: first.body.asset.unitId, ...rect,
    });
    expect(first.body.description).toMatchObject({
      placementId: first.body.placement.id, contentKind: "frame", tools: [],
    });
    expect(() => frames.resolve({ botId: "one", conversationId: "one:web:console",
      placementId: first.body.placement.id, capability: "draw.stroke" })).toThrow();

    const second = await request("POST", "/board/frames", {
      botId: "one", name: "Second Frame", rect: { ...rect, x: 800, zIndex: 1 },
    });
    expect(second.status).toBe(201);
    expect(second.body.asset.id).not.toBe(first.body.asset.id);
    expect(board.list("one", "one:web:console")).toHaveLength(2);
    expect(library.listAssets({ botId: "one" }).total).toBe(2);
    expect(session.resources("one", "one:web:console").some(
      resource => resource.label === "board")).toBe(true);

    const page = await request("GET", "/board?bot=one");
    expect(page.body.placements).toHaveLength(2);
    expect(page.body.assets.map((item: { id: string }) => item.id))
      .toEqual(expect.arrayContaining([first.body.asset.id, second.body.asset.id]));
  });

  it("creates the default Board from the Chat link even before the first chat message", async () => {
    const { request, store, session } = setup();
    expect(store.getConversation("one:web:console")).toBeUndefined();
    const added = await request("POST", "/board/frames", {
      botId: "one", conversationId: "one:web:console",
      rect: { x: 0, y: 0, width: 480, height: 304, zIndex: 0 },
    });
    expect(added.status).toBe(201);
    expect(store.getConversation("one:web:console")).toBeDefined();
    expect(session.current("one", "one:web:console").id).toMatch(/^s:[0-9a-f]{40}$/);
  });

  it("denies invalid Frame creation and cross-bot work scopes without creating a Library asset", async () => {
    const { request, library } = setup();
    const rect = { x: 0, y: 0, width: 480, height: 304, zIndex: 0 };
    await request("POST", "/board", { botId: "one" });
    await expect(request("POST", "/board/frames", {
      botId: "two", conversationId: "one:web:console", rect,
    })).rejects.toThrow("Conversation not found");
    await expect(request("POST", "/board/frames", {
      botId: "one", name: "", rect,
    })).rejects.toThrow("Frame details");
    await expect(request("POST", "/board/frames", {
      botId: "one", name: "oops", rect, mode: "3d",
    })).rejects.toThrow("Frame details");
    await expect(request("POST", "/board/frames", {
      botId: "one", rect: { ...rect, height: 0 },
    })).rejects.toThrow("geometry");
    expect(library.listAssets({ botId: "one" }).total).toBe(0);
    expect(library.listAssets({ botId: "two" }).total).toBe(0);
  });

  it("adds an explicitly requested Three.js test scene without assigning a kind to generic Frames", async () => {
    const { request, library, store, board, frames } = setup();
    const rect = { x: 45, y: 75, width: 520, height: 350, zIndex: 0 };
    const demo = await request("POST", "/board/test-scene", { botId: "one", rect });
    expect(demo.status).toBe(201);
    expect(demo.body.asset).toMatchObject({
      name: "Three.js Test Scene", storage: "meta", kind: "scene",
      properties: { engine: "three", fixture: "codraw-test-v1" },
    });
    expect(demo.body.asset.properties.contentKind).toBeUndefined();
    expect(demo.body.placement).toMatchObject({
      resourceUnitId: demo.body.asset.unitId, ...rect,
    });
    expect(frames.describe({ botId: "one", conversationId: "one:web:console",
      placementId: demo.body.placement.id })).toMatchObject({
        contentKind: "scene", tools: [],
    });
    expect(board.list("one", "one:web:console")).toHaveLength(1);
    expect(library.getAsset(demo.body.asset.id, "one")).toBeDefined();
    expect(store.getConversation("one:web:console")).toBeDefined();

    const neutral = await request("POST", "/board/frames", {
      botId: "one", rect: { ...rect, x: 640, zIndex: 1 },
    });
    expect(neutral.status).toBe(201);
    expect(neutral.body.asset).toMatchObject({ kind: "frame", properties: {} });
    expect(Object.keys(neutral.body.asset.properties)).toHaveLength(0);
    expect(board.list("one", "one:web:console")).toHaveLength(2);
  });

  it("rejects arbitrary Three.js source input and foreign conversations", async () => {
    const { request, library } = setup();
    const rect = { x: 0, y: 0, width: 520, height: 350, zIndex: 0 };
    await request("POST", "/board", { botId: "one" });
    await expect(request("POST", "/board/test-scene", {
      botId: "one", rect, script: "alert('injected')",
    })).rejects.toThrow("Invalid test scene request");
    await expect(request("POST", "/board/test-scene", {
      botId: "two", conversationId: "one:web:console", rect,
    })).rejects.toThrow("Conversation not found");
    await expect(request("POST", "/board/test-scene", {
      botId: "one", rect: { ...rect, width: 0 },
    })).rejects.toThrow("geometry");
    expect(library.listAssets({ botId: "one" }).total).toBe(0);
    expect(library.listAssets({ botId: "two" }).total).toBe(0);
  });

  it("accepts atomic group move and group removal without deleting a source asset", async () => {
    const { request, library } = setup();
    const frame = library.createAsset("one", { name: "Shared Frame", kind: "frame" });
    await request("POST", "/board", { botId: "one" });
    const rect = { x: 0, y: 0, width: 200, height: 120, zIndex: 1 };
    const first = (await request("POST", "/board/placements", {
      botId: "one", assetId: frame.id, rect,
    })).body.placement;
    const second = (await request("POST", "/board/placements", {
      botId: "one", assetId: frame.id, rect: { ...rect, x: 300 },
    })).body.placement;
    const changed = await request("PATCH", "/board/placements", {
      botId: "one", edits: [
        { id: first.id, patch: { x: 50 }, expectedRevision: first.revision },
        { id: second.id, patch: { x: 350 }, expectedRevision: second.revision },
      ],
    });
    expect(changed.status).toBe(200);
    expect(changed.body.placements.map((item: { x: number }) => item.x)).toEqual([50, 350]);
    const removed = await request("DELETE", "/board/placements", {
      botId: "one", removals: changed.body.placements.map(
        (item: { id: string; revision: number }) => ({
          id: item.id, expectedRevision: item.revision,
        })),
    });
    expect(removed.status).toBe(200);
    expect((await request("GET", "/board?bot=one")).body.placements).toEqual([]);
    expect(library.getAsset(frame.id, "one")?.unitId).toBe(frame.unitId);
  });

  it("rejects cross-bot conversation, asset spoofing and malformed placements", async () => {
    const { request, library } = setup();
    const conv = await request("POST", "/board", { botId: "one" });
    expect(conv.status).toBe(200);
    const foreign = library.createAsset("two", { name: "Private", kind: "frame" });
    await expect(request("GET", "/board?bot=two&conversation=one%3Aweb%3Aconsole")).rejects.toThrow("Conversation not found");
    await expect(request("POST", "/board/placements", {
      botId: "one", assetId: foreign.id,
      rect: { x: 1, y: 1, width: 100, height: 100, zIndex: 0 },
    })).rejects.toThrow("unavailable");
    await expect(request("POST", "/board/placements", {
      botId: "one", assetId: foreign.id,
      rect: { x: 1, y: 1, width: 0, height: 100 },
    })).rejects.toThrow("geometry");
  });
});

describe("Board page is linked to the actual UI shell", () => {
  it("ships the route, sidebar link and source-backed screen without a parallel canvas engine", () => {
    const main = fs.readFileSync(path.resolve("web/ui/main.js"), "utf8");
    const sidebar = fs.readFileSync(path.resolve("web/ui/screens/sidebar.js"), "utf8");
    const html = fs.readFileSync(path.resolve("web/ui/index.html"), "utf8");
    const screen = fs.readFileSync(path.resolve("web/ui/screens/board.js"), "utf8");
    expect(main).toContain('view: "board"');
    expect(main).toContain("<${BoardScreen}");
    expect(sidebar).toContain('kind="board"');
    expect(html).toContain("/amb/static/css/board.css");
    expect(screen).toContain('api("/board/placements"');
    expect(screen).toContain('api("/board/frames"');
    expect(screen).not.toContain('"+ Frame"');
    expect(screen).toContain('h("canvas"');
    expect(screen).toContain('paintStrokes(ctx, readStrokes(asset.properties))');
    expect(screen).toContain('api("/library?bot="');
    expect(screen).not.toContain("demoAssets");
    // The stage must see all touch pointers, including pointers beginning
    // inside a frame header/content; ending a pinch must not commit a drag.
    expect(screen).toContain("onPointerDownCapture: onTouchDownCapture");
    expect(screen).toContain("activeTouches.current.size === 2");
    expect(screen).toContain("if (finishTrackedTouch(event)) return;");
    expect(screen).toContain("if (finishTrackedTouch(event, true)) return;");
    expect(screen).toContain('import { beginPinch, movePinch, zoomBy');
    expect(screen).toContain('import { beginBoardGesture, advanceBoardGesture, cancelBoardGesture');
    expect(screen).toContain('method: "PATCH", body: { botId, conversationId: scopeLive.current.conversationId, edits }');
    expect(screen).toContain('marqueeSelect(itemsLive.current');
    expect(screen).toContain('setSnapEnabled');
    const build = fs.readFileSync(path.resolve("web/scripts/build.mjs"), "utf8");
    expect(build).toContain('["interaction", "viewport"]');
    const css = fs.readFileSync(path.resolve("web/ui/css/board.css"), "utf8");
    expect(css).toMatch(/\.board-stage\s*\{[\s\S]*?touch-action:\s*none/);
  });

  it("lets + Frame respond in Cloudflare Pages frontend-only mode without claiming a saved asset", () => {
    const screen = fs.readFileSync(path.resolve("web/ui/screens/board.js"), "utf8");
    const worker = fs.readFileSync(path.resolve("web/_worker.js"), "utf8");
    expect(worker).toContain("__DOTG_FRONTEND_ONLY__");
    // In Pages mode the Add dropdown still creates honestly labeled,
    // ephemeral untyped Frames without requiring a backend.
    expect(screen).toContain('const botId = frontendOnly ? "local-preview"');
    expect(screen).toContain('disabled: busy || !botId, onSelect: addFrame');
    expect(screen).not.toContain("disabled: busy || frontendOnly || !botId");
    const handler = screen.slice(screen.indexOf("const addFrame = async () =>"),
      screen.indexOf("const addAsset = async"));
    expect(handler).toContain("if (frontendOnly) {");
    expect(handler).toContain('storage: "preview"');
    expect(handler).toContain('properties: {}');
    expect(handler).not.toContain('contentKind: "2d"');
    expect(screen).toContain("board-empty-frame");
    expect(screen).not.toContain("Create a Frame on this session Board without selecting its content type");
    expect(handler).toContain('id: "preview-placement-" + crypto.randomUUID()');
    expect(handler).toContain("changeItems([...itemsLive.current, placement])");
    expect(handler).toContain('await api("/board/frames"');
    expect(screen).toContain("asset.storage === \"preview\"");
    expect(screen).not.toContain("Local preview only — Frames disappear on refresh.");
    expect(screen).toContain("if (frontendOnly) {\n      const gone");
    expect(screen).toContain("if (frontendOnly) {\n      const ids");
    expect(screen).not.toContain("localStorage.setItem");
    expect(screen).not.toContain("indexedDB");
  });

  it("mounts the trusted Codraw Three.js world as native WebGL, not an iframe", () => {
    const screen = fs.readFileSync("web/ui/screens/board.js", "utf8");
    const demo = fs.readFileSync("web/ui/components/three-test-scene.js", "utf8");
    const runtime = fs.readFileSync("src/codraw/starter/test-scene.mjs", "utf8");
    const starter = fs.readFileSync("src/codraw/starter/scene.html", "utf8");
    const web = fs.readFileSync("web/src/server.ts", "utf8");
    const build = fs.readFileSync("web/scripts/build.mjs", "utf8");
    expect(screen).not.toContain('onClick: addThreeTestScene }, "Three.js Test"');
    expect(screen).toContain('h(ThreeTestScene, {})');
    expect(screen).toContain('api("/board/test-scene"');
    expect(screen).toContain('"preview-placement-" + crypto.randomUUID()');
    expect(screen).toContain('kind: "frame", storage: "preview", revision: 0,\n          properties: {}');
    expect(demo).toContain('mountThreeTestScene(canvas.current)');
    expect(demo).toContain('h("canvas"');
    expect(demo).not.toContain("new THREE.WebGLRenderer");
    expect(runtime).toContain("new THREE.WebGLRenderer");
    expect(runtime).toContain("renderer.dispose()");
    expect(runtime).toContain("observer?.disconnect()");
    expect(demo).not.toMatch(/h\(["']iframe|innerHTML|eval\(|new Function/);
    expect(runtime).not.toMatch(/innerHTML|eval\(|new Function/);
    expect(web).toContain('/amb/static/lib/codraw-three-test.js');
    expect(web).toContain('codrawKit()');
    expect(build).toContain('await writeFile(runtimePath, testRuntime)');
    const pinned = "three@0.186.1/build/three.module.js";
    expect(runtime).toContain(pinned);
    expect(starter).toContain(pinned);
  });

  it("renders the minimal fixed reference header over a full-window canvas", () => {
    const main = fs.readFileSync(path.resolve("web/ui/main.js"), "utf8");
    const screen = fs.readFileSync(path.resolve("web/ui/screens/board.js"), "utf8");
    const css = fs.readFileSync(path.resolve("web/ui/css/board.css"), "utf8");
    expect(main).toContain('view === "board" ? " board-fullscreen" : ""');
    expect(screen).toContain('class: "board-stage"');
    expect(screen).toContain('onPointerDownCapture: onTouchDownCapture');
    expect(screen).toContain('visible.map(item => h(BoardNode');
    expect(screen).toContain('h("header", { class: "board-chrome"');
    expect(screen).toContain('h(ReferenceSidebarTrigger, {');
    expect(screen).not.toContain('h("aside"');
    expect((screen.match(/h\("button"/g) || []).length).toBe(3);
    expect(screen).not.toContain('class: "board-stage-controls"');
    expect(screen).not.toContain('class: "board-assets"');
    expect(screen).not.toContain('class: "board-header"');
    expect(screen).not.toContain('class: "board-preview-note"');
    expect(screen).toContain('selected && h("div", {');
    expect(screen).toContain('class: "board-resize-handle"');
    expect(screen).toContain("void loadMore()");
    expect(css).toContain('.app.board-fullscreen > .side');
    expect(css).toContain('.app.board-fullscreen > .main');
    expect(css).toContain('.app.board-fullscreen .board-stage {');
    expect(css).toContain("height: 100dvh");
    expect(css).toContain("border-radius: 0");
    expect(css).toContain("min-height: 0");
  });

  it("matches reference: site menu beside file name, right selection/add, no logo or comments", () => {
    const screen = fs.readFileSync(path.resolve("web/ui/screens/board.js"), "utf8");
    const shell = fs.readFileSync(path.resolve("web/ui/main.js"), "utf8");
    const css = fs.readFileSync(path.resolve("web/ui/css/board.css"), "utf8");
    const header = screen.slice(screen.indexOf('h("header", { class: "board-chrome"'),
      screen.indexOf('    // The same fullscreen canvas'));
    expect(header).toContain('class: "board-chrome-start"');
    expect(header).toContain('h(ReferenceSidebarTrigger, {');
    expect(header).toContain('class: "board-chrome-button board-file-menu"');
    expect(header).toContain('class: "board-chrome-end"');
    expect(header).toContain('class: "board-chrome-button board-tool-menu"');
    expect(header).toContain('class: "board-chrome-button board-add-menu"');
    expect(header.indexOf("h(ReferenceSidebarTrigger")).toBeLessThan(header.indexOf("board-file-menu"));
    expect(header.indexOf("board-file-menu")).toBeLessThan(header.indexOf("board-tool-menu"));
    expect(header.indexOf("board-tool-menu")).toBeLessThan(header.indexOf("board-add-menu"));
    expect(header).not.toContain("Guest Project");
    expect(header).not.toContain("Comment");
    expect(header).not.toContain("brand");
    expect(header).not.toContain("M3 4.5h10M3 8h10M3 11.5h10");
    expect(screen).toContain('const fileName = currentFileAsset?.name || "Untitled file"');
    expect(screen).toContain('import { Icon, Menu } from "../components/ui.js"');
    expect(screen).toContain('onSelect: addFrame');
    expect(screen).toContain('onSelect: addThreeTestScene');
    expect(screen).toContain('onSelect: () => addAsset(asset)');
    // The site's existing mounted Sidebar is the single navigation owner.
    // The Board header must not clone a second list of navigation routes.
    expect(screen).not.toContain('{ label: "Chat", icon: "chat"');
    expect(screen).not.toContain('onSelect: onOpenChat');
    expect(screen).not.toContain('onSelect: onOpenLibrary');
    expect(screen).toContain('import { ReferenceSidebarTrigger } from "./sidebar.js"');
    expect(screen).toContain('onClick: () => { setOpenMenu(""); onToggleSiteMenu?.(); }');
    const sidebar = fs.readFileSync(path.resolve("web/ui/screens/sidebar.js"), "utf8");
    expect(sidebar).toContain("export function ReferenceSidebarTrigger({ collapsed = false, onClick })");
    expect(sidebar).toContain('class="side-ref-toggle" data-slot="sidebar-trigger"');
    expect(sidebar).toContain('aria-controls="dotg-sidebar"');
    expect(css).toContain('.app.board-fullscreen .board-chrome .side-ref-toggle');
    expect(css).toContain('flex: 0 0 28px; width: 28px; height: 28px;');
    expect(css).toContain('color: #f2f2f4; background: transparent;');
    expect(shell).toContain('siteMenuOpen=${boardSiteMenuOpen} onToggleSiteMenu=${toggleBoardSiteMenu}');
    expect(shell).toContain('collapsed=${view === "board" ? !boardSiteMenuOpen : sideOff}');
    expect(shell).toContain('onToggleSide=${view === "board" ? toggleBoardSiteMenu : toggleSide}');
    expect(shell).toContain('board-site-menu-scrim');
    expect(css).toContain('.app.board-fullscreen.board-site-menu-open > .side');
    expect(css).toContain('color: #f2f2f4; background: transparent;');
    expect(css).toContain('border: 0; box-shadow: none; backdrop-filter: none;');
    expect(css).not.toContain('color: #f2f2f4; background: #151517;');
    expect(css).toContain('.app.board-fullscreen .board-chrome {');
    expect(css).toContain('position: absolute; z-index: 20; inset: 0 0 auto;');
    expect(css).toContain('height: 44px');
    expect(css).toContain('.app.board-fullscreen .board-stage {');
  });

  it("draws a constant-screen-width frame using the existing selected node only", () => {
    const screen = fs.readFileSync(path.resolve("web/ui/screens/board.js"), "utf8");
    const css = fs.readFileSync(path.resolve("web/ui/css/board.css"), "utf8");
    expect(screen).toContain('class: "board-node" + (selected ? " is-selected" : "")');
    expect(screen).toContain("selected: selected.includes(item.id)");
    expect(screen).toContain('"--board-selection-width": (2 / view.zoom) + "px"');
    expect(screen).toContain('"--board-selection-inset": (-3 / view.zoom) + "px"');
    expect(css).toMatch(/\.board-node\.is-selected::after\s*\{[\s\S]*?pointer-events:\s*none;/);
    expect(css).toContain("border: var(--board-selection-width, 2px) solid");
    expect(css).toContain("inset: var(--board-selection-inset, -3px)");
    expect(css).toContain(".board-node.is-selected .board-resize-handle { z-index: 1; }");
  });
});
