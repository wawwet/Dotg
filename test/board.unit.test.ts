import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse, synapseActor } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Session } from "../src/session/session.js";
import { Library } from "../src/library/Library.js";
import { Board } from "../src/workspace/board/board.js";
import { worldToScreen, screenToWorld, viewport, panBy, zoomTo, zoomBy, visibleBounds, intersects } from "../src/workspace/board/viewport.js";
import { beginInteraction, updateInteraction, finishInteraction, select } from "../src/workspace/board/interaction.js";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const fn of cleanup.splice(0)) fn(); });

function fixture(persistent = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-board-"));
  const database = persistent ? path.join(root, "meta.db") : ":memory:";
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const connections: Store[] = [];
  const make = () => {
    const store = new Store(database);
    connections.push(store);
    const synapse = new Synapse(new Meta(store));
    const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
    const library = new Library(store, refs, workspace);
    const session = new Session(store, synapse);
    const board = new Board(store, synapse, session, library);
    return { store, synapse, library, session, board };
  };
  const app = make();
  app.store.createBot({ id: "one", name: "One" });
  app.store.createBot({ id: "two", name: "Two" });
  const conversation = app.store.ensureConversation("one", "web", "main", "Board test");
  const other = app.store.ensureConversation("one", "web", "other", "Another session");
  cleanup.push(() => {
    for (const db of connections) try { db.close(); } catch { /* already closed */ }
    fs.rmSync(root, { recursive: true, force: true });
  });
  const file = (botId: string, rel: string) => {
    const absolute = path.join(workspace(botId), rel);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, "real asset bytes");
    return absolute;
  };
  return { ...app, make, conversation, other, file };
}

const place = { x: 100, y: -250, width: 800, height: 450, zIndex: 3 };

