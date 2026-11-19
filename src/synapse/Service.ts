/**
 * Synapse is a small graph adapter on top of Dotg, NOT another TaskService.
 * Workflow definitions + task-ID references live in the existing Store KV.
 * Tasks/runs, files, approvals, skills, collaboration, limits and retries stay
 * exclusively in Dotg's existing systems.
 */
import { randomUUID } from "node:crypto";
import type { Store } from "../store/db.js";
import type { TaskService, TaskView } from "../tasks/service.js";
import { SynapseError, validateDraft, workflowOrder, type WorkflowDraft, type WorkflowGraph, type WorkflowNode } from "./Workflow.js";

type GraphStore = Pick<Store, "getKV" | "setKV" | "listKV" | "deleteKV" | "getBot" | "ensureConversation">;
type ExistingTasks = Pick<TaskService, "create" | "get">;
const prefix = "synapse:flow:";
const key = (id: string) => prefix + id;

export type NodeState = "waiting" | "ready" | "queued" | "running" | "needs" | "succeeded" | "failed" | "missing";
export interface NodeView extends WorkflowNode {
  readonly status: NodeState;
  readonly latest?: string;
  readonly task?: Pick<TaskView, "id" | "stage" | "folder" | "spentUsd">;
}
export interface SynapseView extends Omit<WorkflowGraph, "nodes"> {
  readonly nodes: readonly NodeView[];
  readonly order: readonly string[];
}
export interface AdvanceResult { readonly workflow: SynapseView; readonly started: readonly string[]; readonly error?: string; }

export class SynapseService {
  constructor(private readonly store: GraphStore, private readonly tasks: ExistingTasks) {}
  private load(id: string): WorkflowGraph {
    if (!/^wf_[a-z0-9-]{8,50}$/.test(id)) throw new SynapseError("not_found", "Workflow not found");
    const raw = this.store.getKV(key(id));
    if (!raw) throw new SynapseError("not_found", "Workflow not found");
    const graph = JSON.parse(raw) as WorkflowGraph;
    workflowOrder(graph);
    return graph;
  }
  list(botId?: string): readonly SynapseView[] {
    return this.store.listKV(prefix).map(([, value]) => JSON.parse(value) as WorkflowGraph)
      .filter(graph => !botId || graph.botId === botId)
      .map(graph => this.project(graph));
  }
  get(id: string): SynapseView { return this.project(this.load(id)); }
  create(botId: string, title: string): SynapseView {
    if (!this.store.getBot(botId)) throw new SynapseError("invalid_bot", "Unknown Dotg bot");
    const draft = validateDraft({ title, nodes: [], edges: [] });
    const graph: WorkflowGraph = {
      id: "wf_" + randomUUID(), botId, revision: 1,
      title: draft.title, nodes: draft.nodes, edges: draft.edges,
    };
    this.store.setKV(key(graph.id), JSON.stringify(graph));
    return this.project(graph);
  }
  /** Optimistic edits; a task once launched keeps its brief/parents/identity. */
  save(id: string, expectedRevision: number, input: unknown): SynapseView {
    const before = this.load(id);
    if (before.revision !== expectedRevision) throw new SynapseError("conflict", "Workflow changed; reload before saving");
    const draft: WorkflowDraft = validateDraft(input);
    const old = new Map(before.nodes.map(n => [n.id, n]));
    const inbound = (edges: readonly { from: string; to: string }[], id: string) =>
      edges.filter(e => e.to === id).map(e => e.from).sort().join("|");
    for (const node of before.nodes) {
      if (!node.taskId) continue;
      const next = draft.nodes.find(n => n.id === node.id);
      if (!next || node.title !== next.title || node.brief !== next.brief ||
          inbound(before.edges, node.id) !== inbound(draft.edges, node.id)) {
        throw new SynapseError("locked", "A started step cannot be deleted, rewritten or rewired; create a new step");
      }
    }
    const nodes = draft.nodes.map(node => {
      const prior = old.get(node.id);
      return prior?.taskId ? { ...node, taskId: prior.taskId } : node;
    });
    const graph: WorkflowGraph = { ...before, title: draft.title, nodes, edges: draft.edges, revision: before.revision + 1 };
    this.store.setKV(key(id), JSON.stringify(graph));
    return this.project(graph);
  }
  /** Removing a graph never cancels or deletes Dotg tasks. */
  remove(id: string): void { this.load(id); this.store.deleteKV(key(id)); }

