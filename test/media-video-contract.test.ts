import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MediaService, type MediaModel } from "../src/composition/media/index.js";
import { MediaJournal, mediaFingerprint } from "../src/composition/media/journal.js";
import {
  VIDEO_SERVICE_CAPABILITIES, videoModelCapabilities, validateVideoRequest, videoJobSnapshot,
} from "../src/composition/media/video.js";

const model: MediaModel = {
  id: "video-test", kind: "video", route: "videos", requiresReference: false, price: "", priority: 1,
  options: { seconds: [4, 8], resolutions: ["720p", "1080p"], ratios: ["16:9", "9:16"],
    frame_rates: [24, 30], generation_modes: ["text-to-video", "image-to-video"],
    reference_media: ["image"], max_references: 2, supports_audio: true, supports_first_frame: true },
};
const unknown: MediaModel = { ...model, id: "video-unknown", options: undefined };

describe("reusable video contract", () => {
  it("separates actual per-model declarations from service capabilities", () => {
    expect(VIDEO_SERVICE_CAPABILITIES.job).toContain("processing");
    expect(VIDEO_SERVICE_CAPABILITIES.storage).toBe("existing-library-and-synapse");
    expect(videoModelCapabilities(model)).toMatchObject({
      id: model.id, route: "videos", declared: {
        seconds: [4, 8], resolutions: ["720p", "1080p"], ratios: ["16:9", "9:16"],
        fps: [24, 30], modes: ["text-to-video", "image-to-video"],
        maxReferences: 2, audio: true, firstFrame: true,
      },
    });
    expect(videoModelCapabilities(unknown).declared).toEqual({});
  });

  it("validates only explicit constraints and leaves undocumented vendor fields intact", () => {
    expect(() => validateVideoRequest({ prompt: "Fox", seconds: 5 }, model)).toThrow(/seconds/);
    expect(() => validateVideoRequest({ prompt: "Fox", seconds: 0 }, unknown)).toThrow(/seconds/);
    expect(() => validateVideoRequest({ prompt: "Fox", size: "abc" }, unknown)).toThrow(/size/);
    expect(() => validateVideoRequest({ prompt: "Fox" }, { ...model, requiresReference: true })).toThrow(/参考素材/);
    expect(() => validateVideoRequest({ prompt: "Fox" }, model, { resolution: "4k" })).toThrow(/resolution/);
    expect(() => validateVideoRequest({ prompt: "Fox" }, model, { fps: 60 })).toThrow(/fps/);
    expect(() => validateVideoRequest({ prompt: "Fox" }, model, { mode: "video-to-video" })).toThrow(/mode/);
    expect(() => validateVideoRequest({ prompt: "Fox" }, model, { reference_images: ["a", "b"], reference_videos: ["c"] })).toThrow(/参考素材/);
    expect(() => validateVideoRequest({ prompt: "Fox" }, model, { vendor_video: { action: "extend" }, resolution: "720p" })).not.toThrow();
    expect(() => validateVideoRequest({ prompt: "Fox" }, unknown, {
      duration: "17s", image: "workspace:media/a.png", mode: "video-to-video",
      last_frame: "workspace:media/b.png", generate_audio: true, fps: 120,
    })).not.toThrow();
    expect(() => validateVideoRequest({ prompt: "Fox" }, { ...model, options: { supports_audio: false } },
      { generate_audio: true })).toThrow(/音频/);
  });

  it("projects existing journal states without confusing submission with completion", () => {
    const base = { kind: "video" as const, model: "v", fingerprint: "f", baseUrl: "b", updatedAt: "now" };
    expect(videoJobSnapshot({ ...base, status: "submitting" }).state).toBe("submitting");
    expect(videoJobSnapshot({ ...base, status: "pending", taskId: "job" }).state).toBe("pending");
    expect(videoJobSnapshot({ ...base, status: "pending", video: { providerStatus: "in_progress", progress: 20 } }))
      .toMatchObject({ state: "processing", progress: 20 });
    expect(videoJobSnapshot({ ...base, status: "pending", video: { providerStatus: "completed" } }).state).toBe("completed");
    expect(videoJobSnapshot({ ...base, status: "done" }).state).toBe("saved");
    expect(videoJobSnapshot({ ...base, status: "failed" }).state).toBe("failed");
  });
});

