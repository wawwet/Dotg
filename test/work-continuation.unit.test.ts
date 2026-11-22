import { describe, expect, it } from "vitest";
import { Store } from "../src/meta/Store.js";
import { SessionHistory } from "../src/session/history.js";
import { continueWork, recentWorkMessages, workBinding } from "../src/session/continuation.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AgentHost } from "../src/agent/host.js";
import { AgentManager } from "../src/agent/manager.js";
import { vi } from "vitest";
import { BotRuntime, firstInput } from "../src/core/runtime.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { synapseActor } from "../src/synapse/Integration.js";
import { Session } from "../src/session/session.js";
import { captureWork, openWorkRuntime } from "../src/session/execution.js";

function fixture(filename = ":memory:") {
  const store = new Store(filename);
  store.createBot({ id: "owner", name: "Owner" });
  store.createBot({ id: "other", name: "Other" });
  const c = store.ensureConversation("owner", "web", "console", "Work");
  store.addMessage(c.id, "user", "Original question");
  store.setAgentSession(c.id, "owner", "original");
  return { store, c, history: new SessionHistory(store) };
}

describe("isolated saved-work continuation", () => {
  it("keeps current console execution in place", () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      expect(continueWork(store, "owner", c.id, work.id).conversationId).toBe(c.id);
      expect(store.listConversations()).toHaveLength(1);
    } finally { store.close(); }
  });
  it("resumes archived work without changing the console, history or resource identity", () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      store.archiveSegment(c.id, "original", "manual", "");
      store.setAgentSession(c.id, "owner", "new-work");
      store.addMessage(c.id, "user", "Different work");
      const binding = continueWork(store, "owner", c.id, work.id);
      expect(binding.conversationId).not.toBe(c.id);
      expect(store.getAgentSession(c.id)).toBe("new-work");
      expect(store.getAgentSession(binding.conversationId)).toBe("original");
      expect(captureWork(store, "owner", binding.conversationId).workId).toBe(work.id);
      expect(store.listMessages(binding.conversationId)).toEqual([]);
      store.addMessage(binding.conversationId, "user", "Continue old work");
      expect(store.listMessages(c.id).map(m => m.content)).toEqual(["Original question", "Different work"]);
      expect(history.messages("owner", c.id, work.id).messages.map(m => m.content)).toEqual(["Original question", "Continue old work"]);
      expect(continueWork(store, "owner", c.id, work.id)).toEqual(binding);
      expect(workBinding(store, binding.conversationId)).toEqual(binding);
      expect(history.list("owner").sessions).toHaveLength(2);
    } finally { store.close(); }
  });
  it("uses ordered manual boundaries, not equal message cutoffs, to select runtimes", () => {
    const { store, c, history } = fixture();
    try {
      store.archiveSegment(c.id, "original", "manual", "");
      const work = history.list("owner").sessions[1];
      store.archiveSegment(c.id, "second", "manual", "");
      store.setAgentSession(c.id, "owner", "third");
      const binding = continueWork(store, "owner", c.id, work.id);
      expect(store.getAgentSession(binding.conversationId)).toBe("second");
    } finally { store.close(); }
  });
  it("rejects wrong owners and ambiguous runtime ownership without creating a lane", () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      store.archiveSegment(c.id, "original", "manual", "");
      expect(() => continueWork(store, "other", c.id, work.id)).toThrow();
      expect(() => continueWork(store, "owner", c.id, work.id)).toThrow("already owned");
      expect(store.listConversations()).toHaveLength(1);
    } finally { store.close(); }
  });
  it("keeps provenance and snapshot pagination across concurrent console and lane messages", () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      store.archiveSegment(c.id, "original", "manual", "");
      store.setAgentSession(c.id, "owner", "new-work");
      const lane = continueWork(store, "owner", c.id, work.id).conversationId;
      store.addMessage(lane, "assistant", "continued");
      const page = history.messages("owner", c.id, work.id, { limit: 1 });
      store.addMessage(c.id, "user", "unrelated new work");
      store.addMessage(lane, "user", "after snapshot");
      const second = history.messages("owner", c.id, work.id, { afterMessageId: page.nextMessageId!, snapshotMessageId: page.snapshotMessageId });
      expect(second.messages.map(m => [m.content, m.conversationId])).toEqual([["continued", lane]]);
      expect(recentWorkMessages(store, lane, 3).map(m => m.content)).toEqual(["Original question", "continued", "after snapshot"]);
      expect(store.listMessages(lane)).toHaveLength(2);
    } finally { store.close(); }
  });
  it("retains real Session resource links and rechecks owner access", () => {
    const { store, c, history } = fixture();
    try {
      const synapse = new Synapse(new Meta(store));
      let readable = true;
      synapse.registerProvider({ owner: "cinecode", exists: () => true, canRead: actor => readable && actor === "bot:owner", canWrite: () => true });
      synapse.registerResource("r:scene", "bot:owner", { owner: "cinecode", entityId: "scene", kind: "scene" }, synapseActor("owner"));
      const session = new Session(store, synapse);
      const work = history.list("owner").sessions[0];
      session.attach("owner", c.id, { unitId: "r:scene", label: "@scene" });
      store.archiveSegment(c.id, "original", "manual", "");
      store.setAgentSession(c.id, "owner", "new-work");
      session.ensure("owner", c.id);
      const lane = continueWork(store, "owner", c.id, work.id).conversationId;
      expect(session.ensure("owner", lane).id).toBe(work.id);
      expect(session.resources("owner", lane).map(r => r.unitId)).toEqual(["r:scene"]);
      session.attach("owner", lane, { unitId: "r:scene", label: "@scene" });
      expect(session.resources("owner", c.id)).toEqual([]);
      readable = false;
      expect(session.resources("owner", lane)).toEqual([]);
    } finally { store.close(); }
  });
  it("blocks old pending approvals without moving or modifying them", () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      store.archiveSegment(c.id, "original", "manual", "");
      store.setAgentSession(c.id, "owner", "new-work");
      store.db.prepare("INSERT INTO approvals(id, code, bot_id, conversation_id, session_id, created_at, expires_at) VALUES ('old', '123', 'owner', ?, 'original', 1, 2)").run(c.id);
      const before = store.db.prepare("SELECT * FROM approvals").all();
      expect(() => continueWork(store, "owner", c.id, work.id)).toThrow("background state");
      expect(store.db.prepare("SELECT * FROM approvals").all()).toEqual(before);
      expect(store.listConversations()).toHaveLength(1);
    } finally { store.close(); }
  });
  it("refuses new/reset before changes and fails closed if binding metadata is lost", async () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      store.archiveSegment(c.id, "original", "manual", "");
      store.setAgentSession(c.id, "owner", "new-work");
      const lane = continueWork(store, "owner", c.id, work.id).conversationId;
      const runtime = new BotRuntime({ store } as any);
      await expect(runtime.newConversation("owner", lane)).rejects.toThrow("main chat");
      await expect((runtime as any).command("/reset", lane, "", "", "owner")).rejects.toThrow("not supported");
      expect(store.getAgentSession(lane)).toBe("original");
      store.db.prepare("DELETE FROM kv WHERE key = ?").run("saved-work-binding:" + lane);
      expect(() => captureWork(store, "owner", lane)).toThrow("Missing saved-work binding");
      expect(() => history.messages("owner", c.id, work.id)).toThrow("Missing saved-work binding");
    } finally { store.close(); }
  });

  it("uses durable rotation state after real firstInput consumes the one-time handoff", async () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      store.archiveSegment(c.id, "original", "manual", "");
      store.setAgentSession(c.id, "owner", "new-work");
      const lane = continueWork(store, "owner", c.id, work.id).conversationId;
      const manager = Object.create(AgentManager.prototype) as any;
      Object.assign(manager, { o: { store }, stewardLog: [], judgedAt: new Map(), compactDone: new Map(), settings: () => ({ memory: { enabled: false } }) });
      await manager.switchSegment("owner", lane, "original", "model", "context");
      const input = firstInput(manager, "owner", lane, "continue");
      expect(input).toContain("Original question");
      expect(store.getKV("seed:" + lane)).toBe("");
      expect(captureWork(store, "owner", lane).workId).toBe(work.id);
      const harness = { session: vi.fn((id?: string) => ({ id: id || "rotated" })), resumeSession: vi.fn(async (id: string) => ({ id })) };
      await openWorkRuntime(store, captureWork(store, "owner", lane), harness, new Set());
      expect(store.getAgentSession(lane)).toBe("rotated");
      expect(store.getAgentSession(c.id)).toBe("new-work");
      await openWorkRuntime(store, captureWork(store, "owner", lane), harness, new Set());
      expect(harness.resumeSession).toHaveBeenCalledWith("rotated");
      expect(history.messages("owner", c.id, work.id).messages.map(m => m.content)).toEqual(["Original question"]);
    } finally { store.close(); }
  });

  it("persists exact lane runtime and canonical history across a real Store close/reopen", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "saved-work-"));
    const filename = path.join(dir, "store.sqlite");
    const { store, c, history } = fixture(filename);
    const work = history.list("owner").sessions[0];
    store.archiveSegment(c.id, "original", "manual", "");
    store.setAgentSession(c.id, "owner", "new-work");
    const lane = continueWork(store, "owner", c.id, work.id).conversationId;
    store.addMessage(lane, "assistant", "saved continuation");
    store.close();
    const reopened = new Store(filename);
    try {
      const h = { session: vi.fn(), resumeSession: vi.fn(async (id: string) => ({ id })) };
      await openWorkRuntime(reopened, captureWork(reopened, "owner", lane), h, new Set());
      expect(h.resumeSession).toHaveBeenCalledWith("original"); expect(h.session).not.toHaveBeenCalled();
      expect(reopened.getAgentSession(c.id)).toBe("new-work");
      expect(new SessionHistory(reopened).messages("owner", c.id, work.id).messages.map(m => m.content)).toEqual(["Original question", "saved continuation"]);
    } finally { reopened.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
  it("failed exact SDK resume leaves source history and lane runtime intact without a replacement", async () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      store.archiveSegment(c.id, "original", "manual", ""); store.setAgentSession(c.id, "owner", "new-work");
      const lane = continueWork(store, "owner", c.id, work.id).conversationId;
      const h = { session: vi.fn(), resumeSession: vi.fn(async () => { throw new Error("not on disk"); }) };
      const host = Object.create(AgentHost.prototype) as any;
      Object.assign(host, { o: { store, botId: "owner" }, opened: new Set(), routeFor: async () => ({}), ensure: async () => h, useRoute: vi.fn() });
      await expect(host.runClaimed({ conversationId: lane, workId: work.id, model: "test", text: "continue" })).rejects.toThrow("could not be resumed");
      expect(h.session).not.toHaveBeenCalled(); expect(host.useRoute).not.toHaveBeenCalled();
      expect(store.getAgentSession(lane)).toBe("original"); expect(store.getAgentSession(c.id)).toBe("new-work");
      expect(history.messages("owner", c.id, work.id).messages.map(m => m.content)).toEqual(["Original question"]);
      expect(store.listMessages(lane)).toEqual([]);
    } finally { store.close(); }
  });
  it("blocks an in-flight real steward job and prevents its delayed old-source switch after rebinding", async () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      let finish!: (v: string) => void;
      const pending = new Promise<string>(r => { finish = r; });
      const manager = Object.create(AgentManager.prototype) as any;
      Object.assign(manager, { o: { store, complete: vi.fn(() => pending) }, stewardLog: [], gates: new Map(), seedJobs: new Map(), reviewTimers: new Map(), reviewRunning: new Set(), judgedAt: new Map(), compactDone: new Map(), decisions: new Map(), settings: () => ({ memory: { enabled: false }, steward: { enabled: true } }) });
      manager.afterTurn("owner", c.id, "original", "model", { window: 1000, maxTokens: 100, tokens: 950 }, { resolve: vi.fn() });
      expect(() => manager.assertSavedWorkCompatible("owner:web:saved:" + work.id, c.id)).toThrow("callback in flight");
      store.archiveSegment(c.id, "original", "manual", ""); store.setAgentSession(c.id, "owner", "new-work");
      const lane = continueWork(store, "owner", c.id, work.id).conversationId;
      finish('{"action":"switch","reason":"done"}');
      await manager.gates.get(c.id);
      expect(store.getAgentSession(c.id)).toBe("new-work"); expect(store.getAgentSession(lane)).toBe("original");
      expect(store.listSegments(c.id)).toHaveLength(1); expect(store.getKV("seed:" + c.id)).toBeUndefined();
      expect(manager.o.complete).toHaveBeenCalledTimes(1);
    } finally { store.close(); }
  });
  it("routes an autonomous runtime wake to its durable lane, not the selected console", () => {
    const { store, c, history } = fixture();
    try {
      const work = history.list("owner").sessions[0];
      store.archiveSegment(c.id, "original", "manual", ""); store.setAgentSession(c.id, "owner", "new-work");
      const lane = continueWork(store, "owner", c.id, work.id).conversationId;
      const onWake = vi.fn(); const host = Object.create(AgentHost.prototype) as any;
      Object.assign(host, { o: { store, botId: "owner", onWake }, turns: new Map(), wakes: new Map(), lastTurn: new Map(), claimed: new Set(), taskSessions: new Set() });
      host.tap({ method: "session.status", params: { sessionId: "original", status: "running" } });
      expect(onWake).toHaveBeenCalledWith(lane, "original");
      expect(host.wakes.get("original").conversationId).toBe(lane);
      host.tap({ method: "session.status", params: { sessionId: "original", status: "idle" } });
      expect(store.getAgentSession(c.id)).toBe("new-work");
    } finally { store.close(); }
  });

});