describe("Meta-backed infinite board", () => {
  it("materializes one board for one real session and binds it with the existing Session", () => {
    const { board, conversation, session, store } = fixture();
    expect(board.current("one", conversation.id)).toBeUndefined();
    const first = board.ensure("one", conversation.id);
    expect(board.ensure("one", conversation.id)).toEqual(first);
    expect(board.current("one", conversation.id)).toEqual(first);
    expect(session.resources("one", conversation.id)).toEqual([{
      unitId: first.id, owner: "workspace", entityId: "one:" + first.sessionId, kind: "board",
    }]);
    const unit = store.graph.unit(first.id, synapseActor("one"));
    expect(unit?.facets["workspace-board"]?.data).toMatchObject({
      conversationId: conversation.id, sessionId: first.sessionId,
    });
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM meta_units WHERE id = ?").get(first.id))
      .toMatchObject({ n: 1 });
  });

  it("places a single file asset several times without copying content or creating another graph", () => {
    const { board, library, file, conversation, store } = fixture();
    const absolute = file("one", "media/shot.png");
    const source = library.index("one", "media/shot.png")!;
    const a = board.add("one", conversation.id, source.id, place);
    const b = board.add("one", conversation.id, source.id, { ...place, x: -500, zIndex: 1 });
    expect(a.id).not.toBe(b.id);
    expect(a.resourceUnitId).toBe(source.unitId);
    expect(b.resourceUnitId).toBe(source.unitId);
    expect(board.list("one", conversation.id).map(item => item.id)).toEqual([b.id, a.id]);
    expect(board.list("one", conversation.id, 1, 0).map(item => item.id)).toEqual([b.id]);
    expect(board.list("one", conversation.id, 1, 1).map(item => item.id)).toEqual([a.id]);
    const changed = board.update("one", conversation.id, a.id, { x: -10, width: 900 }, a.revision);
    expect(changed).toMatchObject({ x: -10, width: 900, height: 450, zIndex: 3, revision: a.revision + 1 });
    expect(() => board.update("one", conversation.id, a.id, { x: 0 }, a.revision)).toThrow("stale");
    expect(fs.readFileSync(absolute, "utf8")).toBe("real asset bytes");
    board.remove("one", conversation.id, b.id, b.revision);
    expect(board.list("one", conversation.id).map(item => item.id)).toEqual([a.id]);
    expect(library.get(source.id)?.unitId).toBe(source.unitId);
    expect(store.graph.unit(b.id, synapseActor("one"))).toBeUndefined();
  });

  it("moves and deletes groups atomically without touching referenced Library sources", () => {
    const { board, library, conversation } = fixture();
    const source = library.createAsset("one", { name: "Scene", kind: "frame" });
    const a = board.add("one", conversation.id, source.id, place);
    const b = board.add("one", conversation.id, source.id, { ...place, x: 300 });
    const revisions = [
      { id: a.id, patch: { x: 50 }, expectedRevision: a.revision },
      { id: b.id, patch: { x: 350 }, expectedRevision: b.revision },
    ];
    expect(() => board.updateMany("one", conversation.id, [
      revisions[0], { ...revisions[1], expectedRevision: -1 },
    ])).toThrow("stale");
    const before = board.list("one", conversation.id);
    expect(before.find(item => item.id === a.id)?.x).toBe(100);
    expect(before.find(item => item.id === b.id)?.x).toBe(300);
    const moved = board.updateMany("one", conversation.id, revisions);
    expect(moved.map(item => item.x)).toEqual([50, 350]);
    expect(moved.map(item => item.revision)).toEqual([a.revision + 1, b.revision + 1]);
    expect(() => board.removeMany("one", conversation.id, [
      { id: a.id, expectedRevision: moved[0].revision },
      { id: b.id, expectedRevision: -1 },
    ])).toThrow("stale");
    expect(board.list("one", conversation.id)).toHaveLength(2);
    board.removeMany("one", conversation.id,
      moved.map(item => ({ id: item.id, expectedRevision: item.revision })));
    expect(board.list("one", conversation.id)).toHaveLength(0);
    expect(library.getAsset(source.id, "one")?.unitId).toBe(source.unitId);
  });

  it("keeps work scopes isolated across a real manual new-session boundary", () => {
    const { board, library, conversation, store } = fixture();
    const frame = library.createAsset("one", { name: "2D scene", kind: "frame",
      properties: { renderer: "svg" } });
    const initial = board.ensure("one", conversation.id);
    const placement = board.add("one", conversation.id, frame.id, place);
    store.setAgentSession(conversation.id, "one", "old-runtime");
    store.archiveSegment(conversation.id, "old-runtime", "manual", "new conversation", 100);
    store.clearAgentSession(conversation.id);
    const next = board.ensure("one", conversation.id);
    expect(next.id).not.toBe(initial.id);
    expect(board.current("one", conversation.id)?.id).toBe(next.id);
    expect(board.list("one", conversation.id)).toEqual([]);
    // Old work remains durable without being silently copied into the new session.
    expect(store.graph.unit(placement.id, synapseActor("one"))).toBeDefined();
  });

  it("accepts a 2D/3D frame via the identical Library asset and Synapse reference", () => {
    const { board, library, conversation } = fixture();
    const frame = library.createAsset("one", {
      name: "Cinematic scene", kind: "frame", capabilities: ["render", "camera"],
      properties: { renderer: "three", dimensions: [1920, 1080], duration: 20 },
    });
    const node = board.add("one", conversation.id, frame.id, { ...place, x: 250 });
    expect(node.resourceUnitId).toBe(frame.unitId);
    expect(board.list("one", conversation.id)).toHaveLength(1);
    board.remove("one", conversation.id, node.id, node.revision);
    expect(library.getAsset(frame.id, "one")?.kind).toBe("frame");
    expect(board.list("one", conversation.id)).toEqual([]);
  });

  it("rejects unauthorized sources, wrong conversations and invalid geometry", () => {
    const { board, library, file, conversation, other } = fixture();
    file("two", "media/private.png");
    const secret = library.index("two", "media/private.png")!;
    expect(() => board.add("one", conversation.id, secret.id, place)).toThrow("unavailable");
    expect(board.current("one", conversation.id)).toBeUndefined();
    expect(() => board.ensure("two", conversation.id)).toThrow("conversation");
    expect(() => board.add("one", conversation.id, "r:unknown", place)).toThrow("unavailable");
    expect(() => board.add("one", conversation.id, secret.id,
      { ...place, width: Number.NaN })).toThrow("geometry");
    const frame = library.createAsset("one", { name: "Frame", kind: "frame" });
    const node = board.add("one", conversation.id, frame.id, place);
    expect(() => board.update("one", other.id, node.id, { x: 1 }, node.revision)).toThrow("unavailable");
    expect(() => board.remove("one", other.id, node.id, node.revision)).toThrow("unavailable");
    expect(() => board.update("one", conversation.id, node.id, { height: 0 }, node.revision))
      .toThrow("geometry");
    expect(board.list("one", conversation.id)).toHaveLength(1);
  });

  it("hides revoked file resources and removes their spatial placements without touching bytes", () => {
    const { board, library, file, conversation, store } = fixture();
    const absolute = file("one", "media/temporary.png");
    const source = library.index("one", "media/temporary.png")!;
    const node = board.add("one", conversation.id, source.id, place);
    fs.unlinkSync(absolute);
    expect(board.list("one", conversation.id)).toEqual([]);
    board.remove("one", conversation.id, node.id, node.revision);
    expect(store.graph.unit(node.id, synapseActor("one"))).toBeUndefined();
  });

  it("restores the same board and placements from the canonical Meta SQLite on restart", () => {
    const { board, library, make, conversation, store } = fixture(true);
    const frame = library.createAsset("one", { name: "SVG motion", kind: "frame",
      properties: { renderer: "svg" } });
    const first = board.add("one", conversation.id, frame.id, place);
    const identity = board.current("one", conversation.id)!.id;
    store.close();
    const again = make();
    expect(again.board.current("one", conversation.id)?.id).toBe(identity);
    expect(again.board.list("one", conversation.id)).toMatchObject([first]);
    again.store.close();
  });
});

