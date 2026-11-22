import { describe, expect, it, vi } from "vitest";
import http from "node:http";
import { Store } from "../src/meta/Store.js";
import { SessionHistory } from "../src/session/history.js";
import { Session } from "../src/session/session.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { sessionHistoryRoutes } from "../web/src/routes/session-history.js";
import { LiveTurns } from "../web/src/live.js";
import { captureWork, openWorkRuntime } from "../src/session/execution.js";

async function fixture(failResume = false) {
  const store = new Store(":memory:"); store.createBot({ id: "owner", name: "Owner" });
  const conv = store.ensureConversation("owner", "web", "console", "Work");
  store.addMessage(conv.id, "user", "original history");
  store.archiveSegment(conv.id, "original-runtime", "manual", "");
  store.setAgentSession(conv.id, "owner", "new-console-runtime");
  const work = new SessionHistory(store).list("owner").sessions[0];
  const live = new LiveTurns(); let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const harness = { session: vi.fn((id?: string) => ({ id: id || "replacement" })), resumeSession: vi.fn(async (id: string) => { if (failResume) throw new Error("missing runtime"); return { id }; }) };
  const inputs: string[] = [];
  const app = { store, session: new Session(store, new Synapse(new Meta(store))), agent: { available: true, assertSavedWorkCompatible() {}, host: () => ({ runtimeReady: () => false }) } };
  const ctx: any = { app, live, startLive: (bot: string, text: string, id: string) => live.start(id, bot, text, 0), interceptWeb: () => ({ handled: false }), runLive: async (turn: any, event: any) => {
    try {
      await openWorkRuntime(store, captureWork(store, event.botId, turn.conversationId, event.workId), harness, new Set());
      inputs.push(turn.userText); store.addMessage(turn.conversationId, "user", turn.userText);
      await turn.apply({ type: "stream.update", text: "working" });
      await wait;
      store.addMessage(turn.conversationId, "assistant", "continued answer");
      live.end(turn, "done", { conversationId: turn.conversationId });
    } catch (error) { live.end(turn, "error", { message: (error as Error).message }); }
  } };
  const route = sessionHistoryRoutes(ctx);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, "http://localhost");
    try { if (await route(req, res, url, url.pathname.split("/").filter(Boolean), url.pathname, req.method!) === false) res.writeHead(404).end(); }
    catch (error) { res.writeHead((error as any).status || 500, { "content-type": "application/json" }).end(JSON.stringify({ error: (error as Error).message })); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}/sessions/${encodeURIComponent(work.id)}`;
  const url = (action: string) => base + "/" + action + "?bot=owner&conversation=" + encodeURIComponent(conv.id);
  const post = (action: string, body: unknown) => fetch(url(action), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const close = async () => { release(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); store.close(); };
  return { store, conv, work, live, harness, inputs, release, url, post, close };
}

describe("real saved-work HTTP continuation and idempotency", () => {
  it("prepares separately, streams original work once across duplicate requests and preserves the console", async () => {
    const f = await fixture();
    try {
      const prepared = await (await f.post("prepare", {})).json();
      expect(prepared).toMatchObject({ state: "prepared", runtimeResumed: false });
      const body = { text: "continue once", requestId: "test-submission-0001" };
      const first = f.post("stream", body);
      await vi.waitFor(() => expect(f.inputs).toHaveLength(1));
      const second = await f.post("stream", body);
      await vi.waitFor(() => expect(f.live.list(prepared.conversationId)).toHaveLength(1));
      f.release();
      const responses = await Promise.all([first, second]);
      const text = await Promise.all(responses.map(r => r.text()));
      expect(text.every(t => t.includes("event: done"))).toBe(true);
      expect(f.inputs).toEqual(["continue once"]); expect(f.harness.resumeSession).toHaveBeenCalledTimes(1);
      const repeated = await f.post("stream", body); expect((await repeated.text())).toContain("event: done");
      expect(f.inputs).toHaveLength(1);
      const conflict = await f.post("stream", { ...body, text: "different message" }); expect(conflict.status).toBe(409);
      expect(f.store.getAgentSession(f.conv.id)).toBe("new-console-runtime");
      const history = await (await fetch(f.url("messages"))).json();
      expect(history.messages.map((m: any) => m.content)).toEqual(["original history", "continue once", "continued answer"]);
    } finally { await f.close(); }
  });
  it("failed SDK resume never creates replacement input and its duplicate preserves the original failure", async () => {
    const f = await fixture(true);
    try {
      const body = { text: "continue", requestId: "test-submission-0002" };
      const response = await f.post("stream", body); expect(await response.text()).toContain("event: error");
      const again = await f.post("stream", body); expect(await again.text()).toContain("event: error");
      expect(f.inputs).toEqual([]); expect(f.harness.session).not.toHaveBeenCalled();
      expect(f.harness.resumeSession).toHaveBeenCalledTimes(1);
      expect(f.store.getAgentSession(f.conv.id)).toBe("new-console-runtime");
      const history = await (await fetch(f.url("messages"))).json(); expect(history.messages.map((m: any) => m.content)).toEqual(["original history"]);
    } finally { await f.close(); }
  });
});

