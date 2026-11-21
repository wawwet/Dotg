import { describe, expect, it, vi } from "vitest";
import { AgentHost } from "../src/agent/host.js";
import { BotRuntime } from "../src/core/runtime.js";
import { Store } from "../src/meta/Store.js";
import { assertWork, captureWork, openWorkRuntime, ResumeFailed, StaleWorkExecution } from "../src/session-execution.js";

function fixture() {
  const store = new Store(":memory:");
  store.createBot({ id: "owner", name: "Owner" });
  store.createBot({ id: "other", name: "Other" });
  const conv = store.ensureConversation("owner", "web", "console", "Work");
  return { store, conv };
}
function harness() {
  return { session: vi.fn((id?: string) => ({ id: id ?? "new-runtime" })),
    resumeSession: vi.fn(async (id: string) => ({ id })) };
}

describe("immutable work execution", () => {
  it("checks owner and rejects an explicit stale selection without side effects", () => {
    const { store, conv } = fixture();
    try {
      const execution = captureWork(store, "owner", conv.id);
      expect(Object.isFrozen(execution)).toBe(true);
      expect(() => captureWork(store, "other", conv.id)).toThrow("unavailable scope");
      expect(() => captureWork(store, "owner", "missing")).toThrow("unavailable scope");
      store.archiveSegment(conv.id, "old", "manual", "");
      expect(() => captureWork(store, "owner", conv.id, execution.workId)).toThrow(StaleWorkExecution);
      expect(() => assertWork(store, execution)).toThrow(StaleWorkExecution);
      expect(store.getAgentSession(conv.id)).toBeUndefined();
    } finally { store.close(); }
  });

  it("keeps automatic compaction in the same work but detects its changed runtime mapping", () => {
    const { store, conv } = fixture();
    try {
      store.setAgentSession(conv.id, "owner", "first");
      const execution = captureWork(store, "owner", conv.id);
      store.archiveSegment(conv.id, "first", "context", "");
      store.setAgentSession(conv.id, "owner", "compacted");
      expect(captureWork(store, "owner", conv.id).workId).toBe(execution.workId);
      expect(() => assertWork(store, execution)).toThrow(StaleWorkExecution);
    } finally { store.close(); }
  });

  it("creates a runtime once only after checking the captured scope", async () => {
    const { store, conv } = fixture();
    try {
      const h = harness(), opened = new Set<string>();
      const execution = captureWork(store, "owner", conv.id);
      expect(await openWorkRuntime(store, execution, h, opened)).toEqual({ id: "new-runtime" });
      expect(store.getAgentSession(conv.id)).toBe("new-runtime");
      expect(opened.has("new-runtime")).toBe(true);
      await expect(openWorkRuntime(store, execution, h, opened)).rejects.toThrow(StaleWorkExecution);
      expect(h.session).toHaveBeenCalledTimes(1);
    } finally { store.close(); }
  });

  it("resumes the exact persisted context after restart, never a replacement", async () => {
    const { store, conv } = fixture();
    try {
      store.setAgentSession(conv.id, "owner", "original");
      const h = harness(), opened = new Set<string>();
      const execution = captureWork(store, "owner", conv.id);
      expect(await openWorkRuntime(store, execution, h, opened)).toEqual({ id: "original" });
      expect(h.resumeSession).toHaveBeenCalledWith("original");
      expect(h.session).not.toHaveBeenCalled();
      await openWorkRuntime(store, execution, h, opened);
      expect(h.session).toHaveBeenCalledWith("original");
      expect(h.resumeSession).toHaveBeenCalledTimes(1);
    } finally { store.close(); }
  });

  it("preserves the mapping and history if the original runtime cannot resume", async () => {
    const { store, conv } = fixture();
    try {
      store.setAgentSession(conv.id, "owner", "original");
      store.addMessage(conv.id, "user", "Keep this history");
      const h = harness(); h.resumeSession.mockRejectedValue(new Error("private runtime details"));
      const opened = new Set<string>();
      await expect(openWorkRuntime(store, captureWork(store, "owner", conv.id), h, opened)).rejects.toThrow(ResumeFailed);
      expect(h.session).not.toHaveBeenCalled();
      expect(store.getAgentSession(conv.id)).toBe("original");
      expect(store.listMessages(conv.id).map(m => m.content)).toEqual(["Keep this history"]);
      expect(opened.size).toBe(0);
    } finally { store.close(); }
  });

  it("does not accept an SDK resume which returns a different identity", async () => {
    const { store, conv } = fixture();
    try {
      store.setAgentSession(conv.id, "owner", "original");
      const h = harness(); h.resumeSession.mockResolvedValue({ id: "wrong" });
      await expect(openWorkRuntime(store, captureWork(store, "owner", conv.id), h, new Set())).rejects.toThrow(ResumeFailed);
      expect(store.getAgentSession(conv.id)).toBe("original");
    } finally { store.close(); }
  });

  it("rejects stale queued work before creating or resuming anything", async () => {
    const { store, conv } = fixture();
    try {
      const execution = captureWork(store, "owner", conv.id), h = harness();
      store.archiveSegment(conv.id, "manual", "manual", "");
      await expect(openWorkRuntime(store, execution, h, new Set())).rejects.toThrow(StaleWorkExecution);
      expect(h.session).not.toHaveBeenCalled();
      expect(h.resumeSession).not.toHaveBeenCalled();
    } finally { store.close(); }
  });

  it("rechecks after a delayed resume and cannot overwrite newer work", async () => {
    const { store, conv } = fixture();
    try {
      store.setAgentSession(conv.id, "owner", "original");
      const execution = captureWork(store, "owner", conv.id), h = harness(), opened = new Set<string>();
      let finish!: (s: { id: string }) => void;
      h.resumeSession.mockImplementation(() => new Promise(r => { finish = r; }));
      const pending = openWorkRuntime(store, execution, h, opened);
      store.archiveSegment(conv.id, "original", "manual", "");
      store.setAgentSession(conv.id, "owner", "newer-work");
      finish({ id: "original" });
      await expect(pending).rejects.toThrow(StaleWorkExecution);
      expect(store.getAgentSession(conv.id)).toBe("newer-work");
      expect(opened.size).toBe(0);
      expect(h.session).not.toHaveBeenCalled();
    } finally { store.close(); }
  });
});