describe("pure board viewport", () => {
  it("transforms arbitrary world positions and keeps zoom centered on the cursor", () => {
    const initial = viewport({ offsetX: 80, offsetY: -40, zoom: 2 });
    const world = { x: -1000000, y: 2000000 };
    const screen = worldToScreen(initial, world);
    expect(screenToWorld(initial, screen)).toEqual(world);
    const anchor = { x: 140, y: 60 };
    const before = screenToWorld(initial, anchor);
    const next = zoomTo(initial, 6, anchor);
    expect(screenToWorld(next, anchor).x).toBeCloseTo(before.x);
    expect(screenToWorld(next, anchor).y).toBeCloseTo(before.y);
    expect(panBy(initial, 25, -15)).toMatchObject({ offsetX: 105, offsetY: -55, zoom: 2 });
    expect(zoomBy(initial, 0.00001, anchor).zoom).toBe(0.05);
    expect(zoomBy(initial, 100, anchor).zoom).toBe(16);
  });

  it("computes lazy visibility without allocating an infinite canvas", () => {
    const state = viewport();
    expect(visibleBounds(state, { width: 400, height: 300 }, 20))
      .toMatchObject({ x: -20, y: -20, width: 440, height: 340 });
    expect(intersects({ x: 0, y: 0, width: 10, height: 10 },
      { x: 9, y: 9, width: 10, height: 10 })).toBe(true);
    expect(intersects({ x: 0, y: 0, width: 10, height: 10 },
      { x: 10, y: 10, width: 10, height: 10 })).toBe(false);
    expect(() => viewport({ zoom: 0 })).toThrow();
    expect(() => visibleBounds(state, { width: 200, height: -1 })).toThrow();
  });
});

describe("stateless interaction previews", () => {
  it("hands frame-content input to the frame runtime and never starts a board drag", () => {
    expect(beginInteraction({ kind: "frame-content" }, { x: 0, y: 0 }, viewport())).toBeUndefined();
    expect(select([], "p:one")).toEqual(["p:one"]);
    expect(select(["p:one"], "p:one", "toggle")).toEqual([]);
    expect(select(["p:one"], "p:two", "add")).toEqual(["p:one", "p:two"]);
    expect(select(["p:one"], undefined)).toEqual([]);
  });

  it("calculates exact world-space moves, handle resizing and screen-space panning", () => {
    const state = viewport({ zoom: 2 });
    const drag = beginInteraction({ kind: "move", placementId: "p:one", rect: place },
      { x: 10, y: 20 }, state)!;
    expect(updateInteraction(drag, { x: 50, y: 60 })).toMatchObject({
      kind: "placement", placementId: "p:one",
      rect: { x: 120, y: -230, width: 800, height: 450 },
    });
    expect(finishInteraction(drag, { x: 50, y: 60 })).toEqual(updateInteraction(drag, { x: 50, y: 60 }));
    const resizing = beginInteraction({
      kind: "resize", placementId: "p:one", rect: place, handle: "nw",
    }, { x: 0, y: 0 }, state)!;
    expect(updateInteraction(resizing, { x: 20, y: 40 })).toMatchObject({
      rect: { x: 110, y: -230, width: 790, height: 430 },
    });
    expect(updateInteraction(resizing, { x: 99999, y: 99999 }).kind).toBe("placement");
    const pan = beginInteraction({ kind: "background" }, { x: 0, y: 0 }, state)!;
    expect(updateInteraction(pan, { x: 30, y: -20 })).toEqual({
      kind: "pan", viewport: { zoom: 2, offsetX: 30, offsetY: -20 },
    });
    expect(state).toEqual(viewport({ zoom: 2 }));
  });
});
