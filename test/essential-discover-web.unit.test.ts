import { describe, expect, it } from "vitest";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Library, libraryOperationOwner } from "../src/library/Library.js";
import { CollabOperations } from "../src/collab/operations.js";
import { Essential } from "../src/essential/index.js";
import { essentialRoutes } from "../web/src/routes/essential.js";

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-essential-web-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, refs, path.join(root, "library"), workspace);
  const operations = new CollabOperations(synapse, [libraryOperationOwner(library)]);
  const essential = new Essential(synapse, operations);
  const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
  const route = essentialRoutes({ app: { essential } } as any);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, "http://localhost");
    try {
      if ((await route(req, res, url, url.pathname.split("/").filter(Boolean), url.pathname, req.method!)) === false)
        res.writeHead(404).end();
    } catch (error) {
      res.writeHead((error as any).status || 500, { "content-type": "application/json" })
        .end(JSON.stringify({ error: (error as Error).message }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const close = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    store.close();
    fs.rmSync(root, { recursive: true, force: true });
  };
  return { asset, base, close, library, root };
}

describe("Essential discover route", () => {
  it("global discover as the user finds the Library asset", async () => {
    const f = await fixture();
    try {
      const res = await fetch(`${f.base}/essential/discover?q=Scene`);
      expect(res.status).toBe(200);
      const found = (await res.json()) as Array<{ unitId: string }>;
      expect(found.map((r) => r.unitId)).toContain(f.asset.unitId);
    } finally {
      await f.close();
    }
  });

  it("scoped discover stays in its owner", async () => {
    const f = await fixture();
    try {
      const library = (await (await fetch(`${f.base}/essential/discover?owner=library&q=Scene`)).json()) as Array<{ unitId: string }>;
      expect(library.map((r) => r.unitId)).toContain(f.asset.unitId);
      const apps = (await (await fetch(`${f.base}/essential/discover?owner=apps&q=Scene`)).json()) as unknown[];
      expect(apps).toHaveLength(0);
    } finally {
      await f.close();
    }
  });

  it("bot actor finds the shared Library asset", async () => {
    const f = await fixture();
    try {
      const res = await fetch(`${f.base}/essential/discover?bot=one&q=Scene`);
      expect(res.status).toBe(200);
      const found = (await res.json()) as Array<{ unitId: string }>;
      expect(found.map((r) => r.unitId)).toContain(f.asset.unitId);
    } finally {
      await f.close();
    }
  });

  it("scoped library discover carries size, time, favorite and folder", async () => {
    const f = await fixture();
    try {
      fs.mkdirSync(path.join(f.root, "library", "media"), { recursive: true });
      fs.writeFileSync(path.join(f.root, "library", "media", "test-note.txt"), "hello");
      expect(f.library.index("media/test-note.txt")).toBeDefined();
      type Row = { unitId: string; display?: string; size?: number; modifiedAt?: number; favorite?: boolean; folderId?: string | null; fileId?: string | null };
      const found = (await (await fetch(`${f.base}/essential/discover?owner=library&q=test-note`)).json()) as Row[];
      const note = found.find((r) => r.display === "test-note.txt");
      expect(note).toBeDefined();
      expect(note!.size).toBe(5);
      expect(typeof note!.modifiedAt).toBe("number");
      expect(note!.favorite).toBe(false);
      expect(note!.folderId).toBeNull();
      // The file id is what the /file endpoint wants (unitId/resource do not resolve there).
      expect(note!.fileId?.startsWith("a:")).toBe(true);
      const scenes = (await (await fetch(`${f.base}/essential/discover?owner=library&q=Scene`)).json()) as Row[];
      const scene = scenes.find((r) => r.unitId === f.asset.unitId);
      expect(scene).toBeDefined();
      // Meta assets carry no bytes; their time, favorite and folder come
      // from the asset facet, same shape as file rows.
      expect(scene!.size).toBe(0);
      expect(scene!.modifiedAt).toBe(f.asset.modifiedAt);
      expect(scene!.favorite).toBe(false);
      expect(scene!.folderId).toBeNull();
      expect(scene!.fileId).toBeNull();
    } finally {
      await f.close();
    }
  });

  it("rejects invalid requests with 400", async () => {
    const f = await fixture();
    try {
      const bad = [
        `/essential/discover?q=${"x".repeat(129)}`,
        "/essential/discover?owner=bad%20owner!",
        "/essential/discover?limit=0",
        "/essential/discover?limit=61",
        "/essential/discover?bot=bad%20bot!",
      ];
      for (const path of bad) {
        const res = await fetch(f.base + path);
        expect(res.status).toBe(400);
      }
    } finally {
      await f.close();
    }
  });

  it("leaves unknown paths alone", async () => {
    const f = await fixture();
    try {
      const res = await fetch(`${f.base}/essential/other`);
      expect(res.status).toBe(404);
    } finally {
      await f.close();
    }
  });
});
