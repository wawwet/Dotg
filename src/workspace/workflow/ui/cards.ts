/**
 * Workflow cards use the original Floorplan card renderer, metrics, icons and
 * interactions verbatim. No CSS tokens or alternative card implementation.
 *
 * All visible styles come from the existing board.css + cards.css, transcribed
 * from viewer.html. The domain step kind never becomes an unchecked CSS value.
 */
import type { BoardNode, BoardPresentation } from "../../board/board.js";
import { floorplanPresentation } from "../../board/cards.js";

/** These are existing Floorplan icon and --n-* palette names, not new styles. */
const referenceKinds: Readonly<Record<string, string>> = Object.freeze({
  agent: "worker",
  task: "worker",
  skill: "feature",
  model: "service",
  approval: "config",
  decision: "config",
  condition: "config",
  input: "data",
  output: "library",
  library: "library",
  resource: "library",
  codraw: "ui",
  drawing: "ui",
  script: "script",
  tool: "script",
  transform: "feature",
  feature: "feature",
  service: "service",
  worker: "worker",
  data: "data",
  config: "config",
  external: "external",
});

export function workflowCardNode(node: BoardNode): BoardNode {
  // Only the visual card kind changes. The canonical Unit/Facet step kind
  // remains in WorkflowDefinition, never stored as a Floorplan visual kind.
  const iconKind = referenceKinds[node.kind ?? ""] ?? "misc";
  return Object.freeze({ ...node, type: "node", kind: iconKind });
}

export const workflowPresentation: BoardPresentation = Object.freeze({
  floorplan: false,
  measure: (node, degree) =>
    floorplanPresentation.measure(workflowCardNode(node), degree),
  render: (node, placement, delayMs) =>
    floorplanPresentation.render(workflowCardNode(node), placement, delayMs),
  textWidth: floorplanPresentation.textWidth,
  iconMarkup: floorplanPresentation.iconMarkup,
});
