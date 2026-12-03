import type { Meta } from "../meta/Meta.js";
import type { AccessContext } from "../meta/Policy.js";
import type { Unit } from "../meta/Unit.js";
import { createPortLink, type Link } from "../meta/Link.js";
import type { GraphQuery } from "../meta/Graph.js";
import { createResourceUnit, resourceOf, type ResourceRef } from "../meta/Resource.js";
import { contextFromMatches } from "./Context.js";
import { Providers, type ResourceProvider } from "./Providers.js";
import { resolvedReference, type SelectedReference } from "./References.js";
import { semanticClosure } from "./Traversal.js";
import { resourcePorts } from "./ports.js";
import { IMPACT_DIRECTIONS, LINEAGE_DIRECTIONS, RELATIONS } from "./Relations.js";

/** Semantic layer over Meta. There is no second graph or datastore. */
export class Synapse {
  readonly providers = new Providers();
  constructor(readonly meta: Meta) {}

  registerProvider(provider: ResourceProvider): void { this.providers.register(provider); }

  private visible(actor: AccessContext, unit: Unit): boolean {
    const ref = resourceOf(unit);
    return !!ref && this.providers.readable(actor.actorId, ref);
  }

  /** Called by the resource owner, after its canonical object exists. */
  registerResource(id: string, scope: string, ref: ResourceRef, actor: AccessContext): Unit {
    if (!this.providers.writable(actor.actorId, ref)) throw new Error("Synapse: resource not writable");
    return this.meta.graph.createUnit(createResourceUnit(id, scope, ref), actor);
  }

  /** Accept stable selected IDs, never guessing from @ display text. */
  resolve(selected: SelectedReference, actor: AccessContext) {
    const unit = this.meta.graph.unit(selected.unitId, actor);
    if (unit && this.visible(actor, unit)) return resolvedReference(unit, selected.label);
    // Providers without Units supply the resource themselves; the owning
    // provider stays the authority on existence and readability. The Unit
    // path above is tried first, so Unit-backed owners are untouched.
    if (selected.resource && this.providers.readable(actor.actorId, selected.resource))
      return Object.freeze({ unitId: selected.unitId, label: selected.label, resource: selected.resource });
    throw new Error("Synapse: unavailable reference");
  }


