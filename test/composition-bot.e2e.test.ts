import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { mockOpenAI, until } from "./helpers.js";

const persona = "Say the unique composition greeting: sunbeam-57";
const definition = (model: string, tool?: string) => ({
  version: 1, bindings: [], inputs: [], outputs: [],
  elements: [
    { id: "agent", kind: "bot", source: { type: "literal", value: null } },
    { id: "persona", kind: "text", source: { type: "literal", value: persona } },
    { id: "chat-model", kind: "model", source: { type: "literal", value: model } },
    ...(tool ? [{ id: "lookup", kind: "tool", source: { type: "capability", id: tool } }] : []),
  ],
  relations: [
    { from: "agent", to: "persona", role: "instructions" },
    { from: "agent", to: "chat-model", role: "model" },
    ...(tool ? [{ from: "agent", to: "lookup", role: "tool" }] : []),
  ],
});

it("publishes a saved bot composition and routes an actual @mention using its model and instructions", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-composition-bot-"));
  const llm = await mockOpenAI({ key: "mock-key", models: ["fallback-model", "recipe-model"],
    reply: (messages, model) => {
      if (model === "recipe-model" && messages.some(m => m.role === "system" && m.content.includes(persona)))
        return "sunbeam-57";
      return "legacy";
    } });
  const cfg = loadConfig({ dataDir: root, env: { AMB_MAGPIE_BASE_URL: llm.url + "/v1",
    AMB_MAGPIE_API_KEY: "mock-key", AMB_UI_PORT: "0", AMB_AGENT: "off" } });
  const app = new App(cfg, { printQrToTerminal: false });
  try {
    await app.start();
    const base = app.web!.url.replace(/\/$/, "") + "/amb/api";
    const request = async (route: string, body?: unknown, method = body === undefined ? "GET" : "POST") => {
      const resp = await fetch(base + route, { method, headers: body !== undefined ? { "content-type": "application/json" } : {},
        body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: resp.status, json: await resp.json() as any };
    };
    const save = async (model: string, tool?: string) => {
      const d = await request("/library/assets?bot=default", {
        name: "Composition bot definition", kind: "composition", composition: definition(model, tool),
      });
      expect(d.status).toBe(201);
      return d.json.item.unitId as string;
    };
    const publish = (name: string, unitId: string) => request("/bots/from-composition", { name, unitId });
    expect((await publish("bad-model", await save("missing-model"))).status).toBe(400);
    expect((await publish("bad-tool", await save("recipe-model", "apps:write"))).status).toBe(400);
    expect(app.store.listBots().map(b => b.name)).not.toContain("bad-tool");

    const unitId = await save("recipe-model", "library:read");
    const published = await publish("dotg-test", unitId);
    expect(published.status).toBe(201);
    expect(published.json.bot).toMatchObject({ name: "dotg-test", compositionUnitId: unitId });
    const id: string = published.json.bot.id;
    expect(app.store.getBot(id)).toMatchObject({ systemPrompt: "", defaultModel: "" });
    expect((await request("/bots/" + id)).json.bot).toMatchObject({ systemPrompt: persona, defaultModel: "recipe-model" });
    expect(() => app.library.deleteAsset(unitId, app.library.getAsset(unitId)!.revision!)).toThrow(/unpublish/);
    expect((await publish("second-alias", unitId)).status).toBe(409);
    expect((await request("/bots/" + id, { systemPrompt: "overwrite" }, "PUT")).status).toBe(409);
    expect((await request("/bots/" + id + "/settings", { permission: "full" }, "PUT")).status).toBe(409);

    const group = (await request("/groups", { members: ["default", id] })).json.group.id;
    expect((await request(`/groups/${group}/model/${id}`, { model: "fallback-model" }, "PUT")).status).toBe(409);
    const stale = app.store.ensureConversation(id, "web", `group:${group}`, "", "group");
    app.store.setConversationModel(stale.id, "fallback-model");
    expect((await request(`/groups/${group}/messages`, { text: "@dotg-test hello" })).status).toBe(200);
    await until(async () => !(await request("/groups/" + group)).json.group.running);
    expect((await request("/groups/" + group)).json.messages).toMatchObject([
      { role: "user" }, { role: "assistant", botId: id, content: "sunbeam-57" },
    ]);
    expect(llm.calls).toHaveLength(1);
    expect(llm.calls[0].model).toBe("recipe-model");

    // The existing host prompt and authenticated bridge consume the same definition.
    const host = app.agent.host(id);
    host.syncPrompt(true);
    expect(fs.readFileSync(host.promptFile, "utf8")).toContain(persona);
    await app.agent.bridge.start();
    const chat = app.store.ensureConversation(id, "web", "bridge-test");
    app.store.setAgentSession(chat.id, id, "composition-library-test");
    const libraryCall = async (botId: string, sessionId: string, op: string) => {
      const res = await fetch(app.agent.bridge.url + "/dsh/library", { method: "POST",
        headers: { authorization: "Bearer " + app.agent.bridge.token, "content-type": "application/json" },
        body: JSON.stringify({ botId, sessionId, op, args: { id: unitId } }) });
      return res.json() as Promise<{ error?: string; text?: string }>;
    };
    const library = await libraryCall(id, "composition-library-test", "asset");
    expect(JSON.parse(library.text!).composition).toEqual(definition("recipe-model", "library:read"));
    expect((await libraryCall(id, "composition-library-test", "create_component")).error).toMatch(/not available/);
    const plain = await publish("dotg-no-tools", await save("recipe-model"));
    app.agent.host(plain.json.bot.id);
    const other = app.store.ensureConversation(plain.json.bot.id, "web", "bridge-test");
    app.store.setAgentSession(other.id, plain.json.bot.id, "composition-no-tools");
    expect((await libraryCall(plain.json.bot.id, "composition-no-tools", "asset")).error).toMatch(/not available/);
    expect((await libraryCall(id, "composition-no-tools", "asset")).error).toMatch(/not authorized/);
  } finally {
    await app.stop();
    await llm.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
