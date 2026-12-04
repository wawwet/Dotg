import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse, synapseActor, userActor } from "../src/synapse/Integration.js";
import { UserSkills } from "../src/skills/service.js";
import { Library, libraryOperationOwner } from "../src/library/Library.js";
import { CollabOperations } from "../src/collab/operations.js";
import { Essential } from "../src/essential/index.js";
import { AppService } from "../src/composition/apps/service.js";
import { appsProvider } from "../src/composition/apps/provider.js";
import { ConnectionService } from "../src/composition/accounts/connections.js";
import { SecretsFile } from "../src/composition/apps/secrets.js";
import type { McpConnection } from "../src/composition/apps/types.js";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const fn of cleanup.splice(0)) fn(); });

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-essential-search-"));
  const workspace = (botId: string) => path.join(root, "workspaces", botId);
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const synapse = new Synapse(new Meta(store));
  const userSkills = new UserSkills(root, store);
  const refs = new DotgSynapse(synapse, store, userSkills, workspace);
  const library = new Library(store, refs, path.join(root, "library"), workspace);
  const operations = new CollabOperations(synapse, [libraryOperationOwner(library)]);
  const essential = new Essential(synapse, operations);
  const secrets = SecretsFile.at(root);
  const connections = new ConnectionService({ kv: store, fetch: () => undefined, secrets });
  const apps = new AppService({ kv: store, secrets, connections, fetch: () => undefined });
  synapse.registerProvider(appsProvider(apps));
  cleanup.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, store, synapse, library, essential, apps, userSkills,
    user: userActor(), one: synapseActor("one"), two: synapseActor("two") };
}

function writeSkillIndex(root: string, botId: string, skills: unknown[]) {
  const dir = path.join(root, "skills", botId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify({ revision: "r1", skills }));
}

function writeMineIndex(root: string, skills: unknown[]) {
  const dir = path.join(root, "my-skills");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify({ revision: "r2", skills }));
}

function addConnection(apps: AppService, partial: Partial<McpConnection> & { id: string }): McpConnection {
  const conn: McpConnection = {
    app: "notion", label: "Notion", identity: "acc-1", transport: "http",
    url: "https://mcp.notion.test", auth: "oauth", enabled: true,
    state: "connected", checkedAt: 0, tools: [], createdAt: 1, ...partial,
  };
  apps.store.put(conn, {});
  return conn;
}

describe("Essential global search finds everything, without Units", () => {
  it("finds connections, skills and library assets together", () => {
    const { root, library, essential, apps, one, user } = setup();
    writeSkillIndex(root, "one", [
      { name: "weekly-report", description: "Prepare weekly reports", digest: "d1", enabled: true, files: 1, bytes: 10 },
    ]);
    addConnection(apps, { id: "conn-notion", createdAt: 2 });
    const asset = library.createAsset("one", { name: "Scene", kind: "frame" });
    // The Library is general now: its assets are user-owned, so the owning
    // bot and the user actor both find them; apps and skills are visible to
    // any actor too.
    const all = essential.discover({}, one, "");
    const owners = all.map((r) => r.resource.owner);
    expect(owners).toContain("apps");
    expect(owners).toContain("skills");
    expect(owners).toContain("library");
    expect(all.map((r) => r.unitId)).toContain(asset.unitId);
    // The user actor finds the Library asset as well: global search no
    // longer depends on which bot owns the asset.
    const userAll = essential.discover({}, user, "");
    expect(userAll.map((r) => r.unitId)).toContain(asset.unitId);
    // The connection result carries its live state and no Unit exists for it.
    const conn = all.find((r) => r.resource.owner === "apps")!;
    expect(conn.display).toBe("connected");
    expect(conn.resource).toEqual({ owner: "apps", entityId: "conn-notion", kind: "connection" });
  });

  it("searches within one owner only", () => {
    const { root, essential, apps, user } = setup();
    writeSkillIndex(root, "one", [
      { name: "weekly-report", description: "Prepare weekly reports", digest: "d1", enabled: true, files: 1, bytes: 10 },
    ]);
    addConnection(apps, { id: "conn-notion" });
    expect(essential.discover({ owner: "apps" }, user, "").map((r) => r.resource.owner))
      .toEqual(["apps"]);
    expect(essential.discover({ owner: "skills" }, user, "weekly").map((r) => r.label))
      .toEqual(["weekly-report"]);
    expect(essential.discover({ owner: "apps" }, user, "weekly")).toHaveLength(0);
    expect(essential.discover({ owner: "no-such-owner" }, user, "")).toHaveLength(0);
  });

  it("finds a disabled skill so the user can enable it", () => {
    const { root, essential, user } = setup();
    writeSkillIndex(root, "one", [
      { name: "old-draft", description: "An old unused draft", digest: "d2", enabled: false, files: 1, bytes: 10 },
    ]);
    const found = essential.discover({ owner: "skills" }, user, "draft");
    expect(found.map((r) => r.label)).toEqual(["old-draft"]);
    expect(found[0].display).toBe("disabled");
  });

  it("finds a mine skill by the user", () => {
    const { root, essential, user } = setup();
    writeMineIndex(root, [{
      name: "my-reporter", title: "My reporter", description: "My own reporting skill",
      digest: "d3", example: "Report please", savedAt: 1, unverified: false, blocked: [],
      asks: [], kept: 0, apps: [], uses: [], createdAt: 1,
      savedBy: "one", savedByName: "One", bots: ["one"],
    }]);
    const found = essential.discover({}, user, "reporter");
    expect(found.map((r) => r.resource)).toContainEqual(
      { owner: "skills", entityId: "mine:my-reporter", kind: "skill" });
  });

  it("a bot sees only its own skills", () => {
    const { root, essential, one, two } = setup();
    writeSkillIndex(root, "one", [
      { name: "weekly-report", description: "Prepare weekly reports", digest: "d1", enabled: true, files: 1, bytes: 10 },
    ]);
    expect(essential.discover({ owner: "skills" }, one, "").map((r) => r.label))
      .toEqual(["weekly-report"]);
    expect(essential.discover({ owner: "skills" }, two, "")).toHaveLength(0);
  });

  it("CollabOperations still refuses provider-only references", () => {
    const { root, essential, apps, user } = setup();
    writeSkillIndex(root, "one", [
      { name: "weekly-report", description: "Prepare weekly reports", digest: "d1", enabled: true, files: 1, bytes: 10 },
    ]);
    addConnection(apps, { id: "conn-notion" });
    const found = essential.discover({}, user, "");
    expect(found.length).toBeGreaterThan(0);
    // Searchable, but not observable through CollabOperations: there is no Unit,
    // so resolve itself refuses before CollabOperations even sees the reference.
    for (const item of found.filter((r) => r.resource.owner !== "library"))
      expect(() => essential.observe(item.unitId, user)).toThrow("Synapse: unavailable reference");
  });
});
