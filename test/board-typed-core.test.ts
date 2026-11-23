import { describe, expect, it } from "vitest";
import { fromFloorplan } from "../src/board/board.js";
import { BoardNavigation } from "../src/board/navigation.js";
import { layoutGraph } from "../src/board/layout.js";

const graph = {
  nodes: [
    { id: "a", label: "A", kind: "service" },
    { id: "b", label: "B", kind: "service" },
    { id: "a:child", label: "Child", parentId: "a" },
  ],
  edges: [
    { id: "link", source: "a:child", target: "b", kind: "data" },
  ],
};

describe("typed Floorplan-style board core", () => {
  it("projects nested relationships without copying or mutating the graph", () => {
    const nav = new BoardNavigation(graph);
    const root = nav.project();
    expect(root.nodes.map(node => node.id)).toEqual(["a", "b"]);
    expect(root.edges).toMatchObject([{ source: "a", target: "b" }]);
    expect(nav.go("a")).toBe(true);
    expect(nav.breadcrumbs().map(node => node.id)).toEqual(["a"]);
    expect(nav.project().nodes.map(node => node.id)).toEqual(["a:child"]);
    expect(nav.up()).toBe(true);
    expect(nav.current).toBe(null);
    expect(graph.nodes[0]).not.toHaveProperty("childrenCount");
  });

  it("computes deterministic layout without ELK and never leaves an edge dangling", async () => {
    const layout = await layoutGraph(graph.nodes, graph.edges);
    expect(layout.nodes).toHaveLength(3);
    expect(layout.bounds.width).toBeGreaterThan(0);
    expect(layout.bounds.height).toBeGreaterThan(0);
    expect(layout.edges).toHaveLength(1);
    expect(layout.edges[0].points).toHaveLength(2);
  });

  it("converts Floorplan's existing identifiers to generic typed board nodes", () => {
    const converted = fromFloorplan({
      nodes: [{ id: "api", label: "API", kind: "service" }],
      files: [{ p: "src/api.ts", n: "api", name: "api.ts" }],
      links: [{ a: "n:api", b: "f:src/api.ts", k: "contains" }],
    });
    expect(converted.nodes).toEqual([
      { id: "n:api", label: "API", description: undefined, kind: "service" },
      { id: "f:src/api.ts", label: "api.ts", description: undefined, kind: "file", parentId: "n:api" },
    ]);
    expect(converted.edges).toEqual([
      { id: "e:0", source: "n:api", target: "f:src/api.ts", kind: "contains" },
    ]);
  });
});
