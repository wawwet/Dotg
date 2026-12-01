import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { SessionHistory } from "../src/session/history.js";
import { sessionWorkId } from "../src/session/identity.js";

function fixture() {
  const store = new Store(":memory:");
  store.createBot({ id: "a", name: "A" });
  store.createBot({ id: "b", name: "B" });
  const conv = store.ensureConversation("a", "web", "console", "Real work");
  return { store, conv, history: new SessionHistory(store) };
}

describe("saved session history foundation", () => {
  it("uses canonical identity and manual boundaries, not automatic runtime rotation", () => {
    const { store, conv, history } = fixture();
    try {
      const first = history.list("a").sessions[0];
      expect(first.id).toBe(sessionWorkId(conv.id, "initial"));
      store.addMessage(conv.id, "user", "first");
      store.archiveSegment(conv.id, "runtime-one", "context", "internal handoff", 100);
      store.setAgentSession(conv.id, "a", "runtime-two");
      expect(history.list("a").sessions).toHaveLength(1);
      store.archiveSegment(conv.id, "runtime-two", "manual", "private handoff", 100);
      const rows = history.list("a").sessions;
      expect(rows).toHaveLength(2);
      expect(rows[0].current).toBe(false);
      expect(rows[1].id).toBe(sessionWorkId(conv.id, "manual:runtime-two"));
      expect(rows[1].current).toBe(true);
      expect(JSON.stringify(rows)).not.toContain("handoff");
      expect(JSON.stringify(rows)).not.toContain("runtimeSessionId");
      expect(JSON.stringify(rows)).not.toContain("runtime-two");
      expect(rows[1]).not.toHaveProperty("boundary");
    } finally { store.close(); }
  });

  it("isolates messages at equal timestamps using the atomically recorded ID cutoff", () => {
    const { store, conv, history } = fixture();
    try {
      const one = store.addMessage(conv.id, "user", "old work");
      store.archiveSegment(conv.id, "old-runtime", "manual", "handoff", 1000);
      const two = store.addMessage(conv.id, "user", "new work");
      store.db.prepare("UPDATE messages SET created_at = 1000 WHERE conversation_id = ?").run(conv.id);
      const [oldWork, newWork] = history.list("a").sessions;
      expect(oldWork.throughMessageId).toBe(one);
      expect(newWork.afterMessageId).toBe(one);
      expect(history.messages("a", conv.id, oldWork.id).messages.map(m => m.id)).toEqual([one]);
      expect(history.messages("a", conv.id, newWork.id).messages.map(m => m.id)).toEqual([two]);
    } finally { store.close(); }
  });

  it("reports updatedAt per session scope and can list newest first", () => {
    const { store, history } = fixture();
    try {
      const older = store.ensureConversation("a", "web", "older", "Older");
      const newer = store.ensureConversation("a", "web", "newer", "Newer");
      store.addMessage(older.id, "user", "first");
      store.addMessage(newer.id, "user", "second");
      store.db.prepare("UPDATE messages SET created_at = 1000 WHERE conversation_id = ?").run(older.id);
      store.db.prepare("UPDATE messages SET created_at = 9000 WHERE conversation_id = ?").run(newer.id);
      const rows = history.list("a", { order: "recent" }).sessions;
      const byConversation = new Map(rows.map(row => [row.conversationId, row.updatedAt]));
      expect(byConversation.get(older.id)).toBe(1000);
      expect(byConversation.get(newer.id)).toBe(9000);
      expect(rows.map(row => row.updatedAt)).toEqual([...rows.map(row => row.updatedAt)].sort((a, b) => b - a));
      expect(rows.every(row => Number.isFinite(row.updatedAt))).toBe(true);
      expect(history.list("a", { order: "recent", limit: 1 }).next).toBe(null);
      expect(() => history.list("a", { order: "recent", after: { conversationId: older.id, segmentId: 0 } })).toThrow("no cursor");
    } finally { store.close(); }
  });

  it("scopes updatedAt to each manual segment", () => {
    const { store, conv, history } = fixture();
    try {
      store.addMessage(conv.id, "user", "old work");
      store.archiveSegment(conv.id, "old-runtime", "manual", "handoff", 1000);
      store.addMessage(conv.id, "user", "new work");
      store.db.prepare("UPDATE messages SET created_at = 1000 WHERE id = 1").run();
      store.db.prepare("UPDATE messages SET created_at = 5000 WHERE id = 2").run();
      const [oldWork, newWork] = history.list("a").sessions;
      expect(oldWork.updatedAt).toBe(1000);
      expect(newWork.updatedAt).toBe(5000);
    } finally { store.close(); }
  });

  it("preserves unknown legacy cutoffs and refuses to guess history membership", () => {
    const { store, conv, history } = fixture();
    try {
      store.addMessage(conv.id, "user", "legacy");
      store.db.prepare("INSERT INTO agent_segments(conversation_id, session_id, reason, handoff, ended_at) VALUES (?, ?, 'manual', '', 1)").run(conv.id, "legacy-runtime");
      const rows = history.list("a").sessions;
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.historyAvailable).toBe(false);
        expect(() => history.messages("a", conv.id, row.id)).toThrow("requires migration");
      }
      expect(store.db.prepare("SELECT after_message_id FROM agent_segments").get()).toMatchObject({ after_message_id: null });
    } finally { store.close(); }
  });

  it("has no hidden 200-conversation cap and no duplicate rows across pages", () => {
    const { store, history } = fixture();
    try {
      for (let i = 0; i < 230; i++) store.ensureConversation("a", "web", "work-" + i, "Work " + i);
      const ids: string[] = [];
      let after: { conversationId: string; segmentId: number } | undefined;
      do {
        const page = history.list("a", { limit: 17, after });
        ids.push(...page.sessions.map(s => s.id));
        after = page.next ?? undefined;
      } while (after);
      expect(ids).toHaveLength(231);
      expect(new Set(ids).size).toBe(231);
    } finally { store.close(); }
  });

  it("paginates hundreds of manual scopes within a single conversation", () => {
    const { store, conv, history } = fixture();
    try {
      for (let i = 0; i < 240; i++) store.archiveSegment(conv.id, "runtime-" + i, "manual", "", i);
      const lastId = sessionWorkId(conv.id, "manual:runtime-239");
      expect(history.resolve("a", conv.id, lastId).current).toBe(true);
      const first = history.list("a", { limit: 100 });
      const second = history.list("a", { limit: 100, after: first.next! });
      const third = history.list("a", { limit: 100, after: second.next! });
      expect([first, second, third].flatMap(p => p.sessions)).toHaveLength(241);
      expect(third.next).toBe(null);
    } finally { store.close(); }
  });

  it("checks owner on list, resolve, history, and cursor reuse", () => {
    const { store, conv, history } = fixture();
    try {
      const row = history.list("a").sessions[0];
      expect(() => history.resolve("b", conv.id, row.id)).toThrow("unavailable scope");
      expect(() => history.messages("b", conv.id, row.id)).toThrow("unavailable scope");
      expect(() => history.list("b", { after: { conversationId: conv.id, segmentId: 0 } })).toThrow("unavailable scope");
      expect(() => history.resolve("a", conv.id, "s:unrelated")).toThrow("unavailable session");
      expect(() => history.list("missing")).toThrow("unavailable scope");
    } finally { store.close(); }
  });

  it("keeps history pages stable while newer messages arrive", () => {
    const { store, conv, history } = fixture();
    try {
      const ids = ["one", "two", "three"].map(text => store.addMessage(conv.id, "user", text));
      store.addMessage(conv.id, "system", "private system data");
      const row = history.list("a").sessions[0];
      const page = history.messages("a", conv.id, row.id, { limit: 2 });
      store.addMessage(conv.id, "user", "arrived later");
      const rest = history.messages("a", conv.id, row.id, { limit: 2, afterMessageId: page.nextMessageId!, snapshotMessageId: page.snapshotMessageId });
      expect([...page.messages, ...rest.messages].map(m => m.id)).toEqual(ids);
      expect(rest.nextMessageId).toBe(null);
      expect(() => history.messages("a", conv.id, row.id, { snapshotMessageId: Number.MAX_SAFE_INTEGER })).toThrow("invalid message cursor");
    } finally { store.close(); }
  });

  it("does not mutate runtime mappings, seeds, graph, messages or session boundaries when browsing", () => {
    const { store, conv, history } = fixture();
    try {
      store.addMessage(conv.id, "user", "keep me");
      store.setAgentSession(conv.id, "a", "still-current");
      store.setKV("seed:" + conv.id, "must stay");
      const before = store.db.prepare("SELECT total_changes() AS n").get();
      const row = history.list("a").sessions[0];
      history.resolve("a", conv.id, row.id);
      history.messages("a", conv.id, row.id);
      expect(store.db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
      expect(store.getAgentSession(conv.id)).toBe("still-current");
      expect(store.getKV("seed:" + conv.id)).toBe("must stay");
      expect(store.db.prepare("SELECT COUNT(*) AS n FROM meta_units").get()).toMatchObject({ n: 0 });
    } finally { store.close(); }
  });

  it("rejects invalid cursors and sizes and preserves empty exact sessions", () => {
    const { store, conv, history } = fixture();
    try {
      const row = history.list("a").sessions[0];
      expect(history.messages("a", conv.id, row.id).messages).toEqual([]);
      expect(() => history.list("a", { limit: 0 })).toThrow();
      expect(() => history.list("a", { limit: 101 })).toThrow();
      expect(() => history.list("a", { after: { conversationId: conv.id, segmentId: -1 } })).toThrow();
      expect(() => history.messages("a", conv.id, row.id, { afterMessageId: -1 })).toThrow();
      expect(() => history.messages("a", conv.id, row.id, { limit: 1.5 })).toThrow();
    } finally { store.close(); }
  });

  it("adds a nullable column to old databases without rewriting legacy boundaries or messages", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-history-"));
    const file = path.join(dir, "store.db");
    let store = new Store(file);
    try {
      store.createBot({ id: "a", name: "A" });
      const conv = store.ensureConversation("a", "web", "console", "Legacy");
      const id = store.addMessage(conv.id, "user", "preserved original");
      store.db.exec("ALTER TABLE agent_segments DROP COLUMN after_message_id");
      store.db.prepare("INSERT INTO agent_segments(conversation_id, session_id, reason, handoff, ended_at) VALUES (?, 'old-runtime', 'manual', 'preserved handoff', 123)").run(conv.id);
      store.close();
      store = new Store(file);
      expect(store.getMessage(id)?.content).toBe("preserved original");
      expect(store.db.prepare("SELECT handoff, ended_at, after_message_id FROM agent_segments").get())
        .toMatchObject({ handoff: "preserved handoff", ended_at: 123, after_message_id: null });
      expect(new SessionHistory(store).list("a").sessions.every(s => !s.historyAvailable)).toBe(true);
    } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
