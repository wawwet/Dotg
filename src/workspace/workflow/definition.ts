/**
 * Workflow is a resource owner over canonical Meta Units and Links.
 * These are domain contracts, not a second node schema or persistence engine.
 */
import { assertToken, type JsonValue } from "../../meta/Contract.js";
import type { Unit } from "../../meta/Unit.js";
import { RELATIONS } from "../../synapse/Relations.js";

export const WORKFLOW_FACET = "workflow";
export const STEP_FACET = "workflow-step";
export const PORTS_FACET = "graph-ports"; // Already validated by Meta Link.
export const FLOW_RELATION = RELATIONS.workflowFlow;
export const MAX_STEPS = 128;
export const MAX_PORTS = 32;

export interface WorkflowPort { readonly type: string; readonly multiple?: boolean }
export type PortMap = Readonly<Record<string, WorkflowPort>>;
export interface WorkflowStep {
  readonly id: string;
  readonly title: string;
  readonly kind: string;
  readonly inputs: PortMap;
  readonly outputs: PortMap;
}
export interface WorkflowFlow {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly output: string;
  readonly input: string;
}
export interface WorkflowDefinition {
  readonly id: string;
  readonly revision: number;
  readonly title: string;
  readonly steps: readonly WorkflowStep[];
  readonly flows: readonly WorkflowFlow[];
}

export function record(input: JsonValue): Readonly<Record<string, JsonValue>> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Workflow: expected object");
  return input as Readonly<Record<string, JsonValue>>;
}
function keys(value: Readonly<Record<string, JsonValue>>, allowed: readonly string[]): void {
  if (Object.keys(value).some(key => !allowed.includes(key)))
    throw new Error("Workflow: unknown input field");
}
export function titleOf(value: JsonValue): string {
  if (typeof value !== "string" || !value.trim() || value.length > 160)
    throw new Error("Workflow: invalid title");
  return value.trim();
}
export function portMap(input: JsonValue): PortMap {
  const data = record(input);
  if (Object.keys(data).length > MAX_PORTS) throw new Error("Workflow: too many ports");
  const result: Record<string, WorkflowPort> = {};
  for (const [name, value] of Object.entries(data)) {
    assertToken(name, "Workflow port");
    const spec = record(value);
    keys(spec, ["type", "multiple"]);
    assertToken(spec.type, "Workflow port type");
    if (spec.multiple !== undefined && typeof spec.multiple !== "boolean")
      throw new Error("Workflow: invalid multiple port");
    result[name] = Object.freeze({
      type: spec.type, ...(spec.multiple === undefined ? {} : { multiple: spec.multiple }),
    });
  }
  return Object.freeze(result);
}
export function workflowInput(input: JsonValue): { readonly title: string } {
  const data = record(input);
  keys(data, ["title"]);
  return Object.freeze({ title: titleOf(data.title) });
}
export function stepInput(input: JsonValue): Omit<WorkflowStep, "id"> {
  const data = record(input);
  keys(data, ["title", "kind", "inputs", "outputs"]);
  assertToken(data.kind, "Workflow step kind");
  return Object.freeze({
    title: titleOf(data.title), kind: data.kind,
    inputs: portMap(data.inputs ?? {}), outputs: portMap(data.outputs ?? {}),
  });
}
export function workflowTitle(unit: Unit): string {
  const facet = unit.facets[WORKFLOW_FACET];
  if (!facet || facet.version !== 1) throw new Error("Workflow: not a workflow");
  return workflowInput(facet.data).title;
}
export function readStep(unit: Unit): WorkflowStep {
  const facet = unit.facets[STEP_FACET];
  const ports = unit.facets[PORTS_FACET];
  if (!facet || facet.version !== 1 || !ports || ports.version !== 1)
    throw new Error("Workflow: invalid step");
  const core = record(facet.data);
  const parsed = stepInput({
    title: core.title, kind: core.kind,
    inputs: record(ports.data).inputs ?? {},
    outputs: record(ports.data).outputs ?? {},
  });
  return Object.freeze({ id: unit.id, ...parsed });
}
