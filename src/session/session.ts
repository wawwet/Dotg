/**
 * Session-scoped resource coordinator for Dotg conversations.
 *
 * Not a chat session engine, a new graph, or a second store:
 * - core/runtime.ts and Meta Store own conversations and DSH segments;
 * - Meta Graph owns persistent Session Units and resource Links;
 * - Synapse authorizes every referenced resource through its real owner.
 *
 * A manual /new establishes a new work scope. Automatic DSH rotation does not.
 * Codraw renderers and UI belong elsewhere and are never loaded here.
 */
import { createHash } from "node:crypto";
import { sessionWorkId } from "./identity.js";
import { continueWork as continueSavedWork, readWorkBinding, type WorkBinding } from "./continuation.js";
import { SessionHistory } from "./history.js";
import type { Store } from "../meta/Store.js";
import { createFacet } from "../meta/Facet.js";
import { createSessionLink, SESSION_RELATIONS } from "../meta/Link.js";
import { changeFacet, createSession, isSession, SESSION_FACET } from "../meta/Unit.js";
import { resourceOf, type ResourceRef } from "../meta/Resource.js";
import type { Unit } from "../meta/Unit.js";
import type { Synapse } from "../synapse/Synapse.js";
import { synapseActor, USER_SCOPE } from "../synapse/Integration.js";
import type { SelectedReference } from "../synapse/References.js";
import { creativeLinkId, resourcePorts } from "../synapse/ports.js";

/** Local labels describe content format, not the subject of the artwork. */
function referencePrefix(ref: ResourceRef, unit?: Unit): string | undefined {
  if (ref.owner !== "library" && ref.owner !== "files") return undefined;
  // Legacy file identities use "file" for audio. Read the owner's existing port.
  const kind = ref.kind === "file" && unit
    ? resourcePorts(unit)?.outputs.find(port => port.id === "result")?.type ?? ref.kind
    : ref.kind;
  switch (kind) {
    case "image": return "img";
    case "video": return "video";
    case "audio": return "audio";
    case "text": return "text";
    case "number": return "number";
    case "scene":
    case "frame":
    case "composition": return "frame";
    case "geometry":
    case "3d-object": return "object";
    case "style": return "style";
    case "moodboard": return "moodboard";
    case "file": return undefined;
    default: return "asset";
  }
}

/** Stable work scope; runtimeSessionId is informative, never its identity. */
export interface SessionScope {
  readonly id: string;
  readonly botId: string;
  readonly conversationId: string;
  readonly scope: string;
  readonly boundary: string;
  readonly runtimeSessionId?: string;
}

/** A verified reference, not a copy of the asset or the editor state. */
export interface SessionResource extends ResourceRef {
  readonly unitId: string;
}


const edgeId = (from: string, to: string): string =>
  "l:" + createHash("sha256").update(from).update("\0").update(SESSION_RELATIONS.resource)
    .update("\0").update(to).digest("hex").slice(0, 40);

const manualBoundary = (sessionId: string): string => "manual:" + sessionId;

/**
 * Session is a thin, stateless façade for session identity and scoped links.
 * Construct it once at the trusted host with the existing Store and Synapse.
 * Never accept a botId from unverified client input.
 */
export class Session {
  /** One canonical history reader using the existing Meta Store. */
  readonly history: SessionHistory;

  constructor(readonly store: Store, readonly synapse: Synapse) {
    if (synapse.meta.store !== store || synapse.meta.graph !== store.graph) {
      throw new Error("Session: Meta and Synapse must use the same Dotg Store");
    }
    this.history = new SessionHistory(store);
  }

  /** Prepare a saved work continuation through the canonical work binding. */
  continue(botId: string, conversationId: string, workId: string): WorkBinding {
    return continueSavedWork(this.store, botId, conversationId, workId);
  }

  /** Read-only lookup: opening a session never creates a duplicate record. */
  current(botId: string, conversationId: string): SessionScope {
    const actor = synapseActor(botId);
    const conversation = this.store.getConversation(conversationId);
    if (!conversation || conversation.botId !== botId) {
      throw new Error("Session: unavailable conversation");
    }
    const lastManual = this.store.lastManualSegment(conversationId);
    const boundary = lastManual ? manualBoundary(lastManual) : "initial";
    const runtimeSessionId = this.store.getAgentSession(conversationId);
    return Object.freeze({
      id: readWorkBinding(this.store, conversationId)?.workId ?? sessionWorkId(conversationId, boundary),
      botId, conversationId, scope: actor.scopes[0], boundary,
      ...(runtimeSessionId ? { runtimeSessionId } : {}),
    });
  }

