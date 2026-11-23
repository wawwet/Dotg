/** Read-only presentation: Workflow knows the Board data contract, not its runtime. */
import type { BoardGraph } from "../workspace/board/board.js";
import type { WorkflowDefinition } from "./definition.js";

export function projectWorkflow(def: WorkflowDefinition): BoardGraph {
  return Object.freeze({
    title: def.title,
    nodes: def.steps.map(step => Object.freeze({
      id: step.id, label: step.title, kind: step.kind,
      type: "node" as const,
    })),
    edges: def.flows.map(link => Object.freeze({
      id: link.id, source: link.source, target: link.target,
      kind: "workflow-flow",
    })),
  });
}
