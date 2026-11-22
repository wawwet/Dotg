import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { synapseActor } from "../src/synapse/Integration.js";
import { Session } from "../src/session/session.js";
import { BotRuntime } from "../src/core/runtime.js";
import { AgentManager } from "../src/agent/manager.js";
import type { InboundEvent, OutboundOp } from "../src/core/types.js";
import { SESSION_FACET } from "../src/meta/Unit.js";

function fixture() {
  const store = new Store(":memory:");
  store.createBot({ id: "ibrim", name: "Ibrim" });
  store.createBot({ id: "other", name: "Other" });
  const conversation = store.ensureConversation("ibrim", "web", "console", "Studio");
  const synapse = new Synapse(new Meta(store));
  const alive = new Set(["scene-a", "scene-b"]);
  const readable = new Set(["scene-a", "scene-b"]);
  synapse.registerProvider({
    owner: "cinecode",
    exists: id => alive.has(id),
    canRead: (actor, id) => actor === "bot:ibrim" && readable.has(id),
    canWrite: (actor, id) => actor === "bot:ibrim" && alive.has(id),
  });
  for (const [id, entityId] of [["r:scene-a", "scene-a"], ["r:scene-b", "scene-b"]]) {
    synapse.registerResource(id, "bot:ibrim", { owner: "cinecode", entityId, kind: "scene" }, synapseActor("ibrim"));
  }
  return { store, conversation, synapse, readable, session: new Session(store, synapse) };
}

describe("unified Session coordinator", () => {
  it("reuses canonical Meta and isolates /new from automatic DSH rotation", () => {
    const { store, conversation, session } = fixture();
    try {
      const first = session.current("ibrim", conversation.id);
      expect(first.boundary).toBe("initial");
      expect(first.scope).toBe("bot:ibrim");
      expect(session.resources("ibrim", conversation.id)).toEqual([]);

      const attached = session.attach("ibrim", conversation.id, { unitId: "r:scene-a", label: "@scene-a" });
      expect(attached).toMatchObject({ unitId: "r:scene-a", owner: "cinecode", entityId: "scene-a" });
      session.attach("ibrim", conversation.id, { unitId: "r:scene-a", label: "@scene-a" });
      expect(session.resources("ibrim", conversation.id)).toHaveLength(1);

      store.setAgentSession(conversation.id, "ibrim", "dsh-first");
      store.archiveSegment(conversation.id, "dsh-first", "context", "handoff", 1000);
      store.clearAgentSession(conversation.id);
      store.setAgentSession(conversation.id, "ibrim", "dsh-rotated");
      expect(session.current("ibrim", conversation.id).id).toBe(first.id);

      store.archiveSegment(conversation.id, "dsh-rotated", "manual", "new conversation", 2000);
      store.clearAgentSession(conversation.id);
      const second = session.current("ibrim", conversation.id);
      expect(second.id).not.toBe(first.id);
      expect(second.boundary).toBe("manual:dsh-rotated");
      expect(session.resources("ibrim", conversation.id)).toEqual([]);

      session.attach("ibrim", conversation.id, { unitId: "r:scene-b", label: "@scene-b" });
      expect(session.resources("ibrim", conversation.id).map(r => r.unitId)).toEqual(["r:scene-b"]);
      const old = store.graph.unit(first.id, synapseActor("ibrim"));
      expect((old?.facets[SESSION_FACET]?.data as { status: string }).status).toBe("archived");
      expect(store.graph.unit(second.id, synapseActor("ibrim"))).toBeDefined();
      expect(store.graph).toBe(session.synapse.meta.graph);
    } finally {
      store.close();
    }
  });

  it("rejects cross-bot and unknown resource references, and rechecks revoked access", () => {
    const { store, conversation, session, readable } = fixture();
    try {
      expect(() => session.current("other", conversation.id)).toThrow("unavailable conversation");
      expect(() => session.attach("other", conversation.id, { unitId: "r:scene-a", label: "scene" })).toThrow();
      expect(() => session.attach("ibrim", conversation.id, { unitId: "r:missing", label: "missing" })).toThrow("unavailable");
      expect(store.graph.unit(session.current("ibrim", conversation.id).id, synapseActor("ibrim"))).toBeUndefined();

      session.attach("ibrim", conversation.id, { unitId: "r:scene-a", label: "scene" });
      readable.delete("scene-a");
      expect(session.resources("ibrim", conversation.id)).toEqual([]);
      expect(() => session.attach("ibrim", conversation.id, { unitId: "r:scene-a", label: "scene" })).toThrow("unavailable");
      expect(() => session.resources("ibrim", conversation.id, 101)).toThrow("invalid resource limit");
    } finally {
      store.close();
    }
  });

  it("refuses mismatched Meta and Synapse stores", () => {
    const a = new Store(":memory:");
    const b = new Store(":memory:");
    try {
      expect(() => new Session(a, new Synapse(new Meta(b)))).toThrow("same Dotg Store");
    } finally {
      a.close(); b.close();
    }
  });
});