describe("video service on the existing provider and journal paths", () => {
  let workspace: string;
  const saved: string[] = [];
  beforeEach(() => { workspace = fs.mkdtempSync(path.join(os.tmpdir(), "dotg-video-contract-")); saved.length = 0; });
  afterEach(() => fs.rmSync(workspace, { recursive: true, force: true }));

  const make = (fetchImpl: typeof fetch, pricingUrl?: () => string) =>
    new MediaService({
      baseUrl: () => "https://mock.invalid/v1", keyFor: () => "mock-secret", headers: () => ({}),
      workspace: () => workspace, libraryRoot: workspace, fetchImpl, pollMs: 1, videoTimeoutMs: 3,
      onSaved: (_bot, _kind, file) => saved.push(file),
      lookupSaved: (_bot, file) => ({ libraryId: "library:" + file, unitId: "synapse:" + file }),
      ...(pricingUrl ? { pricingUrl } : {}),
    });

  it("reports authorized capabilities and rejects bad model options before billable POST", async () => {
    let posts = 0;
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url) === "https://catalog.invalid") return Response.json({ data: [
        { model_name: model.id, media_options: { video: model.options } },
        { model_name: unknown.id },
      ] });
      if (init?.method === "GET") return Response.json({ data: [
        { id: model.id, kind: "video" }, { id: unknown.id, kind: "video" },
      ] });
      posts++;
      throw new Error("unexpected paid POST");
    }) as typeof fetch;
    const media = make(fetcher, () => "https://catalog.invalid");
    const caps = await media.videoCapabilities("bot");
    expect(caps.service).toBe(VIDEO_SERVICE_CAPABILITIES);
    expect(caps.models.find(c => c.id === model.id)?.declared.seconds).toEqual([4, 8]);
    expect(caps.models.find(c => c.id === unknown.id)?.declared.seconds).toBeUndefined();
    await expect(media.prepare("bot", "video", { prompt: "Fox", model: model.id, seconds: 6 }))
      .rejects.toThrow(/seconds/);
    await expect(media.execute("bot", model, { prompt: "Fox", seconds: 6 }))
      .rejects.toThrow(/seconds/);
    expect(posts).toBe(0);
  });

  it("returns structured files, trusted provider metadata and text, and recovers without another POST", async () => {
    let posts = 0, downloads = 0;
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") { posts++; return Response.json({ id: "original-job" }); }
      if (String(url).endsWith("/content")) {
        downloads++;
        return new Response("real bytes", { headers: { "content-type": "video/webm" } });
      }
      return Response.json({ status: "completed", duration_seconds: 8, resolution: "720p", fps: 24, progress: 100 });
    }) as typeof fetch;
    const args = { prompt: "Ocean", request_id: "video-once", model: model.id, seconds: 8 };
    const media = make(fetcher);
    const result = await media.executeVideoResult("bot", model, args);
    expect(result).toMatchObject({
      kind: "video", model: model.id, status: "saved", taskId: "original-job",
      files: [{ kind: "video", mimeType: "video/webm", bytes: 10, durationSeconds: 8, resolution: "720p", fps: 24 }],
    });
    expect(result.files[0].path).toMatch(/^media\/video-.*\.webm$/);
    expect(result.files[0].libraryId).toContain(result.files[0].path);
    expect(result.files[0].unitId).toContain(result.files[0].path);
    expect(result.text).toContain(result.files[0].path);
    expect(media.videoJob("bot", args)).toMatchObject({ state: "saved", taskId: "original-job", progress: 100 });
    expect(await make(fetcher).recoverVideoResult("bot", args)).toEqual(result);
    expect(await media.execute("bot", model, args)).toBe(result.text);
    expect(posts).toBe(1);
    expect(downloads).toBe(1);
    expect(saved).toEqual([result.files[0].path]);
    const receipt = fs.readFileSync(path.join(workspace, "media", ".jobs", "video-once.json"), "utf8");
    expect(receipt).not.toContain("mock-secret");
    expect(receipt).not.toContain("Ocean");
  });

  it("preserves nested frame references and vendor body unchanged, including base64 encoding", async () => {
    fs.mkdirSync(path.join(workspace, "media"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "media", "first.png"), "frame data");
    fs.writeFileSync(path.join(workspace, "media", "last.jpg"), "last data");
    fs.writeFileSync(path.join(workspace, "media", "clip.mp4"), "video reference");
    let received: Record<string, unknown> | undefined;
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") {
        received = JSON.parse(String(init.body));
        return Response.json({ id: "reference-job" });
      }
      if (String(url).endsWith("/content")) return new Response("output", { headers: { "content-type": "video/mp4" } });
      return Response.json({ status: "succeeded" });
    }) as typeof fetch;
    const body = { prompt: "Animate", first_frame: "workspace:media/first.png",
      last_frame: "workspace-base64:media/last.jpg",
      provider: { ref: "workspace:media/clip.mp4", custom_motion: { x: 2 } } };
    const result = await make(fetcher).executeVideoResult("bot", unknown, { prompt: "Animate", body: JSON.stringify(body) });
    expect(result.files[0]).toMatchObject({ kind: "video", bytes: 6 });
    expect(received).toMatchObject({ model: unknown.id, provider: { custom_motion: { x: 2 } } });
    expect(received?.first_frame).toBe("data:image/png;base64," + Buffer.from("frame data").toString("base64"));
    expect(received?.last_frame).toBe(Buffer.from("last data").toString("base64"));
    expect((received?.provider as Record<string, unknown>).ref).toBe("data:video/mp4;base64," + Buffer.from("video reference").toString("base64"));
    expect(body.first_frame).toBe("workspace:media/first.png");
  });

  it("exposes processing status and safely resumes an existing job after a timeout", async () => {
    let ready = false, posts = 0, downloads = 0;
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === "POST") { posts++; return Response.json({ id: "pending-job" }); }
      if (String(url).endsWith("/content")) { downloads++; return new Response("done", { headers: { "content-type": "video/mp4" } }); }
      return Response.json({ status: ready ? "succeeded" : "in_progress", progress: ready ? 100 : 10 });
    }) as typeof fetch;
    const args = { prompt: "Waves", model: model.id, request_id: "pending-job", seconds: 4 };
    await expect(make(fetcher).execute("bot", model, args)).rejects.toThrow(/相同 request_id/);
    const before = make(fetcher).videoJob("bot", args);
    expect(before).toMatchObject({ state: "processing", taskId: "pending-job", progress: 10 });
    ready = true;
    const result = await make(fetcher).recoverVideoResult("bot", args);
    expect(result).toMatchObject({ status: "saved", taskId: "pending-job" });
    expect(posts).toBe(1);
    expect(downloads).toBe(1);
    fs.unlinkSync(path.join(workspace, result!.files[0].path));
    expect(make(fetcher).videoJob("bot", args)?.state).toBe("completed");
    const redownload = await make(fetcher).recoverVideoResult("bot", args);
    expect(redownload?.status).toBe("saved");
    expect(posts).toBe(1);
    expect(downloads).toBe(2);
  });

  it("blocks an ambiguous submission and changed request_id inputs from another POST", async () => {
    let posts = 0;
    const fetcher = (async () => { posts++; throw new Error("provider connection lost"); }) as typeof fetch;
    const args = { prompt: "City", model: model.id, request_id: "ambiguous-video" };
    await expect(make(fetcher).executeVideoResult("bot", model, args)).rejects.toThrow("provider connection lost");
    expect(make(fetcher).videoJob("bot", args)?.state).toBe("submitting");
    await expect(make(fetcher).executeVideoResult("bot", model, args)).rejects.toThrow(/结果未知/);
    expect(() => make(fetcher).videoJob("bot", { ...args, prompt: "Other" })).toThrow(/不同/);
    expect(posts).toBe(1);
  });

  it("reuses a legacy video before applying newly published model limits", async () => {
    fs.mkdirSync(path.join(workspace, "media"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "media", "video-previous.mp4"), "original");
    const text = "已用 video-test 生成视频，保存在工作区：media/video-previous.mp4。要发给用户，请用 present 工具交付这个文件。";
    const args = { prompt: "Previous", request_id: "previous-video", model: model.id, seconds: 5 };
    new MediaJournal(workspace, args.request_id).write({
      fingerprint: mediaFingerprint(["video", model.id, "https://mock.invalid/v1", "Previous", undefined, undefined, undefined, 5]),
      kind: "video", model: model.id, baseUrl: "https://mock.invalid/v1", status: "done",
      result: text, updatedAt: "",
    });
    const noNetwork = (async () => { throw new Error("legacy result must not be regenerated"); }) as typeof fetch;
    expect((await make(noNetwork).executeVideoResult("bot", model, args)).text).toBe(text);
  });

  it("does not confuse the 20 MB input-reference limit with saved video output sizes", async () => {
    fs.mkdirSync(path.join(workspace, "media"), { recursive: true });
    const file = "media/video-large.mp4";
    const bytes = 20 * 1024 * 1024 + 1;
    fs.writeFileSync(path.join(workspace, file), Buffer.alloc(bytes, 1));
    const text = "已用 video-test 生成视频，保存在工作区：media/video-large.mp4。要发给用户，请用 present 工具交付这个文件。";
    new MediaJournal(workspace, "large-video").write({
      fingerprint: mediaFingerprint(["video", model.id, "https://mock.invalid/v1", "Large", undefined, undefined, undefined, undefined]),
      kind: "video", model: model.id, baseUrl: "https://mock.invalid/v1", status: "done",
      result: text, updatedAt: "",
    });
    const noNetwork = (async () => { throw new Error("should never request provider"); }) as typeof fetch;
    const result = await make(noNetwork).recoverVideoResult("bot", { request_id: "large-video", model: model.id, prompt: "Large" });
    expect(result?.files[0].bytes).toBe(bytes);
  });

  it("reads original text-only video receipts and does not invent output duration", async () => {
    const legacy = "已用 video-test 生成视频，保存在工作区：media/video-old.mp4。要发给用户，请用 present 工具交付这个文件。";
    fs.mkdirSync(path.join(workspace, "media"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "media", "video-old.mp4"), "old output");
    new MediaJournal(workspace, "legacy-video").write({
      fingerprint: mediaFingerprint(["video", model.id, "https://mock.invalid/v1", "Old", undefined, undefined, undefined, undefined]),
      kind: "video", model: model.id, baseUrl: "https://mock.invalid/v1",
      status: "done", result: legacy, updatedAt: "",
    });
    const fetcher = (async () => { throw new Error("no paid/network requests on legacy recovery"); }) as typeof fetch;
    const media = make(fetcher);
    const args = { prompt: "Old", request_id: "legacy-video", model: model.id };
    const out = await media.recoverVideoResult("bot", args);
    expect(out).toMatchObject({ kind: "video", model: model.id, text: legacy, status: "saved",
      files: [{ path: "media/video-old.mp4", bytes: 10 }] });
    expect(out!.files[0].durationSeconds).toBeUndefined();
    expect(out!.taskId).toBeUndefined();
    expect(await media.recover("bot", "video", args)).toBe(legacy);
  });
});
