/** Authenticated transport only: Framer remains the single capability authority. */
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";

export function framerRoutes({ app }: WebContext): Route {
  return async (req, res, url, _seg, p, method) => {
    if (p === "/framer/capabilities" && method === "GET")
      return send(res, 200, app.framer.discover(url.searchParams.get("group") ?? undefined));
    if (p !== "/framer" || method !== "POST") return false;
    const body = await readJson(req);
    if (!body || typeof body.botId !== "string" || typeof body.conversationId !== "string" ||
        Object.keys(body).some(key => !["botId", "conversationId", "request"].includes(key)))
      throw new HttpError(400, "Invalid Framer request");
    if (app.store.getConversation(body.conversationId)?.botId !== body.botId)
      throw new HttpError(403, "Framer: unauthorized conversation");
    try {
      return send(res, 200, { result: await app.agent.framerInvoke(body.botId, body.conversationId, body.request) });
    } catch (error) { throw new HttpError(400, (error as Error).message); }
  };
}
