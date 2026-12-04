/** Shared authoring boundary; canonical owners retain execution and persistence. */
import { assertToken, jsonValue, type JsonValue } from "../meta/Contract.js";
import { resourceOf, type ResourceRef } from "../meta/Resource.js";
import type { AccessContext } from "../meta/Policy.js";
import type { Unit } from "../meta/Unit.js";
import type { Synapse } from "../synapse/Synapse.js";

/** One edit format for trusted UI and agent hosts. Actor identity is NOT user input. */
export interface OperationIntent {
  readonly targetUnitId: string;
  readonly kind: string;
  readonly expectedRevision: number;
  readonly input: JsonValue;
}

/** Creation has no existing target Unit; the trusted owner authorizes the scope. */
export interface OperationCreateIntent {
  readonly owner: string;
  readonly kind: string;
  readonly input: JsonValue;
}
export interface OperationCreatePlan {
  readonly intent: OperationCreateIntent;
  readonly owner: string;
  readonly summary?: JsonValue;
}
export interface OperationCreateResult {
  readonly targetUnitId: string;
  readonly revision: number;
  readonly output?: JsonValue;
}

export interface OperationObservation {
  readonly targetUnitId: string;
  readonly owner: string;
  readonly resource: ResourceRef;
  readonly unit: Unit;
}

export interface OperationPreview {
  readonly revision: number;
  readonly summary?: JsonValue;
}

export interface OperationPlan {
  readonly intent: OperationIntent;
  readonly owner: string;
  readonly summary?: JsonValue;
}

export interface OperationResult {
  readonly revision: number;
  readonly output?: JsonValue;
}

export interface OperationEvent {
  readonly targetUnitId: string;
  readonly owner: string;
  readonly kind: string;
  readonly revision: number;
}

/** The real owner prepares and persists its own changes; CollabOperations owns neither bytes nor state. */
export interface OperationOwner {
  readonly owner: string;
  preview(intent: OperationIntent, actor: AccessContext): OperationPreview | Promise<OperationPreview>;
  commit(intent: OperationIntent, actor: AccessContext): OperationResult | Promise<OperationResult>;
  /** Optional owner-authorized create path; no fake target or bypass of permissions. */
  previewCreate?(intent: OperationCreateIntent, actor: AccessContext): OperationPreview | Promise<OperationPreview>;
  commitCreate?(intent: OperationCreateIntent, actor: AccessContext): OperationCreateResult | Promise<OperationCreateResult>;
}

export type OperationListener = (event: OperationEvent) => void;

/** Copy, bound and freeze the request; a caller cannot mutate it after preview. */
export function operationIntent(input: unknown): OperationIntent {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("CollabOperations: invalid intent");
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key =>
      !["targetUnitId", "kind", "expectedRevision", "input"].includes(key)) ||
      !Object.hasOwn(value, "input"))
    throw new Error("CollabOperations: invalid intent fields");
  assertToken(value.targetUnitId, "CollabOperations target");
  assertToken(value.kind, "CollabOperations kind");
  if (!Number.isSafeInteger(value.expectedRevision) ||
      (value.expectedRevision as number) < 0)
    throw new Error("CollabOperations: invalid expected revision");
  return Object.freeze({
    targetUnitId: value.targetUnitId,
    kind: value.kind,
    expectedRevision: value.expectedRevision as number,
    input: jsonValue(value.input),
  });
}

/** Creation requests are strictly bounded and cannot impersonate an actor. */
export function operationCreateIntent(input: unknown): OperationCreateIntent {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("CollabOperations: invalid create intent");
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key => !["owner", "kind", "input"].includes(key)) ||
      !Object.hasOwn(value, "input"))
    throw new Error("CollabOperations: invalid create fields");
  assertToken(value.owner, "CollabOperations create owner");
  assertToken(value.kind, "CollabOperations create kind");
  return Object.freeze({
    owner: value.owner, kind: value.kind, input: jsonValue(value.input),
  });
}

