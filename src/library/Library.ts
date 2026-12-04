import { COMPOSITION_FACET, compositionOf, compositionFacet, compositionDependencies,
  defineComposition, assertCompositionReference } from "../composition/index.js";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { Store } from "../meta/Store.js";
import type { DotgSynapse } from "../synapse/Integration.js";
import { codrawWorkspaceFile, isLocalReference, resourceNodeId, synapseActor, userActor, USER_SCOPE } from "../synapse/Integration.js";
import { createResourceUnit, resourceOf } from "../meta/Resource.js";
import { createUnit, changeFacet, type Unit } from "../meta/Unit.js";
import type { AccessContext } from "../meta/Policy.js";
import { assertToken } from "../meta/Contract.js";
import { ASSET_FACET, assetData, assetFacet, assetOf, type Asset, type AssetInput, type AssetPatch } from "./Asset.js";
import type { OperationOwner } from "../collab/operations.js";
import { RELATIONS } from "../synapse/Relations.js";
import { creativeLinkId, portFacet, resourcePorts } from "../synapse/ports.js";

/** One Library catalog of real files and Meta-backed assets.
 * The canonical Meta Graph and SQLite Store remain the sole resource authority.
 * The Library is general: one shared folder and user-owned Units, never tied
 * to a bot. A bot that creates a file stores it in the Library. */
export type LibraryKind = "image" | "video" | "audio" | "document" | "other";
export interface LibraryItem {
  folderId: string | null;
  id: string;
  unitId: string;
  /** Where the bytes live: "user" is the shared Library folder, a bot id is
   * that bot's workspace (legacy producers only, e.g. Codraw project files). */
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
  /** The one shared Library folder. Every Library file lives here; a bot
   * workspace is only a legacy fallback for Codraw project sources. */
  readonly libraryRoot: string;
  constructor(
    private readonly store: Store,
    private readonly synapse: DotgSynapse,
    libraryRoot: string,
    private readonly workspace: (botId: string) => string,
    private readonly beforeDeleteAsset?: (id: string) => void,
  ) {
    this.libraryRoot = libraryRoot;
    fs.mkdirSync(libraryRoot, { recursive: true });
    this.store.db.exec(createSchema);
    // The provider reads canonical Meta Units. No Library resource database or duplicate identity.
    this.synapse.synapse.registerProvider({
      owner: "library",
      exists: entityId => !!this.ownedAsset(entityId),
      canRead: (actor, entityId) => !!this.ownedAsset(entityId),
      canWrite: (actor, entityId) => !!this.ownedAsset(entityId),
      discover: (actor, query, limit) => {
        const text = query.trim().replace(/^@/, "").replace(/[\\%_]/g, char => "\\" + char);
        const pattern = "%" + text + "%";
        // Meta assets carry no bytes (size 0, as getAsset reports) and no
        // file; file rows carry bytes, modified time, favorite, folder and
        // the file id the /file endpoint wants, so Library rows can show
        // type · size · time and real thumbnails with no second fetch.
        const rows = this.store.db.prepare(
          "SELECT id, name, size, modified_at, favorite, folder_id, file_id FROM (SELECT u.id AS id, " +
          "json_extract(u.facets, '$.\"library-asset\".data.name') AS name, " +
          "0 AS size, " +
          "json_extract(u.facets, '$.\"library-asset\".data.updatedAt') AS modified_at, " +
          "json_extract(u.facets, '$.\"library-asset\".data.favorite') AS favorite, " +
          "json_extract(u.facets, '$.\"library-asset\".data.folderId') AS folder_id, " +
          "NULL AS file_id " +
          "FROM meta_units u WHERE u.scope = ? " +
          "AND json_extract(u.facets, '$.\"library-asset\".version') = 1 " +
          "UNION ALL SELECT a.unit_id AS id, a.name AS name, a.bytes AS size, a.modified_at AS modified_at, " +
          "a.favorite AS favorite, " +
          "(SELECT i.folder_id FROM library_folder_items i WHERE i.file_id = a.id) AS folder_id, " +
          "a.id AS file_id " +
          "FROM library_files a WHERE a.bot_id = 'user') " +
          "WHERE name LIKE ? ESCAPE '\\' OR id LIKE ? ESCAPE '\\' " +
          "ORDER BY modified_at DESC, id LIMIT ?"
        ).all(USER_SCOPE, pattern, pattern, limit) as { id: string; name: string; size: number; modified_at: number; favorite: number; folder_id: string | null; file_id: string | null }[];
        return rows.flatMap(row => {
          if (typeof row.name !== "string")
            return [];
          const name = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(row.name) &&
            !["constructor", "prototype"].includes(row.name) ? row.name : row.id;
          return [{ unitId: row.id, label: "@" + name, display: row.name,
            size: row.size, modifiedAt: row.modified_at, favorite: !!row.favorite,
            folderId: row.folder_id ?? null, fileId: row.file_id ?? null }];
        });
      },
    });
  }

