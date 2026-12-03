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
import { Library, libraryFormationOwner } from "../src/library/Library.js";
import { Formation } from "../src/formation/formation.js";
import { Essential } from "../src/essential/index.js";
import { essentialRoutes } from "../web/src/routes/essential.js";

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-essential-act-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  const synapse = new Synapse(new Meta(store));
  const refs = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, refs, path.join(root, "library"), workspace);
  const formation = new Formation(synapse, [libraryFormationOwner(library)]);
  const essential = new Essential(synapse, formation);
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
  const act = (body: unknown) => fetch(`${base}/essential/act`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return { asset, base, close, library, act };
}

describe("Essential act route", () => {
  it("renames a Library asset through Formation", async () => {
    const f = await fixture();
    try {
      const res = await f.act({ kind: "asset.update", targetUnitId: f.asset.unitId,
        input: { patch: { name: "Renamed" } } });
      expect(res.status).toBe(200);
      expect((await res.json()).revision).toBeGreaterThan(0);
      expect(f.library.getAsset(f.asset.unitId)?.name).toBe("Renamed");
    } finally {
      await f.close();
    }
  });

  it("favorites a Library asset through Formation", async () => {
    const f = await fixture();
    try {
      const res = await f.act({ kind: "asset.update", targetUnitId: f.asset.unitId,
        input: { patch: { favorite: true } } });
      expect(res.status).toBe(200);
      expect(f.library.getAsset(f.asset.unitId)?.favorite).toBe(true);
    } finally {
      await f.close();
    }
  });

  it("deletes a Library asset through Formation", async () => {
    const f = await fixture();
    try {
      const res = await f.act({ kind: "asset.delete", targetUnitId: f.asset.unitId, input: {} });
      expect(res.status).toBe(200);
      expect(f.library.getAsset(f.asset.unitId)).toBeUndefined();
    } finally {
      await f.close();
    }
  });

  it("rejects an unknown intent kind", async () => {
    const f = await fixture();
    try {
      const res = await f.act({ kind: "asset.create", targetUnitId: f.asset.unitId, input: {} });
      expect(res.status).toBe(400);
    } finally {
      await f.close();
    }
  });

  it("rejects an unknown target", async () => {
    const f = await fixture();
    try {
      const res = await f.act({ kind: "asset.delete", targetUnitId: "f:0000000000000000000000000000000000000000", input: {} });
      expect(res.status).toBe(400);
    } finally {
      await f.close();
    }
  });

  it("rejects a delete with a non-empty input", async () => {
    const f = await fixture();
    try {
      const res = await f.act({ kind: "asset.delete", targetUnitId: f.asset.unitId, input: { patch: {} } });
      expect(res.status).toBe(400);
      expect(f.library.getAsset(f.asset.unitId)).toBeDefined();
    } finally {
      await f.close();
    }
  });
});
