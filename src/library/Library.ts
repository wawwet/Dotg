import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { Store } from "../meta/Store.js";
import type { DotgSynapse } from "../synapse/Integration.js";
import { codrawWorkspaceFile, isLocalReference, resourceNodeId, synapseActor } from "../synapse/Integration.js";
import { createResourceUnit, resourceOf } from "../meta/Resource.js";
import { createUnit, changeFacet, type Unit } from "../meta/Unit.js";
import { assertToken } from "../meta/Contract.js";
import { ASSET_FACET, assetData, assetFacet, assetOf, type Asset, type AssetInput, type AssetPatch } from "./Asset.js";
import type { FormationOwner } from "../formation/contracts.js";
import { RELATIONS } from "../synapse/Relations.js";
import { creativeLinkId, portFacet, resourcePorts } from "../synapse/ports.js";

/** One Library catalog of real files and Meta-backed assets.
 * The canonical Meta Graph and SQLite Store remain the sole resource authority. */
export type LibraryKind = "image" | "video" | "audio" | "document" | "other";
export interface LibraryItem {
  folderId: string | null;
  id: string;
  unitId: string;
  botId: string;
  path: string;
  name: string;
  kind: LibraryKind;
  size: number;
  modifiedAt: number;
  createdAt: number;
  favorite: boolean;
}
export interface LibraryQuery {
  botId?: string;
  kind?: string;
  query?: string;
  limit?: number;
  offset?: number;
  favorite?: boolean;
  /** undefined: all files, null: files outside folders, string: one verified folder */
  folderId?: string | null;
}
export interface LibraryPage { items: LibraryItem[]; total: number; hasMore: boolean }
export interface LibraryFolder {
  id: string;
  name: string;
  hue: number;
  favorite: boolean;
  count: number;
  createdAt: number;
}
const LIMIT_PER_DIR = 1000;
const SOURCE_DIRS = ["media", "inbox", "inbox/uploads"] as const;
const FILE_RE = /^(?:media|inbox|inbox\/uploads)\/([^/\\]+)$/;
const MEDIA: Record<string, LibraryKind> = {
  png: "image", jpg: "image", jpeg: "image", webp: "image", gif: "image", avif: "image", bmp: "image",
  mp4: "video", webm: "video", mov: "video", m4v: "video",
  mp3: "audio", wav: "audio", ogg: "audio", flac: "audio", m4a: "audio", aac: "audio",
  pdf: "document", txt: "document", md: "document", doc: "document", docx: "document",
  csv: "document", json: "document", html: "document", ts: "document", js: "document",
};
export function kindOf(name: string): LibraryKind {
  return MEDIA[path.extname(name).slice(1).toLowerCase()] ?? "other";
}
const createSchema = [
  "CREATE TABLE IF NOT EXISTS library_files (id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, relative_path TEXT NOT NULL, unit_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, bytes INTEGER NOT NULL, modified_at INTEGER NOT NULL, created_at INTEGER NOT NULL, favorite INTEGER NOT NULL DEFAULT 0, UNIQUE(bot_id,relative_path))",
  "CREATE INDEX IF NOT EXISTS library_files_browse ON library_files(modified_at DESC, id DESC)",
  "CREATE INDEX IF NOT EXISTS library_files_owner ON library_files(bot_id, kind, modified_at DESC)",
  "CREATE INDEX IF NOT EXISTS library_files_unit_owner ON library_files(bot_id, unit_id)",
  "CREATE TABLE IF NOT EXISTS library_folders (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, hue INTEGER NOT NULL, favorite INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS library_folder_items (file_id TEXT PRIMARY KEY, folder_id TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS library_folder_items_folder ON library_folder_items(folder_id, file_id)",
].join(";") + ";";
type Row = { id: string; bot_id: string; relative_path: string; unit_id: string; name: string; kind: LibraryKind; bytes: number; modified_at: number; created_at: number; favorite: number; folder_id?: string | null };
function itemOf(row: Row): LibraryItem {
  return { id: row.id, folderId: row.folder_id ?? null, unitId: row.unit_id, botId: row.bot_id, path: row.relative_path, name: row.name,
    kind: row.kind, size: row.bytes, modifiedAt: row.modified_at, createdAt: row.created_at, favorite: !!row.favorite };
}
const belongs = (root: string, target: string) => target.startsWith(root + path.sep);
type FolderRow = { id: string; name: string; hue: number; favorite: number; created_at: number; count: number };
function folderOf(row: FolderRow): LibraryFolder {
  return { id: row.id, name: row.name, hue: row.hue, favorite: !!row.favorite,
    count: row.count, createdAt: row.created_at };
}
const FOLDER_SELECT = `SELECT f.*, ((SELECT COUNT(*) FROM library_folder_items i
  JOIN library_files a ON a.id = i.file_id WHERE i.folder_id = f.id)
  + (SELECT COUNT(*) FROM meta_units u WHERE
  json_extract(u.facets, '$."library-asset".data.folderId') = f.id)) AS count FROM library_folders f`;