  private ownedAsset(entityId: string): Unit | undefined {
    // Meta assets carry a bare UUID; shared files carry "f:" + the path hash.
    const isFile = /^f:[0-9a-f]{40}$/.test(entityId);
    const isMeta = /^[0-9a-f-]{36}$/.test(entityId);
    if (!isFile && !isMeta) return;
    const unit = this.store.graph.unit(resourceNodeId("library", entityId), userActor());
    const ref = unit && resourceOf(unit);
    if (!ref || ref.owner !== "library" || ref.entityId !== entityId || unit!.scope !== USER_SCOPE) return;
    if (isMeta) return assetOf(unit!) ? unit : undefined;
    const row = this.store.db.prepare("SELECT id FROM library_files WHERE unit_id = ?")
      .get(unit!.id) as { id: string } | undefined;
    return row ? unit : undefined;
  }

  /** Check real location, ownership, symlinks and hardlinks before every read.
   * No bot id means the shared Library folder; a bot id means that bot's
   * workspace, which only Codraw project sources still use. */
  resolve(relative: string, botId?: string): { absolute: string; size: number; modifiedAt: number; createdAt: number } | undefined {
    const match = FILE_RE.exec(relative);
    if ((botId && !this.store.getBot(botId)) || (!match && !codrawWorkspaceFile(relative)) ||
        (match && (match[1] === "." || match[1] === "..")) || relative.includes("\0")) return;
    try {
      const root = fs.realpathSync(botId ? this.workspace(botId) : this.libraryRoot);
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

  /** An idempotent, indexed representation of a real owned file.
   * No bot id indexes a shared Library file (user-owned Unit); a bot id
   * indexes a file in that bot's workspace (legacy producers only). */
  index(relative: string, botId?: string): LibraryItem | undefined {
    const file = this.resolve(relative, botId);
    if (!file) return;
    const shared = botId === undefined;
    const id = "a:" + createHash("sha256")
      .update(shared ? relative : botId + "\0" + relative).digest("hex").slice(0, 40);
    const name = path.basename(relative);
    const kind = kindOf(name);
    const actor = shared ? userActor() : synapseActor(botId);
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
      const unitId = shared ? this.ensureSharedFileUnit(relative, kind, mediaOutput)
        : this.synapse.registerFile(botId, relative);
      const unit = this.store.graph.unit(unitId, actor)!;
      if (mediaOutput && !unit.facets["graph-ports"]) {
        this.store.graph.updateUnit(changeFacet(unit, "graph-ports",
          portFacet({ inputs: [], outputs: [{ id: "result", type: kind }] })), unit.revision, actor);
      }
      this.store.db.prepare(
        "INSERT INTO library_files(id, bot_id, relative_path, unit_id, name, kind, bytes, modified_at, created_at) VALUES(?,?,?,?,?,?,?,?,?) " +
        "ON CONFLICT(id) DO UPDATE SET unit_id=excluded.unit_id, name=excluded.name, kind=excluded.kind, bytes=excluded.bytes, modified_at=excluded.modified_at",
      ).run(id, shared ? USER_SCOPE : botId, relative, unitId, name, kind, file.size, file.modifiedAt, file.createdAt);
      return this.get(id)!;
    });
  }

