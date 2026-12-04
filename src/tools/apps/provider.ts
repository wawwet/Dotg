import type { ResourceProvider } from "../../synapse/Providers.js";
import type { AppService } from "./service.js";

/**
 * Connectors as a Synapse provider: searchable, never Units.
 *
 * Global search must find connections, but connectors stay outside
 * CollabOperations by decision (no Units, no owner adapter, no mirror). So the
 * provider supplies the resource itself and Synapse.resolve() verifies it
 * against this provider instead of the graph. Matching runs live against
 * the store at search time, so results are never stale.
 *
 * Labels and live state are not secrets; any actor may read them. Nothing
 * is writable through Synapse: connecting and disconnecting stay on the
 * /apps API, and CollabOperations refuses these references (no Unit to observe).
 */
export function appsProvider(apps: AppService): ResourceProvider {
  return {
    owner: "apps",
    exists: (entityId) => apps.store.get(entityId) !== undefined,
    canRead: (_actorId, entityId) => apps.store.get(entityId) !== undefined,
    canWrite: () => false,
    discover: (_actorId, query, limit) => {
      const text = query.trim().toLowerCase();
      const matches = apps.store.list().filter((conn) =>
        !text || conn.label.toLowerCase().includes(text) || conn.app.toLowerCase().includes(text));
      // Connected first, then most recently created — the row rule.
      matches.sort((a, b) =>
        (a.state === "connected" ? 0 : 1) - (b.state === "connected" ? 0 : 1) ||
        b.createdAt - a.createdAt);
      return matches.slice(0, limit).map((conn) => ({
        unitId: `apps:${conn.id}`,
        label: conn.label,
        // Live state, attached at discover time: never stored anywhere else.
        display: conn.state,
        resource: { owner: "apps", entityId: conn.id, kind: "connection" },
      }));
    },
  };
}
