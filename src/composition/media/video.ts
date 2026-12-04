/**
 * Reusable video contract, not a second video engine. The service accepts the
 * original vendor body; catalog options are partial, per-model declarations.
 */
import type { MediaModel } from "./index.js";
import type { MediaReceipt } from "./journal.js";

export interface VideoRequest {
  prompt: string;
  request_id?: string;
  model?: string;
  /** Vendor-specific JSON, including workspace: and workspace-base64: references. */
  body?: Record<string, unknown> | string;
  /** Convenience fields only for requests without body. */
  seconds?: number | string;
  size?: string;
  [vendorField: string]: unknown;
}

export interface VideoFileReference {
  /** Original bot-workspace-relative path, never a public download URL. */
  path: string;
  kind: "video";
  bytes: number;
  mimeType?: string;
  libraryId?: string;
  unitId?: string;
  /** Actual provider metadata when reported; never inferred from the request. */
  durationSeconds?: number;
  resolution?: string;
  fps?: number;
}

export interface VideoResult {
  kind: "video";
  model: string;
  status: "saved";
  text: string;
  files: VideoFileReference[];
  /** Provider job ID, when one was recorded by the existing journal. */
  taskId?: string;
}

export type VideoJobState = "submitting" | "pending" | "processing" | "completed" | "saved" | "failed";

export interface VideoJobSnapshot {
  kind: "video";
  model: string;
  state: VideoJobState;
  updatedAt: string;
  taskId?: string;
  providerStatus?: string;
  /** Raw provider progress; units are provider-defined, not assumed to be percent. */
  progress?: number;
}

/** Service features, not a promise that every model supports every generation mode. */
export const VIDEO_SERVICE_CAPABILITIES = Object.freeze({
  kind: "video" as const,
  routes: ["videos"] as const,
  operations: ["generate"] as const,
  body: "vendor-specific-pass-through" as const,
  workspaceReferences: ["workspace:", "workspace-base64:"] as const,
  job: ["submitting", "pending", "processing", "completed", "saved", "failed"] as const,
  result: ["text", "files", "job"] as const,
  storage: "existing-library-and-synapse" as const,
});

export interface VideoModelCapabilities {
  id: string;
  route: "videos";
  requiresReference: boolean;
  declared: {
    /** Enumerated only when the model catalog actually declares these options. */
    seconds?: number[];
    resolutions?: string[];
    sizes?: string[];
    ratios?: string[];
    fps?: number[];
    modes?: string[];
    referenceMedia?: string[];
    maxReferences?: number;
    audio?: boolean;
    firstFrame?: boolean;
    lastFrame?: boolean;
  };
  /** Unmodified provider metadata for callers familiar with that model. */
  options?: Record<string, unknown>;
}

type VideoModel = Pick<MediaModel, "id" | "route" | "requiresReference" | "options">;
type Declared = VideoModelCapabilities["declared"];

function strings(options: Record<string, unknown> | undefined, ...names: string[]): string[] | undefined {
  for (const name of names) {
    const list = options?.[name];
    if (Array.isArray(list) && list.length && list.every(x => typeof x === "string" || typeof x === "number"))
      return list.map(String);
  }
  return undefined;
}

function numbers(options: Record<string, unknown> | undefined, ...names: string[]): number[] | undefined {
  const list = strings(options, ...names);
  if (!list) return undefined;
  const out = list.map(Number);
  return out.every(x => Number.isFinite(x) && x > 0) ? out : undefined;
}

function flag(options: Record<string, unknown> | undefined, ...names: string[]): boolean | undefined {
  for (const name of names) if (typeof options?.[name] === "boolean") return options[name] as boolean;
  return undefined;
}

export function videoModelCapabilities(model: VideoModel): VideoModelCapabilities {
  if (model.route !== "videos") throw new Error("Model is not a video model");
  const o = model.options;
  const declared: Declared = {};
  const seconds = numbers(o, "seconds", "durations");
  const resolutions = strings(o, "resolutions");
  const sizes = strings(o, "sizes");
  const ratios = strings(o, "ratios");
  const fps = numbers(o, "fps_values", "frame_rates");
  const modes = strings(o, "modes", "generation_modes");
  const referenceMedia = strings(o, "reference_media");
  const max = o?.max_references;
  const audio = flag(o, "supports_audio");
  const firstFrame = flag(o, "supports_first_frame");
  const lastFrame = flag(o, "supports_last_frame");
  if (seconds) declared.seconds = seconds;
  if (resolutions) declared.resolutions = resolutions;
  if (sizes) declared.sizes = sizes;
  if (ratios) declared.ratios = ratios;
  if (fps) declared.fps = fps;
  if (modes) declared.modes = modes;
  if (referenceMedia) declared.referenceMedia = referenceMedia;
  if (typeof max === "number" && Number.isInteger(max) && max >= 0) declared.maxReferences = max;
  if (audio !== undefined) declared.audio = audio;
  if (firstFrame !== undefined) declared.firstFrame = firstFrame;
  if (lastFrame !== undefined) declared.lastFrame = lastFrame;
  return { id: model.id, route: "videos", requiresReference: model.requiresReference,
    declared, ...(o ? { options: o } : {}) };
}

