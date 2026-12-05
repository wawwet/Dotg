/** Library transport. Existing web auth blocks untrusted agent child processes. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { mkdir, open, realpath, unlink } from "node:fs/promises";
import { fileHeaders, sendFile, sendFileRange } from "../files.js";
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";
import type { AssetInput, AssetPatch } from "../../../src/library/Asset.js";
import { configureWorkComponent, connectWorkComponent, createWorkComponent } from "../../../src/composition/library/index.js";

import { projectComposition } from "../../../src/composition/preview.js";

export const MAX_LIBRARY_UPLOAD_BYTES = 200 * 1024 * 1024;
const mediaTypes: Record<string, string> = {
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/mp4",
  ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav", ".ogg": "audio/ogg",
  ".flac": "audio/flac", ".aac": "audio/aac",
};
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
  sendFileRange(req,res,file,size,headers);
}

/** Shared Library upload path; callers authorize their own operation before use.
 * Uploads land in the shared Library folder, never in a bot workspace. */
export async function saveLibraryUpload(app:WebContext["app"],raw:string,
  chunks:AsyncIterable<Uint8Array>|Iterable<Uint8Array>,maxBytes=MAX_LIBRARY_UPLOAD_BYTES) {
  const name = path.basename(raw).replace(/[^\p{L}\p{N}._-]+/gu, "_").replace(/^\.+/, "").slice(0, 120) || "attachment";
  const directory = path.join(app.library.libraryRoot, "inbox", "uploads");
  await mkdir(directory, { recursive: true });
  const root = await realpath(app.library.libraryRoot);
  const actual = await realpath(directory);
  if (!actual.startsWith(root + path.sep)) throw new HttpError(403, "Unsafe upload path");
  const relative = "inbox/uploads/" + crypto.randomUUID() + "-" + name;
  const target = path.join(actual, path.basename(relative));
  let size = 0, ok = false;
  const f = await open(target, "wx", 0o600);
  try {
    for await (const buffer of chunks) {
      size += buffer.byteLength;
      if (size > maxBytes) throw new HttpError(413, "File exceeds upload limit");
      await f.writeFile(buffer);
    }
    // Empty documents are valid assets (including files from a selected folder).
    ok = true;
  } finally {
    await f.close();
    if (!ok) await unlink(target).catch(() => {});
  }
  const item = app.library.index(relative);
  if (!item) throw new HttpError(500, "File saved but could not be indexed");
  return item;
}

