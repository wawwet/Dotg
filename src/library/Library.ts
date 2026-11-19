import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Store } from "../meta/Store.js";
import type { DotgSynapse } from "../synapse/Integration.js";

/** A catalog of actual files, using the existing Meta Store's SQLite connection.
 * There is no second database, blob store, or in-memory resource authority. */
export type LibraryKind = "image" | "video" | "audio" | "document" | "other";
export interface LibraryItem {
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
}
export interface LibraryPage { items: LibraryItem[]; total: number; hasMore: boolean }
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
].join(";") + ";";
type Row = { id: string; bot_id: string; relative_path: string; unit_id: string; name: string; kind: LibraryKind; bytes: number; modified_at: number; created_at: number; favorite: number };
function itemOf(row: Row): LibraryItem {
  return { id: row.id, unitId: row.unit_id, botId: row.bot_id, path: row.relative_path, name: row.name,
    kind: row.kind, size: row.bytes, modifiedAt: row.modified_at, createdAt: row.created_at, favorite: !!row.favorite };
}
const belongs = (root: string, target: string) => target.startsWith(root + path.sep);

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
    const row = this.store.db.prepare("SELECT * FROM library_files WHERE id = ?").get(id) as Row | undefined;
    return row && this.resolve(row.bot_id, row.relative_path) ? itemOf(row) : undefined;
  }

  list(query: LibraryQuery = {}): LibraryPage {
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 48)));
    const offset = Math.max(0, Math.min(100000, Math.trunc(query.offset ?? 0)));
    this.sync(query.botId);
    const where: string[] = [];
    const args: Array<string | number> = [];
    if (query.botId) { where.push("bot_id = ?"); args.push(query.botId); }
    if (query.kind) { where.push("kind = ?"); args.push(query.kind); }
    if (query.favorite) { where.push("favorite = 1"); }
    if (query.query?.trim()) {
      where.push("name LIKE ? ESCAPE '\\'");
      args.push("%" + query.query.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&") + "%");
    }
    const clause = where.length ? " WHERE " + where.join(" AND ") : "";
    const total = (this.store.db.prepare("SELECT COUNT(*) AS n FROM library_files" + clause).get(...args) as { n: number }).n;
    const rows = this.store.db.prepare("SELECT * FROM library_files" + clause + " ORDER BY modified_at DESC, id DESC LIMIT ? OFFSET ?")
      .all(...args, limit, offset) as Row[];
    const items = rows.map(itemOf).filter(item => !!this.resolve(item.botId, item.path));
    return { items, total, hasMore: offset + rows.length < total };
  }

  setFavorite(id: string, favorite: boolean): LibraryItem | undefined {
    if (!this.get(id)) return;
    this.store.db.prepare("UPDATE library_files SET favorite = ? WHERE id = ?").run(favorite ? 1 : 0, id);
    return this.get(id);
  }
}
