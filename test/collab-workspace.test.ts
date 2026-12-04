import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CollabEvents } from "../src/collab/events.js";
import { CollabOperations } from "../src/collab/operations.js";
import { CollabWorkspaces } from "../src/collab/workspace.js";
import { Library, libraryOperationOwner } from "../src/library/Library.js";
import { Meta } from "../src/meta/Meta.js";
import { Store } from "../src/meta/Store.js";
import { UserSkills } from "../src/skills/service.js";
import { DotgSynapse, synapseActor, userActor } from "../src/synapse/Integration.js";
import { Synapse } from "../src/synapse/Synapse.js";

function fixture(root: string) {
  const store = new Store(path.join(root, "test.sqlite"));
  if (!store.getBot("one")) store.createBot({ id: "one", name: "One" });
  const botHome = (botId: string) => path.join(root, "workspaces", botId);
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), botHome);
  const library = new Library(store, refs, path.join(root, "library"), botHome);
  const operations = new CollabOperations(synapse, [libraryOperationOwner(library)]);
  const workspaces = new CollabWorkspaces(store, operations);
  return { store, library, operations, workspaces, events: new CollabEvents(store.collab, workspaces) };
}

describe("Colab workspaces are independent of chat and model providers", () => {
  it("replays committed resource edits after restart without duplicating the resource", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-colab-"));
    let f = fixture(root);
    try {
      const user = userActor();
      const a = f.workspaces.create(user).id;
      const b = f.workspaces.create(user).id;
      const asset = f.library.createAsset("one", { name: "Scene", kind: "frame" });
      f.workspaces.setResource(a, asset.unitId, true, user);
      f.workspaces.setResource(a, asset.unitId, true, user);
      expect(f.events.since(a, 0, user)).toHaveLength(1);
      const cursor = f.events.since(a, 0, user)[0].sequence;
      const intent = { targetUnitId: asset.unitId, expectedRevision: asset.revision!,
        kind: "asset.update", input: { patch: { name: "Renamed" } } };
      const plan = await f.operations.preview(intent, user);
      expect(f.events.since(a, cursor, user)).toEqual([]);
      const commits = await Promise.allSettled([f.operations.commit(plan, user), f.operations.commit(plan, user)]);
      expect(commits.map(c => c.status).sort()).toEqual(["fulfilled", "rejected"]);
      await expect(f.operations.apply(intent, user)).rejects.toThrow("stale");
      expect(f.events.since(a, cursor, user)).toHaveLength(1);
      expect(f.events.since(b, 0, user)).toEqual([]);
      f.store.close();
      f = fixture(root);
      const changes = f.events.since(a, cursor, user);
      expect(changes).toHaveLength(1);
      expect(changes[0]).toEqual({ sequence: expect.any(Number), at: expect.any(Number) });
      expect(f.library.getAsset(asset.id)?.name).toBe("Renamed");
      expect(f.workspaces.resources(a, user)).toEqual([asset.unitId]);
      await f.operations.apply({ ...intent, kind: "asset.delete", input: {},
        expectedRevision: asset.revision! + 1 }, user);
      expect(f.events.since(a, changes[0].sequence, user)).toHaveLength(1);
      expect(f.workspaces.resources(a, user)).toEqual([]);
    } finally {
      f.store.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps workspace membership separate from owner permissions and rolls back notices with writes", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-colab-"));
    const f = fixture(root);
    try {
      const user = userActor();
      const bot = synapseActor("one");
      const id = f.workspaces.create(user).id;
      const asset = f.library.createAsset("one", { name: "Scene", kind: "frame" });
      f.workspaces.setResource(id, asset.unitId, true, user);
      expect(() => f.events.since(id, 0, bot)).toThrow("workspace unavailable");
      f.workspaces.setBot(id, "one", true, user);
      expect(f.workspaces.members(id, user)).toEqual(["user", "bot:one"]);
      const cursor = f.events.since(id, 0, bot).at(-1)!.sequence;
      expect(() => f.workspaces.setResource(id, asset.unitId, false, bot)).toThrow("workspace unavailable");
      const intent = { targetUnitId: asset.unitId, expectedRevision: asset.revision!,
        kind: "asset.update", input: { patch: { name: "Renamed" } } };
      await expect(f.operations.apply(intent, bot)).rejects.toThrow("unauthorized");
      expect(() => f.store.transaction(() => {
        f.store.db.prepare("UPDATE meta_units SET revision = revision + 1 WHERE id = ?").run(asset.unitId);
        throw new Error("roll back");
      })).toThrow("roll back");
      expect(f.events.since(id, cursor, bot)).toEqual([]);
      expect(f.library.getAsset(asset.id)?.revision).toBe(asset.revision);
      f.workspaces.setBot(id, "one", false, user);
      expect(() => f.events.since(id, cursor, bot)).toThrow("workspace unavailable");
    } finally {
      f.store.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
