/** Essential transport: the discover read path for the Essential surface.
 * Existing web auth blocks untrusted agent child processes. The surface
 * calls this to find real resources; edits still go through Formation. */
import { HttpError, send, type Route, type WebContext } from "../http.js";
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
    return false;
  };
}