  /** Resolve the actual work title, including a trusted saved-work execution lane. */
  currentTitle(botId:string,conversationId:string):string {
    const scope=this.current(botId,conversationId);
    const binding=readWorkBinding(this.store,conversationId);
    return this.history.resolve(botId,binding?.sourceConversationId??conversationId,scope.id).title;
  }

  /**
   * Idempotently record the active work scope in Meta.
   * Called by the chat runtime on a real inbound conversation and by the
   * agent manager after a manual /new. No new chat/DSH session is created.
   */
  ensure(botId: string, conversationId: string): SessionScope {
    const current = this.current(botId, conversationId);
    const actor = synapseActor(botId);
    const found = this.store.graph.unit(current.id, actor);
    if (found) {
      this.assertActive(found, !!readWorkBinding(this.store, conversationId));
      return current;
    }
    this.store.transaction(() => this.ensureAt(current, actor));
    return current;
  }

  private assertActive(unit: Unit, continuation = false): void {
    const status = (unit.facets[SESSION_FACET]?.data as { status?: string } | undefined)?.status;
    if (!isSession(unit) || (status !== "active" && !(continuation && status === "archived"))) {
      throw new Error("Session: invalid active session Unit");
    }
  }

  /** Called inside the caller's existing Meta Store transaction. */
  private ensureAt(current: SessionScope, actor: ReturnType<typeof synapseActor>): void {
    this.archivePrevious(current, actor);
    const found = this.store.graph.unit(current.id, actor);
    if (found) {
      this.assertActive(found, !!readWorkBinding(this.store, current.conversationId));
      return;
    }
    const title = this.store.getConversation(current.conversationId)?.title.trim().slice(0, 160) || "Session";
    this.store.graph.createUnit(createSession(current.id, current.scope, title), actor);
  }

  /**
   * Attach a real, owner-authorized Unit (scene, file, etc.) to the
   * active work scope. The resource's owner remains authoritative.
   * Repeating an attachment is idempotent.
   */
  attach(botId: string, conversationId: string, reference: SelectedReference): SessionResource {
    const session = this.current(botId, conversationId);
    const actor = synapseActor(botId);
    const resolved = this.synapse.resolve(reference, actor);
    const target = this.store.graph.unit(resolved.unitId, actor);
    // A conversation's own resources share its scope. The shared Library is
    // user-owned, so its resources may attach to any conversation.
    const sharedLibrary = target?.scope === USER_SCOPE &&
      resourceOf(target)?.owner === "library";
    if (!target || (target.scope !== session.scope && !sharedLibrary)) {
      throw new Error("Session: resource is outside the conversation scope");
    }

    this.store.transaction(() => {
      this.ensureAt(session, actor);
      const id = edgeId(session.id, resolved.unitId);
      const prior = this.store.graph.link(id, actor);
      if (!prior) {
        this.store.graph.createLink(createSessionLink(id, session.id, resolved.unitId, "resource"), actor);
      } else if (prior.from !== session.id || prior.to !== resolved.unitId ||
                 prior.relation !== SESSION_RELATIONS.resource) {
        throw new Error("Session: Link ID collision");
      }
      const prefix = referencePrefix(resolved.resource, target);
      if (prefix) {
        this.synapse.numberedAlias(session.id, prefix, resolved.unitId, {
          actorId: actor.actorId,
          scopes: [session.scope, session.id, USER_SCOPE],
        });
      }
    });
    return Object.freeze({ unitId: resolved.unitId, ...resolved.resource });
  }

  /** The reference namespace is the Session Unit, not the owner bot. */
  referenceLabel(botId: string, conversationId: string, unitId: string): string | undefined {
    const session = this.current(botId, conversationId);
    if (!this.hasResource(botId, conversationId, unitId)) return undefined;
    const actor = { actorId: session.scope, scopes: [session.scope, session.id, USER_SCOPE] };
    const name = this.synapse.aliasForUnit(session.id, unitId, actor);
    return name ? "@" + name : undefined;
  }

  resolveReference(botId: string, conversationId: string, name: string) {
    const session = this.current(botId, conversationId);
    const actor = { actorId: session.scope, scopes: [session.scope, session.id, USER_SCOPE] };
    const ref = this.synapse.resolveAlias(session.id, name, actor);
    if (!this.hasResource(botId, conversationId, ref.unitId))
      throw new Error("Synapse: unavailable work reference");
    return ref;
  }

