import { describe, expect, it, vi } from "vitest";
import { AgentManager } from "../src/agent/manager.js";
import { AgentHost } from "../src/agent/host.js";
import { BotRuntime } from "../src/core/runtime.js";
import { Store } from "../src/meta/Store.js";
import { assertWork, captureWork, openWorkRuntime, ResumeFailed, StaleWorkExecution } from "../src/session/execution.js";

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
      await expect(runtime.handle({ id: "waiting", botId: "owner", channel: "web", conversation: { kind: "dm", id: "console" },
        sender: { id: "user" }, parts: [{ type: "text", text: "continue old work" }], replyHandle: {}, receivedAt: Date.now() },
        { apply: async () => {} })).rejects.toThrow(StaleWorkExecution);
      expect(store.listMessages(conv.id)).toEqual([]);
      expect(models.streamChat).not.toHaveBeenCalled();
    } finally { store.close(); }
  });
});


describe("reviewed asynchronous guard boundaries", () => {
  it("host rejects a same-work runtime replacement in the sessionFor microtask gap", async () => {
    const { store, conv } = fixture();
    try {
      store.setAgentSession(conv.id, "owner", "old-runtime");
      const sent = vi.fn();
      const host = Object.create(AgentHost.prototype) as any;
      Object.assign(host, { o: { store, botId: "owner" }, routeFor: async () => ({}), ensure: async () => ({}),
        sessionFor: async () => { queueMicrotask(() => store.setAgentSession(conv.id, "owner", "new-runtime")); return { id: "old-runtime", run: sent }; },
        useRoute: vi.fn(async () => true) });
      await expect(host.runClaimed({ conversationId: conv.id, model: "test", text: "input" })).rejects.toThrow(StaleWorkExecution);
      expect(sent).not.toHaveBeenCalled();
      expect(host.useRoute).not.toHaveBeenCalled();
    } finally { store.close(); }
  });

  it("runtime captures ordinary ingress without workId across a delayed restart notice", async () => {
    const { store, conv } = fixture();
    try {
      store.setKV("notice:" + conv.id, "Restart notice");
      const models = { listModels: vi.fn(async () => ["test"]), streamChat: vi.fn(async () => "answer") };
      const runtime = new BotRuntime({ store, models: models as any, defaultModel: () => "test", contextMessages: 20, contextChars: 10000 });
      await expect(runtime.handle({ id: "ordinary-notice", botId: "owner", channel: "web", conversation: { kind: "dm", id: "console" },
        sender: { id: "user" }, parts: [{ type: "text", text: "ordinary input" }], replyHandle: {}, receivedAt: Date.now() },
        { apply: async op => { if (op.type === "text") { await Promise.resolve(); store.archiveSegment(conv.id, "old", "manual", ""); } } })).rejects.toThrow(StaleWorkExecution);
      expect(store.listMessages(conv.id)).toEqual([]);
      expect(models.streamChat).not.toHaveBeenCalled();
    } finally { store.close(); }
  });

  it("actual runtime steer refuses stale identity before calling the agent", async () => {
    const { store, conv } = fixture();
    try {
      const workId = captureWork(store, "owner", conv.id).workId;
      store.archiveSegment(conv.id, "old", "manual", "");
      const runtime = new BotRuntime({ store } as any) as any;
      const agent = { canSteer: () => true, steer: vi.fn(async () => true) };
      await expect(runtime.steer(agent, "owner", conv.id, "stale input", [], { apply: async () => {} }, { workId })).rejects.toThrow(StaleWorkExecution);
      expect(agent.steer).not.toHaveBeenCalled(); expect(store.listMessages(conv.id)).toEqual([]);
    } finally { store.close(); }
  });

  it("actual runtime steer does not persist input after its awaited work changes", async () => {
    const { store, conv } = fixture();
    try {
      const workId = captureWork(store, "owner", conv.id).workId;
      const runtime = new BotRuntime({ store } as any) as any;
      const agent = { canSteer: () => true, steer: vi.fn(async () => { await Promise.resolve(); store.archiveSegment(conv.id, "old", "manual", ""); return true; }) };
      await expect(runtime.steer(agent, "owner", conv.id, "stale input", [], { apply: async () => {} }, { workId })).rejects.toThrow(StaleWorkExecution);
      expect(store.listMessages(conv.id)).toEqual([]);
    } finally { store.close(); }
  });

  it("actual host steer checks the original runtime after delayed acceptance", async () => {
    const { store, conv } = fixture();
    try {
      store.setAgentSession(conv.id, "owner", "original");
      let accept!: () => void;
      const turn = { sessionId: "original", accepted: new Promise<void>(r => { accept = r; }), model: "test", finishing: false, stopping: false };
      const host = Object.create(AgentHost.prototype) as any;
      Object.assign(host, { o: { store, botId: "owner" }, turns: new Map([[conv.id, turn]]), control: { connected: true, send: vi.fn(async () => ({ accepted: true })) } });
      const pending = host.steer(conv.id, { id: "input", text: "stale" });
      store.setAgentSession(conv.id, "owner", "replacement"); accept();
      await expect(pending).rejects.toThrow(StaleWorkExecution);
      expect(host.control.send).not.toHaveBeenCalled();
    } finally { store.close(); }
  });

  it("actual manager steer rechecks after the awaited host send", async () => {
    const { store, conv } = fixture();
    try {
      store.setAgentSession(conv.id, "owner", "original");
      const manager = Object.create(AgentManager.prototype) as any;
      const turn = { botId: "owner", lastProgress: 1, abort: new AbortController(), activity: { apply: vi.fn() } };
      const host = { canSteer: () => true, steer: vi.fn(async () => { store.setAgentSession(conv.id, "owner", "replacement"); return true; }) };
      Object.assign(manager, { o: { store }, turnsInProgress: new Map([[conv.id, turn]]), noSteer: new Set(), hosts: new Map([["owner", host]]) });
      await expect(manager.steer("owner", conv.id, { text: "input" })).rejects.toThrow(StaleWorkExecution);
      expect(turn.activity.apply).not.toHaveBeenCalled();
    } finally { store.close(); }
  });

  for (const ErrorType of [StaleWorkExecution, ResumeFailed]) it("actual handleAgent treats " + ErrorType.name + " as terminal without retries fallback or history writes", async () => {
    const { store, conv } = fixture();
    try {
      store.setAgentSession(conv.id, "owner", "original");
      const host = { state: "running", workspace: "/tmp" };
      const agent = { available: true, host: () => host, approvals: { bindSink: () => () => {} },
        runTurn: vi.fn(async () => { host.state = "stopped"; throw new ErrorType(); }) };
      const models = { streamChat: vi.fn() };
      const runtime = new BotRuntime({ store, models } as any) as any;
      runtime.keyRecovered = vi.fn(async () => true);
      const inflight = { workId: captureWork(store, "owner", conv.id).workId, abort: new AbortController(), since: Date.now() };
      await expect(runtime.handleAgent(agent, "owner", conv.id, "do not move input", "test", { channel: "web", kind: "dm" }, { apply: async () => {} }, [], inflight)).rejects.toThrow(ErrorType);
      expect(agent.runTurn).toHaveBeenCalledTimes(1); expect(runtime.keyRecovered).not.toHaveBeenCalled();
      expect(store.listMessages(conv.id)).toEqual([]); expect(models.streamChat).not.toHaveBeenCalled();
    } finally { store.close(); }
  });
});
