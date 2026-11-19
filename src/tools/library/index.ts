import type { Library, LibraryKind, LibraryItem } from "../../library/Library.js";

export interface LibrarySearch {
  query?: string;
  kind?: LibraryKind;
  limit?: number;
}
export interface AgentLibraryItem {
  id: string;
  unitId: string;
  name: string;
  path: string;
  kind: LibraryKind;
  size: number;
  modifiedAt: number;
}
function view(item: LibraryItem): AgentLibraryItem {
  return { id: item.id, unitId: item.unitId, name: item.name, path: "workspace:" + item.path,
    kind: item.kind, size: item.size, modifiedAt: item.modifiedAt };
}
/** Read-only bot-scoped adapter. The Library remains the one index authority. */
export class LibraryTools {
  constructor(private readonly library: Library) {}
  search(botId: string, input: LibrarySearch = {}): readonly AgentLibraryItem[] {
    const kinds = ["image", "video", "audio", "document", "other"];
    if (input.kind !== undefined && !kinds.includes(input.kind)) throw new Error("Unknown file category");
    if (input.query !== undefined && (typeof input.query !== "string" || input.query.length > 100))
      throw new Error("Invalid library search");
    const limit = input.limit === undefined ? 20 : input.limit;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new Error("Invalid library limit");
    return Object.freeze(this.library.list({
      botId, kind: input.kind, query: input.query, limit,
    }).items.map(view));
  }
  asset(botId: string, id: string): AgentLibraryItem | undefined {
    const item = this.library.get(id);
    return item?.botId === botId ? view(item) : undefined;
  }
}
