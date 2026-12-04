import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { ChatMessage, ModelClient } from "../src/llm/client.js";
import { userActor } from "../src/synapse/Integration.js";

describe("Colab read-side integration at the real web bot entry point", () => {
  it("gives only the explicitly linked work the latest authorized snapshot, without storing it in chat", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-colab-agent-"));
    const prompts: ChatMessage[][] = [];
    const models: ModelClient = {
      listModels: async () => ["local-test"],
      streamChat: async request => {
        prompts.push(structuredClone(request.messages));
        return "Done.";
      },
    };
    const app = new App(loadConfig({
      dataDir, env: {
        AMB_MAGPIE_BASE_URL: "http://127.0.0.1:9/v1", AMB_MAGPIE_API_KEY: "test",
        AMB_UI_PORT: "0", AMB_AGENT: "off", AMB_WEIXIN_API_BASE: "http://127.0.0.1:9",
      },
    }), { models, fileLog: false, printQrToTerminal: false });
    try {
      await app.start();
      app.store.createBot({ id: "second", name: "Second" });
      const primary = app.store.ensureConversation("default", "web", "console");
      const secondary = app.store.ensureConversation("second", "web", "console");
      const unrelated = app.store.ensureConversation("default", "web", "other");
      const external = app.store.ensureConversation("default", "feishu", "outside");
      const resource = app.library.createAsset("default", { kind: "frame", name: "Shared scene" });
      const privateId = "r:owner-only-context";
      app.synapse.registerProvider({
        owner: "test-private",
        exists: id => id === "owner-only",
        canRead: actorId => actorId === "user",
        canWrite: actorId => actorId === "user",
      });
      app.synapse.registerResource(privateId, "user", {
        owner: "test-private", entityId: "owner-only", kind: "note",
      }, userActor());
      const base = app.web!.url.replace(/\/$/, "") + "/amb/api";
      const api = (route: string, method = "GET", text?: string) => fetch(base + route, {
        method,
        ...(["POST", "PUT"].includes(method)
          ? { headers: { "content-type": "application/json" }, body: JSON.stringify(text ? { text } : {}) }
          : {}),
      });
      const workspaceBase = "/collab/workspaces";
      const { id } = await (await api(workspaceBase, "POST")).json();
      const workspace = workspaceBase + "/" + id;
      const link = (conversationId: string, method = "PUT") =>
        api(workspace + "/sessions/" + encodeURIComponent(conversationId), method);
      expect((await link(primary.id)).status).toBe(404);
      expect((await api(workspace + "/members/default", "PUT")).status).toBe(200);
      expect((await api(workspace + "/members/second", "PUT")).status).toBe(200);
      expect((await link(external.id)).status).toBe(404);
      expect((await link(primary.id)).status).toBe(200);
      expect((await link(secondary.id)).status).toBe(200);
      expect((await api(workspace + "/resources/" + encodeURIComponent(resource.unitId), "PUT")).status).toBe(200);
      expect((await api(workspace + "/resources/" + encodeURIComponent(privateId), "PUT")).status).toBe(200);

      const run = async (botId: string, text: string) => {
        const stream = await api(`/bots/${botId}/chat/stream`, "POST", text);
        expect(stream.status).toBe(200);
        expect(await stream.text()).toContain("event: done");
        return String(prompts.at(-1)?.at(-1)?.content);
      };
      const first = await run("default", "Read the current context");
      expect(first).toContain(resource.unitId);
      expect(first).not.toContain(privateId);
      expect(first).toContain(`"revision":${resource.revision}`);
      expect(app.store.listMessages(primary.id).find(message => message.role === "user")?.content)
        .toBe("Read the current context");
      expect(app.collabWorkspaces.botContext(app.session, "default", unrelated.id)).toBe("");

      const user = userActor();
      await app.operations.apply({ targetUnitId: resource.unitId, kind: "asset.update",
        expectedRevision: resource.revision!, input: { patch: { name: "Updated scene" } } }, user);
      const second = await run("second", "Read the updated context");
      expect(second).toContain(`"revision":${resource.revision! + 1}`);
      expect(second).not.toContain(privateId);
      expect((await api(workspace + "/members/default", "DELETE")).status).toBe(200);
      expect((await api(workspace + "/members/default", "PUT")).status).toBe(200);
      expect(await run("default", "No longer linked")).not.toContain(resource.unitId);
      expect((await link(secondary.id, "DELETE")).status).toBe(200);
      expect(await run("second", "No longer linked either")).not.toContain(resource.unitId);
      expect((await link(primary.id)).status).toBe(200);
      app.store.archiveSegment(primary.id, "previous-runtime", "manual", "");
      expect(await run("default", "This is new work")).not.toContain(resource.unitId);
    } finally {
      await app.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
