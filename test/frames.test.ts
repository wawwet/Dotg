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
import { Frames, type FrameTool, type FrameToolSource } from "../src/workspace/frames.js";

const closed: Array<() => void> = [];
afterEach(() => { for (const close of closed.splice(0)) close(); });

const brush: FrameTool = {
  id: "draw.brush", version: 1, capabilities: ["draw.stroke"],
  accepts: ["2d", "image"], runtime: "canvas2d", category: "write",
  inputSchema: { type: "object", required: ["points"] },
};
const orbit: FrameTool = {
  id: "scene.orbit", version: 1, capabilities: ["3d.camera.orbit"],
  accepts: ["3d"], runtime: "three", category: "write",
  inputSchema: { type: "object", required: ["angle"] },
};

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-frames-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, refs, workspace);
  const session = new Session(store, synapse);
  const board = new Board(store, synapse, session, library);
  const metrics = { mounted: 0, released: 0, invoked: 0 };
  const switches = { allowed: true, three: true };
  let descriptors: FrameTool[] = [brush, orbit];
  const source: FrameToolSource = {
    list: () => descriptors,
    supports: (_target, tool) => tool.runtime !== "three" || switches.three,
    allow: () => switches.allowed,
    mount: async (target, tool) => {
      metrics.mounted++;
      return {
        invoke: async (capability, input) => {
          metrics.invoked++;
          return { tool: tool.id, capability, input, placementId: target.placement.id };
        },
        release: async () => { metrics.released++; },
      };
    },
    validate: (_target, tool, _capability, input) => {
      if (!input || typeof input !== "object" ||
          !(tool.id === "draw.brush" ? "points" in input : "angle" in input))
        throw new Error("Tool owner: invalid input");
    },
  };
  const frames = new Frames(board, library, synapse, source);
  function place(contentKind: string, capabilities: string[], x = 0) {
    const asset = library.createAsset("one", {
      name: contentKind, kind: "frame", capabilities, properties: { contentKind },
    });
    const placement = board.add("one", "one:web:console", asset.id,
      { x, y: 0, width: 300, height: 200, zIndex: 0 });
    const scope = { botId: "one", conversationId: "one:web:console", placementId: placement.id };
    return { asset, placement, scope };
  }
  closed.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, workspace, store, library, board, frames, metrics, switches, place,
    setTools(tools: FrameTool[]) { descriptors = tools; } };
}

