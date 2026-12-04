import type { Library } from "../../library/Library.js";
import type { Asset } from "../../library/Asset.js";
import type { Session } from "../../session/session.js";
import { defineComposition, compositionDependencies } from "../index.js";
import { creativeConfiguration } from "../../library/configuration.js";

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
  ports?: Asset["ports"];
  composition?: Asset["composition"];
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
    ...(item.composition ? { composition: item.composition } : {}),
    ...(item.ports ? { ports: item.ports } : {}),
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
  if (Object.hasOwn(r, "composition")) {
    if (r.kind !== "composition" || typeof r.name !== "string" ||
        Object.keys(r).some(key => !["name", "kind", "composition"].includes(key)))
      throw Error("Library: invalid composition fields");
    const definition = defineComposition(r.composition);
    if (compositionDependencies(definition).some(id => !session.hasResource(botId, conversationId, id)))
      throw Error("Library: unavailable work dependency");
    const asset = library.createAsset(botId, { name: r.name, kind: "composition", composition: definition });
    session.attach(botId, conversationId, { unitId: asset.unitId, label: asset.name });
    return asset;
  }
  const kinds = [
    "character", "environment", "motion", "effect", "geometry", "material", "component",
    "image", "video", "audio", "text", "camera", "scene", "composition"
  ];
  const methods = ["model", "code", "asset", "hybrid", "composition"];
  const implementation = r.implementation;
  if (implementation !== undefined &&
      (typeof implementation !== "string" || !methods.includes(implementation)))
    throw Error("Library: invalid implementation");

  if (Object.keys(r).some(k => !["name", "kind", "dependencyUnitIds", "implementation", "inputPorts", "bindings"].includes(k)) ||
      typeof r.name !== "string" || typeof r.kind !== "string" || !kinds.includes(r.kind) ||
      !Array.isArray(r.dependencyUnitIds) ||
      (!r.dependencyUnitIds.length && implementation === undefined) ||
      r.dependencyUnitIds.length > 64 ||
      new Set(r.dependencyUnitIds).size !== r.dependencyUnitIds.length ||
      r.dependencyUnitIds.some(id => typeof id !== "string" ||
        !session.hasResource(botId, conversationId, id) || !library.assetForUnit(id)))
    throw Error("Library: invalid component or unavailable work dependency");

  const bindings = r.bindings ?? [];
  if (!Array.isArray(bindings) || bindings.length > 64 ||
      ((r.inputPorts !== undefined || bindings.length) && implementation === undefined) ||
      bindings.some(binding => {
        if (!binding || typeof binding !== "object" || Array.isArray(binding))
          return true;
        const item = binding as Record<string, unknown>;
        return Object.keys(item).some(key => !["sourceUnitId", "sourceHandle", "targetHandle"].includes(key)) ||
          typeof item.sourceUnitId !== "string" || typeof item.sourceHandle !== "string" ||
          typeof item.targetHandle !== "string" || !session.hasResource(botId, conversationId, item.sourceUnitId) ||
          !library.assetForUnit(item.sourceUnitId);
      }))
    throw Error("Library: invalid or unavailable initial binding");

  const item = library.createAsset(botId, {
    name: r.name,
    kind: r.kind,
    dependencyUnitIds: r.dependencyUnitIds as string[],
    bindings: bindings as { sourceUnitId: string; sourceHandle: string; targetHandle: string }[],
    ...(typeof implementation === "string" ? {
      ports: {
        inputs: r.inputPorts ?? [],
        outputs: [{ id: "result", type: r.kind }]
      }
    } : {}),
    ...(typeof implementation === "string" ? { properties: { implementation } } : {})
  });
  session.attach(botId, conversationId, { unitId: item.unitId, label: item.name });
  return item;
}

/** Save descriptive settings on the same owner and revision; no port or output mutation. */
export function configureWorkComponent(
  library: Library,
  session: Session,
  botId: string,
  conversationId: string,
  workId: string,
  unitId: string,
  input: unknown
): Asset {
  if (session.current(botId, conversationId).id !== workId ||
      !session.hasResource(botId, conversationId, unitId))
    throw Error("Library: unavailable work element");
  const item = library.assetForUnit(unitId);
  if (!item || item.storage !== "meta" || item.properties.engine !== undefined ||
      typeof item.properties.implementation !== "string")
    throw Error("Library: element is not configurable");
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Library: invalid configuration");
  const body = input as Record<string, unknown>;
  if (Object.keys(body).some(key => !["expectedRevision", "configuration"].includes(key)) ||
      typeof body.expectedRevision !== "number" || !Number.isSafeInteger(body.expectedRevision))
    throw Error("Library: invalid configuration revision");
  const configuration = creativeConfiguration(body.configuration);
  const properties = { ...item.properties };
  // Replace only the owner-defined descriptive fields. Keep other metadata intact.
  for (const key of ["implementation", "model", "runtime", "prompt", "settings"])
    delete properties[key];
  return library.updateAsset(item.id, { properties: { ...properties, ...configuration } },
    body.expectedRevision);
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
  const typed = data.sourceHandle !== undefined || data.targetHandle !== undefined;
  if (Object.keys(data).some(key => !["inputUnitId", "sourceHandle", "targetHandle"].includes(key)) ||
      (typed && (typeof data.sourceHandle !== "string" || typeof data.targetHandle !== "string")) ||
      typeof inputUnitId !== "string" ||
      !/^r:[0-9a-f]{40}$/.test(inputUnitId) ||
      !/^r:[0-9a-f]{40}$/.test(targetUnitId) || inputUnitId === targetUnitId ||
      !session.hasResource(botId, conversationId, inputUnitId) ||
      !session.hasResource(botId, conversationId, targetUnitId))
    throw Error("Library: invalid or unavailable work input");

  if (typed) {
    const target = library.assetForUnit(targetUnitId);
    if (!target || target.storage !== "meta")
      throw Error("Library: unavailable input target");
    session.connectPorts(botId, conversationId, workId, inputUnitId, data.sourceHandle as string,
      targetUnitId, data.targetHandle as string);
    return target;
  }
  // Compatibility for existing clients; new card connections always use handles.
  return library.connectCreativeInput(botId, targetUnitId, inputUnitId);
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
      kind: input.kind, query: input.query, limit,
    }).items.map(view));
  }
  createComponent(session:Session,botId:string,conversationId:string,workId:string,input:unknown):AgentLibraryItem{
    return view(createWorkComponent(this.library,session,botId,conversationId,workId,input));
  }
  connectComponent(session: Session, botId: string, conversationId: string, workId: string, input: unknown): AgentLibraryItem {
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw Error("Library: invalid connection");
    const { targetUnitId, ...ports } = input as Record<string, unknown>;
    if (typeof targetUnitId !== "string" || typeof ports.sourceHandle !== "string" || typeof ports.targetHandle !== "string")
      throw Error("Library: exact input and output handles required");
    return view(connectWorkComponent(this.library, session, botId, conversationId, workId, targetUnitId, ports));
  }
  configureComponent(session: Session, botId: string, conversationId: string, workId: string, input: unknown): AgentLibraryItem {
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw Error("Library: invalid configuration");
    const { unitId, ...body } = input as Record<string, unknown>;
    if (typeof unitId !== "string")
      throw Error("Library: element Unit ID required");
    return view(configureWorkComponent(this.library, session, botId, conversationId, workId, unitId, body));
  }
  asset(botId: string, id: string): AgentLibraryItem | undefined {
    const item = this.library.getAsset(id) ?? this.library.assetForUnit(id);
    return item ? view(item) : undefined;
  }
}
