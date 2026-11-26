import { createHash } from "node:crypto";
import { synapseActor } from "../../synapse/Integration.js";
import { RELATIONS } from "../../synapse/Relations.js";
import type { Library } from "../../library/Library.js";
import type { Asset } from "../../library/Asset.js";
import type { Session } from "../../session/session.js";

export interface LibrarySearch {
  query?: string;
  kind?: string;
  limit?: number;
}
export interface AgentLibraryItem {
  id: string;
  unitId: string;
  name: string;
  kind: string;
  storage: "file" | "meta";
  /** Only file-backed assets have a workspace path. Never invent one for a Frame. */
  path?: string;
  size: number;
  modifiedAt: number;
  capabilities: readonly string[];
  properties: Asset["properties"];
  sourceUnitId?: string;
  revision?: number;
  dependencyUnitIds?: readonly string[];
}

function view(item: Asset): AgentLibraryItem {
  return {
    id: item.id, unitId: item.unitId, name: item.name, kind: item.kind,
    storage: item.storage, size: item.size, modifiedAt: item.modifiedAt,
    capabilities: item.capabilities, properties: item.properties,
    ...(item.storage === "file" ? { path: "workspace:" + item.path } : {}),
    ...(item.sourceUnitId ? { sourceUnitId: item.sourceUnitId } : {}),
    ...(item.revision!==undefined?{revision:item.revision}:{}),
    ...(item.dependencyUnitIds?{dependencyUnitIds:item.dependencyUnitIds}:{}),
  };
}

/** Create one creative element through the existing Library owner.
 * Dependencies are canonical Synapse/Meta links, never copied into a graph.
 * The selected implementation configures the element; it does not execute it.
 */
export function createWorkComponent(
  library: Library,
  session: Session,
  botId: string,
  conversationId: string,
  workId: string,
  input: unknown
): Asset {
  if (session.current(botId, conversationId).id !== workId)
    throw Error("Library: unavailable work");
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Library: invalid component");
  const r = input as Record<string, unknown>;
  const kinds = [
    "character", "environment", "motion", "effect", "geometry", "material", "component",
    "image", "video", "audio", "text", "camera", "scene", "composition"
  ];
  const methods = ["model", "code", "asset", "hybrid", "composition"];
  const implementation = r.implementation;
  if (implementation !== undefined &&
      (typeof implementation !== "string" || !methods.includes(implementation)))
    throw Error("Library: invalid implementation");

  if (Object.keys(r).some(k => !["name", "kind", "dependencyUnitIds", "implementation"].includes(k)) ||
      typeof r.name !== "string" || typeof r.kind !== "string" || !kinds.includes(r.kind) ||
      !Array.isArray(r.dependencyUnitIds) ||
      (!r.dependencyUnitIds.length && implementation === undefined) ||
      r.dependencyUnitIds.length > 64 ||
      new Set(r.dependencyUnitIds).size !== r.dependencyUnitIds.length ||
      r.dependencyUnitIds.some(id => typeof id !== "string" ||
        !session.hasResource(botId, conversationId, id) || !library.assetForUnit(botId, id)))
    throw Error("Library: invalid component or unavailable work dependency");

  const item = library.createAsset(botId, {
    name: r.name,
    kind: r.kind,
    dependencyUnitIds: r.dependencyUnitIds as string[],
    ...(typeof implementation === "string" ? { properties: { implementation } } : {})
  });
  session.attach(botId, conversationId, { unitId: item.unitId, label: item.name });
  return item;
}

/** Add an input to a configured creative element through Synapse.
 * A connection declares a dependency; it does not run or edit source. */
export function connectWorkComponent(
  library: Library,
  session: Session,
  botId: string,
  conversationId: string,
  workId: string,
  targetUnitId: string,
  input: unknown
): Asset {
  if (session.current(botId, conversationId).id !== workId)
    throw Error("Library: unavailable work");
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Library: invalid input connection");
  const data = input as Record<string, unknown>;
  const inputUnitId = data.inputUnitId;
  if (Object.keys(data).length !== 1 || typeof inputUnitId !== "string" ||
      !/^r:[0-9a-f]{40}$/.test(inputUnitId) ||
      !/^r:[0-9a-f]{40}$/.test(targetUnitId) || inputUnitId === targetUnitId ||
      !session.hasResource(botId, conversationId, inputUnitId) ||
      !session.hasResource(botId, conversationId, targetUnitId))
    throw Error("Library: invalid or unavailable work input");

  const target = library.assetForUnit(botId, targetUnitId);
  const source = library.assetForUnit(botId, inputUnitId);
  const methods = ["model", "code", "asset", "hybrid", "composition"];
  if (!target || target.storage !== "meta" || target.properties.engine !== undefined ||
      typeof target.properties.implementation !== "string" ||
      !methods.includes(target.properties.implementation) || !source ||
      (source.storage === "file" && /^codraw\/[^/]+\/[^/]+\/source\//.test(source.path)))
    throw Error("Library: target must be a configured creative element");

  const actor = synapseActor(botId);
  const existing = session.synapse.linksAmong([targetUnitId, inputUnitId], actor)
    .some(link => link.from === targetUnitId && link.to === inputUnitId &&
      link.relation === RELATIONS.dependsOn);
  if (existing)
    return target;
  if ((target.dependencyUnitIds?.length ?? 0) >= 64)
    throw Error("Library: creative input limit");

  // Fail closed if the bounded traversal cannot establish acyclicity.
  const lineage = session.store.graph.traverse(inputUnitId, actor, {
    relation: RELATIONS.dependsOn,
    direction: "outgoing",
    maxDepth: 8,
    maxResults: 1024
  });
  if (lineage.some(match => match.unit.id === targetUnitId))
    throw Error("Library: cyclic creative dependency");
  if (lineage.length >= 1024 || lineage.some(match => match.depth === 8))
    throw Error("Library: dependency traversal limit");

  const id = "l:" + createHash("sha256")
    .update(targetUnitId).update("\0").update(RELATIONS.dependsOn)
    .update("\0").update(inputUnitId).digest("hex").slice(0, 40);
  session.synapse.link(id, targetUnitId, inputUnitId, RELATIONS.dependsOn, actor);
  return library.assetForUnit(botId, targetUnitId)!;
}

/** Agent adapter sees the same asset catalog; every read is bot-scoped. */
export class LibraryTools {
  constructor(private readonly library: Library) {}
  search(botId: string, input: LibrarySearch = {}): readonly AgentLibraryItem[] {
    if (input.kind !== undefined && (typeof input.kind !== "string" ||
      input.kind.length > 128 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(input.kind)))
      throw new Error("Unknown asset category");
    if (input.query !== undefined && (typeof input.query !== "string" || input.query.length > 100))
      throw new Error("Invalid library search");
    const limit = input.limit === undefined ? 20 : input.limit;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50)
      throw new Error("Invalid library limit");
    return Object.freeze(this.library.listAssets({
      botId, kind: input.kind, query: input.query, limit,
    }).items.map(view));
  }
  createComponent(session:Session,botId:string,conversationId:string,workId:string,input:unknown):AgentLibraryItem{
    return view(createWorkComponent(this.library,session,botId,conversationId,workId,input));
  }
  asset(botId: string, id: string): AgentLibraryItem | undefined {
    const item = this.library.getAsset(id, botId);
    return item ? view(item) : undefined;
  }
}
