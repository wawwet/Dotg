import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Store } from "../src/meta/Store.js";
import { Meta } from "../src/meta/Meta.js";
import { Synapse } from "../src/synapse/Synapse.js";
import { DotgSynapse, codrawWorkspaceFile } from "../src/synapse/Integration.js";
import { Library } from "../src/library/Library.js";
import { Session } from "../src/session/session.js";
import { UserSkills } from "../src/skills/service.js";
import { CodrawProjects } from "../src/codraw/core/index.js";

const rootKit = path.resolve("src/codraw");
const python = (process.platform === "win32" ? ["py", "python"] : ["python3", "python"])
  .find(binary => spawnSync(binary, ["--version"], { encoding: "utf8" }).status === 0);

const cleanup: Array<() => void> = [];
afterEach(() => { for (const fn of cleanup.splice(0)) fn(); });

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-codraw-project-"));
  const store = new Store(":memory:");
  store.createBot({ id: "one", name: "One" });
  store.createBot({ id: "two", name: "Two" });
  const conversation = store.ensureConversation("one", "web", "console", "Studio");
  const workspace = (id: string) => path.join(root, "workspaces", id);
  const synapse = new Synapse(new Meta(store));
  const owner = new DotgSynapse(synapse, store, new UserSkills(root, store), workspace);
  const library = new Library(store, owner, path.join(root, "library"), workspace);
  const session = new Session(store, synapse);
  const projects = new CodrawProjects(session, library, workspace, () => rootKit);
  cleanup.push(() => { store.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, store, conversation, workspace, synapse, library, session, projects };
}

