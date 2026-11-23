/**
 * Canonical Workflow owner: one Meta graph, no private Store or scheduler.
 * Edits are transactional owner operations invoked through Formation.
 */
import { randomUUID } from "node:crypto";
import { assertToken, type JsonValue } from "../../meta/Contract.js";
import { createFacet } from "../../meta/Facet.js";
import { createPortLink, createLink, type Link } from "../../meta/Link.js";
import { RESOURCE_FACET, resourceOf } from "../../meta/Resource.js";
import { changeFacet, createUnit, type Unit } from "../../meta/Unit.js";
import type { AccessContext } from "../../meta/Policy.js";
import type { Store } from "../../meta/Store.js";
import type { Synapse } from "../../synapse/Synapse.js";
import type {
  FormationCreateIntent, FormationIntent, FormationOwner, FormationResult,
} from "../../formation/contracts.js";
import {
  FLOW_RELATION, MAX_STEPS, PORTS_FACET, STEP_FACET, WORKFLOW_FACET,
  readStep, record, stepInput, titleOf, workflowInput, workflowTitle,
  type WorkflowDefinition, type WorkflowFlow, type WorkflowStep,
} from "./definition.js";
import { validateDefinition, validateNewFlow } from "./validation.js";

const id = (prefix: string): string => prefix + randomUUID().replaceAll("-", "");
type Input = Readonly<Record<string, JsonValue>>;
type Change =
  | { readonly action: "rename"; readonly title: string }
  | { readonly action: "add"; readonly step: Omit<WorkflowStep, "id"> }
  | { readonly action: "connect"; readonly from: string; readonly output: string; readonly to: string; readonly input: string }
  | { readonly action: "disconnect"; readonly linkId: string }
  | { readonly action: "remove"; readonly stepId: string };

function only(input: Input, names: readonly string[]): void {
  if (Object.keys(input).some(name => !names.includes(name)))
    throw new Error("Workflow: invalid operation fields");
}
function token(input: unknown, label: string): string {
  assertToken(input, label);
  return input;
}

export class Workflow {
  constructor(readonly store: Store, readonly synapse: Synapse) {
    if (synapse.meta.store !== store || synapse.meta.graph !== store.graph)
      throw new Error("Workflow: Meta and Synapse must use the canonical Store");
    synapse.registerProvider({
      owner: "workflow",
      exists: entityId => this.belongs(entityId),
      canRead: (actorId, entityId) => this.belongs(entityId, actorId),
      canWrite: (actorId, entityId) => this.belongs(entityId, actorId),
    });
  }

  /** The owner is its Meta Unit; this query checks identity, not a second catalogue. */
  private belongs(unitId: string, actorId?: string): boolean {
    const row = this.store.db.prepare("SELECT scope FROM meta_units WHERE id = ?").get(unitId) as
      { scope?: string } | undefined;
    const scope = row?.scope;
    if (!scope || !scope.startsWith("bot:") || (actorId !== undefined && scope !== actorId))
      return false;
    const unit = this.store.graph.unit(unitId, { actorId: scope, scopes: [scope] });
    const ref = unit && resourceOf(unit);
    return ref?.owner === "workflow" && ref.entityId === unitId &&
      (ref.kind === "definition" || ref.kind === "step");
  }

  private authorize(actor: AccessContext): string {
    if (!actor || !actor.actorId?.startsWith("bot:") ||
        !Array.isArray(actor.scopes) || !actor.scopes.includes(actor.actorId) ||
        !this.store.getBot(actor.actorId.slice(4)))
      throw new Error("Workflow: unauthorized actor");
    return actor.actorId;
  }

  private root(rootId: string, actor: AccessContext): Unit {
    this.authorize(actor);
    const unit = this.store.graph.unit(rootId, actor);
    const ref = unit && resourceOf(unit);
    if (!unit || !ref || ref.owner !== "workflow" || ref.kind !== "definition" ||
        !this.synapse.providers.readable(actor.actorId, ref))
      throw new Error("Workflow: unavailable definition");
    workflowTitle(unit);
    return unit;
  }

  /** Only actual graph links are read; nothing here maintains another node graph. */
  get(rootId: string, actor: AccessContext): WorkflowDefinition {
    const root = this.root(rootId, actor);
    const matches = this.store.graph.traverse(rootId, actor,
      { relation: "contains", direction: "outgoing", maxDepth: 1, maxResults: MAX_STEPS + 2 },
      unit => {
        if (unit.id === rootId) return true;
        const ref = resourceOf(unit);
        return !!ref && ref.owner === "workflow" && ref.kind === "step" &&
          this.synapse.providers.readable(actor.actorId, ref);
      });
    if (matches.length > MAX_STEPS + 1) throw new Error("Workflow: step limit exceeded");
    const steps = matches.slice(1).map(({ unit }) => readStep(unit));
    const links = this.store.graph.linksAmong([rootId, ...steps.map(s => s.id)], actor, 2048);
    const flows: WorkflowFlow[] = links.filter(link => link.relation === FLOW_RELATION)
      .map(link => {
        if (!link.sourceHandle || !link.targetHandle)
          throw new Error("Workflow: untyped flow");
        return Object.freeze({
          id: link.id, source: link.from, target: link.to,
          output: link.sourceHandle, input: link.targetHandle,
        });
      });
    const definition: WorkflowDefinition = Object.freeze({
      id: root.id, revision: root.revision, title: workflowTitle(root),
      steps: Object.freeze(steps), flows: Object.freeze(flows),
    });
    validateDefinition(definition);
    return definition;
  }

