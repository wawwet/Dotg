import type { Library } from "../../library/Library.js";
import type { Asset } from "../../library/Asset.js";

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
}

function view(item: Asset): AgentLibraryItem {
  return {
    id: item.id, unitId: item.unitId, name: item.name, kind: item.kind,
    storage: item.storage, size: item.size, modifiedAt: item.modifiedAt,
    capabilities: item.capabilities, properties: item.properties,
    ...(item.storage === "file" ? { path: "workspace:" + item.path } : {}),
    ...(item.sourceUnitId ? { sourceUnitId: item.sourceUnitId } : {}),
  };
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
  asset(botId: string, id: string): AgentLibraryItem | undefined {
    const item = this.library.getAsset(id, botId);
    return item ? view(item) : undefined;
  }
}