describe("real execution entry wiring", () => {
  it("host captures work before process startup, not after it", async () => {
    const { store, conv } = fixture();
    try {
      const h = harness();
      // Exercise the real host entry without starting DSH or contacting a model.
      const host = Object.create(AgentHost.prototype) as any;
      host.o = { store, botId: "owner" }; host.opened = new Set();
      host.routeFor = async () => ({});
      host.ensure = async () => {
        store.archiveSegment(conv.id, "old", "manual", "");
        return h;
      };
      await expect(host.runClaimed({ conversationId: conv.id, model: "test", text: "continue" })).rejects.toThrow(StaleWorkExecution);
      expect(h.session).not.toHaveBeenCalled();
      expect(h.resumeSession).not.toHaveBeenCalled();
      expect(store.getAgentSession(conv.id)).toBeUndefined();
    } finally { store.close(); }
  });

  it("runtime refuses a stale explicit selection before writing any user history", async () => {
    const { store, conv } = fixture();
    try {
      const workId = captureWork(store, "owner", conv.id).workId;
      store.archiveSegment(conv.id, "old", "manual", "");
      const models = { listModels: vi.fn(async () => ["test"]), streamChat: vi.fn(async () => "answer") };
      const runtime = new BotRuntime({ store, models: models as any, defaultModel: () => "test", contextMessages: 20, contextChars: 10000 });
      await expect(runtime.handle({ id: "stale", botId: "owner", workId, channel: "web", conversation: { kind: "dm", id: "console" },
        sender: { id: "user" }, parts: [{ type: "text", text: "continue old work" }], replyHandle: {}, receivedAt: Date.now() },
        { apply: async () => {} })).rejects.toThrow(StaleWorkExecution);
      expect(store.listMessages(conv.id)).toEqual([]);
      expect(models.streamChat).not.toHaveBeenCalled();
    } finally { store.close(); }
  });

  it("runtime rechecks selection after delayed model discovery before storing or sending input", async () => {
    const { store, conv } = fixture();
    try {
      const workId = captureWork(store, "owner", conv.id).workId;
      const models = { listModels: vi.fn(async () => {
        store.archiveSegment(conv.id, "old", "manual", "");
        return ["test"];
      }), streamChat: vi.fn(async () => "answer") };
      const runtime = new BotRuntime({ store, models: models as any, defaultModel: () => "", contextMessages: 20, contextChars: 10000 });
      await expect(runtime.handle({ id: "waiting", botId: "owner", workId, channel: "web", conversation: { kind: "dm", id: "console" },
        sender: { id: "user" }, parts: [{ type: "text", text: "continue old work" }], replyHandle: {}, receivedAt: Date.now() },
        { apply: async () => {} })).rejects.toThrow(StaleWorkExecution);
      expect(store.listMessages(conv.id)).toEqual([]);
      expect(models.streamChat).not.toHaveBeenCalled();
    } finally { store.close(); }
  });
});
