import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { workflowCardNode, workflowPresentation } from "../src/workspace/workflow/ui/cards.js";
import { floorplanPresentation, cardHTML, SIZES } from "../src/workspace/board/cards.js";
import { projectWorkflow } from "../src/workspace/workflow/projection.js";

function source(path: string): string {
  return readFileSync(new URL("../" + path, import.meta.url), "utf8");
}

describe("Workflow visual parity with Floorplan viewer.html", () => {
  it("keeps all CSS in the two canonical Board sheets with no competing Workflow CSS", () => {
    const board = source("src/workspace/board/board.css");
    const cards = source("src/workspace/board/cards.css");
    const viewer = source("src/workspace/board/viewer.html");
    const html = source("web/ui/board/index.html");
    expect(existsSync(new URL("../src/workspace/workflow/ui/cards.css", import.meta.url))).toBe(false);
    expect(html).toContain('href="/amb/static/board/board.css"');
    expect(html).toContain('href="/amb/static/board/cards.css"');
    for (const marker of [
      "border-radius: var(--r-card)", ".node:hover .card",
      ".node.sel .card", ".node.flash .card", ".card.connector",
      ".desc.empty", ".card.recent", "svg.lod-low .title",
    ]) expect(cards).toContain(marker);
    for (const marker of [
      "--r-card: 20px", "--gutter: 28px", "--n-worker:",
      "--n-feature:", "--n-config:", "--n-library:", "--k-data:",
      "@keyframes dotg-board-cardIn", "@keyframes dotg-board-menuIn",
      ".edge .trace", ".edge .port",
    ]) expect(board).toContain(marker);
    for (const marker of [
      "--r-card: 20px", ".node:hover .card",
      ".node.sel .card", ".card.connector", ".edge .trace",
    ]) expect(viewer).toContain(marker);
  });

  it("uses the exact source card metrics and SVG/HTML markup without generating new styles", () => {
    const node = { id: "step", label: "Agent", type: "node" as const, kind: "agent",
      description: "agent · 1 input · 1 output" };
    const visual = workflowCardNode(node);
    expect(visual.kind).toBe("worker");
    expect(visual.label).toBe(node.label);
    expect(visual.description).toBe(node.description);
    expect(node.kind).toBe("agent");
    expect(workflowPresentation.floorplan).toBe(false);
    expect(workflowPresentation.textWidth).toBe(floorplanPresentation.textWidth);
    expect(workflowPresentation.iconMarkup).toBe(floorplanPresentation.iconMarkup);
    expect(workflowPresentation.measure(node, 0)).toEqual(
      floorplanPresentation.measure(visual, 0));
    expect(workflowPresentation.measure(node, 0).width).toBe(SIZES.node[0]);
    const html = cardHTML(visual);
    expect(html).toContain('class="card node"');
    expect(html).toContain("var(--n-worker)");
    expect(html).toContain('class="title"');
    expect(html).toContain('class="desc"');
  });

  it("maps only to existing reference kinds, retaining the original fallback", () => {
    const mapping = { agent: "worker", approval: "config", codraw: "ui",
      input: "data", output: "library", skill: "feature", model: "service" };
    for (const [kind, expected] of Object.entries(mapping)) {
      const node = workflowCardNode({ id: kind, label: kind, kind });
      expect(node.kind).toBe(expected);
    }
    const other = workflowCardNode({ id: "future", label: "Future", kind: "unknown" });
    expect(other.kind).toBe("misc");
    expect(cardHTML(other)).toContain("var(--n-misc)");
  });

  it("renders only a visual projection of real typed Workflow ports and links", () => {
    const graph = projectWorkflow({
      id: "workflow:one", revision: 0, title: "Production",
      steps: [
        { id: "first", title: "Source", kind: "input",
          inputs: {}, outputs: { text: { type: "text" } } },
        { id: "second", title: "Agent", kind: "agent",
          inputs: { prompt: { type: "text" } }, outputs: {} },
      ],
      flows: [{ id: "link:one", source: "first", target: "second",
        output: "text", input: "prompt" }],
    });
    expect(graph.nodes).toHaveLength(2);
    expect(graph.nodes[1]).toMatchObject({
      id: "second", type: "node", kind: "agent",
      description: "agent · 1 inputs · 0 outputs",
    });
    expect(graph.edges).toEqual([{
      id: "link:one", source: "first", target: "second",
      kind: "data", names: ["text → prompt"],
    }]);
  });
});
