import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
import { brush, paintStrokes, readStrokes, type BrushCanvas } from "../src/tools/drawing/brush.js";

const clean: Array<() => void> = [];
afterEach(() => { for (const fn of clean.splice(0)) fn(); });

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-brush-"));
  const workspace = (bot: string) => path.join(root, "workspaces", bot);
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, refs, workspace);
  const board = new Board(store, synapse, new Session(store, synapse), library);
  const frames = new Frames(board, library, synapse, drawingTools(library, synapse));
  const frame = library.createAsset("one", {
    kind: "frame", name: "2D artwork",
    properties: { contentKind: "2d", width: 640, height: 480 },
  });
  const placement = board.add("one", "one:web:console", frame.id,
    { x: 100, y: 200, width: 300, height: 210, zIndex: 0 });
  const scope = { botId: "one", conversationId: "one:web:console", placementId: placement.id };
  clean.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, workspace, store, library, board, frames, frame, placement, scope };
}

function draw(expectedRevision: number, points: number[][] = [[10, 20], [40, 50]]) {
  return { expectedRevision, points, color: "#1288CC", size: 8, opacity: 0.7 };
}

describe("real Brush tool on the canonical 2D Frame", () => {
  it("discovers without asset capability hints and persists a drawable stroke through Frames.invoke", async () => {
    const { frames, frame, library, board, scope, placement } = setup();
    expect(frame.capabilities).toEqual([]);
    expect(frames.describe(scope).tools).toMatchObject([
      { id: "draw.brush", status: "available", capabilities: ["draw.stroke"] },
    ]);
    const request = { ...scope, capability: "draw.stroke" };
    const output = await frames.invoke(request, draw(frame.revision!));
    expect(output).toMatchObject({ assetUnitId: frame.unitId, revision: frame.revision! + 1, strokes: 1 });
    const saved = library.getAsset(frame.id, "one")!;
    expect(readStrokes(saved.properties)).toEqual([{
      points: [10, 20, 40, 50], color: "#1288CC", size: 8, opacity: 0.7,
    }]);
    // A stroke edits content, not the Board's placement geometry/revision.
    expect(board.get("one", scope.conversationId, placement.id)).toEqual(placement);
    expect(frames.describe(scope).tools[0].status).toBe("available");
    await frames.invoke(request, draw(saved.revision!, [[25, 30]]));
    const newest = library.getAsset(frame.id, "one")!;
    expect(readStrokes(newest.properties)).toHaveLength(2);
    expect(frames.describe(scope).tools[0].status).toBe("available");
    await frames.release(scope);
  });

  it("denies stale writes and invalid inputs without mounting or touching the asset", async () => {
    const { frames, frame, library, scope } = setup();
    const request = { ...scope, capability: "draw.stroke" };
    for (const input of [
      draw(frame.revision!, [[641, 0]]),
      draw(frame.revision!, [[1, 2], [-1, 5]]),
      { ...draw(frame.revision!), color: "red" },
      { ...draw(frame.revision!), size: 0 },
      { ...draw(frame.revision!), points: [[Number.NaN, 0]] },
      { ...draw(frame.revision!), extra: "unsafe" },
    ]) await expect(frames.invoke(request, input)).rejects.toThrow("Brush:");
    expect(library.getAsset(frame.id, "one")?.revision).toBe(frame.revision);
    await frames.invoke(request, draw(frame.revision!));
    await expect(frames.invoke(request, draw(frame.revision!))).rejects.toThrow("stale");
    expect(readStrokes(library.getAsset(frame.id, "one")!.properties)).toHaveLength(1);
    await frames.release(scope);
  });

  it("keeps file images immutable and prevents foreign bot access", async () => {
    const { frames, library, board, workspace, scope, frame } = setup();
    const file = path.join(workspace("one"), "media", "reference.png");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "original image bytes");
    const image = library.index("one", "media/reference.png")!;
    const placement = board.add("one", scope.conversationId, image.id,
      { x: 0, y: 0, width: 200, height: 150, zIndex: 1 });
    const imageScope = { ...scope, placementId: placement.id };
    expect(frames.describe(imageScope).tools).toEqual([]);
    await expect(frames.invoke({ ...imageScope, capability: "draw.stroke" }, draw(0)))
      .rejects.toThrow("unavailable");
    expect(fs.readFileSync(file, "utf8")).toBe("original image bytes");
    expect(() => frames.describe({
      botId: "two", conversationId: "two:web:console", placementId: scope.placementId,
    })).toThrow("unavailable");
    expect(library.getAsset(frame.id, "two")).toBeUndefined();
  });

  it("fails closed for a 2D frame without intrinsic dimensions or with corrupt strokes", () => {
    const { frames, library, board, scope } = setup();
    const noSize = library.createAsset("one", {
      kind: "frame", name: "Incomplete", properties: { contentKind: "2d" },
    });
    const placement = board.add("one", scope.conversationId, noSize.id,
      { x: 0, y: 0, width: 300, height: 200, zIndex: 2 });
    const missingSize = { ...scope, placementId: placement.id };
    expect(frames.describe(missingSize).tools).toMatchObject([
      { id: "draw.brush", status: "unavailable" },
    ]);
    expect(() => frames.resolve({ ...missingSize, capability: "draw.stroke" })).toThrow("unavailable");
    library.updateAsset(noSize.id, "one", {
      properties: { contentKind: "2d", width: 640, height: 480, drawing: { version: 77 } },
    }, noSize.revision!);
    expect(frames.describe(missingSize).tools).toMatchObject([
      { id: "draw.brush", status: "unavailable" },
    ]);
  });

  it("rejects a frame that changes away from 2D after the tool was activated", async () => {
    const { frames, library, scope, frame } = setup();
    await frames.activate({ ...scope, capability: "draw.stroke" });
    const changed = library.updateAsset(frame.id, "one", {
      properties: { ...frame.properties, contentKind: "3d" },
    }, frame.revision!);
    expect(frames.describe(scope).tools).toEqual([]);
    await expect(frames.invoke(
      { ...scope, capability: "draw.stroke" }, draw(changed.revision!),
    )).rejects.toThrow("unavailable");
    await frames.release(scope);
    expect(library.getAsset(frame.id, "one")?.properties.contentKind).toBe("3d");
  });

  it("shares original asset strokes between placements, not duplicated copies", async () => {
    const { frames, library, board, frame, scope } = setup();
    const other = board.add("one", scope.conversationId, frame.id,
      { x: 800, y: 0, width: 200, height: 200, zIndex: 1 });
    await frames.invoke({ ...scope, capability: "draw.stroke" }, draw(frame.revision!));
    expect(frames.describe({ ...scope, placementId: other.id }).assetUnitId).toBe(frame.unitId);
    expect(readStrokes(library.getAsset(frame.id, "one")!.properties)).toHaveLength(1);
    await frames.release(scope);
  });

  it("draws actual line segments and single-point dots on a Canvas2D context", () => {
    const events: string[] = [];
    const ctx = {
      strokeStyle: "", fillStyle: "", lineWidth: 0, globalAlpha: 1,
      lineCap: "butt" as CanvasLineCap, lineJoin: "miter" as CanvasLineJoin,
      save: () => { events.push("save"); },
      restore: () => { events.push("restore"); },
      beginPath: () => { events.push("begin"); },
      moveTo: (x: number, y: number) => { events.push(`move:${x},${y}`); },
      lineTo: (x: number, y: number) => { events.push(`line:${x},${y}`); },
      arc: (x: number, y: number, radius: number) => { events.push(`dot:${x},${y},${radius}`); },
      stroke: () => { events.push("stroke"); },
      fill: () => { events.push("fill"); },
    } satisfies BrushCanvas;
    paintStrokes(ctx, [
      { points: [10, 20, 40, 50], color: "#1288CC", size: 8, opacity: 0.7 },
      { points: [25, 30], color: "#112233", size: 10, opacity: 1 },
    ]);
    expect(events).toContain("move:10,20");
    expect(events).toContain("line:40,50");
    expect(events).toContain("stroke");
    expect(events).toContain("dot:25,30,5");
    expect(events).toContain("fill");
    expect(events.filter(x => x === "restore")).toHaveLength(2);
  });

  it("registers the real owner in App, not in a hard-coded Frames catalogue", () => {
    const app = fs.readFileSync(path.join(process.cwd(), "src", "app.ts"), "utf8");
    expect(app).toContain('import { drawingTools } from "./tools/drawing/index.js";');
    expect(app).toContain("this.frames = new Frames(");
    expect(app).toContain("drawingTools(this.library, this.synapse)");
    expect(brush.accepts).toEqual(["2d"]);
  });
});
