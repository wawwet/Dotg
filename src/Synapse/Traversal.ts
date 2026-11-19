import type { Meta } from "../Meta/Meta.js";
import type { AccessContext } from "../Meta/Policy.js";
import type { GraphDirection, GraphMatch } from "../Meta/Graph.js";
import type { Unit } from "../Meta/Unit.js";
import { resourceOf } from "../Meta/Resource.js";
import type { Providers } from "./Providers.js";

/** Bounded mixed-relation traversal. Traverse only nodes the source owner authorizes. */
export function semanticClosure(
  meta: Meta, providers: Providers, rootId: string, actor: AccessContext,
  rules: readonly { relation: string; direction: GraphDirection }[], maxDepth = 4, maxResults = 128,
): readonly GraphMatch[] {
  if (!Number.isSafeInteger(maxDepth) || maxDepth < 0 || maxDepth > 8 ||
      !Number.isSafeInteger(maxResults) || maxResults < 1 || maxResults > 1024) throw new Error("Synapse: invalid closure limits");
  const visible = (unit: Unit): boolean => {
    const ref = resourceOf(unit);
    return !!ref && providers.readable(actor.actorId, ref);
  };
  const root = meta.graph.unit(rootId, actor);
  if (!root || !visible(root)) throw new Error("Synapse: unavailable reference");
  const out: GraphMatch[] = [{ unit: root, depth: 0 }];
  const seen = new Set([root.id]);
  for (let offset = 0; offset < out.length; offset++) {
    const cur = out[offset];
    if (cur.depth >= maxDepth) continue;
    for (const rule of rules) {
      const next = meta.graph.traverse(cur.unit.id, actor,
        { direction: rule.direction, relation: rule.relation, maxDepth: 1, maxResults: 1024 }, visible);
      for (const match of next.slice(1)) {
        if (seen.has(match.unit.id)) continue;
        seen.add(match.unit.id);
        out.push({ ...match, depth: cur.depth + 1 });
        if (out.length >= maxResults) return Object.freeze(out);
      }
    }
  }
  return Object.freeze(out);
}
