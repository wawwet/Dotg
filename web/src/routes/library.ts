/** Library transport. Existing web auth blocks untrusted agent child processes. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { mkdir, open, realpath, unlink } from "node:fs/promises";
import { fileHeaders, sendFile } from "../files.js";
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";
import type { LibraryKind } from "../../../src/library/Library.js";
import type { AssetInput, AssetPatch } from "../../../src/library/Asset.js";

export const MAX_LIBRARY_UPLOAD_BYTES = 200 * 1024 * 1024;
const mediaTypes: Record<string, string> = {
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/mp4",
  ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav", ".ogg": "audio/ogg",
  ".flac": "audio/flac", ".aac": "audio/aac",
};
const kinds = new Set<LibraryKind>(["image", "video", "audio", "document", "other"]);
function nonnegative(value: string | null, fallback: number): number {
  if (value === null) return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new HttpError(400, "Invalid pagination");
  return n;
}
function streamMedia(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse,
  file: string, size: number, download: boolean): void {
  const mime = mediaTypes[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const disposition = fileHeaders(path.basename(file))["content-disposition"];
  const headers: Record<string, string> = {
    "content-type": mime,
    "content-disposition": download ? disposition.replace(/^inline;/, "attachment;") : disposition.replace(/^attachment;/, "inline;"),
    "content-security-policy": "sandbox", "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "same-origin", "cache-control": "private, no-store", "accept-ranges": "bytes",
  };
  const range = req.headers.range;
  let start = 0, end = size - 1;
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    if (!match) { res.writeHead(416, { "content-range": "bytes */" + size }).end(); return; }
    start = Number(match[1]); end = match[2] ? Number(match[2]) : end;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) {
      res.writeHead(416, { "content-range": "bytes */" + size }).end(); return;
    }
    end = Math.min(end, size - 1);
    headers["content-range"] = "bytes " + start + "-" + end + "/" + size;
  }
  headers["content-length"] = String(end - start + 1);
  const status = range ? 206 : 200;
  if (req.method === "HEAD") { res.writeHead(status, headers).end(); return; }
  const stream = fs.createReadStream(file, { start, end });
  stream.once("open", () => { res.writeHead(status, headers); stream.pipe(res); });
  stream.once("error", () => {
    if (!res.headersSent) res.writeHead(404).end("File unavailable");
    else res.destroy();
  });
  res.once("close", () => stream.destroy());
}