export function libraryRoutes(ctx: WebContext): Route {
  const { app } = ctx;
  return async (req, res, url, seg, _path, method) => {
    if (seg[0] !== "library") return false;
    if (seg.length === 1 && method === "GET") {
      const kind = url.searchParams.get("kind") ?? undefined;
      if (kind && (kind.length > 128 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(kind))) throw new HttpError(400, "Invalid asset kind");
      const query = url.searchParams.get("q") ?? "";
      if (query.length > 100) throw new HttpError(400, "Search too long");
      return send(res, 200, app.library.listAssets({
        kind, query,
        limit: nonnegative(url.searchParams.get("limit"), 48),
        offset: nonnegative(url.searchParams.get("offset"), 0),
        favorite: url.searchParams.get("favorite") === "1",
        ...(url.searchParams.has("folder") ? { folderId: url.searchParams.get("folder") || null } : {}),
      }));
    }
    // Stream directly into the shared Library folder; no duplicate Library blob store.
    if (seg.length === 2 && seg[1] === "upload" && method === "POST") {
      const botId = url.searchParams.get("bot") ?? "";
      if (Number(req.headers["content-length"] ?? 0) > MAX_LIBRARY_UPLOAD_BYTES) throw new HttpError(413, "File exceeds 200 MiB");
      const conversationId = url.searchParams.get("conversation");
      const workId = url.searchParams.get("work");
      const scoped = conversationId !== null || workId !== null;
      const name = url.searchParams.get("name") ?? "attachment";
      const assertWork = () => {
        if (!conversationId || !workId)
          throw new HttpError(400, "Current conversation and work are required");
        try {
          if (app.session.current(botId, conversationId).id !== workId)
            throw Error("Work changed");
        } catch {
          throw new HttpError(409, "Current work is unavailable");
        }
      };
      if (scoped) assertWork();
      const item = await saveLibraryUpload(app, name, req);
      if (scoped) {
        // Revalidate after streaming: never attach to a newly opened work.
        assertWork();
        app.session.attach(botId, conversationId!, { unitId: item.unitId, label: item.name });
      }
      return send(res,201,{item});
    }
    // Create a real empty text document in the shared Library folder.
    // The Library and Synapse index it; no parallel text-file store.
    if (seg.length === 2 && seg[1] === "text" && method === "POST") {
      const body = await readJson(req);
      const name = body.name === undefined ? "Untitled.txt" : body.name;
      if (typeof name !== "string" || name.length > 120 ||
          !/^[\p{L}\p{N}][\p{L}\p{N} ._-]*\.txt$/iu.test(name))
        throw new HttpError(400, "Invalid text filename");
      const folderId = body.folderId ?? null;
      if (folderId !== null && (typeof folderId !== "string" || !app.library.folder(folderId)))
        throw new HttpError(404, "Folder not found");
      const directory = path.join(app.library.libraryRoot, "inbox", "uploads");
      await mkdir(directory, { recursive: true });
      const root = await realpath(app.library.libraryRoot);
      const actual = await realpath(directory);
      if (!actual.startsWith(root + path.sep)) throw new HttpError(403, "Unsafe text file path");
      const relative = "inbox/uploads/" + crypto.randomUUID() + "-" + name;
      const target = path.join(actual, path.basename(relative));
      const file = await open(target, "wx", 0o600);
      await file.close();
      let item;
      try {
        item = app.library.index(relative);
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
        const conversationId=url.searchParams.get("conversation"),workId=url.searchParams.get("work");
        if(conversationId!==null||workId!==null||Object.hasOwn(body,"dependencyUnitIds")){
          if(!conversationId||!workId)throw new HttpError(400,"Current conversation and work are required");
          try{return send(res,201,{item:createWorkComponent(app.library,app.session,botId,conversationId,workId,body)});}
          catch(error){throw new HttpError(400,(error as Error).message);}
        }
        if (Object.keys(body).some(key => !["name", "kind", "capabilities", "properties", "sourceUnitId", "composition"].includes(key)))
          throw new HttpError(400, "Invalid asset fields");
        try { return send(res, 201, { item: app.library.createAsset(botId, body as unknown as AssetInput) }); }
        catch (error) { throw new HttpError(400, (error as Error).message); }
      }
      const assetId = decodeURIComponent(seg[2] ?? "");
      if (seg.length === 4 && seg[3] === "preview" && method === "GET") {
        const preview = projectComposition(assetId, id => app.library.assetForUnit(id));
        if (!preview) throw new HttpError(404, "Composition not available");
        return send(res, 200, { preview });
      }
      if (seg.length === 4 && seg[3] === "configuration" && method === "PATCH") {
        const conversationId = url.searchParams.get("conversation");
        const workId = url.searchParams.get("work");
        if (!botId || !conversationId || !workId)
          throw new HttpError(400, "Current bot, conversation and work are required");
        const body = await readJson(req);
        try {
          return send(res, 200, { item: configureWorkComponent(
            app.library, app.session, botId, conversationId, workId, assetId, body
          ) });
        } catch (error) {
          throw new HttpError(/stale/.test((error as Error).message) ? 409 : 400, (error as Error).message);
        }
      }
      if (seg.length === 4 && seg[3] === "inputs" && method === "POST") {
        const conversationId = url.searchParams.get("conversation");
        const workId = url.searchParams.get("work");
        if (!botId || !conversationId || !workId)
          throw new HttpError(400, "Current bot, conversation and work are required");
        const body = await readJson(req);
        try {
          return send(res, 200, {
            item: connectWorkComponent(
              app.library, app.session, botId, conversationId, workId, assetId, body
            )
          });
        } catch (error) {
          throw new HttpError(400, (error as Error).message);
        }
      }
      if (seg.length === 3 && (method === "GET" || method === "PATCH")) {
        const item = app.library.getAsset(assetId);
        if (!item) throw new HttpError(404, "Asset not found");
        if (method === "GET") return send(res, 200, { item });
        if (item.storage !== "meta") throw new HttpError(400, "Non-file asset required");
        const body = await readJson(req);
        if (Object.keys(body).some(key => !["name", "capabilities", "properties", "favorite", "folderId", "expectedRevision"].includes(key)) ||
          !Number.isSafeInteger(body.expectedRevision)) throw new HttpError(400, "Invalid asset update");
        const { expectedRevision, ...patch } = body;
        try { return send(res, 200, { item: app.library.updateAsset(assetId,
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
      const f = app.library.resolve(item.path, item.botId === "user" ? undefined : item.botId);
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
