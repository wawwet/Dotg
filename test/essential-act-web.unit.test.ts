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
import { CollabEvents } from "../src/collab/events.js";
import { CollabWorkspaces } from "../src/collab/workspace.js";
import { collabRoutes } from "../web/src/routes/collab.js";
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
  const operations = new CollabOperations(synapse, [libraryOperationOwner(library)]);
  const essential = new Essential(synapse, operations);
  const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
  const collabWorkspaces = new CollabWorkspaces(store, operations);
  const collabEvents = new CollabEvents(store.collab, collabWorkspaces);
  const context = { app: { essential, collabWorkspaces, collabEvents } } as any;
  const routes = [essentialRoutes(context), collabRoutes(context)];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, "http://localhost");
    try {
      for (const route of routes) {
        if ((await route(req, res, url, url.pathname.split("/").filter(Boolean), url.pathname, req.method!)) !== false) return;
      }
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
  it("publishes a Library edit over the existing web API without ModelFlare or chat", async () => {
    const f = await fixture();
    try {
      const base = f.base + "/collab/workspaces";
      const created = await fetch(base, { method: "POST" });
      expect(created.status).toBe(201);
      const root = base + "/" + (await created.json()).id;
      const attached = await fetch(`${root}/resources/${encodeURIComponent(f.asset.unitId)}`, { method: "PUT" });
      expect(attached.status).toBe(200);
      const { cursor } = await (await fetch(root + "/events")).json();
      const stream = await fetch(root + "/stream", {
        headers: { "last-event-id": String(cursor) }, signal: AbortSignal.timeout(5_000),
      });
      expect(stream.headers.get("content-type")).toContain("text/event-stream");
      const edited = await f.act({ kind: "asset.update", targetUnitId: f.asset.unitId,
        input: { patch: { name: "Shared scene" } } });
      expect(edited.status).toBe(200);
      const reader = stream.body!.getReader();
      try {
        const { value } = await reader.read();
        const chunk = new TextDecoder().decode(value);
        expect(chunk).toMatch(/^id: \d+\nevent: workspace.changed\n/);
        expect(chunk).not.toContain(f.asset.unitId);
      } finally {
        await reader.cancel();
      }
      const replay = await (await fetch(`${root}/events?after=${cursor}`)).json();
      expect(replay.events).toHaveLength(1);
    } finally {
      await f.close();
    }
  });

  it("renames a Library asset through CollabOperations", async () => {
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

  it("favorites a Library asset through CollabOperations", async () => {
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

  it("deletes a Library asset through CollabOperations", async () => {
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