const FILE_SELECT = `SELECT a.*, (SELECT i.folder_id FROM library_folder_items i
  WHERE i.file_id = a.id) AS folder_id FROM library_files a`;
const folderName = (name: string): string => {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 80 ||
      [...name].some(ch => ch === "/" || ch === "\\" || ch.charCodeAt(0) < 32))
    throw new Error("Invalid folder name");
  return name.trim();
};
const folderIdValid = (id: string) => /^f:[0-9a-f-]{36}$/.test(id);


export class Library {
  constructor(
    private readonly store: Store,
    private readonly synapse: DotgSynapse,
    private readonly workspace: (botId: string) => string,
  ) {
    this.store.db.exec(createSchema);
    // The provider reads canonical Meta Units. No Library resource database or duplicate identity.
    this.synapse.synapse.registerProvider({
      owner: "library",
      exists: entityId => !!this.ownedAsset(entityId),
      canRead: (actor, entityId) => this.ownerActor(actor, entityId),
      canWrite: (actor, entityId) => this.ownerActor(actor, entityId),
      discover: (actor, query, limit, kind) => {
        if (!actor.startsWith("bot:") || !this.store.getBot(actor.slice(4)))
          return [];
        const text = query.trim().replace(/^@/, "").replace(/[\\%_]/g, char => "\\" + char);
        const pattern = "%" + text + "%";
        // The kind is part of the search scope: the query runs inside it, so a
        // "pictures only" context can never see a frame. Bound, never interpolated.
        const kindCondition = kind
          ? "AND json_extract(facets, '$.\"library-asset\".data.kind') = ? "
          : "";
        const params = kind ? [actor, pattern, pattern, kind, limit] : [actor, pattern, pattern, limit];
        const rows = this.store.db.prepare(
          "SELECT id, json_extract(facets, '$.\"library-asset\".data.name') AS name " +
          "FROM meta_units WHERE scope = ? AND json_extract(facets, '$.\"library-asset\".version') = 1 " +
          "AND (json_extract(facets, '$.\"library-asset\".data.name') LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\') " +
          kindCondition +
          "ORDER BY json_extract(facets, '$.\"library-asset\".data.updatedAt') DESC, id LIMIT ?"
        ).all(...params) as { id: string; name: string }[];
        return rows.flatMap(row => {
          if (typeof row.name !== "string")
            return [];
          const name = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(row.name) &&
            !["constructor", "prototype"].includes(row.name) ? row.name : row.id;
          return [{ unitId: row.id, label: "@" + name, display: row.name }];
        });
      },
    });
  }

  private ownerActor(actor: string, entityId: string): boolean {
    const split = entityId.lastIndexOf(":");
    return split > 0 && actor === "bot:" + entityId.slice(0, split) &&
      !!this.ownedAsset(entityId);
  }

  private ownedAsset(entityId: string): Unit | undefined {
    const split = entityId.lastIndexOf(":");
    if (split < 1 || !/^[0-9a-f-]{36}$/.test(entityId.slice(split + 1))) return;
    const botId = entityId.slice(0, split);
    if (!this.store.getBot(botId)) return;
    const unit = this.store.graph.unit(resourceNodeId("library", entityId), synapseActor(botId));
    const ref = unit && resourceOf(unit);
    return ref?.owner === "library" && ref.entityId === entityId && assetOf(unit!) &&
      unit!.scope === "bot:" + botId ? unit : undefined;
  }

  /** Check real location, ownership, symlinks and hardlinks before every read. */
  resolve(botId: string, relative: string): { absolute: string; size: number; modifiedAt: number; createdAt: number } | undefined {
    const match = FILE_RE.exec(relative);
    if (!this.store.getBot(botId) || (!match && !codrawWorkspaceFile(relative)) ||
        (match && (match[1] === "." || match[1] === "..")) || relative.includes("\0")) return;
    try {
      const root = fs.realpathSync(this.workspace(botId));
      const candidate = path.resolve(root, relative);
      if (!belongs(root, candidate)) return;
      const entry = fs.lstatSync(candidate);
      if (!entry.isFile() || entry.isSymbolicLink() || entry.nlink !== 1) return;
      const absolute = fs.realpathSync(candidate);
      if (!belongs(root, absolute)) return;
      const stat = fs.statSync(absolute);
      return { absolute, size: stat.size, modifiedAt: Math.trunc(stat.mtimeMs), createdAt: Math.trunc(stat.birthtimeMs || stat.mtimeMs) };
    } catch { return; }
  }

