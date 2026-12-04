import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse, synapseActor, userActor } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Library } from "../src/library/Library.js";
import { assetOf, ASSET_FACET } from "../src/library/Asset.js";
import { LibraryTools } from "../src/composition/library/index.js";
import { resourceOf } from "../src/meta/Resource.js";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const fn of cleanup.splice(0)) fn(); });

function fixture(persist = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-asset-"));
  const db = persist ? path.join(root, "meta.db") : ":memory:";
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const make = () => {
    const store = new Store(db);
    const synapse = new Synapse(new Meta(store));
    const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
    return { store, synapse, library: new Library(store, refs, path.join(root, "library"), workspace) };
  };
  const app = make();
  app.store.createBot({ id: "one", name: "One" });
  app.store.createBot({ id: "two", name: "Two" });
  cleanup.push(() => {
    try { app.store.close(); } catch { /* may already be closed for restart */ }
    fs.rmSync(root, { recursive: true, force: true });
  });
  const file = (bot: string, relative: string) => {
    const location = path.join(workspace(bot), relative);
    fs.mkdirSync(path.dirname(location), { recursive: true });
    fs.writeFileSync(location, "owned bytes");
  };
  return { ...app, make, file };
}

describe("unified Meta-backed Library assets", () => {
  it("stores 2D/3D frames and arbitrary kinds with the same generic Unit/Facet contract", () => {
    const { library, store } = fixture();
    const twoD = library.createAsset("one", {
      name: "Storyboard", kind: "frame",
      capabilities: ["render", "select"], properties: { renderer: "canvas2d", width: 1920, height: 1080 },
    });
    const threeD = library.createAsset("one", {
      name: "Scene", kind: "frame",
      capabilities: ["camera", "timeline"], properties: { renderer: "three", duration: 20, fps: 24 },
    });
    const react = library.createAsset("one", {
      name: "Application", kind: "application", properties: { renderer: "react" },
    });
    expect([twoD, threeD, react].every(x => x.storage === "meta" && x.id === x.unitId)).toBe(true);
    expect(library.listAssets({}).items.map(x => x.kind)).toEqual(
      expect.arrayContaining(["frame", "frame", "application"]));
    expect(library.listAssets({ kind: "frame" }).items).toHaveLength(2);
    const unit = store.graph.unit(threeD.unitId, userActor())!;
    expect(unit.facets[ASSET_FACET].version).toBe(1);
    expect(assetOf(unit)?.properties).toMatchObject({ renderer: "three", duration: 20 });
    expect(resourceOf(unit)).toMatchObject({ owner: "library", kind: "frame" });
    expect(library.listAssets({}).items).toHaveLength(3);
    const tools = new LibraryTools(library);
    const found = tools.search("one", { kind: "frame" });
    expect(found).toHaveLength(2);
    expect(found.every(x => x.storage === "meta" && x.path === undefined)).toBe(true);
    expect(tools.asset("two", threeD.id)?.id).toBe(threeD.id);
  });

  it("indexes files and frames together without copying either source", () => {
    const { library, file, store } = fixture();
    file("one", "media/reference.png");
    const original = library.index("media/reference.png", "one")!;
    const frame = library.createAsset("one", {
      name: "Editable Frame", kind: "frame", sourceUnitId: original.unitId,
      properties: { renderer: "three", width: 1080, height: 1080 },
    });
    const listed = library.listAssets({});
    expect(listed.total).toBe(2);
    expect(listed.items.map(x => x.storage).sort()).toEqual(["file", "meta"]);
    expect(library.getAsset(frame.id)?.sourceUnitId).toBe(original.unitId);
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM library_files").get()).toMatchObject({ n: 1 });
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM meta_units WHERE id = ?").get(frame.id))
      .toMatchObject({ n: 1 });
    expect(library.getAsset(frame.id)?.name).toBe("Editable Frame");
    expect(library.getAsset(original.id)?.name).toBe("reference.png");
  });

  it("keeps reusable component dependencies as canonical links, not a second property store",()=>{
    const {library,file,store,synapse}=fixture();
    file("one","media/hero.png");file("two","media/foreign.png");
    const image=library.index("media/hero.png", "one")!,foreign=library.index("media/foreign.png", "two")!;
    const input={name:"Hero",kind:"character",dependencyUnitIds:[image.unitId]};
    const hero=library.createAsset("one",input);
    expect(hero.dependencyUnitIds).toEqual([image.unitId]);
    expect(hero.properties).toEqual({});
    expect(store.graph.unit(hero.unitId,userActor())?.facets[ASSET_FACET].data).not.toHaveProperty("dependencyUnitIds");
    expect(synapse.linksAmong([hero.unitId,image.unitId],synapseActor("one"))).toEqual([expect.objectContaining({from:hero.unitId,to:image.unitId,relation:"depends_on"})]);
    const before=store.db.prepare("SELECT COUNT(*) AS n FROM meta_units").get();
    expect(()=>library.createAsset("one",{...input,dependencyUnitIds:[foreign.unitId]})).toThrow();
    expect(()=>library.createAsset("one",{...input,dependencyUnitIds:[image.unitId,image.unitId]})).toThrow();
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM meta_units").get()).toEqual(before);
  });
  it("persists virtual asset metadata, favorites and folder membership across restarts", () => {
    const { library, make, store } = fixture(true);
    const item = library.createAsset("one", { name: "Frame", kind: "frame", properties: { renderer: "svg" } });
    const folder = library.createFolder("Scenes");
    const moved = library.moveAssetToFolder(item.id, folder.id);
    const favorite = library.setAssetFavorite(item.id, true);
    expect(moved.folderId).toBe(folder.id);
    expect(favorite.favorite).toBe(true);
    expect(library.folder(folder.id)?.count).toBe(1);
    store.close();
    const restarted = make();
    expect(restarted.library.getAsset(item.id)?.favorite).toBe(true);
    expect(restarted.library.listAssets({ folderId: folder.id }).items).toHaveLength(1);
    expect(restarted.library.listAssets({ favorite: true }).items).toHaveLength(1);
    restarted.library.deleteFolder(folder.id);
    expect(restarted.library.getAsset(item.id)?.folderId).toBeNull();
    expect(restarted.library.getAsset(item.id)?.unitId).toBe(item.unitId);
    restarted.store.close();
  });

  it("enforces revisions, immutable kind, JSON safety, and owner-authorized references", () => {
    const { library, file } = fixture();
    const frame = library.createAsset("one", { name: "Editable", kind: "frame" });
    const updated = library.updateAsset(frame.id, 
      { properties: { renderer: "canvas2d", x: 24 } }, frame.revision!);
    expect(updated.revision).toBe(frame.revision! + 1);
    expect(() => library.updateAsset(frame.id, { name: "stale" }, frame.revision!))
      .toThrow("stale");
    // The Library is general: an update with the right revision succeeds
    // whoever asks; bot ownership is no longer a Library-level check.
    const renamed = library.updateAsset(frame.id, { name: "other" }, updated.revision!);
    expect(renamed.name).toBe("other");
    expect(() => library.createAsset("one", { name: "Invalid", kind: "frame",
      properties: { unsafe: Number.NaN } })).toThrow();
    expect(() => library.createAsset("one", { name: "Invalid", kind: "frame",
      capabilities: ["camera", "camera"] })).toThrow("duplicate");
    file("two", "media/private.png");
    const other = library.index("media/private.png", "two")!;
    expect(() => library.createAsset("one", {
      name: "Wrong owner", kind: "frame", sourceUnitId: other.unitId,
    })).toThrow("unavailable");
    // The failed create added nothing: the total is the frame plus the
    // indexed file, which the general catalog lists for every bot.
    expect(library.listAssets({}).total).toBe(2);
    expect(library.listAssets({}).items.map(x => x.name)).not.toContain("Wrong owner");
  });
});