  /** The Synapse identity of a shared Library file: a user-scoped Unit in the
   * "library" owner, created directly with no provider round-trip. */
  private ensureSharedFileUnit(relative: string, kind: LibraryKind, mediaOutput: boolean): string {
    const entityId = "f:" + createHash("sha256").update(relative).digest("hex").slice(0, 40);
    const id = resourceNodeId("library", entityId);
    const actor = userActor();
    if (this.store.graph.unit(id, actor)) return id;
    const ref = { owner: "library", entityId, kind };
    const resource = createResourceUnit(id, USER_SCOPE, ref);
    this.store.graph.createUnit(createUnit(id, USER_SCOPE, {
      ...resource.facets,
      ...(mediaOutput ? { "graph-ports": portFacet({ inputs: [], outputs: [{ id: "result", type: kind }] }) } : {}),
    }), actor);
    return id;
  }

  /** Lazy import of existing uploads and generations. No copies, deletion, or recursive walk. */
  sync(botId?: string): void {
    for (const dir of SOURCE_DIRS) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(path.join(this.libraryRoot, dir), { withFileTypes: true })
          .filter(e => e.isFile()).slice(0, LIMIT_PER_DIR);
      } catch { continue; }
      for (const entry of entries) {
        try { this.index(dir + "/" + entry.name); }
        catch { /* An unsupported file must not make the library unusable. */ }
      }
    }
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
          try { this.index(dir + "/" + entry.name, bot); }
          catch { /* An unsupported file must not make the library unusable. */ }
        }
      }
    }
  }

  get(id: string): LibraryItem | undefined {
    if (!/^a:[0-9a-f]{40}$/.test(id)) return;
    const row = this.store.db.prepare(FILE_SELECT + " WHERE a.id = ?").get(id) as Row | undefined;
    return row && this.resolve(row.relative_path, row.bot_id === USER_SCOPE ? undefined : row.bot_id) ? itemOf(row) : undefined;
  }

  list(query: LibraryQuery = {}): LibraryPage {
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 48)));
    const offset = Math.max(0, Math.min(100000, Math.trunc(query.offset ?? 0)));
    this.sync();
    const where: string[] = [];
    const args: Array<string | number> = [];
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
    const items = rows.map(itemOf).filter(item => !!this.resolve(item.path, item.botId === USER_SCOPE ? undefined : item.botId));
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
        const actor = member.scope === USER_SCOPE ? userActor() :
          member.scope.startsWith("bot:") && this.store.getBot(member.scope.slice(4)) ?
            synapseActor(member.scope.slice(4)) : undefined;
        if (!actor) continue;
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


  /** The trusted host reads an asset's own links. A source or dependency
   * may live in a bot workspace (legacy producers) or in the shared Library,
   * so the traversal actor carries every scope the host owns. A link is
   * reported only when its own owner authorizes the target — a bot-scope
   * file by its owning bot, a user-scope asset by the user — never merely
   * because the Link row still exists. */
  private linkActor(): AccessContext {
    return { actorId: USER_SCOPE,
      scopes: [USER_SCOPE, ...this.store.listBots().map(b => "bot:" + b.id)] };
  }
  private verifiedLinkTarget(target: Unit): boolean {
    const ref = resourceOf(target);
    const owner = ref && (target.scope === USER_SCOPE || target.scope.startsWith("bot:"))
      ? target.scope : undefined;
    return !!ref && !!owner && this.synapse.synapse.providers.readable(owner, ref);
  }

  /** Get a file or a non-file asset through its original owner, not through a shadow store. */
  getAsset(id: string): Asset | undefined {
    if (/^a:[0-9a-f]{40}$/.test(id)) {
      const file = this.get(id);
      if (!file) return;
      const actor = file.botId === USER_SCOPE ? userActor() : synapseActor(file.botId);
      const unit = this.store.graph.unit(file.unitId, actor);
      const ports = unit && resourcePorts(unit);
      return Object.freeze({ ...file, storage: "file" as const,
        ...(ports ? { ports } : {}),
        capabilities: Object.freeze([] as string[]), properties: Object.freeze({}) });
    }
    if (!/^r:[0-9a-f]{40}$/.test(id)) return;
    const row = this.store.db.prepare("SELECT scope FROM meta_units WHERE id = ?").get(id) as { scope: string } | undefined;
    if (row?.scope !== USER_SCOPE) return;
    const actor = userActor();
    const unit = this.store.graph.unit(id, actor);
    const data = unit && assetOf(unit);
    const ref = unit && resourceOf(unit);
    if (!unit || !data || !ref || !this.synapse.synapse.providers.readable(actor.actorId, ref)) return;
    // Never return an unverified reference, even when the graph Link still exists.
    // The traversal runs as the trusted host (it can see bot workspaces and
    // the shared Library); each target is verified by its own owner.
    const linkActor = this.linkActor();
    const sources = this.store.graph.traverse(unit.id, linkActor,
      { relation: "references", direction: "outgoing", maxDepth: 1, maxResults: 16 },
      target => target.id === id || this.verifiedLinkTarget(target));
    const dependencies=this.store.graph.traverse(id,linkActor,
      {relation:RELATIONS.dependsOn,direction:"outgoing",maxDepth:1,maxResults:65},
      target=>target.id===id||this.verifiedLinkTarget(target));
    const dependencyUnitIds=dependencies.filter(match=>match.unit.id!==id).map(match=>match.unit.id);
    const definition = compositionOf(unit);
    const composition = definition && compositionDependencies(definition).every(target => dependencyUnitIds.includes(target))
      ? definition : undefined;
    return Object.freeze({
      id, unitId: id, botId: USER_SCOPE, name: data.name, kind: data.kind, storage: "meta" as const,
      path: "", size: 0, folderId: data.folderId, favorite: data.favorite,
      createdAt: data.createdAt, modifiedAt: data.updatedAt,
      revision: unit.revision, capabilities: data.capabilities, properties: data.properties,
      ...(composition ? { composition } : {}),
      ...(resourcePorts(unit) ? { ports: resourcePorts(unit) } : {}),
      ...(sources.length > 1 ? { sourceUnitId: sources[1].unit.id } : {}),
      ...(dependencyUnitIds.length?{dependencyUnitIds:Object.freeze(dependencyUnitIds)}:{}),
    });
  }

  /** Resolve a board's canonical resource Unit back to its Library asset.
   * File resource IDs differ from catalog file IDs; never guess by pagination. */
  assetForUnit(unitId: string): Asset | undefined {
    if (!/^r:[0-9a-f]{40}$/.test(unitId)) return;
    const row = this.store.db.prepare(
      "SELECT id FROM library_files WHERE unit_id = ? LIMIT 1",
    ).get(unitId) as { id: string } | undefined;
    const asset = this.getAsset(row?.id ?? unitId);
    return asset?.unitId === unitId ? asset : undefined;
  }

  /** Create one generic asset Unit; 'frame', 'scene', '2d', '3d' are data, never subclasses.
   * The asset is user-owned. botId is the acting bot, used only to verify that
   * dependency references are readable (it can read shared Library assets and
   * its own workspace files); it never owns the asset. */
  createAsset(botId: string, input: AssetInput): Asset {
    if (!this.store.getBot(botId)) throw new Error("Library: unavailable bot");
    const now = Date.now();
    const data = assetData(input, now);
    const definition = input.composition === undefined ? undefined : defineComposition(input.composition);
    if (definition && (input.kind !== "composition" || input.ports !== undefined ||
        input.dependencyUnitIds !== undefined || input.bindings !== undefined || input.sourceUnitId !== undefined))
      throw Error("Library: composition owns its interface and dependencies");
    const ports = definition ? portFacet({
      inputs: definition.inputs.map(({ id, type }) => ({ id, type })),
      outputs: definition.outputs.map(({ id, type }) => ({ id, type })),
    }) : input.ports === undefined ? undefined : portFacet(input.ports);
    const actor = synapseActor(botId);
    const owner = userActor();
    if (input.sourceUnitId !== undefined) {
      assertToken(input.sourceUnitId, "source Unit ID");
      // Resolve against the real provider, rather than trusting a graph ID.
      this.synapse.synapse.resolve({ unitId: input.sourceUnitId, label: "source" }, actor);
    }
    const dependencies=definition ? compositionDependencies(definition) : input.dependencyUnitIds??[];
    if(!Array.isArray(dependencies)||dependencies.length>64||new Set(dependencies).size!==dependencies.length)
      throw Error("Library: invalid dependencies");
    for(const unitId of dependencies){
      assertToken(unitId,"dependency Unit ID");
      this.synapse.synapse.resolve({unitId,label:"dependency"},actor);
      if (definition) {
        const unit = this.store.graph.unit(unitId, owner);
        if (!unit || unit.scope !== USER_SCOPE || !this.verifiedLinkTarget(unit))
          throw Error("Library: composition reference is not shareable");
      } else if (!this.assetForUnit(unitId)) throw Error("Library: unavailable dependency asset");
    }
    for (const element of definition?.elements ?? []) {
      if (element.source.type !== "composition") continue;
      const child = this.getAsset(element.source.id)?.composition;
      if (!child) throw Error("Library: unavailable nested composition");
      assertCompositionReference(element, child);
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
      if (!this.assetForUnit(binding.sourceUnitId))
        throw Error("Library: unavailable binding asset");
    }
    const entityId = randomUUID();
    const id = resourceNodeId("library", entityId);
    const ref = { owner: "library", entityId, kind: data.kind };
    this.store.transaction(() => {
      const resource = createResourceUnit(id, USER_SCOPE, ref);
      this.store.graph.createUnit(createUnit(id, USER_SCOPE,
        { ...resource.facets, [ASSET_FACET]: assetFacet(data),
          ...(ports ? { "graph-ports": ports } : {}),
          ...(definition ? { [COMPOSITION_FACET]: compositionFacet(definition) } : {}) }), owner);
      // Names are aliases, not identities. A stable ID alias also supports
      // names containing spaces or non-Latin characters. The asset is shared,
      // so its name is addressable in the user scope; the creating bot keeps
      // its working address too, because its @-picker and typed references
      // resolve in the bot scope.
      const nameAlias = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(data.name) &&
        !["constructor", "prototype"].includes(data.name) && !isLocalReference(data.name);
      for (const binding of [{ scope: USER_SCOPE, actor: owner }, { scope: actor.scopes[0], actor }]) {
        this.synapse.synapse.alias(binding.scope, id, id, binding.actor);
        if (nameAlias) this.synapse.synapse.alias(binding.scope, data.name, id, binding.actor);
      }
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
    return this.getAsset(id)!;
  }

  /** Connect existing authorized Library assets. The scoped tool/route first
   * verifies that both endpoints belong to the active work. */
  connectCreativeInput(botId: string, targetUnitId: string, inputUnitId: string): Asset {
    if (targetUnitId === inputUnitId)
      throw Error("Library: invalid self connection");

    const target = this.assetForUnit(targetUnitId);
    const source = this.assetForUnit(inputUnitId);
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
    return this.assetForUnit(targetUnitId)!;
  }

  /** Optimistic revision guard, using Meta Graph.updateUnit for the only asset record. */
  updateAsset(id: string, patch: AssetPatch, expectedRevision: number): Asset {
    const prior = this.getAsset(id);
    if (!prior || prior.storage !== "meta") throw new Error("Library: asset unavailable");
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== prior.revision)
      throw new Error("Library: stale asset revision");
    if (patch.folderId !== undefined && patch.folderId !== null && !this.folder(patch.folderId))
      throw new Error("Folder not found");
    const actor = userActor();
    const unit = this.store.graph.unit(id, actor)!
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
    return this.getAsset(id)!;
  }

  /**
   * Delete a Meta-backed asset: its Unit is the only record, so deleting the
   * Unit deletes the asset. File-backed assets are never deleted here, and
   * the Graph refuses while Links are still attached.
   */
  deleteAsset(id: string, expectedRevision: number): void {
    const prior = this.getAsset(id);
    if (!prior || prior.storage !== "meta") throw new Error("Library: asset unavailable");
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision !== prior.revision)
      throw new Error("Library: stale asset revision");
    const actor = userActor();
    this.store.transaction(() => {
      this.beforeDeleteAsset?.(id);
      this.store.graph.deleteUnit(id, expectedRevision, actor);
    });
  }

  /** One paginated Library read across files and virtual assets, with real owner verification. */
  listAssets(query: LibraryQuery = {}): { items: Asset[]; total: number; hasMore: boolean } {
    this.sync();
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
      SELECT u.id, 'user',
        json_extract(u.facets, '$."library-asset".data.name'),
        json_extract(u.facets, '$."library-asset".data.kind'),
        json_extract(u.facets, '$."library-asset".data.updatedAt'),
        json_extract(u.facets, '$."library-asset".data.favorite'),
        json_extract(u.facets, '$."library-asset".data.folderId')
      FROM meta_units u
      WHERE u.scope = 'user'
        AND json_extract(u.facets, '$."library-asset".version') = 1
    )`;
    const where: string[] = [], args: Array<string | number> = [];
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
    const rows = this.store.db.prepare(base + " SELECT id FROM assets" + filter +
      " ORDER BY modified_at DESC, id DESC LIMIT ? OFFSET ?")
      .all(...args, limit, offset) as Array<{ id: string }>;
    const items = rows.map(row => this.getAsset(row.id))
      .filter((x): x is Asset => !!x);
    return { items, total, hasMore: offset + rows.length < total };
  }

  moveAssetToFolder(id: string, folderId: string | null): Asset {
    const item = this.getAsset(id);
    if (!item) throw new Error("Library: asset unavailable");
    if (folderId !== null && !this.folder(folderId)) throw new Error("Folder not found");
    if (item.storage === "file") return this.getAsset(this.moveToFolder(id, folderId).id)!;
    return this.updateAsset(id, { folderId }, item.revision!);
  }

  setAssetFavorite(id: string, favorite: boolean): Asset {
    const item = this.getAsset(id);
    if (!item) throw new Error("Library: asset unavailable");
    if (item.storage === "file") return this.getAsset(this.setFavorite(id, favorite)!.id)!;
    return this.updateAsset(id, { favorite }, item.revision!);
  }

  setFavorite(id: string, favorite: boolean): LibraryItem | undefined {
    if (!this.get(id)) return;
    this.store.db.prepare("UPDATE library_files SET favorite = ? WHERE id = ?").run(favorite ? 1 : 0, id);
    return this.get(id);
  }
}


/**
 * Existing Library owner participates in CollabOperations without giving CollabOperations
 * a second asset catalogue or direct access to the Store.
 */
export function libraryOperationOwner(library: Library): OperationOwner {
  function request(intent: import("../collab/operations.js").OperationIntent,
    actor: import("../meta/Policy.js").AccessContext): { asset: Asset; patch?: AssetPatch } {
    // The Library is general: only the user (the trusted host) may edit it.
    if (actor.actorId !== USER_SCOPE || !actor.scopes.includes(USER_SCOPE))
      throw new Error("Library: unauthorized CollabOperations operation");
    if (intent.kind !== "asset.update" && intent.kind !== "asset.delete")
      throw new Error("Library: unauthorized CollabOperations operation");
    const asset = library.getAsset(intent.targetUnitId);
    if (!asset || asset.storage !== "meta" || asset.revision === undefined)
      throw new Error("Library: unavailable CollabOperations asset");
    const value = intent.input;
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error("Library: invalid CollabOperations input");
    if (intent.kind === "asset.delete") {
      if (Object.keys(value).length !== 0)
        throw new Error("Library: invalid CollabOperations input");
      return { asset };
    }
    if (!("patch" in value) || Object.keys(value).some(key => key !== "patch"))
      throw new Error("Library: invalid CollabOperations input");
    const patch = value.patch;
    if (!patch || typeof patch !== "object" || Array.isArray(patch) ||
        Object.keys(patch).length === 0 ||
        Object.keys(patch).some(key =>
          !["name", "capabilities", "properties", "favorite", "folderId"].includes(key)))
      throw new Error("Library: invalid CollabOperations patch");
    const edit = patch as unknown as AssetPatch;
    if (edit.folderId != null && !library.folder(edit.folderId))
      throw new Error("Library: invalid CollabOperations folder");
    assetData({
      name: edit.name ?? asset.name, kind: asset.kind,
      capabilities: edit.capabilities ?? asset.capabilities,
      properties: edit.properties ?? asset.properties,
    }, asset.createdAt, Math.max(Date.now(), asset.modifiedAt),
      edit.favorite ?? asset.favorite,
      edit.folderId === undefined ? asset.folderId : edit.folderId);
    return { asset, patch: edit };
  }
  return Object.freeze<OperationOwner>({
    owner: "library",
    preview(intent, actor) {
      const { asset } = request(intent, actor);
      return { revision: asset.revision! };
    },
    commit(intent, actor) {
      const { asset, patch } = request(intent, actor);
      if (intent.kind === "asset.delete") {
        library.deleteAsset(asset.id, intent.expectedRevision);
        return { revision: intent.expectedRevision, output: { assetUnitId: asset.unitId } };
      }
      const updated = library.updateAsset(asset.id, patch!, intent.expectedRevision);
      return { revision: updated.revision!, output: { assetUnitId: updated.unitId } };
    },
  });
}
