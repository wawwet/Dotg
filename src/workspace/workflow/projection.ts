/** Read-only presentation: Workflow knows the Board data contract, not its runtime. */
import type { BoardGraph } from "../board/board.js";
import type { WorkflowDefinition } from "./definition.js";

export function projectWorkflow(def: WorkflowDefinition): BoardGraph {
  return Object.freeze({
    title: def.title,
    nodes: def.steps.map(step => Object.freeze({
      id: step.id, label: step.title, kind: step.kind,
      description: `${step.kind} · ${Object.keys(step.inputs).length} inputs · ${Object.keys(step.outputs).length} outputs`,
      type: "node" as const,
    })),
    edges: def.flows.map(link => Object.freeze({
      id: link.id, source: link.source, target: link.target,
      // Rendering is visual only: "data" is the original --k-data color.
      // The persisted relation remains RELATIONS.workflowFlow in Meta.
      kind: "data", names: [`${link.output} → ${link.input}`],
    })),
  });
}