  /** Discover only real resources supplied by their native owner. */
  discover(owner: string, actor: AccessContext, query = "", limit = 40) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 60 || query.length > 128)
      throw Error("Synapse: invalid discovery request");
    return this.providers.discover(owner, actor.actorId, query, limit).slice(0, limit).flatMap(item => {
      try {
        const resolved = this.resolve(item, actor);
        if (resolved.resource.owner !== owner) return [];
        // Pass through any display detail the owning provider attached;
        // owners without it simply contribute nothing extra.
        const detail = {
          ...(item.display ? { display: item.display } : {}),
          ...(item.size !== undefined ? { size: item.size } : {}),
          ...(item.modifiedAt !== undefined ? { modifiedAt: item.modifiedAt } : {}),
          ...(item.favorite !== undefined ? { favorite: item.favorite } : {}),
          ...(item.folderId !== undefined ? { folderId: item.folderId } : {}),
          ...(item.fileId !== undefined ? { fileId: item.fileId } : {}),
        };
        return [{ ...resolved, ...detail }];
      } catch {
        return [];
      }
    });
  }

  /** Every registered owner, in registration order. */
  owners(): readonly string[] {
    return this.providers.owners();
  }

  /** Bind a scoped alias to a selected Unit through its actual owner. */
  alias(scope: string, label: string, unitId: string, actor: AccessContext): void {
    const unit = this.meta.graph.unit(unitId, actor);
    const ref = unit && resourceOf(unit);
    if (!unit || !ref || !this.providers.writable(actor.actorId, ref)) throw new Error("Synapse: alias not authorized");
    this.meta.graph.bindAlias(scope, label, unitId, actor);
  }

  /** Session supplies its admitted scope; the original owner still authorizes the Unit. */
  numberedAlias(scope: string, prefix: string, unitId: string, actor: AccessContext): string {
    this.resolve({ unitId, label: unitId }, actor);
    return this.meta.graph.numberedAlias(scope, prefix, unitId, actor);
  }

  aliasForUnit(scope: string, unitId: string, actor: AccessContext): string | undefined {
    this.resolve({ unitId, label: unitId }, actor);
    return this.meta.graph.aliasForUnit(scope, unitId, actor);
  }

  /** A manually typed label must have exactly one currently authorized match. */
  resolveAlias(scope: string, label: string, actor: AccessContext) {
    const matches = this.meta.graph.aliasCandidates(scope, label, actor).filter(u => this.visible(actor, u));
    if (matches.length !== 1) throw new Error(matches.length ? "Synapse: ambiguous reference" : "Synapse: unavailable reference");
    return resolvedReference(matches[0], "@" + label);
  }

  link(id: string, from: string, to: string, relation: string, actor: AccessContext): void {
    const a = this.meta.graph.unit(from, actor);
    const b = this.meta.graph.unit(to, actor);
    if (!a || !b) throw new Error("Synapse: unavailable reference");
    const first = resourceOf(a), second = resourceOf(b);
    if (!first || !second || !this.providers.writable(actor.actorId, first) ||
        !this.providers.readable(actor.actorId, second)) throw new Error("Synapse: link not authorized");
    this.meta.graph.createLink({ id, from, to, relation }, actor);
  }

  /** One semantic connection API for agents, chat, boards and creative tools.
   * The existing Meta graph validates the exact declared ports and cardinality.
   * Direction is producer output -> consumer input, not an untyped dependency. */
  connect(
    id: string,
    from: SelectedReference,
    sourceHandle: string,
    to: SelectedReference,
    targetHandle: string,
    actor: AccessContext,
    order?: string
  ): Link {
    const source = this.resolve(from, actor);
    const target = this.resolve(to, actor);
    // A connection changes the consumer's inputs. Require authority to write
    // both endpoints because Meta stores an outgoing link on the producer.
    if (!this.providers.writable(actor.actorId, source.resource) ||
        !this.providers.writable(actor.actorId, target.resource))
      throw Error("Synapse: connection not authorized");

    const link = createPortLink(
      id, source.unitId, sourceHandle, target.unitId, targetHandle, RELATIONS.workflowFlow
    );
    const sourceUnit = this.meta.graph.unit(source.unitId, actor)!;
    const targetUnit = this.meta.graph.unit(target.unitId, actor)!;
    const output = resourcePorts(sourceUnit)?.outputs.find(port => port.id === sourceHandle);
    const input = resourcePorts(targetUnit)?.inputs.find(port => port.id === targetHandle);
    if (!output || !input || output.type !== input.type)
      throw Error("Synapse: incompatible graph ports");
    const existing = this.linksAmong([source.unitId, target.unitId], actor)
      .find(edge => edge.from === link.from && edge.to === link.to &&
        edge.relation === link.relation &&
        edge.sourceHandle === sourceHandle && edge.targetHandle === targetHandle);
    if (existing)
      return existing;

    // Use the existing semantic closure, including legacy dependencies.
    // A bounded traversal that cannot establish acyclicity is refused.
    const impact = semanticClosure(
      this.meta, this.providers, target.unitId, actor, IMPACT_DIRECTIONS, 8, 1024
    );
    if (impact.some(match => match.unit.id === source.unitId))
      throw Error("Synapse: cyclic creative connection");
    if (impact.length >= 1024 || impact.some(match => match.depth === 8))
      throw Error("Synapse: connection traversal limit");
    return this.meta.graph.createLink(
      { ...link, ...(order === undefined ? {} : { order }) }, actor
    );
  }

  /** Re-authorize every selected resource before returning any graph edge. */
  linksAmong(ids: readonly string[], actor: AccessContext, maxResults = 1024) {
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 256)
      throw new Error("Synapse: invalid graph selection");
    for (const id of ids) {
      const unit = this.meta.graph.unit(id, actor);
      if (!unit || !this.visible(actor, unit))
        throw new Error("Synapse: unavailable graph selection");
    }
    return this.meta.graph.linksAmong(ids, actor, maxResults);
  }

  context(id: string, actor: AccessContext, query: GraphQuery = {}) {
    const matches = this.meta.graph.traverse(id, actor, query, u => this.visible(actor, u));
    return contextFromMatches(matches);
  }

  lineage(id: string, actor: AccessContext, maxDepth = 4) {
    return semanticClosure(this.meta, this.providers, id, actor, LINEAGE_DIRECTIONS, maxDepth);
  }

  impact(id: string, actor: AccessContext, maxDepth = 4) {
    return semanticClosure(this.meta, this.providers, id, actor, IMPACT_DIRECTIONS, maxDepth);
  }
}
