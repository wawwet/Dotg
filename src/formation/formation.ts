/** One UI/Agent authoring boundary; owners retain all execution and persistence. */
import { assertToken, jsonValue } from "../meta/Contract.js";
import type { AccessContext } from "../meta/Policy.js";
import type { Synapse } from "../synapse/Synapse.js";
import { formationIntent, formationCreateIntent } from "./intent.js";
import { observeFormation } from "./observe.js";
import type {
  FormationCreateIntent, FormationCreatePlan, FormationCreateResult,
  FormationEvent, FormationIntent, FormationListener, FormationObservation,
  FormationOwner, FormationPlan, FormationResult,
} from "./contracts.js";

export class Formation {
  private readonly owners = new Map<string, FormationOwner>();
  private readonly issued = new WeakMap<object, { actorId: string; scopes: readonly string[] }>();
  private readonly consumed = new WeakSet<object>();
  private readonly listeners = new Set<FormationListener>();

  constructor(private readonly synapse: Synapse, owners: readonly FormationOwner[] = []) {
    if (!synapse?.meta?.graph) throw new Error("Formation: canonical Synapse required");
    for (const owner of owners) {
      assertToken(owner?.owner, "Formation owner");
      if (this.owners.has(owner.owner) ||
          typeof owner.preview !== "function" || typeof owner.commit !== "function")
        throw new Error("Formation: duplicate or invalid owner");
      this.owners.set(owner.owner, owner);
    }
  }

  observe(targetUnitId: string, actor: AccessContext): FormationObservation {
    return observeFormation(this.synapse, targetUnitId, actor);
  }

  private authorize(intent: FormationIntent, actor: AccessContext): FormationOwner {
    const observation = this.observe(intent.targetUnitId, actor);
    if (!this.synapse.providers.writable(actor.actorId, observation.resource))
      throw new Error("Formation: write access denied");
    const owner = this.owners.get(observation.owner);
    if (!owner) throw new Error("Formation: resource owner has no edit adapter");
    return owner;
  }

  async preview(request: FormationIntent, actor: AccessContext): Promise<FormationPlan> {
    const intent = formationIntent(request);
    const owner = this.authorize(intent, actor);
    const prepared = await owner.preview(intent, actor);
    if (!prepared || !Number.isSafeInteger(prepared.revision) || prepared.revision < 0)
      throw new Error("Formation: invalid owner preview");
    if (prepared.revision !== intent.expectedRevision)
      throw new Error("Formation: stale resource revision");
    const plan = Object.freeze({
      intent, owner: owner.owner,
      ...(prepared.summary === undefined ? {} : { summary: jsonValue(prepared.summary) }),
    });
    this.issued.set(plan, {
      actorId: actor.actorId,
      scopes: Object.freeze([...actor.scopes]),
    });
    return plan;
  }

  async commit(plan: FormationPlan, actor: AccessContext): Promise<FormationResult> {
    const issued = this.issued.get(plan);
    if (!issued) throw new Error("Formation: foreign plan");
    if (this.consumed.has(plan)) throw new Error("Formation: consumed plan");
    if (issued.actorId !== actor?.actorId ||
        !Array.isArray(actor.scopes) ||
        issued.scopes.length !== actor.scopes.length ||
        issued.scopes.some(scope => !actor.scopes.includes(scope)))
      throw new Error("Formation: plan actor mismatch");
    const owner = this.authorize(plan.intent, actor);
    if (owner.owner !== plan.owner) throw new Error("Formation: owner changed");
    const current = await owner.preview(plan.intent, actor);
    if (!current || current.revision !== plan.intent.expectedRevision)
      throw new Error("Formation: stale resource revision");
    // Block concurrent commits of the same issued plan, even when the owner is async.
    this.consumed.add(plan);
    const result = await owner.commit(plan.intent, actor);
    if (!result || !Number.isSafeInteger(result.revision) || result.revision < 0)
      throw new Error("Formation: invalid owner result");
    const safeResult: FormationResult = Object.freeze({
      revision: result.revision,
      ...(result.output === undefined ? {} : { output: jsonValue(result.output) }),
    });
    this.changed({
      targetUnitId: plan.intent.targetUnitId, owner: owner.owner,
      kind: plan.intent.kind, revision: safeResult.revision,
    });
    return safeResult;
  }