export function libraryRoutes(ctx: WebContext): Route {
  const { app } = ctx;
  return async (req, res, url, seg, _path, method) => {
    if (seg[0] !== "library") return false;
    if (seg.length === 1 && method === "GET") {
      const botId = url.searchParams.get("bot") ?? undefined;
      if (botId && !app.store.getBot(botId)) throw new HttpError(404, "Bot not found");
      const kind = url.searchParams.get("kind") ?? undefined;
      if (kind && (kind.length > 128 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(kind))) throw new HttpError(400, "Invalid asset kind");
      const query = url.searchParams.get("q") ?? "";
      if (query.length > 100) throw new HttpError(400, "Search too long");
      return send(res, 200, app.library.listAssets({
        botId, kind: kind as LibraryKind | undefined, query,
        limit: nonnegative(url.searchParams.get("limit"), 48),
        offset: nonnegative(url.searchParams.get("offset"), 0),
        favorite: url.searchParams.get("favorite") === "1",
        ...(url.searchParams.has("folder") ? { folderId: url.searchParams.get("folder") || null } : {}),
      }));
    }
    // Stream directly into the existing bot workspace; no duplicate Library blob store.
    if (seg.length === 2 && seg[1] === "upload" && method === "POST") {
      const botId = url.searchParams.get("bot") ?? "";
      if (!app.store.getBot(botId)) throw new HttpError(404, "Bot not found");
      const raw = url.searchParams.get("name") ?? "attachment";
      const name = path.basename(raw).replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/^\.+/, "").slice(0, 120) || "attachment";
      if (Number(req.headers["content-length"] ?? 0) > MAX_LIBRARY_UPLOAD_BYTES) throw new HttpError(413, "File exceeds 200 MiB");
      const ws = path.join(app.config.dataDir, "workspaces", botId);
      const directory = path.join(ws, "inbox", "uploads");
      await mkdir(directory, { recursive: true });
      const root = await realpath(ws);
      const actual = await realpath(directory);
      if (!actual.startsWith(root + path.sep)) throw new HttpError(403, "Unsafe upload path");
      const relative = "inbox/uploads/" + crypto.randomUUID() + "-" + name;
      const target = path.join(actual, path.basename(relative));
      let size = 0, ok = false;
      const f = await open(target, "wx", 0o600);
      try {
        for await (const buffer of req) {
          size += (buffer as Buffer).length;
          if (size > MAX_LIBRARY_UPLOAD_BYTES) throw new HttpError(413, "File exceeds 200 MiB");
          await f.writeFile(buffer as Buffer);
        }
        // Empty documents are valid assets (including files from a selected folder).
        ok = true;
      } finally {
        await f.close();
        if (!ok) await unlink(target).catch(() => {});
      }
      const item = app.library.index(botId, relative);
      if (!item) throw new HttpError(500, "File saved but could not be indexed");
      return send(res, 201, { item });
    }
    // Create a real empty text document in the existing bot workspace.
    // The Library and Synapse index it; no parallel text-file store.
    if (seg.length === 2 && seg[1] === "text" && method === "POST") {
      const botId = url.searchParams.get("bot") ?? "";
      if (!app.store.getBot(botId)) throw new HttpError(404, "Bot not found");
      const body = await readJson(req);
      const name = body.name === undefined ? "Untitled.txt" : body.name;
      if (typeof name !== "string" || name.length > 120 ||
          !/^[\p{L}\p{N}][\p{L}\p{N} ._-]*\.txt$/iu.test(name))
        throw new HttpError(400, "Invalid text filename");
      const folderId = body.folderId ?? null;
      if (folderId !== null && (typeof folderId !== "string" || !app.library.folder(folderId)))
        throw new HttpError(404, "Folder not found");
      const ws = path.join(app.config.dataDir, "workspaces", botId);
      const directory = path.join(ws, "inbox", "uploads");
      await mkdir(directory, { recursive: true });
      const root = await realpath(ws);
      const actual = await realpath(directory);
      if (!actual.startsWith(root + path.sep)) throw new HttpError(403, "Unsafe text file path");
      const relative = "inbox/uploads/" + crypto.randomUUID() + "-" + name;
      const target = path.join(actual, path.basename(relative));
      const file = await open(target, "wx", 0o600);
      await file.close();
      let item;
      try {
        item = app.library.index(botId, relative);
        if (!item) throw new Error("Could not index text file");
        if (folderId) item = app.library.moveToFolder(item.id, folderId);
      } catch (e) {
        await unlink(target).catch(() => {});
        throw new HttpError(500, (e as Error).message);
      }
      return send(res, 201, { item });
    }
    // Real virtual folders live in Library's same SQLite Store; source files remain untouched.
    if (seg[1] === "folders") {
      if (seg.length === 2 && method === "GET") {
        const query = url.searchParams.get("q") ?? "";
        if (query.length > 100) throw new HttpError(400, "Search too long");
        return send(res, 200, { folders: app.library.folders({
          name: query, favorites: url.searchParams.get("favorite") === "1",
        }) });
      }
      if (seg.length === 2 && method === "POST") {
        const body = await readJson(req);
        if (typeof body.name !== "string") throw new HttpError(400, "Folder name required");
        try { return send(res, 201, { folder: app.library.createFolder(body.name) }); }
        catch (e) { throw new HttpError(/exists/.test((e as Error).message) ? 409 : 400, (e as Error).message); }
      }
      const folderId = seg[2] ?? "";
      if (seg.length === 3 && method === "PATCH") {
        const body = await readJson(req);
        if (typeof body.name !== "string") throw new HttpError(400, "Folder name required");
        try { return send(res, 200, { folder: app.library.renameFolder(folderId, body.name) }); }
        catch (e) { throw new HttpError(/exists/.test((e as Error).message) ? 409 : 400, (e as Error).message); }
      }
      if (seg.length === 3 && method === "DELETE") {
        if (!app.library.folder(folderId)) throw new HttpError(404, "Folder not found");
        app.library.deleteFolder(folderId);
        return send(res, 200, { ok: true });
      }
      if (seg.length === 4 && seg[3] === "favorite" && method === "PUT") {
        if (!app.library.folder(folderId)) throw new HttpError(404, "Folder not found");
        const body = await readJson(req);
        if (typeof body.favorite !== "boolean") throw new HttpError(400, "Expected boolean favorite");
        return send(res, 200, { folder: app.library.favoriteFolder(folderId, body.favorite) });
      }
      return false;
    }
    // Generic non-file assets (frames, scenes, 2D/3D, interactive content):
    // both identity and metadata live in the canonical Meta graph.
    if (seg[1] === "assets") {
      const botId = url.searchParams.get("bot") ?? "";
      if (seg.length === 2 && method === "POST") {
        if (!app.store.getBot(botId)) throw new HttpError(404, "Bot not found");
        const body = await readJson(req);
        if (Object.keys(body).some(key => !["name", "kind", "capabilities", "properties", "sourceUnitId"].includes(key)))
          throw new HttpError(400, "Invalid asset fields");
        try { return send(res, 201, { item: app.library.createAsset(botId, body as unknown as AssetInput) }); }
        catch (error) { throw new HttpError(400, (error as Error).message); }
      }
      const assetId = decodeURIComponent(seg[2] ?? "");
      if (seg.length === 3 && (method === "GET" || method === "PATCH")) {
        const item = app.library.getAsset(assetId, botId || undefined);
        if (!item) throw new HttpError(404, "Asset not found");
        if (method === "GET") return send(res, 200, { item });
        if (!botId || item.storage !== "meta") throw new HttpError(400, "Non-file asset required");
        const body = await readJson(req);
        if (Object.keys(body).some(key => !["name", "capabilities", "properties", "favorite", "folderId", "expectedRevision"].includes(key)) ||
          !Number.isSafeInteger(body.expectedRevision)) throw new HttpError(400, "Invalid asset update");
        const { expectedRevision, ...patch } = body;
        try { return send(res, 200, { item: app.library.updateAsset(assetId, botId,
          patch as AssetPatch, expectedRevision as number) }); }
        catch (error) { throw new HttpError(/stale/.test((error as Error).message) ? 409 : 400, (error as Error).message); }
      }
      return false;
    }
    const id = decodeURIComponent(seg[1] ?? "");
    if (!/^(?:a|r):[0-9a-f]{40}$/.test(id)) throw new HttpError(404, "Asset not found");
    const item = app.library.getAsset(id);
    if (!item) throw new HttpError(404, "Asset not found");
    if (seg.length === 3 && seg[2] === "folder" && method === "PUT") {
      const body = await readJson(req);
      if (body.folderId !== null && typeof body.folderId !== "string") throw new HttpError(400, "Invalid folder ID");
      if (body.folderId !== null && !app.library.folder(body.folderId))
        throw new HttpError(404, "Folder not found");
      return send(res, 200, { item: app.library.moveAssetToFolder(id, body.folderId) });
    }
    if (seg.length === 3 && seg[2] === "favorite" && method === "PUT") {
      const body = await readJson(req);
      if (typeof body.favorite !== "boolean") throw new HttpError(400, "Expected boolean favorite");
      return send(res, 200, { item: app.library.setAssetFavorite(id, body.favorite) });
    }
    if (seg.length === 3 && seg[2] === "file" && (method === "GET" || method === "HEAD")) {
      if (item.storage !== "file") throw new HttpError(404, "Asset has no file");
      const f = app.library.resolve(item.botId, item.path);
      if (!f) throw new HttpError(404, "File not found");
      const download = url.searchParams.get("download") === "1";
      const media = mediaTypes[path.extname(item.name).toLowerCase()];
      if (media) { streamMedia(req, res, f.absolute, f.size, download); return; }
      if (method === "HEAD") {
        res.writeHead(200, { ...fileHeaders(item.name), "content-length": String(f.size) }).end();
        return;
      }
      sendFile(req, res, { path: f.absolute, size: f.size, mtimeMs: f.modifiedAt, mode: fs.statSync(f.absolute).mode }, undefined, download);
      return;
    }
    return false;
  };
}