describe("Codraw project ownership", () => {
  it("accepts only files in a host-generated Codraw scope/project path", () => {
    const good = "codraw/" + "a".repeat(40) +
      "/12345678-1234-1234-1234-123456789abc/";
    expect(codrawWorkspaceFile(good + "STATE.md")).toBe(true);
    expect(codrawWorkspaceFile(good + "engine/scene.html")).toBe(true);
    expect(codrawWorkspaceFile(good + "review/round-1/strip.png")).toBe(true);
    for (const candidate of ["codraw/STATE.md", "media/codraw/test.md",
      good + "../outside.txt", good + "a/../../outside", good + "C:\\secret.txt",
      good + "folder//scene.html", good + "folder/<bad>.html"]) {
      expect(codrawWorkspaceFile(candidate), candidate).toBe(false);
    }
  });

  it("rejects invalid production scope before invoking Python or writing project files", async () => {
    const f = fixture();
    const a = { botId: "one", conversationId: f.conversation.id, title: "Film", mode: "quick" as const };
    await expect(f.projects.create({ ...a, botId: "two" })).rejects.toThrow("unavailable conversation");
    await expect(f.projects.create({ ...a, conversationId: "missing" })).rejects.toThrow("unavailable conversation");
    await expect(f.projects.create({ ...a, mode: "other" as any })).rejects.toThrow("invalid production mode");
    await expect(f.projects.create({ ...a, title: "   " })).rejects.toThrow("invalid title");
  });

  it.skipIf(!python)("creates Quick and Film production files exactly once under Library + Session, without copied tools or git", async () => {
    const f = fixture();
    const scoped = f.session.current("one", f.conversation.id);
    for (const mode of ["quick", "film"] as const) {
      const created = await f.projects.create({ botId: "one",
        conversationId: f.conversation.id, title: mode + " title", mode });
      const base = path.join(f.workspace("one"), created.path);
      expect(created.sessionId).toBe(scoped.id);
      expect(f.session.resources("one", f.conversation.id)
        .some(ref => ref.unitId === created.project.unitId)).toBe(true);
      expect(created.path).toMatch(/^codraw\/[0-9a-f]{40}\/[0-9a-f-]{36}$/);
      expect(fs.existsSync(path.join(base, "tools"))).toBe(false);
      expect(fs.existsSync(path.join(base, "AGENTS.md"))).toBe(false);
      expect(fs.existsSync(path.join(base, ".git"))).toBe(false);
      expect(fs.existsSync(path.join(base, "HANDOFF.md"))).toBe(false);
      expect(fs.existsSync(path.join(base, mode === "quick" ? "film.html" : "engine/index.html"))).toBe(true);
      const state = fs.readFileSync(path.join(base, "STATE.md"), "utf8");
      expect(state).toContain("Dotg Session owns conversation identity");
      expect(state).not.toContain("scripts/init_film.py . --update-tools");
      expect(f.library.getAsset(created.project.id)).toMatchObject({
        storage: "meta", kind: "scene", sourceUnitId: created.sourceUnitId,
        properties: { engine: "codraw", mode },
      });
      // The Library is general: the project asset is user-owned, not bot-owned.
      expect(f.library.getAsset(created.project.id)?.botId).toBe("user");
      expect(f.library.assetForUnit(created.sourceUnitId)?.storage).toBe("file");
    }
    const resources = f.session.resources("one", f.conversation.id);
    expect(resources).toHaveLength(6); // project, scene source, state for each
    // The shared catalog lists all six for every reader; there is no
    // per-bot total anymore.
    expect(f.library.listAssets({}).total).toBe(6);
    expect(() => f.session.resources("two", f.conversation.id)).toThrow("unavailable conversation");
  });

  it("keeps the source render helper at one location and uses the production cwd", () => {
    const script = fs.readFileSync(path.join(rootKit, "scripts", "make.py"), "utf8");
    expect(script).toContain('os.environ["CODRAW_PROJECT"]');
    expect(script).toContain('(Path.cwd() / "STATE.md").is_file()');
    const nativeTool = fs.readFileSync("dsh-runtime/plugins/amb-codraw.mjs", "utf8");
    const bridge = fs.readFileSync("src/agent/bridge.ts", "utf8");
    const manager = fs.readFileSync("src/agent/manager.ts", "utf8");
    expect(nativeTool).toContain("codraw_project");
    expect(nativeTool).toContain("/dsh/codraw");
    expect(bridge).toContain('url === "/dsh/codraw"');
    expect(manager).toContain("conversationForSession(runtimeSessionId)");
    expect(manager).toContain('permission === "readonly"');
    expect(manager).toContain('app.permissions.includes("workspace-write")');
  });

  it.skipIf(!python || process.platform === "win32")("rechecks file links and denies symlink substitutions", async () => {
    const f = fixture();
    const item = await f.projects.create({
      botId: "one", conversationId: f.conversation.id, title: "Guarded",
      mode: "quick",
    });
    const sourcePath = item.path + "/film.html";
    const original = path.join(f.workspace("one"), sourcePath);
    const replacement = path.join(f.root, "untrusted.html");
    fs.writeFileSync(replacement, "untrusted");
    fs.unlinkSync(original);
    fs.symlinkSync(replacement, original);
    expect(f.library.resolve(sourcePath, "one")).toBeUndefined();
    expect(f.library.assetForUnit(item.sourceUnitId)).toBeUndefined();
    expect(f.session.resources("one", f.conversation.id)
      .some(resource => resource.unitId === item.sourceUnitId)).toBe(false);
  });

  it.skipIf(!python)("keeps the original standalone initializer behavior when --dotg is absent", () => {
    const f = fixture();
    const folder = path.join(f.root, "standalone");
    const result = spawnSync(python!, [path.join(rootKit, "scripts", "init_film.py"),
      folder, "--quick", "--title", "Original"], { cwd: f.root, encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
    expect(fs.existsSync(path.join(folder, "tools", "make.py"))).toBe(true);
    expect(fs.existsSync(path.join(folder, "AGENTS.md"))).toBe(true);
    expect(fs.existsSync(path.join(folder, "film.html"))).toBe(true);
  });

  it.skipIf(!python)("prevents running the project scaffold outside the trusted workspace", () => {
    const f = fixture();
    const ws = f.workspace("one");
    fs.mkdirSync(ws, { recursive: true });
    const elsewhere = path.join(f.root, "escape");
    const result = spawnSync(python!, [
      path.join(rootKit, "scripts", "init_film.py"), elsewhere,
      "--dotg", "--workspace", ws, "--quick", "--title", "Denied",
    ], { cwd: f.root, encoding: "utf8" });
    expect(result.status).not.toBe(0);
    expect(fs.existsSync(elsewhere)).toBe(false);
  });
});