  /**
   * Called by Dotg's existing TaskService onChange hook. Once the user has
   * explicitly started a flow, completing a prerequisite unlocks its children.
   * This adds NO timer or parallel scheduler and never launches an untouched flow.
   */
  onTaskChanged(taskId: string): void {
    if (!taskId || this.tasks.get(taskId)?.stage.key !== "ready") return;
    for (const [entry, raw] of this.store.listKV(prefix)) {
      const graph = JSON.parse(raw) as WorkflowGraph;
      if (graph.nodes.some(n => n.taskId === taskId)) this.advance(graph.id);
    }
  }

  private state(n: WorkflowNode): { status: NodeState; latest?: string; task?: NodeView["task"] } {
    if (!n.taskId) return { status: "waiting" };
    const task = this.tasks.get(n.taskId);
    if (!task) return { status: "missing" };
    const status: NodeState =
      task.stage.key === "ready" ? "succeeded" :
      task.stage.key === "failed" || task.stage.key === "stopped" ? "failed" :
      task.stage.group === "needs" ? "needs" :
      task.stage.key === "working/queued" ? "queued" : "running";
    return { status, latest: task.latest, task: { id: task.id, stage: task.stage, folder: task.folder, spentUsd: task.spentUsd } };
  }
  private project(graph: WorkflowGraph): SynapseView {
    const order = workflowOrder(graph);
    const nodes = graph.nodes.map(n => ({ ...n, ...this.state(n) }));
    const byId = new Map(nodes.map(n => [n.id, n]));
    for (const n of nodes) {
      if (n.taskId) continue;
      const parents = graph.edges.filter(e => e.to === n.id);
      n.status = parents.every(e => byId.get(e.from)?.status === "succeeded") ? "ready" : "waiting";
    }
    return { ...graph, nodes, order };
  }
  /**
   * A user-initiated advance creates only READY steps using Dotg TaskService.
   * No second worker, queue, clock, task table or independent skill executor.
   * Repeated calls never create a second task for a launched step.
   */
  advance(id: string): AdvanceResult {
    let graph = this.load(id);
    const bot = this.store.getBot(graph.botId);
    if (!bot) throw new SynapseError("invalid_bot", "Workflow bot no longer exists");
    if (!graph.nodes.length) return { workflow: this.project(graph), started: [] };
    const started: string[] = [];
    let error: string | undefined;
    for (const nodeId of workflowOrder(graph)) {
      const node = graph.nodes.find(n => n.id === nodeId)!;
      if (node.taskId) continue;
      const parents = graph.edges.filter(e => e.to === nodeId)
        .map(e => graph.nodes.find(n => n.id === e.from)!);
      if (!parents.every(p => this.state(p).status === "succeeded")) continue;
      const deps = parents.map(p => {
        const task = p.taskId ? this.tasks.get(p.taskId) : undefined;
        const summary = task?.latest?.slice(0, 240) || "Completed";
        return `- ${p.title} (Dotg task ${p.taskId}; workspace ${task?.folder ?? "unknown"}): ${summary}`;
      });
      const brief = [node.brief, deps.length ? "Completed prerequisites (reuse existing files/results, do not recreate these tasks):\n" + deps.join("\n") : ""]
        .filter(Boolean).join("\n\n").slice(0, 1500);
      const conversation = this.store.ensureConversation(graph.botId, "web", "console");
      const result = this.tasks.create({ botId: graph.botId, conversationId: conversation.id, title: node.title, brief });
      if (!result.task) { error = result.error ?? "Dotg TaskService rejected the step"; break; }
      // Store only the canonical task ID; task status/results/files stay in Dotg.
      graph = { ...graph, revision: graph.revision + 1,
        nodes: graph.nodes.map(n => n.id === nodeId ? { ...n, taskId: result.task!.id } : n) };
      this.store.setKV(key(id), JSON.stringify(graph));
      started.push(nodeId);
    }
    return { workflow: this.project(graph), started, ...(error ? { error } : {}) };
  }
}