  /** Backfill older attached resources through the same idempotent attachment path. */
  referenceOptions(botId: string, conversationId: string) {
    const actor = synapseActor(botId);
    return this.resources(botId, conversationId, 100).flatMap(resource => {
      if (!referencePrefix(resource, this.store.graph.unit(resource.unitId, actor))) return [];
      let label = this.referenceLabel(botId, conversationId, resource.unitId);
      if (!label) {
        this.attach(botId, conversationId, { unitId: resource.unitId, label: resource.unitId });
        label = this.referenceLabel(botId, conversationId, resource.unitId);
      }
      return label ? [{ ...resource, label }] : [];
    });
  }

  /** Exact membership check; unlike a listing, never truncates at a page limit. */
  connectPorts(
    botId: string,
    conversationId: string,
    workId: string,
    sourceUnitId: string,
    sourceHandle: string,
    targetUnitId: string,
    targetHandle: string
  ) {
    if (this.current(botId, conversationId).id !== workId ||
        !this.hasResource(botId, conversationId, sourceUnitId) ||
        !this.hasResource(botId, conversationId, targetUnitId))
      throw Error("Session: unavailable work connection");

    const id = creativeLinkId(sourceUnitId, sourceHandle, targetUnitId, targetHandle);
    return this.synapse.connect(
      id,
      { unitId: sourceUnitId, label: sourceUnitId },
      sourceHandle,
      { unitId: targetUnitId, label: targetUnitId },
      targetHandle,
      synapseActor(botId)
    );
  }

  hasResource(botId: string, conversationId: string, unitId: string): boolean {
    const scope = this.current(botId, conversationId);
    const actor = synapseActor(botId);
    const graph = this.store.graph;
    const edge = graph.link(edgeId(scope.id, unitId), actor);
    const unit = graph.unit(unitId, actor);
    const ref = unit && resourceOf(unit);
    // A conversation's own resources share its scope; a shared Library
    // asset is user-owned and may belong to any conversation (see attach).
    const sharedLibrary = unit?.scope === USER_SCOPE && ref?.owner === "library";
    return !!edge && edge.from === scope.id && edge.to === unitId &&
      edge.relation === SESSION_RELATIONS.resource && !!unit && (unit.scope === scope.scope || sharedLibrary) &&
      !!ref && this.synapse.providers.readable(actor.actorId, ref);
  }

  /**
   * Read linked resources, rechecking the original Synapse owner on every read.
   * A missing/revoked resource is never exposed just because its Link remains.
   */
  resources(botId: string, conversationId: string, limit = 50): readonly SessionResource[] {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new Error("Session: invalid resource limit");
    }
    const session = this.current(botId, conversationId);
    const actor = synapseActor(botId);
    const graph = this.store.graph;
    if (!graph.unit(session.id, actor)) return Object.freeze([]);
    const visible = (unit: Unit): boolean => {
      if (unit.id === session.id) return isSession(unit);
      const ref = resourceOf(unit);
      const sharedLibrary = unit.scope === USER_SCOPE && ref?.owner === "library";
      return !!ref && (unit.scope === session.scope || sharedLibrary) &&
        this.synapse.providers.readable(actor.actorId, ref);
    };
    return Object.freeze(graph.traverse(session.id, actor, {
      relation: SESSION_RELATIONS.resource, direction: "outgoing",
      maxDepth: 1, maxResults: limit + 1,
    }, visible).slice(1).map(({ unit }) => {
      const resource = resourceOf(unit)!;
      return Object.freeze({ unitId: unit.id, ...resource });
    }));
  }

  /** Reflect manual /new boundaries in existing Session facets when we next attach. */
  private archivePrevious(current: SessionScope, actor: ReturnType<typeof synapseActor>): void {
    const manual = this.store.listSegments(current.conversationId)
      .filter(segment => segment.reason === "manual");
    if (!manual.length) return;
    const previous = ["initial", ...manual.slice(0, -1).map(segment => manualBoundary(segment.sessionId))];
    for (const boundary of previous) {
      const old = this.store.graph.unit(sessionWorkId(current.conversationId, boundary), actor);
      if (!old) continue; // No session Unit was needed for this older, empty scope.
      if (!isSession(old)) throw new Error("Session: Unit ID collision");
      const data = old.facets[SESSION_FACET]?.data as { name: string; status: string };
      if (data.status === "archived") continue;
      const updated = changeFacet(old, SESSION_FACET, createFacet(1, { name: data.name, status: "archived" }));
      this.store.graph.updateUnit(updated, old.revision, actor);
    }
  }
}

