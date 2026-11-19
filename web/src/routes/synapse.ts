/** Synapse graph endpoints; Dotg's existing web token and JSON policy apply. */
import { SynapseService } from "../../../src/synapse/Service.js";
import { SynapseError } from "../../../src/synapse/Workflow.js";
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";

export function synapseRoutes(ctx: WebContext): Route {
  const service = new SynapseService(ctx.app.store, ctx.app.tasks);
  return async (req, res, url, seg, _p, method) => {
    if (seg[0] !== "synapse") return false;
    try {
      if (seg.length === 1 && method === "GET") {
        const bot = url.searchParams.get("bot") || undefined;
        if (bot && !ctx.app.store.getBot(bot)) throw new HttpError(404, "Bot not found");
        return send(res, 200, { workflows: service.list(bot) });
      }
      if (seg.length === 1 && method === "POST") {
        const b = await readJson(req);
        return send(res, 201, { workflow: service.create(String(b.botId ?? ""), String(b.title ?? "")) });
      }
      if (seg.length === 2 && method === "GET")
        return send(res, 200, { workflow: service.get(decodeURIComponent(seg[1])) });
      if (seg.length === 2 && method === "PUT") {
        const b = await readJson(req);
        return send(res, 200, { workflow: service.save(decodeURIComponent(seg[1]), Number(b.revision), b) });
      }
      if (seg.length === 2 && method === "DELETE") {
        service.remove(decodeURIComponent(seg[1]));
        return send(res, 200, { ok: true });
      }
      if (seg.length === 3 && seg[2] === "advance" && method === "POST") {
        await readJson(req);
        return send(res, 200, service.advance(decodeURIComponent(seg[1])));
      }
      throw new HttpError(404, "Not found");
    } catch (error) {
      if (error instanceof SynapseError) {
        const status = error.code === "not_found" || error.code === "invalid_bot" ? 404 :
          error.code === "conflict" || error.code === "locked" ? 409 : 400;
        throw new HttpError(status, error.message);
      }
      throw error;
    }
  };
}
