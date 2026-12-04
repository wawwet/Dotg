import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import {
  BOT_PROFILE_FACET,
  DotgSynapse,
  resourceNodeId,
  synapseActor,
  userActor,
  USER_SCOPE,
} from "../src/synapse/Integration.js";
import { resourcePorts } from "../src/synapse/ports.js";
import { createUnit } from "../src/meta/Unit.js";
import { createFacet } from "../src/meta/Facet.js";
import { RESOURCE_FACET, resourceOf } from "../src/meta/Resource.js";
import { UserSkills } from "../src/skills/service.js";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-bot-unit-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  return { root, store, synapse, refs };
}

describe("Bot as a full Synapse unit", () => {
  it("registers the bot in the user scope with resource, profile and ports facets", () => {
    const { store, synapse, refs } = fixture();
    store.createBot({ id: "one", name: "One", systemPrompt: "be helpful", defaultModel: "m1" });
    const id = refs.syncBot("one");
    expect(id).toBe(resourceNodeId("agents", "one"));
    const unit = synapse.meta.graph.unit(id, userActor())!;
    expect(unit.scope).toBe(USER_SCOPE);
    const ref = resourceOf(unit)!;
    expect(ref).toEqual({ owner: "agents", entityId: "one", kind: "bot" });
    const profile = unit.facets[BOT_PROFILE_FACET]!.data as Record<string, unknown>;
    expect(profile).toMatchObject({ name: "One", model: "m1", prompt: "be helpful", revision: 1 });
    expect(profile).toHaveProperty("avatar");
    const ports = resourcePorts(unit)!;
    expect(ports.inputs).toEqual([{ id: "message", type: "text" }]);
    expect(ports.outputs).toEqual([{ id: "reply", type: "text" }]);
    store.close();
  });

  it("lets the user actor read the bot; another bot cannot", () => {
    const { store, synapse, refs } = fixture();
    store.createBot({ id: "one", name: "One" });
    store.createBot({ id: "two", name: "Two" });
    const id = refs.syncBot("one");
    expect(synapse.resolve({ unitId: id, label: "@One" }, userActor()).resource.entityId).toBe("one");
    expect(synapse.resolve({ unitId: id, label: "@One" }, synapseActor("one")).resource.entityId).toBe("one");
    expect(() => synapse.resolve({ unitId: id, label: "@One" }, synapseActor("two"))).toThrow(/unavailable/);
    store.close();
  });

  it("binds the bot name as an alias in the bot scope", () => {
    const { store, synapse, refs } = fixture();
    store.createBot({ id: "one", name: "Writer" });
    const id = refs.syncBot("one");
    expect(synapse.resolveAlias("bot:one", "Writer", synapseActor("one")).unitId).toBe(id);
    store.close();
  });

  it("syncs profile facets and bumps the unit revision after a bot update", () => {
    const { store, synapse, refs } = fixture();
    const bot = store.createBot({ id: "one", name: "One", defaultModel: "m1" });
    expect(bot.revision).toBe(1);
    const id = refs.syncBot("one");
    const before = synapse.meta.graph.unit(id, userActor())!;
    const updated = store.updateBot("one", { name: "Uno", defaultModel: "m2" })!;
    expect(updated.revision).toBe(2);
    refs.syncBot("one");
    const after = synapse.meta.graph.unit(id, userActor())!;
    expect(after.revision).toBeGreaterThan(before.revision);
    const profile = after.facets[BOT_PROFILE_FACET]!.data as Record<string, unknown>;
    expect(profile).toMatchObject({ name: "Uno", model: "m2", revision: 2 });
    store.close();
  });

  it("is idempotent when nothing changed", () => {
    const { store, synapse, refs } = fixture();
    store.createBot({ id: "one", name: "One" });
    const id = refs.syncBot("one");
    const rev = synapse.meta.graph.unit(id, userActor())!.revision;
    refs.syncBot("one");
    expect(synapse.meta.graph.unit(id, userActor())!.revision).toBe(rev);
    store.close();
  });

  it("migrates a legacy bot-scoped unit into the user scope when no link holds it", () => {
    const { store, synapse, refs } = fixture();
    store.createBot({ id: "one", name: "One" });
    const id = resourceNodeId("agents", "one");
    const legacy = createUnit(id, "bot:one", {
      [RESOURCE_FACET]: createFacet(1, { owner: "agents", entityId: "one", kind: "bot" }),
    });
    synapse.meta.graph.createUnit(legacy, synapseActor("one"));
    refs.syncBot("one");
    const unit = synapse.meta.graph.unit(id, userActor())!;
    expect(unit.scope).toBe(USER_SCOPE);
    expect(unit.facets[BOT_PROFILE_FACET]).toBeDefined();
    store.close();
  });

  it("keeps a linked legacy unit in the bot scope instead of breaking its links", () => {
    const { store, synapse, refs } = fixture();
    store.createBot({ id: "one", name: "One" });
    const id = resourceNodeId("agents", "one");
    const actor = synapseActor("one");
    synapse.meta.graph.createUnit(createUnit(id, "bot:one", {
      [RESOURCE_FACET]: createFacet(1, { owner: "agents", entityId: "one", kind: "bot" }),
    }), actor);
    synapse.meta.graph.createUnit(createUnit("other", "bot:one", {
      [RESOURCE_FACET]: createFacet(1, { owner: "agents", entityId: "one:other", kind: "bot" }),
    }), actor);
    synapse.meta.graph.createLink({ id: "l1", from: id, to: "other", relation: "references" }, actor);
    refs.syncBot("one");
    expect(synapse.meta.graph.unit(id, actor)!.scope).toBe("bot:one");
    store.close();
  });

  it("records a handoff as a uses link between the two bot Units", () => {
    const { store, synapse, refs } = fixture();
    store.createBot({ id: "one", name: "One" });
    store.createBot({ id: "two", name: "Two" });
    refs.linkHandoff("one", "two", "h1");
    const links = synapse.meta.graph.linksAmong(
      [resourceNodeId("agents", "one"), resourceNodeId("agents", "two")], userActor());
    expect(links).toHaveLength(1);
    expect(links[0].relation).toBe("uses");
    expect(links[0].from).toBe(resourceNodeId("agents", "one"));
    expect(links[0].to).toBe(resourceNodeId("agents", "two"));
    // Idempotent: the same handoff recorded again keeps one link.
    refs.linkHandoff("one", "two", "h1");
    expect(synapse.meta.graph.linksAmong(
      [resourceNodeId("agents", "one"), resourceNodeId("agents", "two")], userActor())).toHaveLength(1);
    store.close();
  });

  it("syncBots covers every stored bot", () => {
    const { store, synapse, refs } = fixture();
    store.createBot({ id: "one", name: "One" });
    store.createBot({ id: "two", name: "Two" });
    refs.syncBots();
    expect(synapse.meta.graph.unit(resourceNodeId("agents", "one"), userActor())).toBeDefined();
    expect(synapse.meta.graph.unit(resourceNodeId("agents", "two"), userActor())).toBeDefined();
    store.close();
  });
});
