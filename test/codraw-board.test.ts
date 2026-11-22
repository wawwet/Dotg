import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Library } from "../src/library/Library.js";
import { Session } from "../src/session/session.js";
import { Board } from "../src/workspace/board/board.js";
import { Frames, frameToolSources } from "../src/workspace/frames.js";
import { drawingTools } from "../src/tools/drawing/index.js";
import { codrawFrameTools } from "../src/codraw/frames.js";
import { boardRoutes } from "../web/src/routes/board.js";
import type { WebContext } from "../web/src/http.js";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const f of cleanup.splice(0)) f(); });

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-codraw-frames-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const conversation = store.ensureConversation("one", "web", "console", "Studio");
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, refs, workspace);
  const session = new Session(store, synapse);
  const board = new Board(store, synapse, session, library);
  const frames = new Frames(board, library, synapse,
    frameToolSources(drawingTools(library, synapse), codrawFrameTools(library)));
  cleanup.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });

  function createScene() {
    const rel = "codraw/" + session.current("one", conversation.id).id.slice(2) + "/" + randomUUID();
    function file(name: string, bytes: string) {
      const abs = path.join(workspace("one"), rel, name);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, bytes);
      return abs;
    }
    file("film.html", "<html>script is never evaluated in UI</html>");
    file("STATE.md", "Production state only");
    const source = library.index("one", rel + "/film.html")!;
    library.index("one", rel + "/STATE.md");
    const scene = library.createAsset("one", {
      name: "Codraw scene", kind: "scene",
      sourceUnitId: source.unitId, properties: {
        engine: "codraw", mode: "quick", projectPath: rel,
        sourcePath: rel + "/film.html", statePath: rel + "/STATE.md",
      },
    });
    const placement = board.add("one", conversation.id, scene.id,
      { x: 0, y: 0, width: 640, height: 400, zIndex: 0 });
    return { rel, scene, placement, file };
  }

  const route = boardRoutes({ app: { store, board, library, frames } } as unknown as WebContext);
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
    await route(req, res, url,
      url.pathname.slice("/amb/api/".length).split("/").filter(Boolean), pathname, method);
    return { status, data: payload ? JSON.parse(payload) : null };
  }
  return { store, library, session, board, frames, conversation, createScene, request };
}

describe("Codraw on the canonical Board/Frames host", () => {
  it("discovers a Codraw read capability without loading a second runtime", async () => {
    const { frames, conversation, createScene } = fixture();
    const { placement } = createScene();
    const scope = { botId: "one", conversationId: conversation.id, placementId: placement.id };
    expect(frames.describe(scope)).toMatchObject({
      assetUnitId: placement.resourceUnitId, contentKind: "scene",
      tools: [{ id: "codraw.preview", runtime: "codraw", category: "read",
        status: "available", capabilities: ["codraw.media.list"] }],
    });
    expect(frames.describe(scope).tools[0].status).toBe("available");
    await frames.invoke({ ...scope, capability: "codraw.media.list" }, {});
    expect(frames.describe(scope).tools[0].status).toBe("active");
    await frames.release(scope);
    expect(frames.describe(scope).tools[0].status).toBe("available");
  });

  it("retains the original drawing tool while mounting Codraw through the same Frames instance", () => {
    const { library, board, frames, conversation } = fixture();
    const drawing = library.createAsset("one", {
      kind: "frame", name: "2D drawing",
      properties: { contentKind: "2d", width: 400, height: 240 },
    });
    const placement = board.add("one", conversation.id, drawing.id,
      { x: 10, y: 10, width: 400, height: 240, zIndex: 1 });
    expect(frames.describe({ botId: "one", conversationId: conversation.id,
      placementId: placement.id }).tools).toMatchObject([
      { id: "draw.brush", capabilities: ["draw.stroke"], status: "available" },
    ]);
  });

  it("indexes rendered media through the original Library; video and stills remain owner-backed", async () => {
    const { frames, library, conversation, createScene, request } = fixture();
    const { placement, file } = createScene();
    file("renders/film-v1.mp4", "video bytes");
    file("review/stills/0001.png", "image 1");
    file("review/stills/0002.png", "image 2");
    file("renders/unsafe.html", "<script>not served</script>");
    const scope = { botId: "one", conversationId: conversation.id, placementId: placement.id };
    const listed = await frames.invoke({ ...scope, capability: "codraw.media.list" }, { limit: 3 })
      as { items: Array<{ id: string; kind: string; name: string }> };
    expect(listed.items).toHaveLength(3);
    expect(listed.items[0].kind).toBe("video");
    expect(listed.items.map(i => i.name)).toEqual(expect.arrayContaining([
      "renders/film-v1.mp4", "review/stills/0001.png", "review/stills/0002.png",
    ]));
    expect(listed.items.every(i => !!library.getAsset(i.id, "one"))).toBe(true);
    expect(library.listAssets({ botId: "two" }).items).toHaveLength(0);
    await expect(frames.invoke({ ...scope, capability: "codraw.media.list" },
      { limit: 1000 })).rejects.toThrow("invalid preview limit");
    await expect(frames.invoke({ ...scope, capability: "codraw.media.list" },
      { path: "../other" })).rejects.toThrow("invalid preview");
    expect(() => frames.describe({ ...scope, botId: "two" })).toThrow("unavailable placement");
    const endpoint = await request("GET", "/board/frames/" + placement.id +
      "?bot=one&conversation=" + encodeURIComponent(conversation.id));
    expect(endpoint.status).toBe(200);
    expect(endpoint.data.items[0].id).toBe(listed.items[0].id);
    await expect(request("GET", "/board/frames/" + placement.id + "?bot=two&conversation=" +
      encodeURIComponent(conversation.id))).rejects.toThrow("Conversation not found");
    const released = await request("POST", "/board/frames/" + placement.id + "/release",
      { botId: "one", conversationId: conversation.id });
    expect(released).toMatchObject({ status: 200, data: { ok: true } });
  });

  it("does not retain preview privileges after the canonical source file is revoked", async () => {
    const { frames, library, conversation, createScene } = fixture();
    const { placement, rel } = createScene();
    const scope = { botId: "one", conversationId: conversation.id, placementId: placement.id };
    const source = library.resolve("one", rel + "/film.html")!;
    fs.unlinkSync(source.absolute);
    expect(frames.describe(scope).tools).toEqual([]);
    await expect(frames.invoke({ ...scope, capability: "codraw.media.list" }, {}))
      .rejects.toThrow("unavailable");
  });

  it("uses native Canvas/video and existing Library file serving, never executable HTML or an iframe", () => {
    const ui = fs.readFileSync("web/ui/components/codraw-preview.js", "utf8");
    const boardUi = fs.readFileSync("web/ui/screens/board.js", "utf8");
    const route = fs.readFileSync("web/src/routes/board.ts", "utf8");
    expect(ui).toContain('h("canvas"');
    expect(ui).toContain('h("video"');
    expect(ui).toContain("libraryFileUrl");
    expect(ui).not.toMatch(/h\(["\x27]iframe|innerHTML|eval\(|new Function/);
    expect(boardUi).toContain('h(CodrawPreview,');
    expect(route).toContain('capability: "codraw.media.list"');
    expect(fs.readFileSync("web/ui/main.js", "utf8")).toContain("initialConversationId");
  });
});
