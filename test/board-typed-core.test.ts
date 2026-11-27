import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fromFloorplan } from "../src/workspace/board/board.js";
import { BoardNavigation } from "../src/workspace/board/navigation.js";
import { layoutGraph, routeEdge, resizedNode } from "../src/workspace/board/layout.js";
import { worldDelta, DRAG_THRESHOLD_PX } from "../src/workspace/board/interaction.js";
import { SIZES, GUTTER, NOTE_H, FOOT_H, TITLE2_H,
  floorplanPresentation } from "../src/workspace/board/cards.js";
import { MIN_ZOOM, MAX_ZOOM, zoomTransform, pinchPosition, pinchTransform,
  fitTransform, bringIntoView, centerOn, freeArea } from "../src/workspace/board/viewport.js";
import { connectionPath, connectionTone, roundedPath } from "../src/workspace/board/connections.js";

describe("free Board geometry, selection and gestures", () => {
  it("preserves original camera zoom, fit, pinch and visual styling reference", () => {
    const reference = readFileSync(new URL("../src/workspace/board/viewer.html", import.meta.url), "utf8");
    expect(reference).toContain("const SIZES = { node: [300, 128], dir: [272, 110]");
    expect(reference).toContain("const GUTTER = 28;");
    expect([MIN_ZOOM, MAX_ZOOM]).toEqual([0.08, 2.5]);
    const t = { x: 80, y: -40, k: 1.1 };
    expect(zoomTransform(t, 1.25, 200, 120).k).toBe(1.375);
    expect(zoomTransform(t, 100, 200, 120).k).toBe(MAX_ZOOM);
    expect(zoomTransform(t, 0.001, 200, 120).k).toBe(MIN_ZOOM);
    const stage = { left: 30, top: 20 };
    const pinch = { ...pinchPosition({ x: 130, y: 120 }, { x: 230, y: 120 }), t };
    expect(pinchTransform(pinch, pinchPosition({ x: 80, y: 150 }, { x: 280, y: 150 }), stage).k).toBe(2.2);
    const area = { x: 16, y: 72, w: 1100, h: 650 };
    expect(fitTransform({ x: 0, y: 0, w: 900, h: 500 }, area).k).toBeGreaterThan(0);
    expect(bringIntoView({ x: 0, y: 0, k: 1 },
      { x: 1000, y: 300, width: 300, height: 128 }, area).x).toBeLessThan(0);
    expect(centerOn({ x: 0, y: 0, k: 1 },
      { x: 0, y: 0, width: 200, height: 100 }, area).k).toBe(1);
    expect(freeArea(1100, 700, 64, 80, 360, 200, 72, true, false).x).toBe(16);
  });

  it("retains the complete reference card sizes and zoom-correct pointer deltas", () => {
    expect(SIZES.node).toEqual([300, 128]);
    expect([GUTTER, NOTE_H, FOOT_H, TITLE2_H]).toEqual([28, 64, 30, 10]);
    expect(DRAG_THRESHOLD_PX).toBe(4);
    expect(worldDelta(120, -40, 2)).toEqual({ x: 60, y: -20 });
  });

  it("never assigns new coordinates, snaps positions or imposes ordering", () => {
    const nodes = [
      { id: "a", label: "Agent", type: "node" as const, x: -320, y: 140 },
      { id: "b", label: "Output", type: "node" as const, x: 590, y: -25 },
    ];
    const edges = [{ id: "e", source: "a", target: "b" }];
    const result = layoutGraph(nodes, edges, floorplanPresentation.measure);
    expect(result.nodes).toMatchObject([
      { id: "a", x: -320, y: 140, width: 300 },
      { id: "b", x: 590, y: -25, width: 300 },
    ]);
    expect(nodes[0]).toEqual({ id: "a", label: "Agent", type: "node", x: -320, y: 140 });
    expect(result.bounds.x).toBe(-320);
    expect(result.bounds.y).toBe(-25);
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0].points.length).toBeGreaterThanOrEqual(2);
  });

  it("resizes arbitrary world-space elements from the single bottom-right grip", () => {
    const nodes = [
      { id: "image", label: "Image", type: "image" as const,
        x: -30, y: 72, width: 180, height: 120 },
      { id: "frame", label: "Frame", type: "frame" as const,
        x: 380, y: 50, width: 240, height: 180 },
    ];
    const measured = () => ({ width: 300, height: 200 });
    const graph = layoutGraph(nodes,
      [{ id: "attached", source: "image", target: "frame" }], measured);
    expect(graph.nodes).toMatchObject([
      { x: -30, y: 72, width: 180, height: 120 },
      { x: 380, y: 50, width: 240, height: 180 },
    ]);
    const start = graph.nodes[0];
    expect(resizedNode(start, { x: 64, y: -30 })).toMatchObject({
      id: "image", x: -30, y: 72, width: 244, height: 90,
    });
    const tiny = resizedNode(start, { x: -2000, y: -2000 });
    expect(tiny).toMatchObject({ x: -30, y: 72, width: 64, height: 48 });
    expect(start).toMatchObject({ width: 180, height: 120 });
    expect(resizedNode(start, worldDelta(100, 50, 2))).toMatchObject({
      width: 230, height: 145,
    });
    const movedLink = routeEdge({ id: "attached", source: "image", target: "frame" },
      new Map([["image", resizedNode(start, { x: 100, y: 70 })], ["frame", graph.nodes[1]]]));
    expect(movedLink?.points[0]).not.toEqual(graph.edges[0].points[0]);
  });

  it("routes links to current positions and updates after moving only one endpoint", () => {
    const a = { id: "a", x: 100, y: 50, width: 300, height: 128 };
    const b = { id: "b", x: 650, y: 50, width: 300, height: 128 };
    const link = { id: "e", source: "a", target: "b" };
    const oldEdge = routeEdge(link, new Map([["a", a], ["b", b]]));
    const newEdge = routeEdge(link, new Map([["a", { ...a, x: 300, y: 210 }], ["b", b]]));
    expect(oldEdge?.points[0]).toEqual({ x: 400, y: 114 });
    expect(newEdge?.points[0]).not.toEqual(oldEdge?.points[0]);
    expect(b).toEqual({ id: "b", x: 650, y: 50, width: 300, height: 128 });
  });

  it("does not fabricate automatic placement for missing x/y, and validates dimensions", () => {
    const noPositions = layoutGraph([{ id: "a", label: "A" }], [],
      () => ({ width: 80, height: 40 }));
    expect(noPositions.nodes[0]).toMatchObject({ x: 0, y: 0 });
    expect(layoutGraph([], [], () => ({ width: 80, height: 40 })).nodes).toHaveLength(0);
    expect(() => layoutGraph([{ id: "a", label: "A", x: Number.POSITIVE_INFINITY }], [],
      () => ({ width: 80, height: 40 }))).toThrow("invalid position/size");
  });

  it("uses horizontal typed curves for creative links and follows resized bounds", () => {
    const a = { id: "a", x: 10, y: 20, width: 100, height: 60 };
    const b = { id: "b", x: 300, y: 140, width: 120, height: 80 };
    const edge = { id: "e", source: "a", target: "b" };
    const placed = routeEdge(edge, new Map([["a", a], ["b", b]]), true)!;
    expect(placed.points).toEqual([{ x: 110, y: 50 }, { x: 300, y: 180 }]);
    expect(connectionPath(placed)).toBe("M110,50 C205,50 205,180 300,180");
    const resized = routeEdge(edge, new Map([["a", { ...a, width: 140 }], ["b", b]]), true)!;
    expect(resized.points[0]).toEqual({ x: 150, y: 50 });
    expect(connectionTone("image")).toBe("blue");
    expect(connectionTone("text")).toBe("yellow");
    expect(connectionTone("video")).toBe("green");
    expect(connectionTone("audio")).toBe("neutral");
  });

  it("keeps the original rounded link drawing formula", () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 70 }], 14))
      .toBe("M0,0L66.0,0.0Q80,0 80.0,14.0L80,70");
  });

  it("keeps hierarchical navigation and Floorplan conversion separate from geometry", () => {
    const graph = {
      nodes: [
        { id: "a", label: "A", type: "node" as const, x: 100, y: 200 },
        { id: "b", label: "B", type: "node" as const, x: 200, y: 400 },
        { id: "child", label: "Child", parentId: "a", x: 32, y: 40 },
      ],
      edges: [{ id: "link", source: "child", target: "b", kind: "data" }],
    };
    const nav = new BoardNavigation(graph);
    expect(nav.project().nodes.map(n => n.id)).toEqual(["a", "b"]);
    expect(nav.go("a")).toBe(true);
    const projected = nav.project();
    expect(projected.nodes.map(n => n.id)).toEqual(["child", "x:out:b"]);
    expect(projected.edges).toEqual([expect.objectContaining({ source: "child", target: "x:out:b", kind: "data" })]);
    expect(projected.nodes.find(n => n.id === "x:out:b")).toMatchObject({ type: "connector", connectorEntity: "b" });
    const converted = fromFloorplan({
      project: { name: "Project" },
      nodes: [{ id: "api", label: "API", kind: "service", stats: { files: 1 } }],
      files: [{ p: "src/api.ts", n: "api", name: "api.ts" }],
      links: [{ a: "n:api", b: "f:src/api.ts", k: "contains", w: 2 }],
    });
    expect(converted.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "n:api", parentId: "root" }),
      expect.objectContaining({ id: "f:src/api.ts", parentId: "n:api" }),
    ]));
  });
});