/** Always resolve via Synapse and the canonical graph, never a cached shadow copy. */
export function observeResource(
  synapse: Synapse, targetUnitId: string, actor: AccessContext,
): OperationObservation {
  assertToken(targetUnitId, "CollabOperations target");
  synapse.resolve({ unitId: targetUnitId, label: "collab" }, actor);
  const unit = synapse.meta.graph.unit(targetUnitId, actor);
  const resource = unit && resourceOf(unit);
  if (!unit || !resource)
    throw new Error("CollabOperations: unavailable resource");
  return Object.freeze({ targetUnitId, owner: resource.owner, resource, unit });
}

export class CollabOperations {
  private readonly owners = new Map<string, OperationOwner>();
  private readonly issued = new WeakMap<object, { actorId: string; scopes: readonly string[] }>();
  private readonly consumed = new WeakSet<object>();
  private readonly listeners = new Set<OperationListener>();

  constructor(private readonly synapse: Synapse, owners: readonly OperationOwner[] = []) {
    if (!synapse?.meta?.graph) throw new Error("CollabOperations: canonical Synapse required");
    for (const owner of owners) {
      assertToken(owner?.owner, "CollabOperations owner");
      if (this.owners.has(owner.owner) ||
          typeof owner.preview !== "function" || typeof owner.commit !== "function")
        throw new Error("CollabOperations: duplicate or invalid owner");
      this.owners.set(owner.owner, owner);
    }
  }

  observe(targetUnitId: string, actor: AccessContext): OperationObservation {
    return observeResource(this.synapse, targetUnitId, actor);
  }

  private authorize(intent: OperationIntent, actor: AccessContext): OperationOwner {
    const observation = this.observe(intent.targetUnitId, actor);
    if (!this.synapse.providers.writable(actor.actorId, observation.resource))
      throw new Error("CollabOperations: write access denied");
    const owner = this.owners.get(observation.owner);
    if (!owner) throw new Error("CollabOperations: resource owner has no edit adapter");
    return owner;
  }

