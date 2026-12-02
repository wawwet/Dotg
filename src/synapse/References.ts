import type { AccessContext } from "../meta/Policy.js";
import type { Unit } from "../meta/Unit.js";
import { resourceOf, type ResourceRef } from "../meta/Resource.js";

export interface SelectedReference {
  readonly unitId: string;
  readonly label: string;
  /**
   * The resource this result points at. Unit-backed providers leave it out:
   * resolve() reads the Unit. Providers without Units (connectors, skills)
   * supply it here, and resolve() verifies it against the owning provider
   * instead of the graph. No Unit, no mirror, no second index.
   */
  readonly resource?: ResourceRef;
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
