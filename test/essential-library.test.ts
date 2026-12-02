import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse, synapseActor } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Library, libraryFormationOwner } from "../src/library/Library.js";
import { Formation } from "../src/formation/formation.js";
import { Essential } from "../src/essential/index.js";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const fn of cleanup.splice(0)) fn(); });

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-essential-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, refs, workspace);
  const formation = new Formation(synapse, [libraryFormationOwner(library)]);
  const essential = new Essential(synapse, formation);
  cleanup.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { store, synapse, library, formation, essential,
    actor: synapseActor("one"), stranger: synapseActor("two") };
}

describe("Essential runs the first Library operation", () => {
  it("discovers Library assets through Essential", () => {
    const { library, essential, actor } = setup();
    const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
    const found = essential.discover({ owner: "library" }, actor, "Scene");
    expect(found.map((r) => r.unitId)).toContain(asset.unitId);
  });

  it("discovers within a context scope only", () => {
    const { library, essential, actor } = setup();
    const image = library.createAsset("one", { name: "Hero", kind: "image" });
    const frame = library.createAsset("one", { name: "Hero frame", kind: "frame" });
    // Composer add-picture context: pictures only, the frame never appears.
    const pictures = essential.discover({ owner: "library", kind: "image" }, actor, "Hero");
    expect(pictures.map((r) => r.unitId)).toEqual([image.unitId]);
    // Library context: every kind.
    const files = essential.discover({ owner: "library" }, actor, "Hero");
    expect(files.map((r) => r.unitId).sort()).toEqual([frame.unitId, image.unitId].sort());
    // Global context (no owner): reaches the Library owner too.
    const all = essential.discover({}, actor, "Hero");
    expect(all.map((r) => r.unitId)).toEqual(expect.arrayContaining([frame.unitId, image.unitId]));
    // A kind that matches nothing returns nothing, not everything.
    expect(essential.discover({ owner: "library", kind: "audio" }, actor, "Hero")).toHaveLength(0);
  });

  it("renames through Essential.act and notifies subscribers", async () => {
    const { library, essential, actor } = setup();
    const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
    const events: unknown[] = [];
    const off = essential.subscribe((event) => events.push(event));
    const result = await essential.act({
      targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: asset.revision!, input: { patch: { name: "Designed" } },
    }, actor);
    expect(result.revision).toBe(asset.revision! + 1);
    expect(library.getAsset(asset.id, "one")?.name).toBe("Designed");
    expect(events).toMatchObject([{
      targetUnitId: asset.unitId, owner: "library", kind: "asset.update",
      revision: result.revision,
    }]);
    off();
  });

  it("deletes through Essential.act", async () => {
    const { library, essential, actor } = setup();
    const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
    const renamed = await essential.act({
      targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: asset.revision!, input: { patch: { name: "Designed" } },
    }, actor);
    await essential.act({
      targetUnitId: asset.unitId, kind: "asset.delete",
      expectedRevision: renamed.revision, input: {},
    }, actor);
    expect(library.getAsset(asset.id, "one")).toBeUndefined();
    expect(essential.discover({ owner: "library" }, actor, "Designed")).toHaveLength(0);
  });

  it("rejects a stale revision and a foreign actor", async () => {
    const { library, essential, actor, stranger } = setup();
    const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
    await expect(essential.act({
      targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: asset.revision! + 5, input: { patch: { name: "Nope" } },
    }, actor)).rejects.toThrow("stale");
    await expect(essential.act({
      targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: asset.revision!, input: { patch: { name: "Nope" } },
    }, stranger)).rejects.toThrow();
    expect(library.getAsset(asset.id, "one")?.name).toBe("Scene");
  });
});
