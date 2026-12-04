import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Library, kindOf } from "../src/library/Library.js";
import { LibraryTools } from "../src/composition/library/index.js";

const done: Array<() => void> = [];
afterEach(() => { for (const f of done.splice(0)) f(); });

function setup(persistent = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-library-"));
  const db = persistent ? path.join(root, "anymodel.db") : ":memory:";
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const openStores = new Set<Store>();
  const make = () => {
    const store = new Store(db);
    openStores.add(store);
    const synapse = new Synapse(new Meta(store));
    const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
    const library = new Library(store, refs, path.join(root, "library"), workspace);
    return { store, refs, library };
  };
  const initial = make();
  initial.store.createBot({ id: "one", name: "One" });
  initial.store.createBot({ id: "two", name: "Two" });
  const file = (bot: string, relative: string, value = "data") => {
    const filename = path.join(workspace(bot), relative);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, value);
    return filename;
  };
  const close = (store: Store) => { store.close(); openStores.delete(store); };
  done.push(() => { for (const store of openStores) store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { ...initial, root, db, workspace, file, make, close };
}

describe("canonical Dotg Library", () => {
  it("recognizes media and document file types without inventing a blob store", () => {
    expect(kindOf("picture.PNG")).toBe("image");
    expect(kindOf("scene.mp4")).toBe("video");
    expect(kindOf("song.mp3")).toBe("audio");
    expect(kindOf("notes.pdf")).toBe("document");
    expect(kindOf("unknown.bin")).toBe("other");
  });

  it("shows owned files across bots with persistent Synapse IDs", () => {
    const { file, library, store } = setup();
    file("one", "media/shot.png");
    file("two", "media/clip.mp4");
    file("one", "inbox/uploads/11111111-1111-4111-8111-111111111111-notes.pdf");
    const page = library.list();
    expect(page.items).toHaveLength(3);
    expect(page.items.map(f => f.kind).sort()).toEqual(["document", "image", "video"]);
    expect(page.items.every(f => !!store.graph.unit(f.unitId, { actorId: "bot:" + f.botId, scopes: ["bot:" + f.botId, "user"] }))).toBe(true);
    // The Library is general: one list shows every bot's files.
    expect(library.list().items.map(f => f.botId).sort()).toEqual(["one", "one", "two"]);
    expect(library.list({ kind: "video" }).items.map(x => x.botId)).toEqual(["two"]);
    expect(library.list({ query: "notes" }).items).toHaveLength(1);
    expect(store.db.prepare("SELECT name FROM sqlite_master WHERE name='library_files'").get()).toBeDefined();
  });

  it("does not duplicate files on indexing and keeps favorites after repeat scans", () => {
    const { file, library, store } = setup();
    const f = file("one", "media/shot.png", "pixels");
    const first = library.index("media/shot.png", "one")!;
    const second = library.index("media/shot.png", "one")!;
    expect(first.id).toBe(second.id);
    expect(first.unitId).toBe(second.unitId);
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM library_files").get()).toMatchObject({ n: 1 });
    expect(library.setFavorite(first.id, true)?.favorite).toBe(true);
    fs.writeFileSync(f, "more pixels");
    expect(library.index("media/shot.png", "one")?.size).toBe(11);
    expect(library.get(first.id)?.favorite).toBe(true);
  });

  it("rejects escape paths, symlinks, hardlinks and deleted files", () => {
    const { file, library, root, workspace } = setup();
    file("one", "media/real.png");
    const original = library.index("media/real.png", "one")!;
    expect(library.index("../anymodel.db", "one")).toBeUndefined();
    expect(library.index("media/../../anymodel.db", "one")).toBeUndefined();
    const secret = path.join(root, "secret.txt");
    fs.writeFileSync(secret, "private");
    fs.symlinkSync(secret, path.join(workspace("one"), "media", "link.txt"));
    expect(library.index("media/link.txt", "one")).toBeUndefined();
    fs.linkSync(path.join(workspace("one"), "media", "real.png"), path.join(workspace("one"), "media", "hard.png"));
    expect(library.index("media/hard.png", "one")).toBeUndefined();
    // A newly-added hard link revokes the formerly safe entry too.
    expect(library.get(original.id)).toBeUndefined();
    fs.unlinkSync(path.join(workspace("one"), "media", "hard.png"));
    expect(library.get(original.id)).toBeDefined();
    fs.unlinkSync(path.join(workspace("one"), "media", "real.png"));
    expect(library.get(original.id)).toBeUndefined();
    expect(library.list().items).toHaveLength(0);
  });

  it("uses the same SQLite database across restart, retaining identity and favorites", () => {
    const { file, library, store, make , close } = setup(true);
    file("one", "media/film.webm");
    const first = library.index("media/film.webm", "one")!;
    library.setFavorite(first.id, true);
    close(store);
    const restarted = make();
    const saved = restarted.library.get(first.id);
    expect(saved?.unitId).toBe(first.unitId);
    expect(saved?.favorite).toBe(true);
    expect(restarted.library.list().items).toHaveLength(1);
    close(restarted.store);
  });

  it("paginates favorite items without returning other categories", () => {
    const { file, library } = setup();
    file("one", "media/a.png");
    file("one", "media/b.mp4");
    file("one", "media/c.png");
    const a = library.list({ kind: "image" });
    expect(a.items).toHaveLength(2);
    library.setFavorite(a.items[0].id, true);
    expect(library.list({ favorite: true }).items.map(x => x.id)).toEqual([a.items[0].id]);
    expect(library.list({ favorite: true, kind: "video" }).items).toHaveLength(0);
  });

  it("reveals the shared Library to every bot through agent Library tools", () => {
    const { file, library } = setup();
    file("one", "media/one.png");
    file("two", "media/two.mp4");
    const tools = new LibraryTools(library);
    const one = tools.search("one");
    expect(one).toHaveLength(2);
    expect(one.map(x => x.path).sort()).toEqual(["workspace:media/one.png", "workspace:media/two.mp4"]);
    expect(tools.asset("two", one[0].id)?.id).toBe(one[0].id);
    expect(tools.search("two").map(x => x.name).sort()).toEqual(["one.png", "two.mp4"]);
    expect(() => tools.search("one", { limit: 500 })).toThrow("limit");
  });

  it("creates real virtual folders and retains file bytes and Synapse identity when moving", () => {
    const { file, library } = setup();
    const absolute = file("one", "media/scene.png", "real pixels");
    const original = library.index("media/scene.png", "one")!;
    const folder = library.createFolder("New folder");
    expect(folder.name).toBe("New folder");
    expect(folder.count).toBe(0);
    expect(library.folders().map(f => f.id)).toContain(folder.id);
    const moved = library.moveToFolder(original.id, folder.id);
    expect(moved.id).toBe(original.id);
    expect(moved.unitId).toBe(original.unitId);
    expect(moved.folderId).toBe(folder.id);
    expect(library.list({ folderId: folder.id }).items.map(f => f.id)).toEqual([original.id]);
    expect(library.list({ folderId: null }).items).toHaveLength(0);
    expect(library.folder(folder.id)?.count).toBe(1);
    expect(fs.readFileSync(absolute, "utf8")).toBe("real pixels");
    const renamed = library.renameFolder(folder.id, "memories");
    expect(renamed.name).toBe("memories");
    expect(library.folders({ name: "memo" }).map(f => f.id)).toEqual([folder.id]);
    expect(library.favoriteFolder(folder.id, true).favorite).toBe(true);
    expect(library.folders({ favorites: true }).map(f => f.id)).toEqual([folder.id]);
    library.deleteFolder(folder.id);
    expect(library.folder(folder.id)).toBeUndefined();
    expect(library.get(original.id)?.unitId).toBe(original.unitId);
    expect(library.list({ folderId: null }).items).toHaveLength(1);
    expect(fs.existsSync(absolute)).toBe(true);
  });

  it("validates folder names and rejects invalid moves", () => {
    const { file, library } = setup();
    file("one", "media/file.png");
    const item = library.index("media/file.png", "one")!;
    const a = library.createFolder("New folder");
    expect(() => library.createFolder("new folder")).toThrow("exists");
    expect(() => library.createFolder("bad/name")).toThrow("Invalid");
    expect(() => library.createFolder("bad\\nname")).toThrow("Invalid");
    expect(() => library.renameFolder(a.id, "bad\\\\name")).toThrow("Invalid");
    expect(() => library.moveToFolder(item.id, "f:00000000-0000-0000-0000-000000000000")).toThrow("not found");
    expect(() => library.moveToFolder("a:invalid", a.id)).toThrow("unavailable");
    expect(library.moveToFolder(item.id, a.id).folderId).toBe(a.id);
    expect(library.moveToFolder(item.id, null).folderId).toBeNull();
  });

  it("persists folder membership in canonical SQLite across a restart", () => {
    const { file, library, store, make , close } = setup(true);
    file("one", "media/still.png", "bytes");
    const item = library.index("media/still.png", "one")!;
    const folder = library.createFolder("Archive");
    library.moveToFolder(item.id, folder.id);
    close(store);
    const restarted = make();
    expect(restarted.library.folder(folder.id)?.name).toBe("Archive");
    expect(restarted.library.get(item.id)?.folderId).toBe(folder.id);
    expect(restarted.library.list({ folderId: folder.id }).items[0]?.unitId).toBe(item.unitId);
    close(restarted.store);
  });

  it("can register a previously uploaded Unicode filename with an opaque reference", () => {
    const { file, library, store } = setup();
    file("one", "inbox/uploads/00000000-0000-4000-8000-000000000000-مشهد اختبار.png");
    const page = library.list();
    expect(page.items).toHaveLength(1);
    expect(page.items[0].kind).toBe("image");
    expect(page.items[0].unitId).toMatch(/^r:/);
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM meta_aliases").get()).toMatchObject({ n: 2 });
  });
});