  /** An idempotent, indexed representation of a real owned file. */
  index(botId: string, relative: string): LibraryItem | undefined {
    const file = this.resolve(botId, relative);
    if (!file) return;
    const id = "a:" + createHash("sha256").update(botId).update("\0").update(relative).digest("hex").slice(0, 40);
    const name = path.basename(relative);
    const kind = kindOf(name);
    const actor = synapseActor(botId);
    const mediaOutput = kind === "image" || kind === "video" || kind === "audio";
    const prior = this.store.db.prepare("SELECT * FROM library_files WHERE id = ?").get(id) as Row | undefined;
    if (prior && prior.bytes === file.size && prior.modified_at === file.modifiedAt &&
        prior.name === name && prior.kind === kind &&
        this.store.graph.unit(prior.unit_id, actor)) {
      const unit = this.store.graph.unit(prior.unit_id, actor)!;
      if (!mediaOutput || resourcePorts(unit)?.outputs.some(port => port.id === "result" && port.type === kind))
        return itemOf(prior);
    }
    return this.store.transaction(() => {
      const unitId = this.synapse.registerFile(botId, relative);
      const unit = this.store.graph.unit(unitId, actor)!;
      if (mediaOutput && !unit.facets["graph-ports"]) {
        this.store.graph.updateUnit(changeFacet(unit, "graph-ports",
          portFacet({ inputs: [], outputs: [{ id: "result", type: kind }] })), unit.revision, actor);
      }
      this.store.db.prepare(
        "INSERT INTO library_files(id, bot_id, relative_path, unit_id, name, kind, bytes, modified_at, created_at) VALUES(?,?,?,?,?,?,?,?,?) " +
        "ON CONFLICT(id) DO UPDATE SET unit_id=excluded.unit_id, name=excluded.name, kind=excluded.kind, bytes=excluded.bytes, modified_at=excluded.modified_at",
      ).run(id, botId, relative, unitId, name, kind, file.size, file.modifiedAt, file.createdAt);
      return this.get(id)!;
    });
  }

