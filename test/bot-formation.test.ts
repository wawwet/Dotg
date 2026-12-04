import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse, resourceNodeId, synapseActor, userActor } from "../src/synapse/Integration.js";
import { Formation } from "../src/formation/formation.js";
import { botFormationOwner } from "../src/botkit/bot-formation.js";
import type { JsonValue } from "../src/meta/Contract.js";
import { UserSkills } from "../src/skills/service.js";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-bot-formation-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const synced: string[] = [];
  const formation = new Formation(synapse, [
    botFormationOwner(store, (botId) => { refs.syncBot(botId); synced.push(botId); }),
  ]);
  return { root, store, synapse, refs, formation, synced };
}

function intent(botId: string, revision: number, patch: Record<string, JsonValue>) {
  return {
    kind: "bot.update",
    targetUnitId: resourceNodeId("agents", botId),
    expectedRevision: revision,
    input: { patch },
  };
}

describe("Bot edits through Formation", () => {
  it("applies a user edit, bumps the revision and re-syncs the bot Unit", async () => {
    const { store, synapse, refs, formation, synced } = fixture();
    store.createBot({ id: "one", name: "One", systemPrompt: "old", defaultModel: "m1" });
    const id = refs.syncBot("one");
    const user = userActor();
    const observation = formation.observe(id, user);
    const result = await formation.apply(
      intent("one", observation.unit.revision, { name: "Uno", defaultModel: "m2" }), user);
    expect(result.revision).toBe(observation.unit.revision + 1);
    const bot = store.getBot("one")!;
    expect(bot.name).toBe("Uno");
    expect(bot.systemPrompt).toBe("old");
    expect(bot.defaultModel).toBe("m2");
    expect(bot.revision).toBe(2);
    expect(synced).toEqual(["one"]);
    expect(synapse.meta.graph.unit(id, user)!.revision).toBeGreaterThanOrEqual(1);
    store.close();
  });

  it("merges settings instead of replacing them", async () => {
    const { store, refs, formation } = fixture();
    store.createBot({ id: "one", name: "One" });
    refs.syncBot("one");
    const cur = store.getBot("one")!;
    store.updateBot("one", { settings: { ...cur.settings, permission: "full" } });
    const rev = formation.observe(resourceNodeId("agents", "one"), userActor()).unit.revision;
    await formation.apply(intent("one", rev, { settings: { steward: { enabled: false } } }), userActor());
    const bot = store.getBot("one")!;
    expect(bot.settings.permission).toBe("full");
    expect(bot.settings.steward.enabled).toBe(false);
    store.close();
  });

  it("rejects a stale revision", async () => {
    const { store, refs, formation } = fixture();
    store.createBot({ id: "one", name: "One" });
    refs.syncBot("one");
    await expect(formation.apply(intent("one", 99, { name: "X" }), userActor()))
      .rejects.toThrow(/stale/);
    expect(store.getBot("one")!.name).toBe("One");
    store.close();
  });

  it("rejects a bot actor editing another bot", async () => {
    const { store, refs, formation } = fixture();
    store.createBot({ id: "one", name: "One" });
    store.createBot({ id: "two", name: "Two" });
    refs.syncBot("one");
    refs.syncBot("two");
    await expect(formation.apply(intent("one", 0, { name: "X" }), synapseActor("two")))
      .rejects.toThrow(/unavailable|denied|unauthorized/i);
    await expect(formation.apply(intent("one", 0, { name: "X" }), synapseActor("one")))
      .rejects.toThrow(/unauthorized/i);
    expect(store.getBot("one")!.name).toBe("One");
    store.close();
  });

  it("rejects unknown kinds and patch keys", async () => {
    const { store, refs, formation } = fixture();
    store.createBot({ id: "one", name: "One" });
    refs.syncBot("one");
    const bad = (kind: string, input: JsonValue) => ({
      kind, targetUnitId: resourceNodeId("agents", "one"), expectedRevision: 0, input,
    });
    await expect(formation.apply(bad("bot.delete", { patch: {} }), userActor()))
      .rejects.toThrow(/unauthorized/i);
    await expect(formation.apply(bad("bot.update", { patch: { id: "evil" } }), userActor()))
      .rejects.toThrow(/invalid Formation patch/i);
    await expect(formation.apply(bad("bot.update", { patch: {} }), userActor()))
      .rejects.toThrow(/invalid Formation patch/i);
    await expect(formation.apply(bad("bot.update", { patch: { name: 1 } }), userActor()))
      .rejects.toThrow(/invalid Formation patch/i);
    expect(store.getBot("one")!.name).toBe("One");
    store.close();
  });

  it("emits a Formation event on commit", async () => {
    const { store, refs, formation } = fixture();
    store.createBot({ id: "one", name: "One" });
    refs.syncBot("one");
    const events: string[] = [];
    formation.subscribe((e) => events.push(`${e.owner}:${e.kind}:${e.revision}`));
    await formation.apply(intent("one", 0, { name: "Uno" }), userActor());
    expect(events).toEqual(["agents:bot.update:1"]);
    store.close();
  });
});
