import { describe, expect, it } from "vitest";
import { SynapseService } from "../src/synapse/Service.js";
import { executionScope, invalidatedScope, validateDraft, workflowOrder } from "../src/synapse/Workflow.js";

const step = (id: string, title = id) => ({ id, title, brief: "Produce " + title, x: 20, y: 30 });
const draft = (edges: Array<{ from: string; to: string }> = []) => ({
  title: "Film production", nodes: [step("script"), step("scene"), step("render")], edges,
});

function fakeHost() {
  const kv = new Map<string, string>();
  const stages = new Map<string, string>();
  const started: Array<{ title: string; brief: string; botId: string }> = [];
  const store = {
    getKV: (key: string) => kv.get(key),
    setKV: (key: string, value: string) => { kv.set(key, value); },
    listKV: (prefix: string) => [...kv].filter(([k]) => k.startsWith(prefix)),
    deleteKV: (key: string) => { kv.delete(key); },
    getBot: (id: string) => id === "bot-1" ? { id } : undefined,
    ensureConversation: (id: string) => ({ id: id + ":web:console" }),
  };
  const tasks = {
    create: (args: { title: string; brief: string; botId: string }) => {
      started.push(args);
      const id = "t_" + started.length;
      stages.set(id, "working/queued");
      return { task: { id } };
    },
    get: (id: string) => {
      const state = stages.get(id);
      return state ? {
        id, latest: state === "ready" ? "Finished" : "",
        stage: { key: state, group: state === "ready" ? "ended" : "working" },
        folder: "tasks/existing-" + id, spentUsd: 0,
      } : undefined;
    },
  };
  const service = new SynapseService(
    store as unknown as ConstructorParameters<typeof SynapseService>[0],
    tasks as unknown as ConstructorParameters<typeof SynapseService>[1],
  );
  return { service, kv, stages, started };
}

describe("Dotg Synapse DAG", () => {
  it("validates identifiers, missing edges, duplicate links, and cycles", () => {
    const f = draft([{ from: "script", to: "scene" }, { from: "scene", to: "render" }]);
    expect(workflowOrder(validateDraft(f))).toEqual(["script", "scene", "render"]);
    expect(() => validateDraft(draft([{ from: "scene", to: "script" }, { from: "script", to: "scene" }]))).toThrow("cycle");
    expect(() => validateDraft(draft([{ from: "absent", to: "scene" }]))).toThrow("connection");
    expect(() => validateDraft(draft([{ from: "scene", to: "render" }, { from: "scene", to: "render" }]))).toThrow("Duplicate");
  });

  it("preserves upstream and downstream scope semantics from Artfull Synapse", () => {
    const g = validateDraft(draft([{ from: "script", to: "scene" }, { from: "scene", to: "render" }]));
    expect(executionScope(g, ["render"])).toEqual(["script", "scene", "render"]);
    expect(invalidatedScope(g, ["scene"])).toEqual(["scene", "render"]);
  });

  it("starts only ready steps via canonical Dotg TaskService and never duplicates runs", () => {
    const { service, stages, started, kv } = fakeHost();
    let g = service.create("bot-1", "Film production");
    g = service.save(g.id, g.revision, draft([{ from: "script", to: "scene" }, { from: "scene", to: "render" }]));
    const initial = service.advance(g.id);
    expect(initial.started).toEqual(["script"]);
    expect(initial.workflow.nodes.find(n => n.id === "script")?.taskId).toBe("t_1");
    expect(service.advance(g.id).started).toEqual([]);
    stages.set("t_1", "ready");
    expect(service.advance(g.id).started).toEqual(["scene"]);
    stages.set("t_2", "ready");
    expect(service.advance(g.id).started).toEqual(["render"]);
    expect(service.advance(g.id).started).toEqual([]);
    expect(started).toHaveLength(3);
    expect(started[1].brief).toContain("Dotg task t_1");
    const saved = JSON.parse(kv.get("synapse:flow:" + g.id)!);
    expect(saved.nodes[0].taskId).toBe("t_1");
    expect(saved.nodes[0].status).toBeUndefined(); // No duplicate task status/results in KV.
  });

  it("continues unlocked descendants from Dotg's existing task-change callback", () => {
    const { service, stages, started } = fakeHost();
    const flow = service.create("bot-1", "Film");
    service.save(flow.id, flow.revision, draft([
      { from: "script", to: "scene" }, { from: "scene", to: "render" },
    ]));
    service.advance(flow.id);
    expect(started).toHaveLength(1);
    service.onTaskChanged("t_1"); // still queued: nothing new
    expect(started).toHaveLength(1);
    stages.set("t_1", "ready");
    service.onTaskChanged("t_1");
    expect(started).toHaveLength(2);
    service.onTaskChanged("t_1"); // idempotent
    expect(started).toHaveLength(2);
    stages.set("t_2", "ready");
    service.onTaskChanged("t_2");
    expect(started).toHaveLength(3);
  });

  it("rejects stale revisions and modifications to started task dependencies", () => {
    const { service } = fakeHost();
    let g = service.create("bot-1", "Production");
    g = service.save(g.id, g.revision, draft());
    service.advance(g.id);
    const current = service.get(g.id);
    expect(() => service.save(g.id, g.revision, draft())).toThrow("reload");
    expect(() => service.save(current.id, current.revision, {
      ...draft(), nodes: [step("script", "Changed"), step("scene"), step("render")],
    })).toThrow("started");
    expect(() => service.save(current.id, current.revision, draft([{ from: "scene", to: "script" }]))).toThrow("started");
  });

  it("never deletes existing Dotg tasks when the workflow is removed", () => {
    const { service, started } = fakeHost();
    const graph = service.create("bot-1", "Production");
    service.save(graph.id, graph.revision, { title: "Production", nodes: [step("single")], edges: [] });
    service.advance(graph.id);
    service.remove(graph.id);
    expect(started).toHaveLength(1);
    expect(() => service.get(graph.id)).toThrow("not found");
  });
});
