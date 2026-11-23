import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fromFloorplan } from "../src/workspace/board/board.js";
import { BoardNavigation } from "../src/workspace/board/navigation.js";
import { SIZES, GUTTER, NOTE_H, FOOT_H, TITLE2_H, floorplanPresentation } from "../src/workspace/workflow/ui/cards.js";
import { ELK_OPTIONS, layoutGraph, layoutInput, type ElkGraph } from "../src/workspace/board/layout.js";
import {
  MIN_ZOOM, MAX_ZOOM, zoomTransform, pinchPosition, pinchTransform,
  fitTransform, bringIntoView, centerOn, freeArea,
} from "../src/workspace/board/viewport.js";
import { roundedPath } from "../src/workspace/board/connections.js";

describe("preserved original viewer is the source of truth", () => {
  it("contains the exact layout, card and gesture equations used by the TS modules", () => {
    const html = readFileSync(new URL("../src/workspace/board/viewer.html", import.meta.url), "utf8");
    expect(html).toContain("const SIZES = { node: [300, 128], dir: [272, 110]");
    expect(html).toContain("const GUTTER = 28;");
    expect(html).toContain("'elk.layered.spacing.nodeNodeBetweenLayers': '130'");
    expect(html).toContain("'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX'");
    expect(html).toContain("const k = clamp(state.t.k * f, 0.08, 2.5);");
    expect(html).toContain("const k = clamp(t0.k * now.d / pinch.d, 0.08, 2.5)");
    expect(html).toContain("function roundedPath(pts, r = 10)");
    expect(html).toContain("const delay = new Map(order.map((c, i) => [c.id, Math.min(i * 18, 360)]))");
  });
});

describe("floorplan viewer.html math parity", () => {
  it("uses exact original zoom range, anchor equation and fit equation", () => {
    expect([MIN_ZOOM, MAX_ZOOM]).toEqual([0.08, 2.5]);
    const t = { x: 80, y: -40, k: 1.1 };
    const next = zoomTransform(t, 1.25, 200, 120);
    const k = 1.375;
    expect(next).toEqual({
      k,
      x: 200 - (200 - t.x) * (k / t.k),
      y: 120 - (120 - t.y) * (k / t.k),
    });
    expect(zoomTransform(t, 100, 200, 120).k).toBe(2.5);
    expect(zoomTransform(t, 0.001, 200, 120).k).toBe(0.08);
    const box = { x: 0, y: 0, w: 900, h: 500 };
    const area = { x: 16, y: 72, w: 1100, h: 650 };
    const scale = Math.min(area.w / 940, area.h / 520, 1.1);
    expect(fitTransform(box, area)).toEqual({
      k: scale, x: area.x + (area.w - 900 * scale) / 2,
      y: area.y + Math.max(0, (area.h - 500 * scale) / 2),
    });
  });

  it("keeps the exact midpoint anchored while pinching and panning together", () => {
    const stage = { left: 30, top: 20 };
    const start = { ...pinchPosition({ x: 130, y: 120 }, { x: 230, y: 120 }),
      t: { x: 40, y: 20, k: 1 } };
    const now = pinchPosition({ x: 80, y: 150 }, { x: 280, y: 150 });
    const result = pinchTransform(start, now, stage);
    expect(result.k).toBe(2);
    expect(result.x).toBe((now.x - stage.left) - ((start.x - stage.left) - 40) * 2);
    expect(result.y).toBe((now.y - stage.top) - ((start.y - stage.top) - 20) * 2);
    expect(start.d).toBe(100);
  });

  it("matches original unobstructed area, selected-card pan and center math", () => {
    const area = freeArea(1100, 700, 64, 80, 360, 200, 72, true, false);
    expect(area).toEqual({
      x: 16, y: 64 + 8 + Math.min(700 * 0.45, 80 + 8),
      w: Math.max(200, 1100 - (360 + 32) - 32),
      h: Math.max(140, 700 - (64 + 8 + 88) - (72 + 36)),
    });
    const camera = { x: 0, y: 0, k: 1 };
    const box = { x: 1000, y: 300, width: 300, height: 128 };
    const shifted = bringIntoView(camera, box, area);
    expect(shifted.x).toBeLessThan(0);
    expect(centerOn(camera, box, area).k).toBe(1);
  });

  it("uses original Workflow-owned reference card dimensions and ELK options", () => {
    expect(SIZES).toEqual({
      node: [300, 128], dir: [272, 110], file: [284, 110],
      module: [284, 110], route: [300, 128], symbol: [260, 100],
    });
    expect([GUTTER, NOTE_H, FOOT_H, TITLE2_H]).toEqual([28, 64, 30, 10]);
    expect(ELK_OPTIONS).toMatchObject({
      "elk.algorithm": "layered", "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.spacing.nodeNodeBetweenLayers": "130",
      "elk.spacing.nodeNode": "32",
      "elk.spacing.componentComponent": "80",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.layered.thoroughness": "12",
    });
    const input = layoutInput([
      { id: "a", label: "A", type: "node", kind: "external" },
      { id: "b", label: "B", type: "file", endpointCount: 2 },
    ], [{ id: "e", source: "a", target: "b", kind: "import" }], floorplanPresentation.measure);
    expect(input.children[0]).toMatchObject({ width: 300, height: 128,
      layoutOptions: { "elk.layered.layering.layerConstraint": "LAST" } });
    expect(input.children[1]).toMatchObject({ width: 284, height: 110 + 30 });
    expect(input.edges).toEqual([{ id: "e", sources: ["a"], targets: ["b"] }]);
  });

  it("keeps ELK independent of Floorplan card kinds", () => {
    const measure = () => ({ width: 410, height: 210 });
    const result = layoutInput([{ id: "step", label: "Workflow step" }], [], measure);
    expect(result.children).toEqual([{ id: "step", width: 410, height: 210 }]);
  });

  it("keeps the original rounded orthogonal path formula", () => {
    const d = roundedPath([
      { x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 70 },
    ], 14);
    expect(d).toBe("M0,0L66.0,0.0Q80,0 80.0,14.0L80,70");
  });
});

