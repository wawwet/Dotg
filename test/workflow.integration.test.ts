import { describe, expect, it } from "vitest";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { synapseActor } from "../src/synapse/Integration.js";
import { Formation } from "../src/formation/formation.js";
import { Session } from "../src/session/session.js";
import { Workflow, workflowFormationOwner } from "../src/workspace/workflow/workflow.js";
import { projectWorkflow } from "../src/workspace/workflow/projection.js";

function setup() {
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const synapse = new Synapse(new Meta(store));
  const workflow = new Workflow(store, synapse);
  const formation = new Formation(synapse, [workflowFormationOwner(workflow)]);
  return { store, synapse, workflow, formation,
    actor: synapseActor("one"), stranger: synapseActor("two") };
}

describe("Workflow shares Meta, Synapse and Formation", () => {
  it("creates an authorized definition through Formation without a second graph", async () => {
    const { store, workflow, formation, actor, stranger } = setup();
    const plan = await formation.previewCreate({
      owner: "workflow", kind: "workflow.create", input: { title: "Video pipeline" },
    }, actor);
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM meta_units").get()).toMatchObject({ n: 0 });
    const created = await formation.commitCreate(plan, actor);
    expect(created.revision).toBe(0);
    const def = workflow.get(created.targetUnitId, actor);
    expect(def).toMatchObject({ title: "Video pipeline", steps: [], flows: [] });
    expect(workflow.synapse.meta.store).toBe(store);
    expect(() => workflow.get(created.targetUnitId, stranger)).toThrow("unavailable");
    await expect(formation.commitCreate(plan, actor)).rejects.toThrow("consumed");
    store.close();
  });

  it("attaches a reusable Workflow to an existing Session without a new Session store", async () => {
    const { store, synapse, workflow, formation, actor } = setup();
    const conversation = store.ensureConversation("one", "web", "console", "Workflow context");
    const created = await formation.applyCreate({
      owner: "workflow", kind: "workflow.create", input: { title: "Shared flow" },
    }, actor);
    const session = new Session(store, synapse);
    const linked = session.attach("one", conversation.id, {
      unitId: created.targetUnitId, label: "@workflow",
    });
    expect(linked.unitId).toBe(created.targetUnitId);
    expect(session.resources("one", conversation.id).map(item => item.unitId))
      .toContain(created.targetUnitId);
    expect(workflow.get(created.targetUnitId, actor).title).toBe("Shared flow");
    store.close();
  });

  it("keeps typed ports and all flow Links on the same revisioned Meta graph", async () => {
    const { store, workflow, formation, actor } = setup();
    const created = await formation.applyCreate({
      owner: "workflow", kind: "workflow.create", input: { title: "Film" },
    }, actor);
    const id = created.targetUnitId;
    const a = await formation.apply({
      targetUnitId: id, expectedRevision: 0, kind: "workflow.add-step",
      input: { title: "Script", kind: "agent",
        inputs: { prior: { type: "text" } }, outputs: { result: { type: "text" } } },
    }, actor);
    const b = await formation.apply({
      targetUnitId: id, expectedRevision: a.revision, kind: "workflow.add-step",
      input: { title: "Review", kind: "approval",
        inputs: { script: { type: "text" } }, outputs: { approved: { type: "text" } } },
    }, actor);
    const source = (a.output as { stepId: string }).stepId;
    const target = (b.output as { stepId: string }).stepId;
    const link = await formation.apply({
      targetUnitId: id, expectedRevision: b.revision, kind: "workflow.connect",
      input: { from: source, output: "result", to: target, input: "script" },
    }, actor);
    const def = workflow.get(id, actor);
    expect(def.steps).toHaveLength(2);
    expect(def.flows).toMatchObject([{ source, target, output: "result", input: "script" }]);
    expect(def.revision).toBe(link.revision);
    const projected = projectWorkflow(def);
    expect(projected.nodes).toHaveLength(2);
    expect(projected.edges[0].id).toBe(def.flows[0].id);
    expect(workflow.synapse.impact(source, actor).map(x => x.unit.id)).toContain(target);
    expect(workflow.synapse.lineage(target, actor).map(x => x.unit.id)).toContain(source);
    const stored = store.graph.linksAmong([id, source, target], actor);
    expect(stored.filter(e => e.relation === "contains")).toHaveLength(2);
    expect(stored.filter(e => e.relation === "workflow-flow")).toHaveLength(1);
    store.close();
  });

  it("blocks cycles, invalid ports, stale edits and cross-bot edits", async () => {
    const { store, workflow, formation, actor, stranger } = setup();
    const created = await formation.applyCreate({
      owner: "workflow", kind: "workflow.create", input: { title: "Safe" },
    }, actor);
    const id = created.targetUnitId;
    const a = await formation.apply({ targetUnitId: id, expectedRevision: 0,
      kind: "workflow.add-step",
      input: { title: "A", kind: "agent",
        inputs: { input: { type: "text" } }, outputs: { output: { type: "text" } } },
    }, actor);
    const b = await formation.apply({ targetUnitId: id, expectedRevision: a.revision,
      kind: "workflow.add-step",
      input: { title: "B", kind: "agent",
        inputs: { input: { type: "text" } }, outputs: { output: { type: "text" } } },
    }, actor);
    const source = (a.output as { stepId: string }).stepId;
    const target = (b.output as { stepId: string }).stepId;
    const stale = await formation.preview({ targetUnitId: id, expectedRevision: b.revision,
      kind: "workflow.rename", input: { title: "Stale" } }, actor);
    const c = await formation.apply({ targetUnitId: id, expectedRevision: b.revision,
      kind: "workflow.connect", input: { from: source, output: "output", to: target, input: "input" } }, actor);
    await expect(formation.commit(stale, actor)).rejects.toThrow("stale");
    await expect(formation.preview({ targetUnitId: id, expectedRevision: c.revision,
      kind: "workflow.connect", input: { from: target, output: "output", to: source, input: "input" } }, actor))
      .rejects.toThrow("cycle");
    await expect(formation.preview({ targetUnitId: id, expectedRevision: c.revision,
      kind: "workflow.connect", input: { from: source, output: "missing", to: target, input: "input" } }, actor))
      .rejects.toThrow("incompatible");
    await expect(formation.preview({ targetUnitId: id, expectedRevision: c.revision,
      kind: "workflow.rename", input: { title: "Unauthorized" } }, stranger))
      .rejects.toThrow();
    expect(workflow.get(id, actor).flows).toHaveLength(1);
    store.close();
  });

  it("disconnects and deletes steps atomically without orphaned Link records", async () => {
    const { store, workflow, formation, actor } = setup();
    const created = await formation.applyCreate({
      owner: "workflow", kind: "workflow.create", input: { title: "Cleanup" },
    }, actor);
    const id = created.targetUnitId;
    const a = await formation.apply({ targetUnitId: id, expectedRevision: 0,
      kind: "workflow.add-step", input: { title: "To delete", kind: "agent" } }, actor);
    const stepId = (a.output as { stepId: string }).stepId;
    const b = await formation.apply({ targetUnitId: id, expectedRevision: a.revision,
      kind: "workflow.remove-step", input: { stepId } }, actor);
    expect(b.revision).toBe(a.revision + 1);
    expect(workflow.get(id, actor).steps).toHaveLength(0);
    expect(store.graph.unit(stepId, actor)).toBeUndefined();
    expect(store.graph.linksAmong([id], actor)).toHaveLength(0);
    store.close();
  });
});
