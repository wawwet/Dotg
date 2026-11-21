import { SessionHistory } from "../../../src/session-history.js";
import { HttpError, publicMessage, send, type Route, type WebContext } from "../http.js";

/** Read-only foundation contract. Deliberately no activate/resume endpoint yet. */
export function sessionHistoryRoutes(ctx: WebContext): Route {
  const history = new SessionHistory(ctx.app.store);
  return async (_req, res, url, seg, _path, method) => {
    if (seg[0] !== "sessions") return false;
    if (method !== "GET") throw new HttpError(405, "Session activation is not available");
    const botId = url.searchParams.get("bot") || "";
    if (!botId || botId.length > 500 || !ctx.app.store.getBot(botId)) throw new HttpError(404, "Session scope not found");
    const number = (key: string): number | undefined => {
      const value = url.searchParams.get(key);
      if (value === null) return undefined;
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new HttpError(400, "Invalid session cursor");
      return Number(value);
    };
    const limit = number("limit");
    if (limit !== undefined && (limit < 1 || limit > 100)) throw new HttpError(400, "Invalid session page size");
    if (seg.length === 1) {
      const cursor = url.searchParams.get("cursor");
      let after: { conversationId: string; segmentId: number } | undefined;
      if (cursor !== null) {
        try {
          if (!cursor || cursor.length > 3000 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
          const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
          if (!value || typeof value !== "object" || value.botId !== botId ||
              typeof value.conversationId !== "string" || !Number.isSafeInteger(value.segmentId) || value.segmentId < 0) throw new Error();
          after = { conversationId: value.conversationId, segmentId: value.segmentId };
        } catch { throw new HttpError(400, "Invalid session cursor"); }
      }
      try {
        const page = history.list(botId, { limit, after });
        return send(res, 200, {
          sessions: page.sessions,
          nextCursor: page.next ? Buffer.from(JSON.stringify({ botId, ...page.next })).toString("base64url") : null,
          capabilities: { resume: false },
        });
      } catch { throw new HttpError(400, "Invalid session cursor"); }
    }
    if (seg.length !== 2 && !(seg.length === 3 && seg[2] === "messages")) throw new HttpError(404, "Session route not found");
    const conversationId = url.searchParams.get("conversation") || "";
    let id: string;
    try { id = decodeURIComponent(seg[1]); } catch { throw new HttpError(400, "Invalid session identity"); }
    if (id.length > 100 || conversationId.length > 1000) throw new HttpError(404, "Session not found");
    let session;
    try { session = history.resolve(botId, conversationId, id); }
    catch { throw new HttpError(404, "Session not found"); }
    if (seg.length === 2) return send(res, 200, { session, capabilities: { resume: false } });
    if (!session.historyAvailable) throw new HttpError(409, session.historyUnavailableReason === "group-timeline"
      ? "Scoped group session history is not available" : "Exact legacy session history requires recovery");
    const afterMessageId = number("after");
    const snapshotMessageId = number("snapshot");
    try {
      const page = history.messages(botId, conversationId, id, { limit, afterMessageId, snapshotMessageId });
      // No runtime session ID, seed, activity body or handoff is exposed by this API.
      return send(res, 200, { ...page, messages: page.messages.map(publicMessage) });
    } catch { throw new HttpError(400, "Invalid session message cursor"); }
  };
      }
