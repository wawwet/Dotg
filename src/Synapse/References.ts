import type { AccessContext } from "../Meta/Policy.js";
import type { Unit } from "../Meta/Unit.js";
import { resourceOf, type ResourceRef } from "../Meta/Resource.js";

export interface SelectedReference {
  readonly unitId: string;
  readonly label: string;
}
export interface ResolvedReference {
  readonly unitId: string;
  readonly label: string;
  readonly resource: ResourceRef;
}
export function resolvedReference(unit: Unit, label: string): ResolvedReference {
  const resource = resourceOf(unit);
  if (!resource) throw new Error("Synapse: resource identity missing");
  return Object.freeze({ unitId: unit.id, label, resource });
}
export type ReferenceContext = AccessContext;