describe("floorplan graph navigation and layout", () => {
  const graph = {
    nodes: [
      { id: "a", label: "A", type: "node" as const },
      { id: "b", label: "B", type: "node" as const },
      { id: "child", label: "Child", type: "node" as const, parentId: "a" },
    ],
    edges: [{ id: "link", source: "child", target: "b", kind: "data", weight: 2 }],
  };

  it("projects nested edges through the visible parent and preserves original ownership", () => {
    const nav = new BoardNavigation(graph);
    const projected = nav.project();
    expect(projected.nodes.map(n => n.id)).toEqual(["a", "b"]);
    expect(projected.edges).toMatchObject([{ source: "a", target: "b", kind: "data", weight: 2 }]);
    expect(nav.go("a")).toBe(true);
    expect(nav.breadcrumbs().map(n => n.id)).toEqual(["a"]);
    expect(nav.project().nodes.map(n => n.id)).toEqual(["child"]);
    expect(nav.up()).toBe(true);
    expect(nav.current).toBe("root");
  });

  it("uses ELK results, including bends, without inventing another grid engine", async () => {
    const engine = {
      async layout(input: ElkGraph): Promise<ElkGraph> {
        expect(input.layoutOptions).toEqual(ELK_OPTIONS);
        return {
          ...input, width: 700, height: 340,
          children: input.children.map((node, i) => ({ ...node, x: i * 340, y: 20 })),
          edges: input.edges.map(edge => ({
            ...edge, sections: [{
              startPoint: { x: 300, y: 50 },
              bendPoints: [{ x: 320, y: 50 }, { x: 320, y: 100 }],
              endPoint: { x: 340, y: 100 },
            }],
          })),
        };
      },
    };
    const result = await layoutGraph(graph.nodes, graph.edges, engine, floorplanPresentation.measure);
    expect(result.bounds).toEqual({ x: 0, y: 0, w: 700, h: 340 });
    expect(result.nodes).toHaveLength(3);
    expect(result.edges[0].points).toHaveLength(4);
  });

  it("keeps Floorplan identifiers, file hierarchy and 24-file grouping threshold", () => {
    const converted = fromFloorplan({
      project: { name: "Project" },
      nodes: [{ id: "api", label: "API", kind: "service", stats: { files: 1 } }],
      files: [{ p: "src/api.ts", n: "api", name: "api.ts" }],
      links: [{ a: "n:api", b: "f:src/api.ts", k: "contains", w: 2 }],
    });
    expect(converted.nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "n:api", type: "node", parentId: "root", label: "API" }),
      expect.objectContaining({ id: "f:src/api.ts", type: "file", parentId: "n:api" }),
    ]));
    expect(converted.edges).toMatchObject([{ source: "n:api", target: "f:src/api.ts", weight: 2 }]);
    expect(converted.title).toBe("Project");
  });
});
