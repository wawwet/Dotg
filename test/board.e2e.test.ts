import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { App } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { mockOpenAI } from "./helpers.js";

it("stores view positions separately from workspace elements and keeps inline references and bot results", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-board-e2e-"));
  let compositionId = "";
  const model = await mockOpenAI({ key: "board-key", models: ["gpt-4o-mini"],
    reply: messages => JSON.stringify(messages).includes("Show saved composition")
      ? "Board reference:\n\n```composition\n" + compositionId + "\n```"
      : JSON.stringify(messages).includes("Board test brief") ? "Board test result" : "Unexpected request" });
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
    const created = await api("/boards", { name: "Workspace test", botId: "default" });
    expect(created.status).toBe(201);
    let board = created.value.board;
    const url = "/boards/" + encodeURIComponent(board.id);
    expect(board.work).toBeUndefined();
    const mutation = async (op: string, body: object) => {
      const r = await api(url + "/" + op, { revision: board.revision, ...body });
      expect(r.status, JSON.stringify(r.value)).toBe(200);
      board = r.value.board;
    };
    await mutation("elements", { unitId: image.unitId, position: { x: 20, y: 45 } });
    const mention = (await api("/boards/mentions?bot=default&q=Sunset")).value.items.find((m: any) => m.unitId === image.unitId);
    expect(mention?.kind).toBe("image");
    await mutation("text", { botId: "default", text: "Board test brief " + mention.label,
      mentions: [{ unitId: mention.unitId, label: mention.label }] });
    const [picture, note] = board.elements;
    const textId = note.unitId;
    expect(board.positions[picture.id]).toEqual({ x: 20, y: 45 });
    await mutation("position", { elementId: picture.id, position: { x: -18200, y: 6150 } });
    expect(board.positions[picture.id]).toEqual({ x: -18200, y: 6150 });
    expect((await api(url + "/position", { revision: 0, elementId: picture.id, position: { x: 13, y: 33 } })).status).toBe(409);
    expect((await api(url + "/position", { revision: board.revision, elementId: picture.id, position: { x: "13", y: 33 } })).status).toBe(400);
    expect((await api(url + "/move", { revision: board.revision, elements: [{ id: picture.id, x: 111, y: 122 }] })).status).toBe(404);
    expect((await api(url + "/reorder", { revision: 0, order: [note.id, picture.id] })).status).toBe(409);
    expect((await api(url + "/reorder", { revision: board.revision, order: [note.id, note.id] })).status).toBe(400);
    expect((await api(url + "/reorder", { revision: board.revision, order: [note.id, randomUUID()] })).status).toBe(400);
    await mutation("reorder", { order: [note.id, picture.id] });
    expect(board.elements.map((e: any) => e.id)).toEqual([note.id, picture.id]);
    expect(board.positions[picture.id]).toEqual({ x: -18200, y: 6150 });
    expect(board.elements[0].unitId).toBe(textId);
    expect(board.elements[0].asset.mentions[0].unitId).toBe(image.unitId);
    expect(Object.keys(board.elements[0]).sort()).toEqual(["asset", "id", "unitId"]);
    expect(model.calls).toHaveLength(0);

    await mutation("run", { botId: "default", selected: [picture.id, note.id], prompt: "Summarize the selection only." });
    expect(board.work.workId).toBeTruthy();
    expect(board.elements).toHaveLength(3);
    expect(board.elements[2].asset.mimeText).toBe("Board test result");
    expect(Object.keys(board.elements[2]).sort()).toEqual(["asset", "id", "unitId"]);
    expect(model.calls).toHaveLength(1);
    expect(JSON.stringify(model.calls[0].messages)).toContain(image.unitId);
    expect(JSON.stringify(model.calls[0].messages)).toContain("data:image/png;base64,");
    expect(app.session.hasResource("default", board.work.conversationId, board.elements[2].unitId)).toBe(true);
    expect(app.store.listMessages(board.work.conversationId, 10).at(-1)?.content).toBe("Board test result");
    expect((await api(url)).value.board).toEqual(board);
    const save = (name: string, elements: object[]) => api("/library/assets?bot=default", { name, kind: "composition",
      composition: { version: 1, elements, relations: [], bindings: [], inputs: [], outputs: [] } });
    const child = await save("Nested frame", [
      { id: "title", kind: "text", source: { type: "literal", value: "نص مشترك" } },
    ]);
    expect(child.status).toBe(201);
    const parent = await save("Shared scene", [
      { id: "image", kind: "image", source: { type: "resource", id: image.unitId } },
      { id: "nested", kind: "frame", source: { type: "composition", id: child.value.item.unitId } },
      { id: "generator", kind: "tool", source: { type: "capability", id: "media:generate_video" } },
    ]);
    expect(parent.status).toBe(201);
    compositionId = parent.value.item.unitId;
    const preview = await api("/library/assets/" + encodeURIComponent(compositionId) + "/preview");
    expect(preview).toEqual({ status: 200, value: { preview: {
      unitId: compositionId, title: "Shared scene", items: [
        { kind: "image", label: image.name, assetId: image.id },
        { kind: "frame", label: "Nested frame", items: [{ kind: "text", label: "نص مشترك" }] },
      ],
    } } });
    expect((await api("/library/assets/" + encodeURIComponent(image.unitId) + "/preview")).status).toBe(404);
    const picker = await api("/boards/mentions?bot=default&q=Shared%20scene");
    expect(picker.value.items).toEqual(expect.arrayContaining([expect.objectContaining({ unitId: compositionId })]));
    await mutation("elements", { unitId: compositionId, position: { x: 10, y: 12 } });
    const placement = board.elements.at(-1);
    expect(placement).toMatchObject({ unitId: preview.value.preview.unitId, asset: { name: "Shared scene", kind: "composition" } });
    await mutation("run", { botId: "default", selected: [placement.id], prompt: "Show saved composition" });
    const reply = app.store.listMessages(board.work.conversationId, 20).at(-1)?.content;
    expect(reply).toBe("Board reference:\n\n```composition\n" + placement.unitId + "\n```");
    expect(app.library.getAsset(compositionId)?.revision).toBe(parent.value.item.revision);
    const oldLayout = [
      { id: randomUUID(), unitId: image.unitId, x: 20, y: 200, width: 300, height: 150 },
      { id: randomUUID(), unitId: textId, x: 400, y: 10, width: 300, height: 150 },
    ];
    const legacy = app.library.createAsset("default", { kind: "board", name: "Old board", properties: { layout: oldLayout } });
    const legacyUrl = "/boards/" + encodeURIComponent(legacy.unitId);
    const oldBoard = (await api(legacyUrl)).value.board;
    expect(oldBoard.elements.map((e: any) => e.id)).toEqual(oldLayout.map(e => e.id));
    expect(oldBoard.elements.map((e: any) => e.unitId)).toEqual([image.unitId, textId]);
    expect(oldBoard.elements[1].asset.mentions[0].unitId).toBe(image.unitId);
    expect(Object.keys(oldBoard.elements[0]).sort()).toEqual(["asset", "id", "unitId"]);
    const order = oldLayout.map(e => e.id).reverse();
    const reordered = await api(legacyUrl + "/reorder", { revision: oldBoard.revision, order });
    expect(reordered.status).toBe(200);
    expect(reordered.value.board.elements.map((e: any) => e.id)).toEqual(order);
    expect((await api(legacyUrl)).value.board).toEqual(reordered.value.board);
    expect(app.library.getAsset(legacy.id)?.properties.layout).toEqual(oldLayout);
  } finally {
    await app.stop();
    await model.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