describe("Frames capability contract over canonical Board/Library/Meta/Synapse", () => {
  it("auto-discovers compatible 2D tools with an empty asset capability list, then activates lazily", async () => {
    const { frames, place, metrics } = setup();
    const { scope } = place("2d", []);
    const initial = frames.describe(scope);
    expect(initial.contentKind).toBe("2d");
    expect(initial.tools).toMatchObject([{ id: "draw.brush", status: "available",
      capabilities: ["draw.stroke"], category: "write" }]);
    expect(metrics.mounted).toBe(0);
    const request = { ...scope, capability: "draw.stroke" };
    expect(frames.resolve(request).tool.id).toBe("draw.brush");
    expect(await frames.invoke(request, { points: [[1, 2]] })).toMatchObject({
      tool: "draw.brush", capability: "draw.stroke", placementId: scope.placementId,
    });
    expect(metrics.mounted).toBe(1);
    expect(frames.describe(scope).tools[0].status).toBe("active");
    await frames.invoke(request, { points: [[3, 4]] });
    expect(metrics.mounted).toBe(1);
    await frames.release(scope);
    expect(metrics.released).toBe(1);
    expect(frames.describe(scope).tools[0].status).toBe("available");
  });

  it("discovers a newly supplied tool for existing assets without editing their capabilities", () => {
    const { frames, place, setTools, metrics } = setup();
    const { scope, asset } = place("2d", []);
    setTools([]);
    expect(frames.describe(scope).tools).toEqual([]);
    setTools([brush]);
    expect(frames.describe(scope).tools).toMatchObject([
      { id: "draw.brush", status: "available", capabilities: ["draw.stroke"] },
    ]);
    expect(frames.resolve({ ...scope, capability: "draw.stroke" }).tool.id).toBe("draw.brush");
    expect(asset.capabilities).toEqual([]);
    expect(metrics.mounted).toBe(0);
  });

  it("makes runtime support and explicit authorization separate from the asset's declaration", async () => {
    const { frames, place, switches, metrics } = setup();
    const { scope } = place("3d", []);
    switches.three = false;
    expect(frames.describe(scope).tools).toMatchObject([{ id: "scene.orbit", status: "unavailable" }]);
    expect(() => frames.resolve({ ...scope, capability: "3d.camera.orbit" })).toThrow("unavailable");
    switches.three = true;
    expect(frames.describe(scope).tools[0].status).toBe("available");
    switches.allowed = false;
    expect(frames.describe(scope).tools).toEqual([]);
    await expect(frames.invoke({ ...scope, capability: "3d.camera.orbit" }, { angle: 45 }))
      .rejects.toThrow("unauthorized");
    expect(metrics.mounted).toBe(0);
  });

  it("validates input before mounting; never trusts another bot's placements", async () => {
    const { frames, place, metrics } = setup();
    const { scope } = place("2d", ["draw.stroke"]);
    await expect(frames.invoke({ ...scope, capability: "draw.stroke" }, { invalid: true }))
      .rejects.toThrow("invalid input");
    expect(metrics.mounted).toBe(0);
    const foreignScope = { ...scope, botId: "two", conversationId: "two:web:console" };
    expect(() => frames.describe(foreignScope)).toThrow("unavailable placement");
    expect(() => frames.resolve({ ...foreignScope, capability: "draw.stroke" }))
      .toThrow("unavailable placement");
  });

  it("uses separate transient mounts for two placements of one canonical asset", async () => {
    const { frames, place, board, metrics } = setup();
    const first = place("2d", ["draw.stroke"]);
    const second = board.add("one", "one:web:console", first.asset.id,
      { x: 500, y: 0, width: 300, height: 200, zIndex: 1 });
    const secondScope = { ...first.scope, placementId: second.id };
    await frames.activate({ ...first.scope, capability: "draw.stroke" });
    await frames.activate({ ...secondScope, capability: "draw.stroke" });
    expect(metrics.mounted).toBe(2);
    await frames.release(first.scope);
    expect(metrics.released).toBe(1);
    expect(frames.describe(secondScope).tools[0].status).toBe("active");
    await frames.release(secondScope);
    expect(metrics.released).toBe(2);
  });

  it("invalidates a tool mount after the canonical asset revision changes", async () => {
    const { frames, library, place, metrics } = setup();
    const { scope, asset } = place("2d", ["draw.stroke"]);
    await frames.activate({ ...scope, capability: "draw.stroke" });
    expect(metrics.mounted).toBe(1);
    library.updateAsset(asset.id, "one", { name: "Updated frame" }, asset.revision!);
    expect(frames.describe(scope).tools[0].status).toBe("available");
    await frames.activate({ ...scope, capability: "draw.stroke" });
    expect(metrics.mounted).toBe(2);
    expect(metrics.released).toBe(1);
    await frames.release(scope);
  });

  it("rejects ambiguous capability resolution, duplicate IDs and tools absent from their owner", () => {
    const { frames, place, setTools } = setup();
    const { scope } = place("2d", ["draw.stroke"]);
    setTools([brush, { ...brush, id: "draw.pen" }]);
    expect(() => frames.resolve({ ...scope, capability: "draw.stroke" })).toThrow("ambiguous capability");
    expect(frames.resolve({ ...scope, capability: "draw.stroke", toolId: "draw.pen" }).tool.id)
      .toBe("draw.pen");
    setTools([brush, brush]);
    expect(() => frames.describe(scope)).toThrow("ambiguous tool ID");
    setTools([brush]);
    const { scope: noManualList } = place("2d", []);
    expect(frames.describe(noManualList).tools).toMatchObject([{ id: "draw.brush" }]);
    setTools([]);
    expect(frames.describe(noManualList).tools).toEqual([]);
    expect(() => frames.resolve({ ...noManualList, capability: "draw.stroke" })).toThrow("unavailable");
  });

  it("does not treat old asset capability hints as a tool allowlist", () => {
    const { frames, place } = setup();
    const { scope } = place("2d", ["2d.preview"]);
    // The asset has an unrelated hint; the tool owner controls discoverability.
    expect(frames.describe(scope).tools).toMatchObject([
      { id: "draw.brush", capabilities: ["draw.stroke"], status: "available" },
    ]);
    expect(frames.resolve({ ...scope, capability: "draw.stroke" }).tool.id)
      .toBe("draw.brush");
    expect(() => frames.resolve({ ...scope, capability: "3d.camera.orbit" }))
      .toThrow("unavailable");
  });

  it("recovers file-backed assets by Unit without a shadow catalog or pagination", () => {
    const { frames, library, board, workspace } = setup();
    const filename = path.join(workspace("one"), "media", "real.png");
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, "real bytes");
    const image = library.index("one", "media/real.png")!;
    const placement = board.add("one", "one:web:console", image.id,
      { x: 10, y: 20, width: 120, height: 100, zIndex: 0 });
    expect(library.assetForUnit("one", image.unitId)?.id).toBe(image.id);
    const scope = { botId: "one", conversationId: "one:web:console", placementId: placement.id };
    // A real Library file has no manually registered capabilities, yet the
    // owner-advertised brush can still be discovered (no runtime is mounted).
    expect(library.assetForUnit("one", image.unitId)?.capabilities).toEqual([]);
    expect(frames.describe(scope)).toMatchObject({
      contentKind: "image", assetUnitId: image.unitId,
      tools: [{ id: "draw.brush", status: "available", capabilities: ["draw.stroke"] }],
    });
    expect(frames.resolve({ ...scope, capability: "draw.stroke" }).tool.id).toBe("draw.brush");
    expect(library.assetForUnit("two", image.unitId)).toBeUndefined();
  });
});
