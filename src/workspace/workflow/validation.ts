/** Pure graph and port checks; no execution, stores, UI or engine. */
import { MAX_STEPS, type WorkflowDefinition, type WorkflowFlow } from "./definition.js";

export function validateDefinition(def: WorkflowDefinition): void {
  if (def.steps.length > MAX_STEPS) throw new Error("Workflow: step limit exceeded");
  const steps = new Map(def.steps.map(step => [step.id, step]));
  if (steps.size !== def.steps.length) throw new Error("Workflow: duplicate step");
  if (def.flows.length > 512) throw new Error("Workflow: flow limit exceeded");
  const graph = new Map<string, string[]>(def.steps.map(step => [step.id, [] as string[]] as const));
  const occupied = new Set<string>();
  for (const edge of def.flows) {
    const from = steps.get(edge.source), to = steps.get(edge.target);
    if (!from || !to || from.id === to.id) throw new Error("Workflow: invalid flow endpoint");
    const output = from.outputs[edge.output], input = to.inputs[edge.input];
    if (!output?.type || output.type !== input?.type)
      throw new Error("Workflow: incompatible ports");
    const slot = edge.target + ":" + edge.input;
    if (!input.multiple && occupied.has(slot))
      throw new Error("Workflow: input already connected");
    occupied.add(slot);
    graph.get(from.id)!.push(to.id);
  }
  const visiting = new Set<string>(), done = new Set<string>();
  const visit = (id: string): void => {
    if (visiting.has(id)) throw new Error("Workflow: dependency cycle");
    if (done.has(id)) return;
    visiting.add(id);
    for (const next of graph.get(id) ?? []) visit(next);
    visiting.delete(id);
    done.add(id);
  };
  for (const id of graph.keys()) visit(id);
}

export function validateNewFlow(def: WorkflowDefinition, link: WorkflowFlow): void {
  validateDefinition({ ...def, flows: [...def.flows, link] });
}
