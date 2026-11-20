/**
 * The browser route is a transport adapter for the existing session-owned
 * board. It never creates its own graph, placement storage, or asset catalog.
 */
import { consoleConvId, HttpError, readJson, send, type Route, type WebContext } from "../http.js";
import type { PlacementPatch, PlacementRect } from "../../../src/workspace/board/board.js";

const placementId = /^p:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const validFields = (body: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(body).every(key => allowed.includes(key));

function nonnegative(value: string | null, fallback: number, max: number): number {
  if (value === null) return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > max)
    throw new HttpError(400, "Invalid board pagination");
  return n;
}

function bodyOf(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new HttpError(400, "Expected board object");
  return value as Record<string, unknown>;
}

function geometry(value: unknown, partial = false): PlacementRect | PlacementPatch {
  const data = bodyOf(value);
  if (!validFields(data, ["x", "y", "width", "height", "zIndex"]) ||
      (partial && Object.keys(data).length === 0))
    throw new HttpError(400, "Invalid board geometry");
  if (!partial && ["x", "y", "width", "height"].some(key => data[key] === undefined))
    throw new HttpError(400, "Missing board geometry");
  for (const [key, n] of Object.entries(data)) {
    if (typeof n !== "number" || !Number.isFinite(n) ||
        (key === "zIndex" && !Number.isSafeInteger(n)) ||
        ((key === "width" || key === "height") && n <= 0))
      throw new HttpError(400, "Invalid board geometry");
  }
  return data as unknown as PlacementRect;
}

function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0)
    throw new HttpError(400, "Invalid placement revision");
  return value as number;
}

function boardError(error: unknown): never {
  const message = error instanceof Error ? error.message : "Board operation failed";
  throw new HttpError(/stale|concurrent/i.test(message) ? 409 :
    /unavailable|outside|unknown|missing|not found/i.test(message) ? 404 : 400, message);
}

