/** Essential transport: the discover read path for the Essential surface.
 * Existing web auth blocks untrusted agent child processes. The surface
 * calls this to find real resources; edits still go through Formation. */
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";
import { synapseActor, userActor } from "../../../src/synapse/Integration.js";

function nonnegative(value: string | null, fallback: number): number {
  if (value === null) return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new HttpError(400, "Invalid pagination");
  return n;
}

function identifier(value: string | null, name: string): string | undefined {
  if (value === null || value === "") return undefined;
  if (value.length > 128 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value))
    throw new HttpError(400, `Invalid ${name}`);
  return value;
}

export function essentialRoutes(ctx: WebContext): Route {
  const { app } = ctx;
  return async (req, res, url, seg, _path, method) => {
    if (seg[0] !== "essential") return false;
    // GET /essential/events — live edit feed: every Formation change as SSE,
    // so subscribed surfaces refetch instead of trusting what they remember.
    if (seg.length === 2 && seg[1] === "events" && method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write("retry: 3000\n\n");
      const off = app.essential.subscribe((event) => {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      });
      req.on("close", off);
      return true;
    }
    // GET /essential/discover?owner=&q=&limit=&bot=
    // owner is the context scope (omitted = global, every owner); bot selects
    // the bot actor (chat/composer), omitted = the user actor (settings).
    if (seg.length === 2 && seg[1] === "discover" && method === "GET") {
      const owner = identifier(url.searchParams.get("owner"), "owner");
      const query = url.searchParams.get("q") ?? "";
      if (query.length > 128) throw new HttpError(400, "Search too long");
      const limit = nonnegative(url.searchParams.get("limit"), 40);
      if (limit < 1 || limit > 60) throw new HttpError(400, "Invalid limit");
      const bot = identifier(url.searchParams.get("bot"), "bot");
      const actor = bot ? synapseActor(bot) : userActor();
      return send(res, 200, app.essential.discover(owner ? { owner } : {}, actor, query, limit));
    }
    // POST /essential/act — one Formation intent from the Essential surface.
    // The UI sends kind/targetUnitId/input without a revision; the server
    // observes the target first and applies with the fresh revision, so the
    // surface never holds revisions. Only the intents a built composition
    // needs are accepted: Library asset.update / asset.delete today; a new
    // composition adds its kinds here when it lands, never a blank cheque.
    // Library edits run as the user actor only; the owner enforces it too.
    if (seg.length === 2 && seg[1] === "act" && method === "POST") {
      const body = await readJson(req);
      const kind = body?.kind;
      const targetUnitId = body?.targetUnitId;
      const input = body?.input;
      if (kind !== "asset.update" && kind !== "asset.delete") throw new HttpError(400, "Invalid intent kind");
      if (typeof targetUnitId !== "string" || targetUnitId.length > 128 ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(targetUnitId)) throw new HttpError(400, "Invalid target");
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new HttpError(400, "Invalid intent input");
      const actor = userActor();
      try {
        const observation = app.essential.observe(targetUnitId, actor);
        const result = await app.essential.act(
          { kind, targetUnitId, expectedRevision: observation.unit.revision, input }, actor);
        return send(res, 200, { revision: result.revision,
          ...(result.output !== undefined ? { output: result.output } : {}) });
      } catch (error) {
        if (error instanceof HttpError) throw error;
        const message = (error as Error).message || "Formation failed";
        throw new HttpError(/stale/.test(message) ? 409 : 400, message);
      }
    }
    return false;
  };
}
