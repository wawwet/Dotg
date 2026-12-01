/** Essential 全局入口（第 1 部分：命令目录，GET /essential）。界面只渲染，逻辑在 src/meta/Essential.ts。 */
import { HttpError, send, type Route, type WebContext } from "../http.js";
import { Essential, EssentialInputError, ESSENTIAL_FILTERS } from "../../../src/meta/Essential.js";

export function essentialRoutes(_ctx: WebContext): Route {
  const essential = new Essential();
  return async (req, res, url, seg, _p, m) => {
    if (seg[0] !== "essential" || m !== "GET" || seg.length !== 1) return false;
    const q = url.searchParams.get("q") || "";
    if (q.length > 200) throw new HttpError(400, "Query too long");
    const filter = url.searchParams.get("filter") || "all";
    const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : undefined;
    try {
      return send(res, 200, { filters: ESSENTIAL_FILTERS, items: essential.items({ q, filter, limit }) });
    } catch (e) {
      if (e instanceof EssentialInputError) throw new HttpError(400, "Invalid filter");
      throw e;
    }
  };
}