export function boardRoutes(ctx: WebContext): Route {
  const { app } = ctx;
  return async (req, res, url, seg, _path, method) => {
    if (seg[0] !== "board") return false;
    const isGet = method === "GET";
    const data: Record<string, unknown> = isGet ? {} : bodyOf(await readJson(req));
    const botId = isGet ? url.searchParams.get("bot") : data.botId;
    if (typeof botId !== "string" || !app.store.getBot(botId))
      throw new HttpError(404, "Bot not found");
    const chosen = isGet ? url.searchParams.get("conversation") : data.conversationId;
    if (chosen !== undefined && chosen !== null && (typeof chosen !== "string" || !chosen || chosen.length > 256))
      throw new HttpError(400, "Invalid conversation");
    const conversationId = (chosen as string | undefined | null) || consoleConvId(botId);
    let conversation = app.store.getConversation(conversationId);
    // The chat header explicitly passes its default conversation ID even
    // before the first message. It is safe to create only that exact default,
    // never an arbitrary caller-supplied conversation or another bot scope.
    if (!conversation && method === "POST" && (!chosen || chosen === consoleConvId(botId)))
      conversation = app.store.ensureConversation(botId, "web", "console", app.store.getBot(botId)!.name, "dm");
    if (conversation && conversation.botId !== botId) throw new HttpError(404, "Conversation not found");
    if (!conversation && !isGet) throw new HttpError(404, "Conversation not found");

    try {
      // The frame host owns discovery/authorization. This endpoint never
      // serves or executes HTML/JS from a production project in Dotg's origin.
      if (seg.length === 3 && seg[1] === "frames" && placementId.test(seg[2]) && isGet) {
        if (!conversation) throw new HttpError(404, "Conversation not found");
        const request = { botId, conversationId, placementId: seg[2], capability: "codraw.media.list" };
        const description = app.frames.describe(request);
        const result = await app.frames.invoke(request, {
          limit: nonnegative(url.searchParams.get("limit"), 40, 80) || 40,
        });
        return send(res, 200, { description, ...(result as object) });
      }
      if (seg.length === 4 && seg[1] === "frames" && placementId.test(seg[2]) &&
          seg[3] === "release" && method === "POST") {
        if (!validFields(data, ["botId", "conversationId"])) throw new HttpError(400, "Invalid release fields");
        // A release is not a permission bypass: first check the original
        // placement and its current owner, just like a normal Frames request.
        app.frames.describe({ botId, conversationId, placementId: seg[2] });
        await app.frames.release({ botId, conversationId, placementId: seg[2] }, "codraw.preview");
        return send(res, 200, { ok: true });
      }
      if (seg.length === 1 && isGet) {
        const limit = nonnegative(url.searchParams.get("limit"), 100, 199);
        const offset = nonnegative(url.searchParams.get("offset"), 0, 1_000_000);
        if (limit === 0) throw new HttpError(400, "Invalid board limit");
        const board = conversation ? app.board.current(botId, conversationId) : undefined;
        const page = board ? app.board.list(botId, conversationId, limit + 1, offset) : [];
        const placements = page.slice(0, limit);
        // File Library IDs and Meta Unit IDs are not interchangeable.
        // Resolve each reference through the original Library owner before showing it.
        const findFile = app.store.db.prepare(
          "SELECT id FROM library_files WHERE bot_id = ? AND unit_id = ? LIMIT 1");
        const assets = placements.flatMap(placement => {
          const file = findFile.get(botId, placement.resourceUnitId) as { id: string } | undefined;
          const asset = app.library.getAsset(file?.id ?? placement.resourceUnitId, botId);
          return asset ? [asset] : [];
        });
        return send(res, 200, {
          board: board ?? null, conversationId, placements, assets,
          hasMore: page.length > limit,
        });
      }
      if (seg.length === 1 && method === "POST") {
        if (!validFields(data, ["botId", "conversationId"]))
          throw new HttpError(400, "Invalid board fields");
        const board = app.board.ensure(botId, conversationId);
        return send(res, 200, { board, conversationId });
      }
      // Explicit trusted Three.js smoke test. This does not assign a type to
      // generic Frames or evaluate any user-authored HTML/scene code.
      if (seg.length === 2 && seg[1] === "test-scene" && method === "POST") {
        if (!validFields(data, ["botId", "conversationId", "rect"]))
          throw new HttpError(400, "Invalid test scene request");
        const ownedBot = app.store.getBot(botId);
        if (ownedBot?.app && !ownedBot.app.permissions.includes("workspace-write"))
          throw new HttpError(403, "Bot cannot create workspace scenes");
        const rect = geometry(data.rect) as PlacementRect;
        app.board.ensure(botId, conversationId);
        const asset = app.library.createAsset(botId, {
          name: "Three.js Test Scene", kind: "scene",
          properties: { engine: "three", fixture: "codraw-test-v1" },
        });
        const placement = app.board.add(botId, conversationId, asset.id, rect);
        return send(res, 201, { asset, placement });
      }
      // Create a neutral Frame with no content kind, size or renderer.
      // The Library owns this resource; a tool owner may qualify content
      // later. Creation must never choose 2D/3D/brush/scene on the user's behalf.
      if (seg.length === 2 && seg[1] === "frames" && method === "POST") {
        if (!validFields(data, ["botId", "conversationId", "name", "rect"]) ||
            (data.name !== undefined && (typeof data.name !== "string" ||
             data.name.trim().length < 1 || data.name.trim().length > 80 ||
             /[\x00-\x1f]/.test(data.name))))
          throw new HttpError(400, "Invalid Frame details");
        const ownedBot = app.store.getBot(botId);
        if (ownedBot?.app && !ownedBot.app.permissions.includes("workspace-write"))
          throw new HttpError(403, "Bot cannot create workspace Frames");
        const rect = geometry(data.rect) as PlacementRect;
        // Validate board ownership/geometry before persisting a new Library unit.
        app.board.ensure(botId, conversationId);
        const frame = app.library.createAsset(botId, {
          name: (data.name as string | undefined)?.trim() || "Frame",
          kind: "frame",
          properties: {},
        });
        const placement = app.board.add(botId, conversationId, frame.id, rect);
        return send(res, 201, { asset: frame, placement,
          description: app.frames.describe({ botId, conversationId, placementId: placement.id }) });
      }
      if (seg.length === 2 && seg[1] === "placements" && method === "PATCH") {
        if (!validFields(data, ["botId", "conversationId", "edits"]) ||
            !Array.isArray(data.edits) || data.edits.length < 1 ||
            data.edits.length > 200) throw new HttpError(400, "Invalid group update");
        const edits = data.edits.map(value => {
          const edit = bodyOf(value);
          if (!validFields(edit, ["id", "patch", "expectedRevision"]) ||
              typeof edit.id !== "string" || !placementId.test(edit.id))
            throw new HttpError(400, "Invalid group placement");
          return { id: edit.id, patch: geometry(edit.patch, true) as PlacementPatch,
            expectedRevision: revision(edit.expectedRevision) };
        });
        const placements = app.board.updateMany(botId, conversationId, edits);
        return send(res, 200, { placements });
      }
      if (seg.length === 2 && seg[1] === "placements" && method === "DELETE") {
        if (!validFields(data, ["botId", "conversationId", "removals"]) ||
            !Array.isArray(data.removals) || data.removals.length < 1 ||
            data.removals.length > 200) throw new HttpError(400, "Invalid group removal");
        const removals = data.removals.map(value => {
          const item = bodyOf(value);
          if (!validFields(item, ["id", "expectedRevision"]) ||
              typeof item.id !== "string" || !placementId.test(item.id))
            throw new HttpError(400, "Invalid group placement");
          return { id: item.id, expectedRevision: revision(item.expectedRevision) };
        });
        app.board.removeMany(botId, conversationId, removals);
        return send(res, 200, { ok: true });
      }
      if (seg.length === 2 && seg[1] === "placements" && method === "POST") {
        if (!validFields(data, ["botId", "conversationId", "assetId", "rect"]) ||
            typeof data.assetId !== "string")
          throw new HttpError(400, "Invalid placement");
        const rect = geometry(data.rect) as PlacementRect;
        const placement = app.board.add(botId, conversationId, data.assetId, rect);
        return send(res, 201, { placement });
      }
      const requestedPlacement = seg.length === 3 ? decodeURIComponent(seg[2]) : "";
      if (seg.length === 3 && seg[1] === "placements" && placementId.test(requestedPlacement) &&
          (method === "PATCH" || method === "DELETE")) {
        if (!validFields(data, method === "PATCH"
          ? ["botId", "conversationId", "patch", "expectedRevision"]
          : ["botId", "conversationId", "expectedRevision"]))
          throw new HttpError(400, "Invalid placement fields");
        const expectedRevision = revision(data.expectedRevision);
        if (method === "PATCH") {
          const patch = geometry(data.patch, true) as PlacementPatch;
          const placement = app.board.update(botId, conversationId, requestedPlacement, patch, expectedRevision);
          return send(res, 200, { placement });
        }
        app.board.remove(botId, conversationId, requestedPlacement, expectedRevision);
        return send(res, 200, { ok: true });
      }
      return false;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      return boardError(error);
    }
  };
}