  /** Lazy import of existing uploads and generations. No copies, deletion, or recursive walk. */
  sync(botId?: string): void {
    const bots = botId ? [botId] : this.store.listBots().map(b => b.id);
    for (const bot of bots) {
      if (!this.store.getBot(bot)) continue;
      for (const dir of SOURCE_DIRS) {
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(path.join(this.workspace(bot), dir), { withFileTypes: true })
            .filter(e => e.isFile()).slice(0, LIMIT_PER_DIR);
        } catch { continue; }
        for (const entry of entries) {
          try { this.index(bot, dir + "/" + entry.name); }
          catch { /* An unsupported file must not make the library unusable. */ }
        }
      }
    }
  }

  get(id: string): LibraryItem | undefined {
    if (!/^a:[0-9a-f]{40}$/.test(id)) return;
    const row = this.store.db.prepare(FILE_SELECT + " WHERE a.id = ?").get(id) as Row | undefined;
    return row && this.resolve(row.bot_id, row.relative_path) ? itemOf(row) : undefined;
  }

  list(query: LibraryQuery = {}): LibraryPage {
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 48)));
    const offset = Math.max(0, Math.min(100000, Math.trunc(query.offset ?? 0)));
    this.sync(query.botId);
    const where: string[] = [];
    const args: Array<string | number> = [];
    if (query.botId) { where.push("a.bot_id = ?"); args.push(query.botId); }
    if (query.kind) { where.push("a.kind = ?"); args.push(query.kind); }
    if (query.favorite) { where.push("a.favorite = 1"); }
    if (query.folderId === null) {
      where.push("a.id NOT IN (SELECT file_id FROM library_folder_items)");
    } else if (query.folderId !== undefined) {
      if (!folderIdValid(query.folderId) || !this.folder(query.folderId))
        return { items: [], total: 0, hasMore: false };
      where.push("a.id IN (SELECT file_id FROM library_folder_items WHERE folder_id = ?)");
      args.push(query.folderId);
    }
    if (query.query?.trim()) {
      where.push("a.name LIKE ? ESCAPE '\\'");
      args.push("%" + query.query.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&") + "%");
    }
    const clause = where.length ? " WHERE " + where.join(" AND ") : "";
    const total = (this.store.db.prepare("SELECT COUNT(*) AS n FROM library_files a" + clause).get(...args) as { n: number }).n;
    const rows = this.store.db.prepare(FILE_SELECT + clause + " ORDER BY a.modified_at DESC, a.id DESC LIMIT ? OFFSET ?")
      .all(...args, limit, offset) as Row[];
    const items = rows.map(itemOf).filter(item => !!this.resolve(item.botId, item.path));
    return { items, total, hasMore: offset + rows.length < total };
  }


  /** Virtual folders organize owned assets; moving into a folder never moves file bytes or changes Synapse identities. */
  folders(query: { name?: string; favorites?: boolean } = {}): LibraryFolder[] {
    const name = (query.name ?? "").trim().slice(0, 100);
    const where: string[] = [], args: string[] = [];
    if (name) {
      where.push("f.name LIKE ? ESCAPE '\\'");
      const escaped = name.split("\\").join("\\\\").split("%").join("\\%").split("_").join("\\_");
      args.push("%" + escaped + "%");
    }
    if (query.favorites) where.push("f.favorite = 1");
    const clause = where.length ? " WHERE " + where.join(" AND ") : "";
    const rows = this.store.db.prepare(FOLDER_SELECT + clause + " ORDER BY f.created_at ASC, f.id ASC LIMIT 200")
      .all(...args) as FolderRow[];
    return rows.map(folderOf);
  }

  folder(id: string): LibraryFolder | undefined {
    if (!folderIdValid(id)) return undefined;
    const row = this.store.db.prepare(FOLDER_SELECT + " WHERE f.id = ?").get(id) as FolderRow | undefined;
    return row && folderOf(row);
  }

  createFolder(name: string): LibraryFolder {
    const safe = folderName(name);
    if (this.store.db.prepare("SELECT id FROM library_folders WHERE name = ? COLLATE NOCASE").get(safe))
      throw new Error("Folder already exists");
    const id = "f:" + randomUUID();
    const hue = parseInt(id.slice(2, 10), 16) % 360;
    this.store.db.prepare("INSERT INTO library_folders(id, name, hue, created_at) VALUES(?,?,?,?)")
      .run(id, safe, hue, Date.now());
    return this.folder(id)!;
  }

  renameFolder(id: string, name: string): LibraryFolder {
    if (!this.folder(id)) throw new Error("Folder not found");
    const safe = folderName(name);
    if (this.store.db.prepare("SELECT id FROM library_folders WHERE name = ? COLLATE NOCASE AND id != ?")
      .get(safe, id)) throw new Error("Folder already exists");
    this.store.db.prepare("UPDATE library_folders SET name = ? WHERE id = ?").run(safe, id);
    return this.folder(id)!;
  }

  favoriteFolder(id: string, favorite: boolean): LibraryFolder {
    if (!this.folder(id)) throw new Error("Folder not found");
    this.store.db.prepare("UPDATE library_folders SET favorite = ? WHERE id = ?").run(favorite ? 1 : 0, id);
    return this.folder(id)!;
  }

  /** Removing a virtual folder releases its assets into the root. Never deletes source files. */
  deleteFolder(id: string): void {
    if (!this.folder(id)) throw new Error("Folder not found");
    this.store.transaction(() => {
      const members = this.store.db.prepare(
        "SELECT id, scope FROM meta_units WHERE json_extract(facets, '$.\"library-asset\".data.folderId') = ?"
      ).all(id) as Array<{ id: string; scope: string }>;
      for (const member of members) {
        const botId = member.scope.slice(4);
        if (!this.store.getBot(botId)) continue;
        const actor = synapseActor(botId);
        const unit = this.store.graph.unit(member.id, actor);
        const data = unit && assetOf(unit);
        if (!unit || !data) continue;
        const updated = assetData(data, data.createdAt, Math.max(Date.now(), data.updatedAt),
          data.favorite, null);
        this.store.graph.updateUnit(changeFacet(unit, ASSET_FACET, assetFacet(updated)),
          unit.revision, actor);
      }
      this.store.db.prepare("DELETE FROM library_folder_items WHERE folder_id = ?").run(id);
      this.store.db.prepare("DELETE FROM library_folders WHERE id = ?").run(id);
    });
  }

  moveToFolder(assetId: string, folderId: string | null): LibraryItem {
    const item = this.get(assetId);
    if (!item) throw new Error("Library asset unavailable");
    if (folderId !== null && !this.folder(folderId)) throw new Error("Folder not found");
    this.store.transaction(() => {
      if (folderId === null) this.store.db.prepare("DELETE FROM library_folder_items WHERE file_id = ?").run(assetId);
      else this.store.db.prepare("INSERT INTO library_folder_items(file_id, folder_id) VALUES(?,?) ON CONFLICT(file_id) DO UPDATE SET folder_id = excluded.folder_id")
        .run(assetId, folderId);
    });
    return this.get(assetId)!;
  }


  /** Get a file or a non-file asset through its original owner, not through a shadow store. */
  getAsset(id: string, botId?: string): Asset | undefined {
    if (/^a:[0-9a-f]{40}$/.test(id)) {
      const file = this.get(id);
      if (!file || (botId && file.botId !== botId)) return;
      const unit = this.store.graph.unit(file.unitId, synapseActor(file.botId));
      const ports = unit && resourcePorts(unit);
      return Object.freeze({ ...file, storage: "file" as const,
        ...(ports ? { ports } : {}),
        capabilities: Object.freeze([] as string[]), properties: Object.freeze({}) });
    }
    if (!/^r:[0-9a-f]{40}$/.test(id)) return;
    const row = this.store.db.prepare("SELECT scope FROM meta_units WHERE id = ?").get(id) as { scope: string } | undefined;
    if (!row?.scope.startsWith("bot:")) return;
    const owner = row.scope.slice(4);
    if ((botId && owner !== botId) || !this.store.getBot(owner)) return;
    const actor = synapseActor(owner);
    const unit = this.store.graph.unit(id, actor);
    const data = unit && assetOf(unit);
    const ref = unit && resourceOf(unit);
    if (!unit || !data || !ref || !this.synapse.synapse.providers.readable(actor.actorId, ref)) return;
    // Never return an unverified reference, even when the graph Link still exists.
    const sources = this.store.graph.traverse(unit.id, actor,
      { relation: "references", direction: "outgoing", maxDepth: 1, maxResults: 16 },
      target => target.id === id || (!!resourceOf(target) &&
        this.synapse.synapse.providers.readable(actor.actorId, resourceOf(target)!)));
    const dependencies=this.store.graph.traverse(id,actor,
      {relation:RELATIONS.dependsOn,direction:"outgoing",maxDepth:1,maxResults:65},
      target=>target.id===id|| (!!resourceOf(target)&&this.synapse.synapse.providers.readable(actor.actorId,resourceOf(target)!)));
    const dependencyUnitIds=dependencies.filter(match=>match.unit.id!==id).map(match=>match.unit.id);
    return Object.freeze({
      id, unitId: id, botId: owner, name: data.name, kind: data.kind, storage: "meta" as const,
      path: "", size: 0, folderId: data.folderId, favorite: data.favorite,
      createdAt: data.createdAt, modifiedAt: data.updatedAt,
      revision: unit.revision, capabilities: data.capabilities, properties: data.properties,
      ...(resourcePorts(unit) ? { ports: resourcePorts(unit) } : {}),
      ...(sources.length > 1 ? { sourceUnitId: sources[1].unit.id } : {}),
      ...(dependencyUnitIds.length?{dependencyUnitIds:Object.freeze(dependencyUnitIds)}:{}),
    });
  }

  /** Resolve a board's canonical resource Unit back to its Library asset.
   * File resource IDs differ from catalog file IDs; never guess by pagination. */
  assetForUnit(botId: string, unitId: string): Asset | undefined {
    if (!/^r:[0-9a-f]{40}$/.test(unitId) || !this.store.getBot(botId)) return;
    const row = this.store.db.prepare(
      "SELECT id FROM library_files WHERE bot_id = ? AND unit_id = ? LIMIT 1",
    ).get(botId, unitId) as { id: string } | undefined;
    const asset = this.getAsset(row?.id ?? unitId, botId);
    return asset?.unitId === unitId ? asset : undefined;
  }

  /** Create one generic asset Unit; 'frame', 'scene', '2d', '3d' are data, never subclasses. */
  createAsset(botId: string, input: AssetInput): Asset {
    if (!this.store.getBot(botId)) throw new Error("Library: unavailable bot");
    const now = Date.now();
    const data = assetData(input, now);
    const ports = input.ports === undefined ? undefined : portFacet(input.ports);
    const actor = synapseActor(botId);
    if (input.sourceUnitId !== undefined) {
      assertToken(input.sourceUnitId, "source Unit ID");
      // Resolve against the real provider, rather than trusting a graph ID.
      this.synapse.synapse.resolve({ unitId: input.sourceUnitId, label: "source" }, actor);
    }
    const dependencies=input.dependencyUnitIds??[];
    if(!Array.isArray(dependencies)||dependencies.length>64||new Set(dependencies).size!==dependencies.length)
      throw Error("Library: invalid dependencies");
    for(const unitId of dependencies){
      assertToken(unitId,"dependency Unit ID");
      this.synapse.synapse.resolve({unitId,label:"dependency"},actor);
      if(!this.assetForUnit(botId,unitId))throw Error("Library: unavailable dependency asset");
    }
    const bindings = input.bindings ?? [];
    if (!Array.isArray(bindings) || bindings.length > 64 || (bindings.length && !ports))
      throw Error("Library: invalid initial bindings");
    for (const binding of bindings) {
      if (!binding || Object.keys(binding).some(key => !["sourceUnitId", "sourceHandle", "targetHandle"].includes(key)))
        throw Error("Library: invalid initial binding");
      assertToken(binding.sourceUnitId, "source Unit ID");
      assertToken(binding.sourceHandle, "source handle");
      assertToken(binding.targetHandle, "target handle");
      if (!this.assetForUnit(botId, binding.sourceUnitId))
        throw Error("Library: unavailable binding asset");
    }
    const entityId = botId + ":" + randomUUID();
    const id = resourceNodeId("library", entityId);
    const ref = { owner: "library", entityId, kind: data.kind };
    this.store.transaction(() => {
      const resource = createResourceUnit(id, actor.scopes[0], ref);
      this.store.graph.createUnit(createUnit(id, actor.scopes[0],
        { ...resource.facets, [ASSET_FACET]: assetFacet(data),
          ...(ports ? { "graph-ports": ports } : {}) }), actor);
      // Names are aliases, not identities. A stable ID alias also supports
      // names containing spaces or non-Latin characters.
      this.synapse.synapse.alias(actor.scopes[0], id, id, actor);
      if (/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(data.name) &&
          !["constructor", "prototype"].includes(data.name) && !isLocalReference(data.name))
        this.synapse.synapse.alias(actor.scopes[0], data.name, id, actor);
      if (input.sourceUnitId) {
        const linkId = "l:" + createHash("sha256")
          .update(id).update("\0").update("references").update("\0")
          .update(input.sourceUnitId).digest("hex").slice(0, 40);
        this.synapse.synapse.link(linkId, id, input.sourceUnitId, "references", actor);
      }
      for (const binding of bindings) {
        this.synapse.synapse.connect(
          creativeLinkId(binding.sourceUnitId, binding.sourceHandle, id, binding.targetHandle),
          { unitId: binding.sourceUnitId, label: binding.sourceUnitId },
          binding.sourceHandle,
          { unitId: id, label: data.name },
          binding.targetHandle,
          actor
        );
      }
      for(const dependency of dependencies){
        const linkId="l:"+createHash("sha256").update(id).update("\0").update(RELATIONS.dependsOn)
          .update("\0").update(dependency).digest("hex").slice(0,40);
        this.synapse.synapse.link(linkId,id,dependency,RELATIONS.dependsOn,actor);
      }
    });
    return this.getAsset(id, botId)!;
  }

  /** Connect existing authorized Library assets. The scoped tool/route first
   * verifies that both endpoints belong to the active work. */
  connectCreativeInput(botId: string, targetUnitId: string, inputUnitId: string): Asset {
    if (targetUnitId === inputUnitId)
      throw Error("Library: invalid self connection");

    const target = this.assetForUnit(botId, targetUnitId);
    const source = this.assetForUnit(botId, inputUnitId);
    const methods = ["model", "code", "asset", "hybrid", "composition"];
    if (!target || target.storage !== "meta" || target.properties.engine !== undefined ||
        typeof target.properties.implementation !== "string" ||
        !methods.includes(target.properties.implementation) || !source ||
        (source.storage === "file" && /^codraw\/[^/]+\/[^/]+\/source\//.test(source.path)))
      throw Error("Library: target must be a configured creative element");

    const actor = synapseActor(botId);
    const existing = this.synapse.synapse.linksAmong([targetUnitId, inputUnitId], actor)
      .some(link => link.from === targetUnitId && link.to === inputUnitId &&
        link.relation === RELATIONS.dependsOn);
    if (existing)
      return target;
    if ((target.dependencyUnitIds?.length ?? 0) >= 64)
      throw Error("Library: creative input limit");

    // Fail closed if the bounded traversal cannot establish acyclicity.
    const lineage = this.store.graph.traverse(inputUnitId, actor, {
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
    this.synapse.synapse.link(id, targetUnitId, inputUnitId, RELATIONS.dependsOn, actor);
    return this.assetForUnit(botId, targetUnitId)!;
  }

  /** Optimistic revision guard, using Meta Graph.updateUnit for the only asset record. */
  updateAsset(id: string, botId: string, patch: AssetPatch, expectedRevision: number): Asset {
    const prior = this.getAsset(id, botId);
    if (!prior || prior.storage !== "meta") throw new Error("Library: asset unavailable");
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== prior.revision)
      throw new Error("Library: stale asset revision");
    if (patch.folderId !== undefined && patch.folderId !== null && !this.folder(patch.folderId))
      throw new Error("Folder not found");
    const actor = synapseActor(botId);
    const unit = this.store.graph.unit(id, actor)!;
    const old = assetOf(unit)!;
    const data = assetData({
      name: patch.name ?? old.name, kind: old.kind,
      capabilities: patch.capabilities ?? old.capabilities,
      properties: patch.properties ?? old.properties,
    }, old.createdAt, Math.max(Date.now(), old.updatedAt),
      patch.favorite ?? old.favorite, patch.folderId === undefined ? old.folderId : patch.folderId);
    this.store.transaction(() => {
      this.store.graph.updateUnit(changeFacet(unit, ASSET_FACET, assetFacet(data)),
        expectedRevision, actor);
    });
    return this.getAsset(id, botId)!;
  }

  /**
   * Delete a Meta-backed asset: its Unit is the only record, so deleting the
   * Unit deletes the asset. File-backed assets are never deleted here, and
   * the Graph refuses while Links are still attached.
   */
  deleteAsset(id: string, botId: string, expectedRevision: number): void {
    const prior = this.getAsset(id, botId);
    if (!prior || prior.storage !== "meta") throw new Error("Library: asset unavailable");
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== prior.revision)
      throw new Error("Library: stale asset revision");
    const actor = synapseActor(botId);
    this.store.transaction(() => {
      this.store.graph.deleteUnit(id, expectedRevision, actor);
    });
  }

  /** One paginated Library read across files and virtual assets, with real owner verification. */
  listAssets(query: LibraryQuery = {}): { items: Asset[]; total: number; hasMore: boolean } {
    this.sync(query.botId);
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 48)));
    const offset = Math.max(0, Math.min(100000, Math.trunc(query.offset ?? 0)));
    if (query.folderId !== undefined && query.folderId !== null &&
      (!folderIdValid(query.folderId) || !this.folder(query.folderId)))
      return { items: [], total: 0, hasMore: false };
    const base = `WITH assets AS (
      SELECT a.id, a.bot_id, a.name, a.kind, a.modified_at, a.favorite,
        (SELECT i.folder_id FROM library_folder_items i WHERE i.file_id = a.id) AS folder_id
      FROM library_files a
      UNION ALL
      SELECT u.id, substr(u.scope, 5),
        json_extract(u.facets, '$."library-asset".data.name'),
        json_extract(u.facets, '$."library-asset".data.kind'),
        json_extract(u.facets, '$."library-asset".data.updatedAt'),
        json_extract(u.facets, '$."library-asset".data.favorite'),
        json_extract(u.facets, '$."library-asset".data.folderId')
      FROM meta_units u
      WHERE u.scope LIKE 'bot:%'
        AND json_extract(u.facets, '$."library-asset".version') = 1
    )`;
    const where: string[] = [], args: Array<string | number> = [];
    if (query.botId) { where.push("bot_id = ?"); args.push(query.botId); }
    if (query.kind) { assertToken(query.kind, "asset kind"); where.push("kind = ?"); args.push(query.kind); }
    if (query.favorite) where.push("favorite = 1");
    if (query.folderId === null) where.push("folder_id IS NULL");
    else if (query.folderId !== undefined) { where.push("folder_id = ?"); args.push(query.folderId); }
    if (query.query?.trim()) {
      where.push("name LIKE ? ESCAPE '\\'");
      args.push("%" + query.query.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&") + "%");
    }
    const filter = where.length ? " WHERE " + where.join(" AND ") : "";
    const total = (this.store.db.prepare(base + " SELECT COUNT(*) AS n FROM assets" + filter)
      .get(...args) as { n: number }).n;
    const rows = this.store.db.prepare(base + " SELECT id, bot_id FROM assets" + filter +
      " ORDER BY modified_at DESC, id DESC LIMIT ? OFFSET ?")
      .all(...args, limit, offset) as Array<{ id: string; bot_id: string }>;
    const items = rows.map(row => this.getAsset(row.id, row.bot_id))
      .filter((x): x is Asset => !!x);
    return { items, total, hasMore: offset + rows.length < total };
  }

  moveAssetToFolder(id: string, folderId: string | null, botId?: string): Asset {
    const item = this.getAsset(id, botId);
    if (!item) throw new Error("Library: asset unavailable");
    if (folderId !== null && !this.folder(folderId)) throw new Error("Folder not found");
    if (item.storage === "file") return this.getAsset(this.moveToFolder(id, folderId).id, botId)!;
    return this.updateAsset(id, item.botId, { folderId }, item.revision!);
  }

  setAssetFavorite(id: string, favorite: boolean, botId?: string): Asset {
    const item = this.getAsset(id, botId);
    if (!item) throw new Error("Library: asset unavailable");
    if (item.storage === "file") return this.getAsset(this.setFavorite(id, favorite)!.id, botId)!;
    return this.updateAsset(id, item.botId, { favorite }, item.revision!);
  }

  setFavorite(id: string, favorite: boolean): LibraryItem | undefined {
    if (!this.get(id)) return;
    this.store.db.prepare("UPDATE library_files SET favorite = ? WHERE id = ?").run(favorite ? 1 : 0, id);
    return this.get(id);
  }
}


