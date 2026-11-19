/**
 * Synapse workflow graph, ported from Artfull's Workflow/Scope ideas.
 * Dotg owns execution, tasks, skills, permissions, and persistent task records.
 * This module only validates and plans a dependency DAG.
 */
export interface WorkflowNode {
  readonly id: string;
  readonly title: string;
  readonly brief: string;
  readonly x: number;
  readonly y: number;
  /** Reference to the one canonical Dotg task, never a duplicated task record. */
  readonly taskId?: string;
}
export interface WorkflowEdge { readonly from: string; readonly to: string; }
export interface WorkflowGraph {
  readonly id: string;
  readonly botId: string;
  readonly title: string;
  readonly revision: number;
  readonly nodes: readonly WorkflowNode[];
  readonly edges: readonly WorkflowEdge[];
}
export interface WorkflowDraft {
  readonly title: string;
  readonly nodes: readonly WorkflowNode[];
  readonly edges: readonly WorkflowEdge[];
}

export class SynapseError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "SynapseError"; }
}
const bad = (msg: string): never => { throw new SynapseError("invalid_graph", msg); };
const plain = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const idOk = (x: unknown): x is string => typeof x === "string" && /^[a-zA-Z0-9_-]{1,72}$/.test(x);
const textOk = (x: unknown, n: number): x is string => typeof x === "string" && x.trim().length > 0 && x.length <= n;

/** Validate untrusted browser edits. Node task references are server-owned and ignored here. */
export function validateDraft(input: unknown): WorkflowDraft {
  if (!plain(input)) return bad("Workflow must be an object");
  if (!textOk(input.title, 100)) return bad("Workflow title is required (max 100 characters)");
  if (!Array.isArray(input.nodes) || input.nodes.length > 60 ||
      !Array.isArray(input.edges) || input.edges.length > 200) return bad("Workflow exceeds node or edge limits");
  const nodes: WorkflowNode[] = input.nodes.map((raw: unknown) => {
    if (!plain(raw) || !idOk(raw.id) || !textOk(raw.title, 80) || !textOk(raw.brief, 1200) ||
        typeof raw.x !== "number" || !Number.isFinite(raw.x) || Math.abs(raw.x) > 100000 ||
        typeof raw.y !== "number" || !Number.isFinite(raw.y) || Math.abs(raw.y) > 100000) {
      return bad("Invalid workflow node");
    }
    return { id: raw.id, title: raw.title.trim(), brief: raw.brief.trim(), x: raw.x, y: raw.y };
  });
  const ids = new Set(nodes.map(n => n.id));
  if (ids.size !== nodes.length) return bad("Duplicate node ID");
  const edges: WorkflowEdge[] = input.edges.map((raw: unknown) => {
    if (!plain(raw) || !idOk(raw.from) || !idOk(raw.to) || raw.from === raw.to ||
        !ids.has(raw.from) || !ids.has(raw.to)) return bad("Invalid workflow connection");
    return { from: raw.from, to: raw.to };
  });
  if (new Set(edges.map(e => JSON.stringify([e.from, e.to]))).size !== edges.length) return bad("Duplicate connection");
  const graph = { nodes, edges };
  workflowOrder(graph);
  return { title: (input.title as string).trim(), nodes, edges };
}

/** Stable topological order and cycle detection (Artfull Synapse workflow semantics). */
export function workflowOrder(graph: Pick<WorkflowGraph, "nodes" | "edges">): readonly string[] {
  const out = new Map(graph.nodes.map(n => [n.id, [] as string[]]));
  const degree = new Map(graph.nodes.map(n => [n.id, 0]));
  for (const e of graph.edges) {
    if (!out.has(e.from) || !out.has(e.to)) return bad("Connection has a missing endpoint");
    out.get(e.from)!.push(e.to);
    degree.set(e.to, degree.get(e.to)! + 1);
  }
  const queue = graph.nodes.filter(n => degree.get(n.id) === 0).map(n => n.id);
  const result: string[] = [];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]; result.push(id);
    for (const next of out.get(id)!) {
      degree.set(next, degree.get(next)! - 1);
      if (degree.get(next) === 0) queue.push(next);
    }
  }
  if (result.length !== graph.nodes.length) return bad("Workflow contains a cycle");
  return result;
}

/** Upstream closure for a requested node set, matching Artfull Synapse's scope rules. */
export function executionScope(graph: Pick<WorkflowGraph, "nodes" | "edges">, selected: readonly string[]): readonly string[] {
  const order = workflowOrder(graph), known = new Set(order);
  if (selected.some(id => !known.has(id))) return bad("Unknown workflow target");
  const required = new Set(selected);
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    if (required.has(id)) for (const edge of graph.edges) if (edge.to === id) required.add(edge.from);
  }
  return order.filter(id => required.has(id));
}
/** Downstream invalidation when a node or input changes. */
export function invalidatedScope(graph: Pick<WorkflowGraph, "nodes" | "edges">, selected: readonly string[]): readonly string[] {
  const order = workflowOrder(graph), known = new Set(order);
  if (selected.some(id => !known.has(id))) return bad("Unknown workflow target");
  const affected = new Set(selected);
  for (const id of order) if (affected.has(id)) {
    for (const edge of graph.edges) if (edge.from === id) affected.add(edge.to);
  }
  return order.filter(id => affected.has(id));
}
