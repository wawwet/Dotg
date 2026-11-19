import { describe, expect, it } from "vitest";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { synapseActor } from "../src/synapse/Integration.js";
import { Session } from "../src/session.js";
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

describe("root Session coordinator", () => {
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