describe("live runtime session wiring", () => {
  const modelClient = {
    listModels: async () => ["test-model"],
    streamChat: async () => "done",
  };
  const options = (store: Store, session: Session) => ({
    store, session, models: modelClient as any,
    defaultModel: () => "test-model", contextMessages: 20, contextChars: 10000,
  });

  it("materializes the same Meta session when a real chat message arrives", async () => {
    const { store, conversation, session } = fixture();
    try {
      const scope = session.current("ibrim", conversation.id);
      expect(store.graph.unit(scope.id, synapseActor("ibrim"))).toBeUndefined();
      const runtime = new BotRuntime(options(store, session));
      const event: InboundEvent = {
        id: "hello-1", botId: "ibrim", channel: "web",
        conversation: { kind: "dm", id: "console" },
        sender: { id: "owner" },
        parts: [{ type: "text", text: "Hello" }],
        replyHandle: {}, receivedAt: Date.now(),
      };
      const sent: OutboundOp[] = [];
      await runtime.handle(event, { apply: async (op: OutboundOp) => { sent.push(op); } });
      const unit = store.graph.unit(scope.id, synapseActor("ibrim"));
      expect(unit?.facets[SESSION_FACET]?.data).toMatchObject({ status: "active" });
      expect(sent.some(op => op.type === "stream.finish")).toBe(true);
      expect(store.getConversation(conversation.id)).toBeDefined();
      expect(session.ensure("ibrim", conversation.id).id).toBe(scope.id);
      expect(store.graph.db.prepare("SELECT COUNT(*) AS n FROM meta_units WHERE id = ?").get(scope.id))
        .toMatchObject({ n: 1 });
    } finally {
      store.close();
    }
  });

  it("uses the real New session action to archive the old scope and open a new one", async () => {
    const { store, conversation, session } = fixture();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-session-manager-"));
    try {
      const first = session.ensure("ibrim", conversation.id);
      session.attach("ibrim", conversation.id, { unitId: "r:scene-a", label: "@scene-a" });
      store.setAgentSession(conversation.id, "ibrim", "dsh-first");

      const manager = new AgentManager({
        store, session, dataDir: dir, runtimeDir: "/test-runtime", enabled: true,
        upstream: () => ({ baseUrl: "http://127.0.0.1:1", apiKey: "test" }),
      });
      const runtime = new BotRuntime({ ...options(store, session), agent: manager });
      const result = await runtime.newConversation("ibrim", conversation.id);
      expect(result.status).toBe("started");
      const next = session.current("ibrim", conversation.id);
      expect(next.id).not.toBe(first.id);
      expect((store.graph.unit(first.id, synapseActor("ibrim"))?.facets[SESSION_FACET]?.data as { status: string }).status)
        .toBe("archived");
      expect((store.graph.unit(next.id, synapseActor("ibrim"))?.facets[SESSION_FACET]?.data as { status: string }).status)
        .toBe("active");
      expect(session.resources("ibrim", conversation.id)).toEqual([]);
      store.setAgentSession(conversation.id, "ibrim", "dsh-second");
      expect(session.current("ibrim", conversation.id).id).toBe(next.id);
      session.attach("ibrim", conversation.id, { unitId: "r:scene-b", label: "@scene-b" });
      expect(session.resources("ibrim", conversation.id).map(item => item.unitId)).toEqual(["r:scene-b"]);
    } finally {
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("restores the active scope and its owner-verified resources from the same SQLite database", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-session-restore-"));
    const filename = path.join(dir, "dotg.db");
    try {
      const store = new Store(filename);
      store.createBot({ id: "ibrim", name: "Ibrim" });
      const conv = store.ensureConversation("ibrim", "web", "console", "Studio");
      const synapse = new Synapse(new Meta(store));
      synapse.registerProvider({
        owner: "cinecode", exists: id => id === "scene-a",
        canRead: (who, id) => who === "bot:ibrim" && id === "scene-a",
        canWrite: (who, id) => who === "bot:ibrim" && id === "scene-a",
      });
      synapse.registerResource("r:scene-a", "bot:ibrim",
        { owner: "cinecode", entityId: "scene-a", kind: "scene" }, synapseActor("ibrim"));
      const first = new Session(store, synapse);
      const id = first.ensure("ibrim", conv.id).id;
      first.attach("ibrim", conv.id, { unitId: "r:scene-a", label: "@scene-a" });
      store.close();

      const reopened = new Store(filename);
      try {
        const freshSynapse = new Synapse(new Meta(reopened));
        freshSynapse.registerProvider({
          owner: "cinecode", exists: id => id === "scene-a",
          canRead: (who, id) => who === "bot:ibrim" && id === "scene-a",
          canWrite: (who, id) => who === "bot:ibrim" && id === "scene-a",
        });
        const recovered = new Session(reopened, freshSynapse);
        expect(recovered.current("ibrim", conv.id).id).toBe(id);
        expect(recovered.resources("ibrim", conv.id).map(r => r.unitId)).toEqual(["r:scene-a"]);
        expect(recovered.ensure("ibrim", conv.id).id).toBe(id);
      } finally {
        reopened.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
