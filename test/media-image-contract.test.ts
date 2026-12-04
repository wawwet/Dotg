import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MediaService, type MediaModel } from "../src/composition/media/index.js";
import { MediaJournal, mediaFingerprint } from "../src/composition/media/journal.js";
import { IMAGE_SERVICE_CAPABILITIES, imageModelCapabilities, validateImageRequest } from "../src/composition/media/image.js";

const image: MediaModel = {
  id: "image-test", kind: "image", route: "images", requiresReference: false, price: "", priority: 1,
  options: { sizes: ["512x512", "1024x1024"], ratios: ["1:1", "16:9"], max_references: 2 },
};
const gemini: MediaModel = { ...image, id: "gemini-test", route: "gemini", options: undefined };

describe("reusable image contract", () => {
  it("separates service abilities from each model's declared and unknown capabilities", () => {
    expect(IMAGE_SERVICE_CAPABILITIES.operations).toEqual(["generate", "edit"]);
    expect(imageModelCapabilities(image)).toMatchObject({
      id: "image-test", route: "images", declared: { sizes: ["512x512", "1024x1024"], maxReferences: 2 },
    });
    expect(imageModelCapabilities(gemini).declared.sizes).toBeUndefined();
    expect(imageModelCapabilities(image).edits).toBeUndefined();
    expect(imageModelCapabilities({ ...image, options: { supports_edits: false } }).edits).toBe(false);
  });

  it("validates declared limits without excluding opaque vendor fields or incomplete catalogs", () => {
    expect(() => validateImageRequest({ prompt: "a", size: "2048x2048" }, image)).toThrow(/size/);
    expect(() => validateImageRequest({ prompt: "a", size: "not-a-size" }, image)).toThrow(/size/);
    expect(() => validateImageRequest({ prompt: "a", body: {} }, image, { ratio: "3:2" })).toThrow(/ratio/);
    expect(() => validateImageRequest({ prompt: "a" }, { ...image, requiresReference: true })).toThrow(/参考素材/);
    expect(() => validateImageRequest({ prompt: "a", endpoint: "edits" }, gemini)).toThrow(/edits/);
    expect(() => validateImageRequest({ prompt: "a" }, image, { reference_images: ["a", "b", "c"] })).toThrow(/参考图/);
    expect(() => validateImageRequest({ prompt: "a", size: "4096x4096" }, { ...image, options: undefined })).not.toThrow();
    expect(() => validateImageRequest({ prompt: "a", body: {} }, image, { secret_vendor_field: 42, custom: { mode: "new" } })).not.toThrow();
    expect(() => validateImageRequest({ prompt: "a", body: {} }, image, { reference_images: ["a", "b"], vendor_flag: true })).not.toThrow();
  });
});

