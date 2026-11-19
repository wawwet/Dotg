import { createUnit, type Unit } from "./Unit.js";
import { createFacet } from "./Facet.js";
import { assertToken } from "./Contract.js";

export const RESOURCE_FACET = "dotg-resource";
export interface ResourceRef { readonly owner: string; readonly entityId: string; readonly kind: string }
export function resourceOf(unit: Unit): ResourceRef | undefined {
  const facet = unit.facets[RESOURCE_FACET];
  if (!facet || facet.version !== 1 || !facet.data || typeof facet.data !== "object" || Array.isArray(facet.data)) return undefined;
  const value = facet.data as Record<string, unknown>;
  if (typeof value.owner !== "string" || typeof value.entityId !== "string" || typeof value.kind !== "string") return undefined;
  return { owner: value.owner, entityId: value.entityId, kind: value.kind };
}
export function createResourceUnit(id: string, scope: string, ref: ResourceRef): Unit {
  assertToken(ref.owner, "resource owner");
  assertToken(ref.entityId, "resource entity ID");
  assertToken(ref.kind, "resource kind");
  return createUnit(id, scope, { [RESOURCE_FACET]: createFacet(1, ref) });
}
