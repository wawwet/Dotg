import type { Meta } from "../meta/Meta.js";
import type { AccessContext } from "../meta/Policy.js";
import type { Unit } from "../meta/Unit.js";
import type { GraphQuery } from "../meta/Graph.js";
import { createResourceUnit, resourceOf, type ResourceRef } from "../meta/Resource.js";
import { contextFromMatches } from "./Context.js";
import { Providers, type ResourceProvider } from "./Providers.js";
import { resolvedReference, type SelectedReference } from "./References.js";
import { semanticClosure } from "./Traversal.js";
import { IMPACT_DIRECTIONS, LINEAGE_DIRECTIONS } from "./Relations.js";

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
    if (!unit || !this.visible(actor, unit)) throw new Error("Synapse: unavailable reference");
    return resolvedReference(unit, selected.label);
  }


  /** Bind a scoped alias to a selected Unit through its actual owner. */
  alias(scope: string, label: string, unitId: string, actor: AccessContext): void {
    const unit = this.meta.graph.unit(unitId, actor);
    const ref = unit && resourceOf(unit);
    if (!unit || !ref || !this.providers.writable(actor.actorId, ref)) throw new Error("Synapse: alias not authorized");
    this.meta.graph.bindAlias(scope, label, unitId, actor);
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
