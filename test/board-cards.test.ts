import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
  workflowCardNode, workflowPresentation, floorplanPresentation,
  cardHTML, renderCard, SIZES, GUTTER, NOTE_H, FOOT_H, TITLE2_H,
} from "../src/workspace/board/cards.js";
const file = (path: string) => new URL("../" + path, import.meta.url);
const source = (path: string): string => readFileSync(file(path), "utf8");

describe("Board owns optional card presentation for the same graph", () => {
  it("has its own full card HTML, CSS and metrics, no Board card dependency", () => {
    const ts = source("src/workspace/board/cards.ts");
    const css = source("src/workspace/board/cards.css");
    const board = source("src/workspace/board/board.ts");
    const boardCss = source("src/workspace/board/board.css");
    const viewer = source("src/workspace/board/viewer.html");
    expect(existsSync(file("src/workspace/board/cards.ts"))).toBe(true);
    expect(existsSync(file("src/workspace/board/cards.css"))).toBe(true);
    expect(ts).toContain("export function renderCard(");
    expect(ts).toContain("export function cardHTML(");
    expect(ts).toContain("const ICON_PATHS");
    expect(ts).toContain("export function cardExtraH(");
    expect(ts).not.toContain('from "../../board/cards.js"');
    expect(board).not.toContain('from "./cards.js"');
    expect(board).toContain("readonly presentation?: BoardPresentation;");
    expect(boardCss).not.toContain(".node:hover .card");
    expect([GUTTER, NOTE_H, FOOT_H, TITLE2_H]).toEqual([28, 64, 30, 10]);
    for (const marker of [
      ".node .card", "border-radius: var(--r-card)",
      ".node:hover .card", ".node.sel .card", ".node.flash .card",
      ".card.connector", ".desc.empty", ".card.recent", "svg.lod-low .title",
    ]) expect(css).toContain(marker);
    for (const marker of [
      "--r-card: 20px", "--gutter: 28px", "--n-worker:",
      "--n-feature:", "--n-config:", "--n-library:", "--k-data:",
      "@keyframes dotg-board-cardIn", ".edge .trace",
    ]) expect(boardCss).toContain(marker);
    for (const marker of [
      "--r-card: 20px", ".node:hover .card", ".node.sel .card",
      ".card.connector", ".edge .trace",
    ]) expect(viewer).toContain(marker);
  });

  it("uses the original renderer, icons, SVG wrapper, and measured sizes", () => {
    const node = { id: "step", label: "Agent", type: "node" as const, kind: "agent",
      description: "agent · 1 input · 1 output" };
    const visual = workflowCardNode(node);
    expect(visual.kind).toBe("worker");
    expect(visual.label).toBe(node.label);
    expect(visual.description).toBe(node.description);
    expect(node.kind).toBe("agent");
    expect(workflowPresentation.floorplan).toBe(false);
    expect(floorplanPresentation.floorplan).toBe(true);
    expect(workflowPresentation.textWidth).toBe(floorplanPresentation.textWidth);
    expect(workflowPresentation.iconMarkup).toBe(floorplanPresentation.iconMarkup);
    expect(workflowPresentation.render).not.toBe(renderCard);
    expect(workflowPresentation.measure(node, 0)).toEqual(
      floorplanPresentation.measure(visual, 0));
    expect(workflowPresentation.measure(node, 0).width).toBe(SIZES.node[0]);
    const html = cardHTML(visual);
    expect(html).toContain('class="card node"');
    expect(html).toContain("var(--n-worker)");
    expect(html).toContain('class="title"');
    expect(html).toContain('class="desc"');
  });

  it("maps step types only to the reference palette and icon vocabulary", () => {
    const mapping = { agent: "worker", approval: "config", codraw: "ui",
      input: "data", output: "library", skill: "feature", model: "service" };
    for (const [kind, expected] of Object.entries(mapping)) {
      expect(workflowCardNode({ id: kind, label: kind, kind }).kind).toBe(expected);
    }
    const other = workflowCardNode({ id: "future", label: "Future", kind: "unknown" });
    expect(other.kind).toBe("misc");
    expect(cardHTML(other)).toContain("var(--n-misc)");
  });

  it("changes only card appearance, preserving canonical BoardGraph identities", () => {
    const graph = {
      title: "Production",
      nodes: [
        { id: "first", label: "Source", kind: "input", x: 20, y: 40 },
        { id: "second", label: "Agent", kind: "agent", x: 500, y: 40 },
      ],
      edges: [{ id: "link:one", source: "first", target: "second", kind: "data" }],
    };
    const mapped = graph.nodes.map(workflowCardNode);
    expect(mapped.map(n => n.id)).toEqual(graph.nodes.map(n => n.id));
    expect(mapped.map(n => n.kind)).toEqual(["data", "worker"]);
    expect(graph.nodes.map(n => n.kind)).toEqual(["input", "agent"]);
    expect(graph.edges).toEqual([{
      id: "link:one", source: "first", target: "second", kind: "data",
    }]);
    const board = source("src/workspace/board/board.ts");
    expect(board).toContain("setPresentation(next): void");
    expect(board).toContain("let presentation = options.presentation;");
    expect(board).not.toContain("let presentation = presentation;");
    expect(board).toContain("navigation.setFloorplan(next.floorplan === true)");
    expect(source("src/app.ts")).not.toContain("workflowFormationOwner");
  });

});
