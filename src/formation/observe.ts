import { assertToken } from "../meta/Contract.js";
import { resourceOf } from "../meta/Resource.js";
import type { AccessContext } from "../meta/Policy.js";
import type { Synapse } from "../synapse/Synapse.js";
import type { FormationObservation } from "./contracts.js";

/** Always resolve via Synapse and the canonical graph, never a cached shadow copy. */
export function observeFormation(
  synapse: Synapse, targetUnitId: string, actor: AccessContext,
): FormationObservation {
  assertToken(targetUnitId, "Formation target");
  synapse.resolve({ unitId: targetUnitId, label: "formation" }, actor);
  const unit = synapse.meta.graph.unit(targetUnitId, actor);
  const resource = unit && resourceOf(unit);
  if (!unit || !resource)
    throw new Error("Formation: unavailable resource");
  return Object.freeze({ targetUnitId, owner: resource.owner, resource, unit });
}