/**
 * Existing Library owner participates in Formation without giving Formation
 * a second asset catalogue or direct access to the Store.
 */
export function libraryFormationOwner(library: Library): FormationOwner {
  function request(intent: import("../formation/contracts.js").FormationIntent,
    actor: import("../meta/Policy.js").AccessContext): { asset: Asset; patch?: AssetPatch } {
    if (!actor.actorId.startsWith("bot:") || !actor.scopes.includes(actor.actorId))
      throw new Error("Library: unauthorized Formation operation");
    if (intent.kind !== "asset.update" && intent.kind !== "asset.delete")
      throw new Error("Library: unauthorized Formation operation");
    const botId = actor.actorId.slice(4);
    const asset = library.getAsset(intent.targetUnitId, botId);
    if (!asset || asset.storage !== "meta" || asset.revision === undefined)
      throw new Error("Library: unavailable Formation asset");
    const value = intent.input;
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error("Library: invalid Formation input");
    if (intent.kind === "asset.delete") {
      if (Object.keys(value).length !== 0)
        throw new Error("Library: invalid Formation input");
      return { asset };
    }
    if (!("patch" in value) || Object.keys(value).some(key => key !== "patch"))
      throw new Error("Library: invalid Formation input");
    const patch = value.patch;
    if (!patch || typeof patch !== "object" || Array.isArray(patch) ||
        Object.keys(patch).length === 0 ||
        Object.keys(patch).some(key =>
          !["name", "capabilities", "properties", "favorite", "folderId"].includes(key)))
      throw new Error("Library: invalid Formation patch");
    const edit = patch as unknown as AssetPatch;
    if (edit.folderId != null && !library.folder(edit.folderId))
      throw new Error("Library: invalid Formation folder");
    assetData({
      name: edit.name ?? asset.name, kind: asset.kind,
      capabilities: edit.capabilities ?? asset.capabilities,
      properties: edit.properties ?? asset.properties,
    }, asset.createdAt, Math.max(Date.now(), asset.modifiedAt),
      edit.favorite ?? asset.favorite,
      edit.folderId === undefined ? asset.folderId : edit.folderId);
    return { asset, patch: edit };
  }
  return Object.freeze<FormationOwner>({
    owner: "library",
    preview(intent, actor) {
      const { asset } = request(intent, actor);
      return { revision: asset.revision! };
    },
    commit(intent, actor) {
      const { asset, patch } = request(intent, actor);
      if (intent.kind === "asset.delete") {
        library.deleteAsset(asset.id, asset.botId, intent.expectedRevision);
        return { revision: intent.expectedRevision, output: { assetUnitId: asset.unitId } };
      }
      const updated = library.updateAsset(asset.id, asset.botId, patch!, intent.expectedRevision);
      return { revision: updated.revision!, output: { assetUnitId: updated.unitId } };
    },
  });
}
