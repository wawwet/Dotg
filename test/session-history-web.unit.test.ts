import { describe, expect, it } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { Session } from "../src/session/session.js";
import { sessionHistoryRoutes } from "../web/src/routes/session-history.js";
import { chatRoutes } from "../web/src/routes/chat.js";
import type { WebContext } from "../web/src/http.js";

function setup() {
  const store = new Store(":memory:");
  store.createBot({ id: "a", name: "A" });
  store.createBot({ id: "b", name: "B" });
  const conv = store.ensureConversation("a", "web", "console", "Saved work");
  const ctx = { app: { store, session: new Session(store, new Synapse(new Meta(store))) } } as unknown as WebContext;
  const route = chatRoutes(ctx);
  async function request(path: string, method = "GET") {
    const url = new URL("http://localhost/amb/api" + path);
    let status = 0;
    let body = "";
    const res = {
      writeHead(code: number) { status = code; return this; },
      end(value: string) { body = value; return this; },
    } as unknown as ServerResponse;
    await route({} as IncomingMessage, res, url, url.pathname.slice(9).split("/").filter(Boolean), path, method);
    return { status, body: JSON.parse(body) };
  }
  return { store, conv, request, ctx };
}

describe("saved session history HTTP contract", () => {
  it("is wired through actual chatRoutes, is read-only, and advertises no resume capability", async () => {
    const { store, request } = setup();
    try {
      const before = store.db.prepare("SELECT total_changes() AS n").get();
      const result = await request("/sessions?bot=a");
      expect(result.status).toBe(200);
      expect(result.body.sessions).toHaveLength(1);
      expect(result.body.capabilities).toEqual({ resume: false });
      expect(store.db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
      await expect(request("/sessions?bot=a", "POST")).rejects.toMatchObject({ status: 405 });
    } finally { store.close(); }
  });

  it("returns real scoped messages without system text or private handoffs", async () => {
    const { store, conv, request } = setup();
    try {
      store.addMessage(conv.id, "user", "old");
      store.addMessage(conv.id, "system", "hidden system");
      store.archiveSegment(conv.id, "old-runtime", "manual", "hidden handoff");
      store.addMessage(conv.id, "user", "new");
      const listed = await request("/sessions?bot=a");
      expect(JSON.stringify(listed.body)).not.toContain("old-runtime");
      expect(listed.body.sessions[1]).not.toHaveProperty("boundary");
      const old = listed.body.sessions[0];
      const query = "?bot=a&conversation=" + encodeURIComponent(conv.id);
      const detail = await request("/sessions/" + encodeURIComponent(old.id) + query);
      expect(detail.body.session).toEqual(old);
      const messages = await request("/sessions/" + encodeURIComponent(old.id) + "/messages" + query);
      expect(messages.body.messages.map((m: { content: string }) => m.content)).toEqual(["old"]);
      expect(JSON.stringify(messages.body)).not.toContain("hidden");
    } finally { store.close(); }
  });

  it("paginates the complete list with an owner-bound cursor", async () => {
    const { store, conv, request } = setup();
    try {
      store.archiveSegment(conv.id, "one", "manual", "");
      store.archiveSegment(conv.id, "two", "manual", "");
      const first = await request("/sessions?bot=a&limit=2");
      const next = await request("/sessions?bot=a&limit=2&cursor=" + first.body.nextCursor);
      expect(first.body.sessions).toHaveLength(2);
      expect(next.body.sessions).toHaveLength(1);
      expect(next.body.nextCursor).toBe(null);
      await expect(request("/sessions?bot=b&cursor=" + first.body.nextCursor)).rejects.toMatchObject({ status: 400 });
    } finally { store.close(); }
  });

  it("serves newest-first with updatedAt and rejects cursor or unknown order with it", async () => {
    const { store, request } = setup();
    try {
      const other = store.ensureConversation("a", "web", "other", "Other");
      store.addMessage(other.id, "user", "hello");
      const recent = await request("/sessions?bot=a&order=recent&limit=5");
      expect(recent.body.nextCursor).toBe(null);
      expect(recent.body.sessions.every((row: { updatedAt: unknown }) => typeof row.updatedAt === "number")).toBe(true);
      await expect(request("/sessions?bot=a&order=oldest")).rejects.toMatchObject({ status: 400 });
      await expect(request("/sessions?bot=a&order=recent&cursor=abc")).rejects.toMatchObject({ status: 400 });
    } finally { store.close(); }
  });

  it("rejects missing owners, foreign sessions, bad cursors and malformed numbers", async () => {
    const { store, conv, request } = setup();
    try {
      const list = await request("/sessions?bot=a");
      const id = encodeURIComponent(list.body.sessions[0].id);
      await expect(request("/sessions")).rejects.toMatchObject({ status: 404 });
      await expect(request("/sessions?bot=missing")).rejects.toMatchObject({ status: 404 });
      await expect(request("/sessions/" + id + "?bot=b&conversation=" + encodeURIComponent(conv.id))).rejects.toMatchObject({ status: 404 });
      for (const suffix of ["limit=0", "limit=101", "limit=1.5", "limit=", "cursor=bad", "cursor="]) {
        await expect(request("/sessions?bot=a&" + suffix)).rejects.toMatchObject({ status: 400 });
      }
      for (const suffix of ["after=-1", "snapshot=NaN", "snapshot=99999999999999999999"]) {
        await expect(request("/sessions/" + id + "/messages?bot=a&conversation=" + encodeURIComponent(conv.id) + "&" + suffix)).rejects.toMatchObject({ status: 400 });
      }
    } finally { store.close(); }
  });

  it("returns explicit conflict for unknown legacy membership instead of mixed history", async () => {
    const { store, conv, request } = setup();
    try {
      store.db.prepare("INSERT INTO agent_segments(conversation_id, session_id, reason, ended_at) VALUES (?, 'legacy', 'manual', 1)").run(conv.id);
      const list = await request("/sessions?bot=a");
      const id = encodeURIComponent(list.body.sessions[0].id);
      await expect(request("/sessions/" + id + "/messages?bot=a&conversation=" + encodeURIComponent(conv.id))).rejects.toMatchObject({ status: 409 });
    } finally { store.close(); }
  });

  it("uses the existing public message and file descriptor serializer", async () => {
    const { store, conv, request } = setup();
    try {
      const mid = store.addMessage(conv.id, "assistant", "Visible failure", [], {
        errorContext: { model: "model", groupId: "group", input: "PRIVATE_RETRY_SENTINEL" },
        files: ["/missing-session-test/result.png"],
      });
      const list = await request("/sessions?bot=a");
      const id = encodeURIComponent(list.body.sessions[0].id);
      const result = await request("/sessions/" + id + "/messages?bot=a&conversation=" + encodeURIComponent(conv.id));
      expect(result.body.messages[0]).toMatchObject({ id: mid, errorContext: { model: "model", groupId: "group" } });
      expect(result.body.messages[0].errorContext).not.toHaveProperty("input");
      expect(JSON.stringify(result.body)).not.toContain("PRIVATE_RETRY_SENTINEL");
      expect(result.body.messages[0].files).toEqual([{ path: "/missing-session-test/result.png", name: "result.png", gone: true }]);
    } finally { store.close(); }
  });

  it("does not expose per-agent group envelopes as complete human group history", async () => {
    const { store, request } = setup();
    try {
      const group = store.createGroup("Real group", ["a", "b"]);
      const one = store.ensureConversation("a", "web", "group:" + group.id, "Group", "group");
      const two = store.ensureConversation("b", "web", "group:" + group.id, "Group", "group");
      store.addMessage("group:" + group.id, "user", "REAL_HUMAN_TIMELINE");
      store.addMessage(one.id, "user", "PRIVATE_AGENT_ENVELOPE");
      store.addMessage(two.id, "user", "PRIVATE_OTHER_ENVELOPE");
      store.addMessage(one.id, "assistant", "reply A");
      store.archiveSegment(one.id, "old-group-runtime", "manual", "private handoff");
      store.addMessage(one.id, "assistant", "new reply A");
      const list = await request("/sessions?bot=a");
      const rows = list.body.sessions.filter((row: { conversationId: string }) => row.conversationId === one.id);
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row).toMatchObject({ historyAvailable: false, historyUnavailableReason: "group-timeline" });
        await expect(request("/sessions/" + encodeURIComponent(row.id) + "/messages?bot=a&conversation=" + encodeURIComponent(one.id)))
          .rejects.toMatchObject({ status: 409 });
      }
      expect(JSON.stringify(list.body)).not.toContain("PRIVATE_");
      expect(list.body.sessions.some((row: { conversationId: string }) => row.conversationId === two.id)).toBe(false);
    } finally { store.close(); }
  });

  it("does not handle unrelated routes", async () => {
    const { store, ctx } = setup();
    try {
      const value = await sessionHistoryRoutes(ctx)({} as IncomingMessage, {} as ServerResponse,
        new URL("http://localhost/other"), ["other"], "/other", "GET");
      expect(value).toBe(false);
    } finally { store.close(); }
  });
});