  async apply(request: FormationIntent, actor: AccessContext): Promise<FormationResult> {
    return this.commit(await this.preview(request, actor), actor);
  }

  /** Preview creation without writing or fabricating a target Unit. */
  async previewCreate(request: FormationCreateIntent, actor: AccessContext): Promise<FormationCreatePlan> {
    const intent = formationCreateIntent(request);
    if (!actor?.actorId || !Array.isArray(actor.scopes) || !actor.scopes.length)
      throw new Error("Formation: invalid create actor");
    const owner = this.owners.get(intent.owner);
    if (!owner?.previewCreate || !owner.commitCreate)
      throw new Error("Formation: owner cannot create resource");
    const preview = await owner.previewCreate(intent, actor);
    if (!preview || !Number.isSafeInteger(preview.revision) || preview.revision !== 0)
      throw new Error("Formation: invalid create preview");
    const plan = Object.freeze({
      intent, owner: owner.owner,
      ...(preview.summary === undefined ? {} : { summary: jsonValue(preview.summary) }),
    });
    this.issued.set(plan, { actorId: actor.actorId, scopes: Object.freeze([...actor.scopes]) });
    return plan;
  }

  async commitCreate(plan: FormationCreatePlan, actor: AccessContext): Promise<FormationCreateResult> {
    const issued = this.issued.get(plan);
    if (!issued) throw new Error("Formation: foreign create plan");
    if (this.consumed.has(plan)) throw new Error("Formation: consumed create plan");
    if (issued.actorId !== actor?.actorId || !Array.isArray(actor.scopes) ||
        issued.scopes.length !== actor.scopes.length ||
        issued.scopes.some(scope => !actor.scopes.includes(scope)))
      throw new Error("Formation: create actor mismatch");
    const owner = this.owners.get(plan.owner);
    if (!owner?.previewCreate || !owner.commitCreate || plan.owner !== plan.intent.owner)
      throw new Error("Formation: invalid create owner");
    await owner.previewCreate(plan.intent, actor);
    this.consumed.add(plan);
    const result = await owner.commitCreate(plan.intent, actor);
    if (!result || !Number.isSafeInteger(result.revision) || result.revision < 0)
      throw new Error("Formation: invalid create result");
    const resource = this.observe(result.targetUnitId, actor);
    if (resource.owner !== owner.owner || resource.unit.revision !== result.revision)
      throw new Error("Formation: created resource mismatch");
    const safe: FormationCreateResult = Object.freeze({
      targetUnitId: resource.targetUnitId,
      revision: result.revision,
      ...(result.output === undefined ? {} : { output: jsonValue(result.output) }),
    });
    this.changed({ targetUnitId: safe.targetUnitId, owner: owner.owner,
      kind: plan.intent.kind, revision: safe.revision });
    return safe;
  }

  async applyCreate(request: FormationCreateIntent, actor: AccessContext): Promise<FormationCreateResult> {
    return this.commitCreate(await this.previewCreate(request, actor), actor);
  }

  /**
   * Notifications are advisory, not a second event database. Call this from
   * a trusted owner when a change bypasses Formation (for example a saved file).
   */
  changed(event: FormationEvent): void {
    assertToken(event.targetUnitId, "Formation event target");
    assertToken(event.owner, "Formation event owner");
    assertToken(event.kind, "Formation event kind");
    if (!Number.isSafeInteger(event.revision) || event.revision < 0)
      throw new Error("Formation: invalid event revision");
    const notice = Object.freeze({ ...event });
    for (const listener of this.listeners) {
      try { listener(notice); } catch { /* observer failure cannot roll back an owner commit */ }
    }
  }

  subscribe(listener: FormationListener): () => void {
    if (typeof listener !== "function") throw new Error("Formation: invalid listener");
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}
export type { FormationCreateIntent, FormationCreatePlan, FormationCreateResult,
  FormationEvent, FormationIntent, FormationObservation, FormationOwner,
  FormationPlan, FormationPreview, FormationResult } from "./contracts.js";