describe("image service compatibility without billable requests", () => {
  let workspace: string;
  beforeEach(() => { workspace = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-image-contract-")); });
  afterEach(() => fs.rmSync(workspace, { recursive: true, force: true }));

  const make = (fetchImpl: typeof fetch, extra: { pricingUrl?: () => string } = {}) =>
    new MediaService({
      baseUrl: () => "https://example.invalid/v1",
      keyFor: () => "mock-key",
      headers: () => ({}),
      workspace: () => workspace,
      libraryRoot: workspace,
      fetchImpl,
      lookupSaved: (_bot, relative) => ({ libraryId: "library:" + relative, unitId: "synapse:" + relative }),
      ...extra,
    });

  it("exposes available model capabilities and validates before a provider POST", async () => {
    let posts = 0;
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url) === "https://catalog.invalid") return Response.json({ data: [
        { model_name: image.id, media_options: { image: image.options } },
        { model_name: gemini.id },
      ] });
      if (init?.method === "GET") return Response.json({ data: [
        { id: image.id, kind: "image", image_route: "images" },
        { id: gemini.id, kind: "image", image_route: "gemini-generate-content" },
      ] });
      posts++;
      throw new Error("provider must not be called");
    }) as typeof fetch;
    const media = make(fetcher, { pricingUrl: () => "https://catalog.invalid" });
    const caps = await media.imageCapabilities("bot");
    expect(caps.service).toBe(IMAGE_SERVICE_CAPABILITIES);
    expect(caps.models).toHaveLength(2);
    expect(caps.models.find(m => m.id === image.id)?.declared.sizes).toEqual(["512x512", "1024x1024"]);
    expect(caps.models.find(m => m.id === gemini.id)?.declared.sizes).toBeUndefined();
    await expect(media.prepare("bot", "image", { prompt: "fox", model: image.id, size: "2048x2048" })).rejects.toThrow(/size/);
    await expect(media.execute("bot", image, { prompt: "fox", size: "2048x2048" })).rejects.toThrow(/size/);
    expect(posts).toBe(0);
  });

  it("preserves text, structured refs, bytes, model and idempotent image receipts", async () => {
    let posts = 0;
    const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts++;
        return Response.json({ data: [{ b64_json: Buffer.from("image bytes").toString("base64") }] });
      }
      throw new Error("unexpected call");
    }) as typeof fetch;
    const media = make(fetcher);
    const args = { prompt: "Fox", model: image.id, request_id: "fox-1", size: "512x512" };
    const out = await media.executeImageResult("bot", image, args);
    expect(out).toMatchObject({ kind: "image", model: image.id, files: [{
      kind: "image", mimeType: "image/png", bytes: 11,
    }] });
    expect(out.files[0].path).toMatch(/^media\/image-.*\.png$/);
    expect(out.files[0].libraryId).toContain(out.files[0].path);
    expect(out.files[0].unitId).toContain(out.files[0].path);
    expect(out.text).toContain(out.files[0].path);
    expect(await media.execute("bot", image, args)).toBe(out.text);
    expect(await make(fetcher).recoverImageResult("bot", args)).toEqual(out);
    expect(posts).toBe(1);
    const journal = fs.readFileSync(path.join(workspace, "media", ".jobs", "fox-1.json"), "utf8");
    expect(journal).not.toContain("mock-key");
    expect(journal).not.toContain("Fox");
    fs.unlinkSync(path.join(workspace, out.files[0].path));
    await expect(make(fetcher).recoverImageResult("bot", args)).rejects.toThrow(/已丢失/);
    expect(posts).toBe(1);
  });

  it("keeps original vendor body and both reference encodings when editing", async () => {
    fs.mkdirSync(path.join(workspace, "media"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "media", "original.png"), "reference");
    const seen: Array<{ url: string; request: Record<string, unknown> }> = [];
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), request: JSON.parse(String(init?.body)) });
      return Response.json({ data: [{ b64_json: Buffer.from("edited").toString("base64") }] });
    }) as typeof fetch;
    const body = { prompt: "edit", image: "workspace:media/original.png",
      native: { inline: "workspace-base64:media/original.png", other_setting: { value: 7 } } };
    const media = make(fetcher);
    const out = await media.executeImageResult("bot", image, { prompt: "edit", endpoint: "edits", body: JSON.stringify(body) });
    expect(out.files).toHaveLength(1);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toMatch(/\/images\/edits$/);
    expect(seen[0].request).toMatchObject({ model: image.id, native: { other_setting: { value: 7 } } });
    expect(seen[0].request.image).toBe("data:image/png;base64," + Buffer.from("reference").toString("base64"));
    expect((seen[0].request.native as Record<string, unknown>).inline).toBe(Buffer.from("reference").toString("base64"));
    expect(body.image).toBe("workspace:media/original.png");
  });

  it("reads legacy text-only receipts without regeneration", async () => {
    const legacy = "已用 image-test 生成 1 张图片，保存在工作区：media/image-old.png。要发给用户，请用 present 工具交付这些文件。";
    fs.mkdirSync(path.join(workspace, "media"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "media", "image-old.png"), "old data");
    new MediaJournal(workspace, "legacy").write({
      fingerprint: mediaFingerprint(["image", image.id, "https://example.invalid/v1", "Old", undefined, undefined, undefined, undefined]),
      kind: "image", model: image.id, baseUrl: "https://example.invalid/v1", status: "done", result: legacy, updatedAt: "",
    });
    const fetcher = (async () => { throw new Error("no provider requests on recovery"); }) as typeof fetch;
    const out = await make(fetcher).recoverImageResult("bot", { prompt: "Old", model: image.id, request_id: "legacy" });
    expect(out).toMatchObject({ text: legacy, model: image.id, files: [{ path: "media/image-old.png", bytes: 8 }] });
    expect(await make(fetcher).recover("bot", "image", { prompt: "Old", model: image.id, request_id: "legacy" })).toBe(legacy);
  });

  it("retains Gemini generateContent handling and plain-text execute", async () => {
    let request: unknown;
    const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
      request = JSON.parse(String(init?.body));
      return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/webp", data: Buffer.from("webp").toString("base64") } }] } }] });
    }) as typeof fetch;
    const media = make(fetcher);
    const text = await media.execute("bot", gemini, { prompt: "Bird" });
    expect(text).toContain("media/image-");
    expect(request).toEqual({ contents: [{ role: "user", parts: [{ text: "Bird" }] }] });
  });
});