  create(input: JsonValue, actor: AccessContext): WorkflowDefinition {
    const scope = this.authorize(actor);
    const data = workflowInput(input);
    const unitId = id("wf:");
    const unit = createUnit(unitId, scope, {
      [RESOURCE_FACET]: createFacet(1, { owner: "workflow", entityId: unitId, kind: "definition" }),
      [WORKFLOW_FACET]: createFacet(1, data),
    });
    this.store.transaction(() => this.store.graph.createUnit(unit, actor));
    return this.get(unitId, actor);
  }

  /** Validate the full operation before Formation issues an immutable plan. */
  private change(intent: FormationIntent, definition: WorkflowDefinition): Change {
    if (intent.targetUnitId !== definition.id || intent.expectedRevision !== definition.revision)
      throw new Error("Workflow: stale definition revision");
    const data = record(intent.input);
    switch (intent.kind) {
      case "workflow.rename": {
        only(data, ["title"]);
        return { action: "rename", title: titleOf(data.title) };
      }
      case "workflow.add-step": {
        const step = stepInput(intent.input);
        if (definition.steps.length >= MAX_STEPS) throw new Error("Workflow: step limit exceeded");
        return { action: "add", step };
      }
      case "workflow.connect": {
        only(data, ["from", "output", "to", "input"]);
        const from = token(data.from, "source step");
        const output = token(data.output, "output handle");
        const to = token(data.to, "target step");
        const input = token(data.input, "input handle");
        validateNewFlow(definition, { id: "planned", source: from, target: to, output, input });
        return { action: "connect", from, output, to, input };
      }
      case "workflow.disconnect": {
        only(data, ["linkId"]);
        const linkId = token(data.linkId, "flow Link");
        if (!definition.flows.some(flow => flow.id === linkId))
          throw new Error("Workflow: unavailable flow");
        return { action: "disconnect", linkId };
      }
      case "workflow.remove-step": {
        only(data, ["stepId"]);
        const stepId = token(data.stepId, "step ID");
        if (!definition.steps.some(step => step.id === stepId))
          throw new Error("Workflow: unavailable step");
        return { action: "remove", stepId };
      }
      default: throw new Error("Workflow: unsupported operation");
    }
  }

  preview(intent: FormationIntent, actor: AccessContext): { revision: number } {
    const definition = this.get(intent.targetUnitId, actor);
    this.change(intent, definition);
    return { revision: definition.revision };
  }

  /** Atomic: all edits are on the one SQLite Meta Graph, with root revision CAS. */
  commit(intent: FormationIntent, actor: AccessContext): FormationResult {
    return this.store.transaction(() => {
      const root = this.root(intent.targetUnitId, actor);
      const definition = this.get(root.id, actor);
      const command = this.change(intent, definition);
      let output: JsonValue | undefined;
      if (command.action === "add") {
        const stepId = id("wfs:");
        const unit = createUnit(stepId, root.scope, {
          [RESOURCE_FACET]: createFacet(1, { owner: "workflow", entityId: stepId, kind: "step" }),
          [STEP_FACET]: createFacet(1, { title: command.step.title, kind: command.step.kind }),
          [PORTS_FACET]: createFacet(1, {
            inputs: command.step.inputs, outputs: command.step.outputs,
          }),
        });
        this.store.graph.createUnit(unit, actor);
        this.store.graph.createLink(createLink(id("wfl:"), root.id, stepId, "contains"), actor);
        output = { stepId };
      } else if (command.action === "connect") {
        const linkId = id("wfl:");
        this.store.graph.createLink(createPortLink(
          linkId, command.from, command.output, command.to, command.input, FLOW_RELATION,
        ), actor);
        output = { linkId };
      } else if (command.action === "disconnect") {
        this.store.graph.deleteLink(command.linkId, actor);
      } else if (command.action === "remove") {
        const all = this.store.graph.linksAmong([root.id, ...definition.steps.map(s => s.id)], actor, 2048);
        const toDelete: Link[] = all.filter(link => link.from === command.stepId || link.to === command.stepId);
        for (const link of toDelete) this.store.graph.deleteLink(link.id, actor);
        const step = this.store.graph.unit(command.stepId, actor);
        if (!step) throw new Error("Workflow: unavailable step");
        this.store.graph.deleteUnit(command.stepId, step.revision, actor);
      }
      const title = command.action === "rename" ? command.title : definition.title;
      const next = changeFacet(root, WORKFLOW_FACET, createFacet(1, { title }));
      const updated = this.store.graph.updateUnit(next, intent.expectedRevision, actor);
      return Object.freeze({
        revision: updated.revision, ...(output === undefined ? {} : { output }),
      });
    });
  }
}

/** The only Formation adapter for Workflow; neither UI nor agents write Meta directly. */
export function workflowFormationOwner(workflow: Workflow): FormationOwner {
  return Object.freeze({
    owner: "workflow",
    previewCreate(intent: FormationCreateIntent, actor: AccessContext) {
      if (intent.kind !== "workflow.create") throw new Error("Workflow: unsupported creation");
      workflowInput(intent.input);
      // Verify the actor is an existing, trusted Dotg bot principal.
      if (!actor?.actorId?.startsWith("bot:") || !actor.scopes?.includes(actor.actorId) ||
          !workflow.store.getBot(actor.actorId.slice(4)))
        throw new Error("Workflow: unauthorized actor");
      return { revision: 0 };
    },
    commitCreate(intent: FormationCreateIntent, actor: AccessContext) {
      if (intent.kind !== "workflow.create") throw new Error("Workflow: unsupported creation");
      const created = workflow.create(intent.input, actor);
      return { targetUnitId: created.id, revision: created.revision };
    },
    preview(intent: FormationIntent, actor: AccessContext) {
      return workflow.preview(intent, actor);
    },
    commit(intent: FormationIntent, actor: AccessContext) {
      return workflow.commit(intent, actor);
    },
  });
}
