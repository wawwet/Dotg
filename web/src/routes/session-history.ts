import { createHash } from "node:crypto";
import path from "node:path";
import { workIdentity } from "../../../src/session/resources.js";
import { projectWork } from "../../../src/session/projection.js";
import { mediaOperation } from "../../../src/composition/media/work.js";
import { readWorkBinding } from "../../../src/session/continuation.js";
import { SseReply } from "../sse-reply.js";
import {parseWorkflowRequest,workflowPrompt,type WorkflowAdmission} from "../../../src/codraw/core/request.js";
import { HttpError, publicMessage, readJson, send, webEvent, publicApproval, type Route, type WebContext } from "../http.js";

/** Read-only foundation contract. Deliberately no activate/resume endpoint yet. */
export function sessionHistoryRoutes(ctx: WebContext): Route {
  const history = ctx.app.session.history;
  return async (_req, res, url, seg, _path, method) => {
    if (seg[0] !== "sessions") return false;
    if (method !== "GET" && method !== "POST") throw new HttpError(405, "Unsupported session operation");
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
      if (method !== "GET") throw new HttpError(405, "Unsupported session operation");
      const cursor = url.searchParams.get("cursor");
      const orderParam = url.searchParams.get("order");
      if (orderParam !== null && orderParam !== "recent") throw new HttpError(400, "Invalid session order");
      const order = orderParam === "recent" ? "recent" as const : undefined;
      if (order && cursor !== null) throw new HttpError(400, "Invalid session cursor");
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
        const page = history.list(botId, { limit, after, order });
        return send(res, 200, {
          sessions: page.sessions,
          nextCursor: page.next ? Buffer.from(JSON.stringify({ botId, ...page.next })).toString("base64url") : null,
          capabilities: { resume: false },
        });
      } catch { throw new HttpError(400, "Invalid session cursor"); }
    }
    if (seg.length !== 2 && !(seg.length === 3 && ["messages", "prepare", "stream", "live", "state", "workflow"].includes(seg[2]))) throw new HttpError(404, "Session route not found");
    const conversationId = url.searchParams.get("conversation") || "";
    let id: string;
    try { id = decodeURIComponent(seg[1]); } catch { throw new HttpError(400, "Invalid session identity"); }
    if (id.length > 100 || conversationId.length > 1000) throw new HttpError(404, "Session not found");
    let session;
    try { session = history.resolve(botId, conversationId, id); }
    catch { throw new HttpError(404, "Session not found"); }
    if (seg.length === 3 && seg[2] === "workflow") {
      if(method !== "GET")throw new HttpError(405,"Workflow work view is read-only");
      if(!session.current)throw new HttpError(409,"Open the active work before inspecting its Workflow");
      try {
        const identity=workIdentity(ctx.app.session,ctx.app.library,botId,conversationId,id,session.title,
          bot=>path.join(ctx.app.config.dataDir,"workspaces",bot),mediaOperation);
        return send(res,200,{workflow:projectWork(identity)});
      } catch { throw new HttpError(409,"Workflow work context is unavailable"); }
    }
    if (seg.length === 3 && ["prepare", "stream"].includes(seg[2])) {
      if (method !== "POST") throw new HttpError(405, "Use POST for session continuation");
      if (!ctx.app.agent.available) throw new HttpError(409, "The original agent runtime is unavailable");
      const body = await readJson(_req);
      let text = seg[2] === "stream" ? String(body.text ?? "").trim() : "";
      if (seg[2] === "stream" && (!text || /^\/(new|reset)(\s|$)/i.test(text))) throw new HttpError(400, "Send a message here. Start new/reset from the main chat.");
      const requestId = String(body.requestId || "");
      if (seg[2] === "stream" && !/^[A-Za-z0-9_-]{16,100}$/.test(requestId)) throw new HttpError(400, "A stable submission identity is required");
      // Workflow requests must stay in the selected active work. The existing
      // continuation transport and receipt remain the execution authority.
      let workflowReference: {unitId:string;label:string}|undefined;
      if(body.workflow!==undefined){
        if(seg[2]!=="stream"||!session.current)throw new HttpError(409,"Open the active work before using Workflow actions");
        try{
          const request=parseWorkflowRequest(body.workflow);
          const result=await ctx.app.agent.framerInvoke(botId,conversationId,{operation:"inspect",frameUnitId:request.frameUnitId}) as {revision:number;workflow?:WorkflowAdmission};
          if(!result.workflow)throw Error("Workflow unavailable");
          text=workflowPrompt(request,text,id,result.revision,result.workflow);
          workflowReference={unitId:request.frameUnitId,label:"Selected frame"};
        }catch(error){throw new HttpError(409,(error as Error).message);}
      }
      let binding;
      try {
        ctx.app.agent.assertSavedWorkCompatible(`${botId}:web:saved:${id}`, session.current ? undefined : conversationId);
        binding = ctx.app.session.continue(botId, conversationId, id);
      }
      catch (error) { throw new HttpError(409, (error as Error).message); }
      if (seg[2] === "prepare") return send(res, 200, { conversationId: binding.conversationId, state: "prepared", runtimeResumed: false });
      const requestKey = `saved-work-request:${botId}:${id}:${requestId}`;
      const textHash = createHash("sha256").update(text).digest("hex");
      const priorRaw = ctx.app.store.getKV(requestKey);
      if (priorRaw) {
        const prior = JSON.parse(priorRaw);
        if (prior.conversationId !== binding.conversationId || prior.textHash !== textHash) throw new HttpError(409, "Submission identity conflicts with a different message");
        const active = ctx.live.get(binding.conversationId, prior.turnId);
        if (!active && prior.state === "running") throw new HttpError(409, "The previous submission was interrupted. Check this session's history before sending another message.");
        const out = new SseReply(res);
        if (!active) return out.end(prior.state === "error" ? "error" : "done", prior.state === "error" ? { message: prior.error || "The original submission failed. Its history was kept." } : { conversationId: binding.conversationId });
        out.send("snapshot", active.snapshot());
        const off = active.subscribe((name, data) => name === "done" || name === "error" ? out.end(name, data) : out.send(name, data));
        res.on("close", off);
        return;
      }
      const target = ctx.app.store.getConversation(binding.conversationId)!;
      const event = { ...webEvent(botId, text, { kind: "dm" as const, id: target.peerId },workflowReference?[workflowReference]:undefined), id: requestId, workId: id };
      const out = new SseReply(res);
      try {
        const intercepted = ctx.interceptWeb(event);
        if (intercepted.handled) {
          if (intercepted.ack) out.send("text", { text: intercepted.ack, final: true, ack: true });
          return out.end("done", { conversationId: target.id });
        }
      } catch (error) { return out.end("error", { message: (error as Error).message }); }
      const turn = ctx.startLive(botId, text, target.id);
      const receipt = { conversationId: target.id, textHash, turnId: turn.id, state: "running" };
      ctx.app.store.setKV(requestKey, JSON.stringify(receipt));
      // Receipt lives beyond the HTTP subscription, so a disconnected client cannot replay model input.
      const track = turn.subscribe((name, data) => {
        if (name !== "done" && name !== "error") return;
        ctx.app.store.setKV(requestKey, JSON.stringify({ ...receipt, state: name, ...(name === "error" ? { error: (data as { message?: string }).message || "Original submission failed" } : {}) }));
        track();
      });
      const off = turn.subscribe((name, data) => name === "done" || name === "error" ? out.end(name, data) : out.send(name, data));
      res.on("close", off);
      await ctx.runLive(turn, event);
      return;
    }
    if (method !== "GET") throw new HttpError(405, "Unsupported session operation");
    if (seg.length === 3 && ["live", "state"].includes(seg[2])) {
      const lane = `${botId}:web:saved:${id}`;
      let binding;
      try { binding = readWorkBinding(ctx.app.store, lane); }
      catch (error) { throw new HttpError(409, "Saved session metadata needs recovery: " + (error as Error).message); }
      const executionId = binding?.conversationId ?? (session.current ? conversationId : "");
      if (seg[2] === "state") return send(res, 200, {
        conversationId: executionId || null,
        resources: executionId ? ctx.app.session.resources(botId, executionId) : [],
        live: executionId ? ctx.live.list(executionId).map(turn => ({ ...turn.snapshot(), afterMessageId: turn.afterMessageId })) : [],
        pending: executionId ? ctx.app.store.listApprovals({ conversationId: executionId, status: "pending", limit: 100 }).map(row => publicApproval(row, ctx.app.store)) : [],
        runtimeResumed: !!(executionId && ctx.app.agent.available && ctx.app.agent.host(botId).runtimeReady(executionId, id)),
      });
      const out = new SseReply(res);
      const turn = executionId ? ctx.live.get(executionId, url.searchParams.get("turn")) : undefined;
      if (!turn) return out.end("done", { ended: true });
      out.send("snapshot", turn.snapshot());
      const off = turn.subscribe((name, data) => name === "done" || name === "error" ? out.end(name, data) : out.send(name, data));
      res.on("close", off);
      return;
    }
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

