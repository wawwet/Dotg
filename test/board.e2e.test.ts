import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { mockOpenAI } from "./helpers.js";

it("creates and moves free elements, resolves inline mentions, and attaches a real chat result to the board work", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-board-e2e-"));
  const model = await mockOpenAI({ key: "board-key", models: ["gpt-4o-mini"],
    reply: messages => JSON.stringify(messages).includes("Board test brief") ? "Board test result" : "Unexpected request" });
  const app = new App(loadConfig({ dataDir, env: {
    AMB_MAGPIE_BASE_URL: model.url + "/v1", AMB_MAGPIE_API_KEY: "board-key",
    AMB_UI_PORT: "0", AMB_AGENT: "off", AMB_DEFAULT_MODEL: "gpt-4o-mini",
  } }), { printQrToTerminal: false });
  try {
    await app.start();
    const base = app.web!.url.replace(/\/$/, "");
    for (const asset of ["/amb/static/board/board.js", "/amb/static/board/board.css"]) {
      expect((await fetch(base + asset)).status).toBe(404);
    }
    const api = async (route: string, body?: unknown) => {
      const r = await fetch(base + "/amb/api" + route, {
        method: body !== undefined ? "POST" : "GET",
        headers: body !== undefined ? { "content-type": "application/json" } : {},
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: r.status, value: await r.json() as any };
    };
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9V0AAAAASUVORK5CYII=", "base64");
    const upload = await fetch(base + "/amb/api/library/upload?name=Sunset.png", {
      method: "POST", headers: { "content-type": "application/octet-stream", "x-file-name": "Sunset.png" }, body: png,
    });
    expect(upload.status).toBe(201);
    const image = (await upload.json()).item;
    const created = await api("/boards", { name: "Spatial test", botId: "default" });
    expect(created.status).toBe(201);
    let board = created.value.board;
    const url = "/boards/" + encodeURIComponent(board.id);
    expect(board.work).toBeUndefined();
    const at = { x: 85, y: 90, width: 300, height: 150 };
    const mutation = async (op: string, body: object) => {
      const r = await api(url + "/" + op, { revision: board.revision, ...body });
      expect(r.status, JSON.stringify(r.value)).toBe(200);
      board = r.value.board;
    };
    await mutation("place", { unitId: image.unitId, bounds: at });
    const mention = (await api("/boards/mentions?bot=default&q=Sunset")).value.items.find((m: any) => m.unitId === image.unitId);
    expect(mention?.kind).toBe("image");
    await mutation("text", { botId: "default", bounds: { ...at, x: 430 }, text: "Board test brief " + mention.label,
      mentions: [{ unitId: mention.unitId, label: mention.label }] });
    const [picture, note] = board.elements;
    const textId = note.unitId;
    await mutation("move", { elements: [{ id: picture.id, x: 111, y: 122 }, { id: note.id, x: 456, y: 122 }] });
    expect((await api(url + "/move", { revision: 0, elements: [{ id: note.id, x: 0, y: 0 }] })).status).toBe(409);
    expect(board.elements.map((e: any) => [e.x, e.y])).toEqual([[111, 122], [456, 122]]);
    expect(board.elements[1].unitId).toBe(textId);
    expect(board.elements[1].asset.mentions[0].unitId).toBe(image.unitId);
    expect(model.calls).toHaveLength(0);

    await mutation("run", { botId: "default", selected: [picture.id, note.id], prompt: "Summarize the selection only." });
    expect(board.work.workId).toBeTruthy();
    expect(board.elements).toHaveLength(3);
    expect(board.elements[2].asset.mimeText).toBe("Board test result");
    expect(board.elements[2].x).toBeGreaterThan(456 + 300);
    expect(model.calls).toHaveLength(1);
    expect(JSON.stringify(model.calls[0].messages)).toContain(image.unitId);
    expect(JSON.stringify(model.calls[0].messages)).toContain("data:image/png;base64,");
    expect(app.session.hasResource("default", board.work.conversationId, board.elements[2].unitId)).toBe(true);
    expect(app.store.listMessages(board.work.conversationId, 10).at(-1)?.content).toBe("Board test result");
    expect((await api(url)).value.board).toEqual(board);
    const other = (await api("/boards", { name: "Second view", botId: "default" })).value.board;
    const second = await api("/boards/" + other.id + "/place", { revision: other.revision, unitId: textId, bounds: at });
    expect(second.value.board.elements[0].unitId).toBe(textId);
    expect(second.value.board.elements[0].x).toBe(85);
  } finally {
    await app.stop();
    await model.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
