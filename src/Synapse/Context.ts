import type { GraphMatch } from "../Meta/Graph.js";
import type { Unit } from "../Meta/Unit.js";
import type { Link } from "../Meta/Link.js";

export interface SynapseContext {
  readonly focus: Unit;
  readonly units: readonly Unit[];
  readonly links: readonly Link[];
  readonly matches: readonly GraphMatch[];
}
export function contextFromMatches(matches: readonly GraphMatch[]): SynapseContext {
  if (!matches.length) throw new Error("Synapse: empty context");
  const links = new Map<string, Link>();
  for (const match of matches) if (match.via) links.set(match.via.id, match.via);
  return Object.freeze({
    focus: matches[0].unit,
    units: Object.freeze(matches.map(x => x.unit)),
    links: Object.freeze([...links.values()]),
    matches,
  });
}
