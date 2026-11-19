import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type { Store } from "../meta/Store.js";
import type { DotgSynapse } from "../synapse/Integration.js";

/** A catalog of actual files, using the existing Meta Store's SQLite connection.
 * There is no second database, blob store, or in-memory resource authority. */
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
  kind?: LibraryKind;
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
const FOLDER_SELECT = `SELECT f.*, (SELECT COUNT(*) FROM library_folder_items i
  JOIN library_files a ON a.id = i.file_id WHERE i.folder_id = f.id) AS count FROM library_folders f`;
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
  ) { this.store.db.exec(createSchema); }

  /** Check real location, ownership, symlinks and hardlinks before every read. */
  resolve(botId: string, relative: string): { absolute: string; size: number; modifiedAt: number; createdAt: number } | undefined {
    const match = FILE_RE.exec(relative);
    if (!this.store.getBot(botId) || !match || match[1] === "." || match[1] === ".." || relative.includes("\0")) return;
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
    const prior = this.store.db.prepare("SELECT * FROM library_files WHERE id = ?").get(id) as Row | undefined;
    if (prior && prior.bytes === file.size && prior.modified_at === file.modifiedAt &&
        prior.name === name && prior.kind === kind &&
        this.store.graph.unit(prior.unit_id, { actorId: "bot:" + botId, scopes: ["bot:" + botId] }))
      return itemOf(prior);
    return this.store.transaction(() => {
      const unitId = this.synapse.registerFile(botId, relative);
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

  setFavorite(id: string, favorite: boolean): LibraryItem | undefined {
    if (!this.get(id)) return;
    this.store.db.prepare("UPDATE library_files SET favorite = ? WHERE id = ?").run(favorite ? 1 : 0, id);
    return this.get(id);
  }
}