  async preview(request: OperationIntent, actor: AccessContext): Promise<OperationPlan> {
    const intent = operationIntent(request);
    const owner = this.authorize(intent, actor);
    const prepared = await owner.preview(intent, actor);
    if (!prepared || !Number.isSafeInteger(prepared.revision) || prepared.revision < 0)
      throw new Error("CollabOperations: invalid owner preview");
    if (prepared.revision !== intent.expectedRevision)
      throw new Error("CollabOperations: stale resource revision");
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

  async commit(plan: OperationPlan, actor: AccessContext): Promise<OperationResult> {
    const issued = this.issued.get(plan);
    if (!issued) throw new Error("CollabOperations: foreign plan");
    if (this.consumed.has(plan)) throw new Error("CollabOperations: consumed plan");
    if (issued.actorId !== actor?.actorId ||
        !Array.isArray(actor.scopes) ||
        issued.scopes.length !== actor.scopes.length ||
        issued.scopes.some(scope => !actor.scopes.includes(scope)))
      throw new Error("CollabOperations: plan actor mismatch");
    const owner = this.authorize(plan.intent, actor);
    if (owner.owner !== plan.owner) throw new Error("CollabOperations: owner changed");
    const current = await owner.preview(plan.intent, actor);
    if (!current || current.revision !== plan.intent.expectedRevision)
      throw new Error("CollabOperations: stale resource revision");
    // Recheck after awaiting the owner: both callers may have passed the first check.
    if (this.consumed.has(plan)) throw new Error("CollabOperations: consumed plan");
    this.consumed.add(plan);
    const result = await owner.commit(plan.intent, actor);
    if (!result || !Number.isSafeInteger(result.revision) || result.revision < 0)
      throw new Error("CollabOperations: invalid owner result");
    const safeResult: OperationResult = Object.freeze({
      revision: result.revision,
      ...(result.output === undefined ? {} : { output: jsonValue(result.output) }),
    });
    this.changed({
      targetUnitId: plan.intent.targetUnitId, owner: owner.owner,
      kind: plan.intent.kind, revision: safeResult.revision,
    });
    return safeResult;
  }

  async apply(request: OperationIntent, actor: AccessContext): Promise<OperationResult> {
    return this.commit(await this.preview(request, actor), actor);
  }

  /** Preview creation without writing or fabricating a target Unit. */
  async previewCreate(request: OperationCreateIntent, actor: AccessContext): Promise<OperationCreatePlan> {
    const intent = operationCreateIntent(request);
    if (!actor?.actorId || !Array.isArray(actor.scopes) || !actor.scopes.length)
      throw new Error("CollabOperations: invalid create actor");
    const owner = this.owners.get(intent.owner);
    if (!owner?.previewCreate || !owner.commitCreate)
      throw new Error("CollabOperations: owner cannot create resource");
    const preview = await owner.previewCreate(intent, actor);
    if (!preview || !Number.isSafeInteger(preview.revision) || preview.revision !== 0)
      throw new Error("CollabOperations: invalid create preview");
    const plan = Object.freeze({
      intent, owner: owner.owner,
      ...(preview.summary === undefined ? {} : { summary: jsonValue(preview.summary) }),
    });
    this.issued.set(plan, { actorId: actor.actorId, scopes: Object.freeze([...actor.scopes]) });
    return plan;
  }

  async commitCreate(plan: OperationCreatePlan, actor: AccessContext): Promise<OperationCreateResult> {
    const issued = this.issued.get(plan);
    if (!issued) throw new Error("CollabOperations: foreign create plan");
    if (this.consumed.has(plan)) throw new Error("CollabOperations: consumed create plan");
    if (issued.actorId !== actor?.actorId || !Array.isArray(actor.scopes) ||
        issued.scopes.length !== actor.scopes.length ||
        issued.scopes.some(scope => !actor.scopes.includes(scope)))
      throw new Error("CollabOperations: create actor mismatch");
    const owner = this.owners.get(plan.owner);
    if (!owner?.previewCreate || !owner.commitCreate || plan.owner !== plan.intent.owner)
      throw new Error("CollabOperations: invalid create owner");
    await owner.previewCreate(plan.intent, actor);
    if (this.consumed.has(plan)) throw new Error("CollabOperations: consumed create plan");
    this.consumed.add(plan);
    const result = await owner.commitCreate(plan.intent, actor);
    if (!result || !Number.isSafeInteger(result.revision) || result.revision < 0)
      throw new Error("CollabOperations: invalid create result");
    const resource = this.observe(result.targetUnitId, actor);
    if (resource.owner !== owner.owner || resource.unit.revision !== result.revision)
      throw new Error("CollabOperations: created resource mismatch");
    const safe: OperationCreateResult = Object.freeze({
      targetUnitId: resource.targetUnitId,
      revision: result.revision,
      ...(result.output === undefined ? {} : { output: jsonValue(result.output) }),
    });
    this.changed({ targetUnitId: safe.targetUnitId, owner: owner.owner,
      kind: plan.intent.kind, revision: safe.revision });
    return safe;
  }

  async applyCreate(request: OperationCreateIntent, actor: AccessContext): Promise<OperationCreateResult> {
    return this.commitCreate(await this.previewCreate(request, actor), actor);
  }

  /**
   * Notifications are advisory, not a second event database. Call this from
   * a trusted owner when a change bypasses CollabOperations (for example a saved file).
   */
  changed(event: OperationEvent): void {
    assertToken(event.targetUnitId, "CollabOperations event target");
    assertToken(event.owner, "CollabOperations event owner");
    assertToken(event.kind, "CollabOperations event kind");
    if (!Number.isSafeInteger(event.revision) || event.revision < 0)
      throw new Error("CollabOperations: invalid event revision");
    const notice = Object.freeze({ ...event });
    for (const listener of this.listeners) {
      try { listener(notice); } catch { /* observer failure cannot roll back an owner commit */ }
    }
  }

  subscribe(listener: OperationListener): () => void {
    if (typeof listener !== "function") throw new Error("CollabOperations: invalid listener");
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}