/**
 * Reject only invalid convenience inputs or conflicts with *explicit* model
 * declarations. Never reject undocumented vendor fields, nesting or modes.
 */
export function validateVideoRequest(args: Record<string, unknown>, model: VideoModel, body?: Record<string, unknown>): void {
  if (typeof args.prompt !== "string" || !args.prompt.trim()) throw new Error("缺少 prompt");
  if (model.route !== "videos") throw new Error("视频模型必须使用 videos 路由");
  if (model.requiresReference && !body) throw new Error("该视频模型需要参考素材；请按模型文档提供 body");
  if (!body && args.seconds !== undefined &&
      !(typeof args.seconds === "number" || typeof args.seconds === "string" && args.seconds.trim()) )
    throw new Error("seconds 必须是正数");
  if (!body && args.seconds !== undefined && (!Number.isFinite(Number(args.seconds)) || Number(args.seconds) <= 0))
    throw new Error("seconds 必须是正数");
  if (!body && args.size !== undefined &&
      (typeof args.size !== "string" || !/^\d{2,5}x\d{2,5}$/.test(args.size)))
    throw new Error("size 必须是宽x高，例如 1280x720");

  const declared = videoModelCapabilities(model).declared;
  const check = (value: unknown, allowed: Array<string | number> | undefined, label: string) => {
    if (allowed?.length && (typeof value === "string" || typeof value === "number") &&
        !allowed.map(String).includes(String(value)))
      throw new Error("该视频模型不支持 " + label + "：" + String(value) + "；已公布：" + allowed.join("、"));
  };
  // A custom body owns its parameter names; never mix it with convenience args.
  check(body ? body.seconds ?? body.duration : args.seconds, declared.seconds, "seconds");
  check(body ? body.size : args.size, declared.sizes, "size");
  if (body) {
    check(body.resolution, declared.resolutions, "resolution");
    check(body.aspect_ratio ?? body.ratio, declared.ratios, "ratio");
    check(body.fps, declared.fps, "fps");
    check(body.mode, declared.modes, "mode");
    if (declared.audio === false && body.generate_audio === true)
      throw new Error("该视频模型明确不支持生成音频");
    if (declared.firstFrame === false && body.first_frame !== undefined)
      throw new Error("该视频模型明确不支持 first_frame");
    if (declared.lastFrame === false && body.last_frame !== undefined)
      throw new Error("该视频模型明确不支持 last_frame");
    if (declared.maxReferences !== undefined) {
      const count = ["reference_images", "reference_videos", "input_images", "input_videos"]
        .reduce((sum, name) => sum + (Array.isArray(body[name]) ? (body[name] as unknown[]).length : 0), 0);
      if (count > declared.maxReferences)
        throw new Error("该视频模型最多支持 " + declared.maxReferences + " 个参考素材");
    }
  }
}

/** Read-only projection of the existing durable job receipt, no polling or POST. */
export function videoJobSnapshot(receipt: MediaReceipt): VideoJobSnapshot {
  if (receipt.kind !== "video") throw new Error("Not a video receipt");
  const providerStatus = receipt.video?.providerStatus;
  const state: VideoJobState = receipt.status === "done" ? "saved"
    : receipt.status === "failed" ? "failed"
    : receipt.status === "submitting" ? "submitting"
    : providerStatus === "completed" || providerStatus === "succeeded" ? "completed"
    : providerStatus === "processing" || providerStatus === "in_progress" || providerStatus === "running" ? "processing"
    : "pending";
  return {
    kind: "video", model: receipt.model, state, updatedAt: receipt.updatedAt,
    ...(receipt.taskId ? { taskId: receipt.taskId } : {}),
    ...(providerStatus ? { providerStatus } : {}),
    ...(receipt.video?.progress !== undefined ? { progress: receipt.video.progress } : {}),
  };
}

/** Only trusted provider status data; requested seconds are not actual output duration. */
export function videoProviderDetails(input: Record<string, unknown>): NonNullable<MediaReceipt["video"]> {
  const details: NonNullable<MediaReceipt["video"]> = {};
  if (typeof input.status === "string" && input.status.length < 80) details.providerStatus = input.status;
  if (typeof input.progress === "number" && Number.isFinite(input.progress) && input.progress >= 0)
    details.progress = input.progress;
  const duration = input.duration_seconds ?? input.duration;
  if (typeof duration === "number" && Number.isFinite(duration) && duration > 0)
    details.durationSeconds = duration;
  if (typeof input.fps === "number" && Number.isFinite(input.fps) && input.fps > 0)
    details.fps = input.fps;
  if (typeof input.resolution === "string" && input.resolution.length <= 40)
    details.resolution = input.resolution;
  return details;
}
