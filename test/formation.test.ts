import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse, synapseActor } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Session } from "../src/session/session.js";
import { Library, libraryFormationOwner } from "../src/library/Library.js";
import { Board, boardFormationOwner } from "../src/workspace/board/board.js";
import { Formation } from "../src/formation/formation.js";
import { formationIntent } from "../src/formation/intent.js";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const fn of cleanup.splice(0)) fn(); });

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-formation-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, refs, workspace);
  const session = new Session(store, synapse);
  const board = new Board(store, synapse, session, library);
  const formation = new Formation(synapse, [
    libraryFormationOwner(library), boardFormationOwner(board),
  ]);
  const conversation = store.ensureConversation("one", "web", "console", "Formation test");
  const other = store.ensureConversation("one", "web", "other", "Another conversation");
  cleanup.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, store, synapse, library, board, formation, conversation, other,
    actor: synapseActor("one"), stranger: synapseActor("two") };
}

describe("Formation as the shared UI and agent edit boundary", () => {
  it("reuses Synapse/Meta identity and refuses a second owner or store", () => {
    const { synapse, library, formation, actor } = setup();
    const asset = library.createAsset("one", {
      name: "Scene", kind: "frame", properties: { contentKind: "3d" },
    });
    const observed = formation.observe(asset.unitId, actor);
    expect(observed.unit).toBe(synapse.meta.graph.unit(asset.unitId, actor));
    expect(observed).toMatchObject({
      owner: "library", targetUnitId: asset.unitId, resource: { owner: "library" },
    });
    expect(() => new Formation(synapse, [
      libraryFormationOwner(library), libraryFormationOwner(library),
    ])).toThrow("duplicate");
  });

  it("previews without writing, commits through Library once, and notifies subscribers", async () => {
    const { store, library, formation, actor } = setup();
    const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
    const events: unknown[] = [];
    const off = formation.subscribe(event => events.push(event));
    const input = {
      targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: asset.revision!, input: { patch: { name: "Designed", properties: { look: "ink" } } },
    };
    const plan = await formation.preview(input, actor);
    input.input.patch.name = "Changed after preview";
    expect(library.getAsset(asset.id, "one")?.name).toBe("Scene");
    expect(store.graph.unit(asset.unitId, actor)?.revision).toBe(asset.revision);
    expect(plan.intent.input).toMatchObject({ patch: { name: "Designed" } });
    const result = await formation.commit(plan, actor);
    expect(result.revision).toBe(asset.revision! + 1);
    expect(library.getAsset(asset.id, "one")?.name).toBe("Designed");
    expect(events).toMatchObject([{
      targetUnitId: asset.unitId, owner: "library", kind: "asset.update",
      revision: result.revision,
    }]);
    await expect(formation.commit(plan, actor)).rejects.toThrow("consumed");
    off();
    const next = await formation.apply({
      ...input, expectedRevision: result.revision,
      input: { patch: { favorite: true } },
    }, actor);
    expect(next.revision).toBe(result.revision + 1);
    expect(events).toHaveLength(1);
  });

  it("user and agent use identical intents with optimistic conflict protection", async () => {
    const { library, formation, actor } = setup();
    const asset = library.createAsset("one", { name: "Shared", kind: "frame" });
    const userPlan = await formation.preview({
      targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: asset.revision!, input: { patch: { name: "User" } },
    }, actor);
    const agentPlan = await formation.preview({
      targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: asset.revision!, input: { patch: { name: "Agent" } },
    }, actor);
    await formation.commit(userPlan, actor);
    await expect(formation.commit(agentPlan, actor)).rejects.toThrow("stale");
    expect(library.getAsset(asset.id, "one")?.name).toBe("User");
    const fresh = library.getAsset(asset.id, "one")!;
    const retry = await formation.apply({
      targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: fresh.revision!, input: { patch: { name: "Agent" } },
    }, actor);
    expect(retry.revision).toBe(fresh.revision! + 1);
  });

  it("coordinates the actual Board owner, not a parallel placement store", async () => {
    const { library, board, formation, conversation, other, actor } = setup();
    const asset = library.createAsset("one", { name: "2D", kind: "frame" });
    const place = board.add("one", conversation.id, asset.id,
      { x: 1, y: 2, width: 300, height: 200, zIndex: 0 });
    const boardId = board.current("one", conversation.id)!.id;
    const change = {
      targetUnitId: boardId, kind: "placement.update",
      expectedRevision: place.revision,
      input: { conversationId: conversation.id,
        placementId: place.id, patch: { x: 60, y: 80 } },
    };
    const plan = await formation.preview(change, actor);
    expect(board.get("one", conversation.id, place.id)?.x).toBe(1);
    const result = await formation.commit(plan, actor);
    expect(result.revision).toBe(place.revision + 1);
    expect(board.get("one", conversation.id, place.id)).toMatchObject({
      x: 60, y: 80, width: 300, height: 200,
    });
    await expect(formation.apply({
      ...change, expectedRevision: result.revision,
      input: { conversationId: other.id, placementId: place.id, patch: { x: 5 } },
    }, actor)).rejects.toThrow("target differs");
    await expect(formation.apply(change, actor)).rejects.toThrow("stale");
  });

  it("rejects forged plans, unauthorized clients and unknown owner capabilities", async () => {
    const { library, formation, actor, stranger } = setup();
    const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
    const change = { targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: asset.revision!, input: { patch: { name: "New" } } };
    const plan = await formation.preview(change, actor);
    await expect(formation.preview(change, stranger)).rejects.toThrow("unavailable");
    await expect(formation.commit(plan, stranger)).rejects.toThrow("mismatch");
    await expect(formation.commit({ ...plan }, actor)).rejects.toThrow("foreign");
    await expect(formation.preview({ ...change, kind: "scene.execute" }, actor))
      .rejects.toThrow("unauthorized");
    expect(library.getAsset(asset.id, "one")?.name).toBe("Scene");
  });

  it("rejects invalid data, mutation and malformed patches before an owner write", async () => {
    const { library, formation, actor } = setup();
    const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
    const targetUnitId = asset.unitId, expectedRevision = asset.revision!;
    expect(() => formationIntent({ targetUnitId, kind: "asset.update",
      expectedRevision, input: { patch: { name: "x" }, evil: () => 1 } }))
      .toThrow("JSON");
    await expect(formation.preview({
      targetUnitId, kind: "asset.update", expectedRevision,
      input: { patch: { kind: "unauthorized" } },
    }, actor)).rejects.toThrow("patch");
    await expect(formation.preview({
      targetUnitId, kind: "asset.update", expectedRevision,
      input: { patch: { properties: { value: Number.NaN } } },
    }, actor)).rejects.toThrow("non-finite");
    expect(library.getAsset(asset.id, "one")?.revision).toBe(expectedRevision);
  });

  it("isolates observer failure from a successful commit and allows only trusted event announcements", async () => {
    const { formation, library, actor } = setup();
    const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
    const seen = vi.fn();
    formation.subscribe(() => { throw new Error("listener failure"); });
    formation.subscribe(seen);
    await formation.apply({
      targetUnitId: asset.unitId, kind: "asset.update",
      expectedRevision: asset.revision!, input: { patch: { name: "Done" } },
    }, actor);
    expect(seen).toHaveBeenCalledTimes(1);
    formation.changed({ targetUnitId: asset.unitId, owner: "library",
      kind: "file.saved", revision: 3 });
    expect(seen).toHaveBeenCalledTimes(2);
  });
});
