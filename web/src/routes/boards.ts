import { readFileSync } from "node:fs";
import path from "node:path";
import { BoardError, Boards, BOARD_MAX_ITEMS, boardLabel, type BoardMention } from "../../../src/board/index.js";
import type { InboundEvent } from "../../../src/core/types.js";
import { CollectReply, HttpError, readJson, send, webEvent, type Route, type WebContext } from "../http.js";

export function boardRoutes(ctx: WebContext): Route {
  const { app } = ctx;
  const boards = new Boards(app.library);
  const active = new Set<string>();
  const bot = (id: unknown) => {
    if (typeof id !== "string" || !app.store.getBot(id)) throw new HttpError(404, "Bot not found");
    return id;
  };
  const refs = (botId: string, text: unknown, proposed: unknown): BoardMention[] => {
    if (typeof text !== "string" || text.length > 12000 || !Array.isArray(proposed ?? []))
      throw new HttpError(400, "Invalid board text");
    return app.synapseDotg.prepare(webEvent(botId, text, undefined, proposed as BoardMention[] | undefined))
      .references.map(({ unitId, label }) => ({ unitId, label }));
  };

  return async (req, res, url, seg, _p, method) => {
    if (seg[0] !== "boards") return false;
    try {
      if (seg.length === 1 && method === "GET") return send(res, 200, { boards: boards.list() });
      if (seg.length === 1 && method === "POST") {
        const body = await readJson(req);
        if (typeof body.name !== "string") throw new HttpError(400, "Board name required");
        return send(res, 201, { board: boards.create(bot(body.botId), body.name) });
      }
      if (seg[1] === "mentions" && seg.length === 2 && method === "GET") {
        const botId = bot(url.searchParams.get("bot"));
        const query = (url.searchParams.get("q") ?? "").slice(0, 128);
        const items = app.synapseDotg.options(botId, query).filter(o => o.kind !== "board").map(o => {
          const name = boardLabel(o.display ?? o.label.slice(1));
          const label = "@" + name;
          return { unitId: o.unitId, label: /^@[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(label) ? label : "@" + o.unitId,
            name, kind: o.kind };
        });
        return send(res, 200, { items });
      }
      const id = decodeURIComponent(seg[1] ?? "");
      if (!/^r:[0-9a-f]{40}$/.test(id)) throw new HttpError(404, "Board not found");
      if (seg.length === 2 && method === "GET") return send(res, 200, { board: boards.read(id) });
      if (seg.length !== 3 || method !== "POST") return false;
      const body = await readJson(req);
      if (seg[2] === "reorder") return send(res, 200, { board: boards.reorder(id, body.revision, body.order) });
      if (seg[2] === "elements") return send(res, 200, { board: boards.add(id, body.revision, body.unitId, body.position) });
      if (seg[2] === "position") return send(res, 200, { board: boards.move(id, body.revision, body.elementId, body.position) });
      if (seg[2] === "text") {
        boards.check(id, body.revision);
        const botId = bot(body.botId);
        const mentions = refs(botId, body.text, body.mentions);
        const board = body.elementId === undefined
          ? boards.createText(id, body.revision, botId, body.text, mentions, body.position)
          : boards.updateText(id, body.revision, body.elementId, body.assetRevision, body.text, mentions);
        return send(res, 200, { board });
      }
      if (seg[2] !== "run") return false;
      if (active.has(id)) throw new HttpError(409, "This board is already running a request");
      boards.check(id, body.revision);
      const board = boards.read(id);
      if (!Array.isArray(body.selected) || !body.selected.length || body.selected.length > 10 ||
          new Set(body.selected).size !== body.selected.length ||
          typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 4000)
        throw new HttpError(400, "Select up to ten elements and enter a request");
      if (board.elements.length >= BOARD_MAX_ITEMS) throw new HttpError(409, "Board is full");
      const selected = body.selected.map((key: unknown) => {
        const element = board.elements.find(p => p.id === key);
        if (!element?.asset) throw new HttpError(404, "Selected element is unavailable");
        return element;
      }) as typeof board.elements;
      const botId = bot(body.botId);
      if (board.work && "botId" in board.work && board.work.botId !== botId)
        throw new HttpError(409, "Use the bot already attached to this board's work");
      const peer = "board:" + id;
      const conv = app.store.ensureConversation(botId, "web", peer, board.name);
      const workId = app.session.current(botId, conv.id).id;
      if (board.work && "workId" in board.work && board.work.workId !== workId)
        throw new HttpError(409, "This board's work changed");
      const selectedRefs = new Map<string, BoardMention>();
      const lines = selected.map(p => {
        const label = "@" + p.unitId;
        selectedRefs.set(label, { unitId: p.unitId, label });
        // A Library display name can contain a truncated mention. It is never
        // an authoritative reference; only the saved text tokens can be.
        const text = p.asset!.mimeText?.replace(/@[A-Za-z0-9][A-Za-z0-9._:-]*/g, token =>
          p.asset!.mentions?.some(m => m && typeof m === "object" && !Array.isArray(m) &&
            "label" in m && m.label === token) ? token : "＠" + token.slice(1));
        return [label, p.asset!.name.replaceAll("@", "＠"), text].filter(Boolean).join(" — ");
      });
      for (const el of selected) {
        for (const item of el.asset?.mentions ?? []) {
          if (!item || typeof item !== "object" || Array.isArray(item) || !("unitId" in item) ||
              typeof item.unitId !== "string" || typeof item.label !== "string") continue;
          const duplicate = selectedRefs.get(item.label);
          if (duplicate && duplicate.unitId !== item.unitId) throw new HttpError(409, "Two references use the same label");
          selectedRefs.set(item.label, { unitId: item.unitId, label: item.label });
        }
      }
      const input = [body.prompt.trim(), "", "Selected board elements (only the user's selected references):", ...lines].join("\n");
      if (input.length > 18000) throw new HttpError(400, "Selection text is too long");
      const baseEvent = webEvent(botId, input, { id: peer, kind: "dm" }, [...selectedRefs.values()]);
      const mime: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
      const imageParts: InboundEvent["parts"][number][] = [];
      let bytes = 0;
      for (const picked of selected) {
        if (imageParts.length === 4) break;
        const asset = boards.shared(picked.unitId);
        const mediaType = asset && mime[path.extname(asset.name).toLowerCase()];
        if (!asset || asset.kind !== "image" || asset.storage !== "file" || !mediaType) continue;
        const file = app.library.resolve(asset.path);
        if (!file || file.size + bytes > 10 * 1024 * 1024) continue;
        const data = readFileSync(file.absolute);
        if (data.length + bytes > 10 * 1024 * 1024) continue;
        imageParts.push({ type: "image", mime: mediaType, data });
        bytes += data.length;
      }
      const request: InboundEvent = { ...baseEvent, parts: [...baseEvent.parts, ...imageParts] };
      const verified = app.synapseDotg.prepare(request, conv.id);
      const out = new CollectReply();
      const files = new Set<string>();
      active.add(id);
      try {
        app.session.ensure(botId, conv.id);
        for (const ref of verified.references) {
          if (boards.shared(ref.unitId)) app.session.attach(botId, conv.id, { unitId: ref.unitId, label: ref.label });
        }
        await app.queue.run("web:" + conv.id, async () => {
          await app.runtime.handle(request, { apply: async op => {
            if (op.type === "file" && "path" in op && typeof op.path === "string") {
              const rel = path.relative(app.library.libraryRoot, op.path);
              if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
                const asset = app.library.index(rel);
                if (asset) files.add(asset.unitId);
              }
            }
            await out.apply(op);
          } });
        });
        if (!out.text.trim() && !files.size) throw new HttpError(409, "No result yet; continue the request in its chat");
        if (out.text.trimStart().startsWith("⚠")) throw new HttpError(409, out.text);
        if (app.session.current(botId, conv.id).id !== workId)
          throw new HttpError(409, "The work changed during the request; the reply remains in its chat");
        const result = boards.appendReply(id, botId, out.text,
          { botId, conversationId: conv.id, workId }, [...files]);
        for (const element of result.added)
          app.session.attach(botId, conv.id, { unitId: element.unitId, label: "Board result" });
        return send(res, 200, { board: result.board });
      } finally { active.delete(id); }
    } catch (error) {
      if (error instanceof BoardError) throw new HttpError(error.status, error.message);
      if (error instanceof Error && /^(Synapse|Library|Meta):/.test(error.message))
        throw new HttpError(400, error.message);
      throw error;
    }
  };
}
