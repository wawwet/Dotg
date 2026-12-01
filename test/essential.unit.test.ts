import { describe, expect, it } from "vitest";
import { Essential, EssentialInputError, ESSENTIAL_COMMANDS, type EssentialLibraryProvider } from "../src/meta/Essential.js";
import type { Asset } from "../src/library/Asset.js";
import type { LibraryFolder } from "../src/library/Library.js";

const asset = (id: string, name: string, kind = "image"): Asset => ({
  id, unitId: `u:${id}`, botId: "b1", name, kind, storage: "file", path: `/x/${id}`, size: 1024,
  favorite: false, folderId: null, createdAt: 1, modifiedAt: 2, capabilities: [], properties: {},
});
const folder = (id: string, name: string): LibraryFolder => ({ id, name, hue: 200, favorite: false, count: 3, createdAt: 1 });
const library = (assets: Asset[], folders: LibraryFolder[]): EssentialLibraryProvider => ({
  listAssets: (q) => {
    const items = assets.filter((a) => !q.query || a.name.toLowerCase().includes(q.query.toLowerCase()));
    return { items: items.slice(0, q.limit), total: items.length };
  },
  folders: (q) => folders.filter((f) => !q?.name || f.name.toLowerCase().includes(q.name.toLowerCase())),
});

describe("Essential command catalog", () => {
  const essential = new Essential();

  it("lists the static commands with no query, in catalog order", () => {
    const items = essential.items();
    expect(items.length).toBe(ESSENTIAL_COMMANDS.length);
    expect(items[0].id).toBe("scheduled");
    expect(items.every((i) => i.kind === "command")).toBe(true);
    expect(items.every((i) => i.actionId && i.labelKey && i.label)).toBe(true);
  });

  it("matches label and keywords case- and language-insensitively", () => {
    expect(essential.items({ q: "DARK" }).map((i) => i.id)).toEqual(["theme-dark"]);
    expect(essential.items({ q: "暗色" })[0].id).toBe("theme-dark");
    expect(essential.items({ q: "新建" })[0].id).toBe("new-bot");
    expect(essential.items({ q: "settings" })[0].id).toBe("settings");
  });

  it("folds Turkish dotted and dotless I like the client", () => {
    expect(essential.items({ q: "LİGHT" })[0].id).toBe("theme-light");
    expect(essential.items({ q: "lıght" })[0].id).toBe("theme-light");
  });

  it("rejects unknown filters", () => {
    expect(() => essential.items({ filter: "models" })).toThrow(EssentialInputError);
  });

  it("respects limit and caps it", () => {
    expect(essential.items({ limit: 3 })).toHaveLength(3);
    expect(essential.items({ limit: 9999 }).length).toBe(ESSENTIAL_COMMANDS.length);
  });
});

describe("Essential library source (files and folders)", () => {
  const lib = library([asset("a1", "logo.png"), asset("a2", "banner.jpg")], [folder("f1", "Brand"), folder("f2", "Refs")]);
  const essential = new Essential(ESSENTIAL_COMMANDS, lib);

  it("maps assets to file rows with their raw fields in payload", () => {
    const items = essential.items({ filter: "files" });
    expect(items.map((i) => i.id)).toEqual(["file:a1", "file:a2"]);
    expect(items[0]).toMatchObject({ kind: "file", actionId: "open-file", label: "logo.png" });
    expect(items[0].payload).toMatchObject({ assetId: "a1", assetKind: "image", size: 1024, modifiedAt: 2 });
    expect(items[0].labelKey).toBeUndefined();
  });

  it("maps folders to folder rows", () => {
    const items = essential.items({ filter: "folders" });
    expect(items.map((i) => i.id)).toEqual(["folder:f1", "folder:f2"]);
    expect(items[0]).toMatchObject({ kind: "folder", actionId: "open-folder", label: "Brand" });
    expect(items[0].payload).toMatchObject({ folderId: "f1", count: 3 });
  });

  it("keeps library rows out of an empty unfiltered query", () => {
    const items = essential.items();
    expect(items.some((i) => i.kind === "file" || i.kind === "folder")).toBe(false);
  });

  it("adds matching library rows after commands when searching all", () => {
    const items = essential.items({ q: "logo" });
    expect(items.map((i) => i.id)).toEqual(["file:a1"]);
    const mixed = essential.items({ q: "brand" });
    expect(mixed.some((i) => i.id === "folder:f1")).toBe(true);
    const theme = essential.items({ q: "theme dark" });
    expect(theme[0].kind).toBe("command");
  });

  it("filters files and folders by the query", () => {
    expect(essential.items({ filter: "files", q: "banner" }).map((i) => i.id)).toEqual(["file:a2"]);
    expect(essential.items({ filter: "folders", q: "refs" }).map((i) => i.id)).toEqual(["folder:f2"]);
  });
});
