/** 机器人协作（设置 › 机器人协作、两人对话、对话里的灰色小字）。未登录时只读锁定状态，改不了。 */
import path from "node:path";
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";
import { describeFile } from "../files.js";
import { SseReply } from "../sse-reply.js";
import { userActor } from "../../../src/synapse/Integration.js";
import { WorkspaceUnavailable } from "../../../src/collab/workspace.js";
import { t } from "../../../src/i18n/index.js";

export function collabRoutes(ctx: WebContext): Route {
  const { app } = ctx;
  return async (req, res, url, seg, p, m) => {
    if (seg[0] !== "collab") return false;
    const c = app.collab;
    const rest = seg.slice(1);
    // The trusted web host identifies the user. Workspace access is independent of Modelflare.
    if (rest[0] === "workspaces") {
      const actor = userActor();
      const workspaces = app.collabWorkspaces;
      const events = app.collabEvents;
      const id = rest[1] ?? "";
      try {
        if (m === "POST" && rest.length === 1) return send(res, 201, workspaces.create(actor));
        if (m === "GET" && rest.length === 1) return send(res, 200, { workspaces: workspaces.listOwned(actor) });
        if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(id)) throw new HttpError(404, "Workspace unavailable");
        if (m === "GET" && rest.length === 2) {
          const workspace = workspaces.access(id, actor);
          return send(res, 200, {
            ...workspace,
            members: workspaces.members(id, actor),
            resources: workspaces.resources(id, actor),
          });
        }
        if ((m === "PUT" || m === "DELETE") && rest.length === 4) {
          const key = decodeURIComponent(rest[3]);
          if (rest[2] === "sessions") {
            if (!key || key.length > 512 || /[\u0000-\u001f\u007f]/.test(key)) throw new HttpError(400, "Invalid conversation ID");
            const workId = workspaces.setWebSession(id, app.session, key, m === "PUT", actor);
            return send(res, 200, { workId, linked: m === "PUT" });
          }
          if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(key)) throw new HttpError(400, "Invalid identifier");
          if (rest[2] === "resources") {
            workspaces.setResource(id, key, m === "PUT", actor);
            return send(res, 200, { resources: workspaces.resources(id, actor) });
          }
          if (rest[2] === "members") {
            workspaces.setBot(id, key, m === "PUT", actor);
            return send(res, 200, { ok: true });
          }
        }
        if (m === "GET" && rest.length === 3 && ["events", "stream"].includes(rest[2])) {
          const last = req.headers["last-event-id"];
          const raw = typeof last === "string" && last !== "" && rest[2] === "stream"
            ? last : (url.searchParams.get("after") ?? "0");
          const after = Number(raw);
          if (!/^\d+$/.test(raw) || !Number.isSafeInteger(after)) throw new HttpError(400, "Invalid event cursor");
          const initial = events.since(id, after, actor);
          if (rest[2] === "events") {
            return send(res, 200, { events: initial, cursor: initial.at(-1)?.sequence ?? after });
          }
          const stream = new SseReply(res);
          res.flushHeaders();
          let cursor = after;
          const emit = (batch: typeof initial) => {
            for (const item of batch) {
              stream.send("workspace.changed", item, item.sequence);
              cursor = item.sequence;
            }
          };
          emit(initial);
          // Poll the shared database, not an in-process queue, so commits from
          // any canonical owner and events missed on reconnect follow one path.
          const timer = setInterval(() => {
            if (stream.isClosed || res.writableNeedDrain) return;
            try {
              emit(events.since(id, cursor, actor));
            } catch {
              stream.end("error", { error: "Workspace stream unavailable" });
            }
          }, 500);
          timer.unref();
          res.once("close", () => clearInterval(timer));
          return;
        }
        throw new HttpError(404, "Workspace route unavailable");
      } catch (error) {
        if (error instanceof WorkspaceUnavailable) throw new HttpError(404, "Workspace unavailable");
        if (error instanceof URIError) throw new HttpError(400, "Invalid identifier");
        if (error instanceof Error && /^(Synapse: unavailable reference|CollabOperations: unavailable resource)$/.test(error.message))
          throw new HttpError(404, "Resource unavailable");
        throw error;
      }
    }
    const page = () => {
      const signedIn = !!app.account?.signedIn;
      return {
        signedIn,
        settings: c.settings(),
        today: c.usedToday(),
        // 关掉时还在做的
        open: c.openCount(),
        // 未登录时列表不显示
        pairs: signedIn ? c.pairs() : [],
      };
    };
    if (!rest.length && m === "GET") return send(res, 200, page());
    if (rest[0] === "settings" && m === "PUT") {
      const b = await readJson(req);
      const r = c.setSettings({
        ...(typeof b.enabled === "boolean" ? { enabled: b.enabled } : {}),
        ...(b.budgetUsd !== undefined ? { budgetUsd: Number(b.budgetUsd) } : {}),
        ...(b.capMs !== undefined ? { capMs: Number(b.capMs) } : {}),
        ...(b.daily !== undefined ? { daily: Number(b.daily) } : {}),
        ...(b.redo !== undefined ? { redo: Number(b.redo) } : {}),
      });
      if (r.error === "signin") throw new HttpError(409, t("web.collabSignIn"));
      if (r.error) throw new HttpError(400, t("web.collabChoice"));
      return send(res, 200, page());
    }
    // 两人对话
    if (rest[0] === "pairs" && rest[1] && m === "GET") {
      const pair = c.pair(decodeURIComponent(rest[1]));
      if (!pair) throw new HttpError(404, "not found");
      // 附件在收到它的那个机器人的工作区里：A 带给 B 的在 B 那里，B 回的已复制进 A 的工作区；预览经那个机器人的对话读
      const ws = (botId: string) => path.join(app.config.dataDir, "workspaces", botId);
      const messages = pair.messages.map((m) => {
        if (!m.files.length) return m;
        const holder = m.from === pair.a ? pair.b : pair.a;
        return { ...m, fileConv: `${holder}:web:console`, files: m.files.map((f) => describeFile(path.join(ws(holder), f))) };
      });
      return send(res, 200, { ...pair, messages });
    }
    // 处理过程展开的细节（保存 30 天）
    if (rest[0] === "steps" && rest[1] && m === "GET") return send(res, 200, { steps: c.steps(decodeURIComponent(rest[1])) });
    // 一个对话里的灰色小字（A 这边发出的、B 主对话里的两行）和按钮
    if (rest[0] === "chat" && m === "GET") {
      const conv = url.searchParams.get("conversation") ?? "";
      if (!conv) throw new HttpError(400, "conversation is required");
      return send(res, 200, c.chatView(conv));
    }
    return false;
  };
}
