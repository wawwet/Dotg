/**
 * Reusable image contract. The service accepts model-specific opaque JSON bodies;
 * the pricing catalog only supplies partial, model-scoped constraints.
 * Unknown vendor fields and undocumented capabilities remain pass-through.
 */
import type { MediaModel } from "./index.js";

export interface ImageRequest {
  prompt: string;
  request_id?: string;
  model?: string;
  /** Opaque vendor request, including workspace: and workspace-base64: references. */
  body?: Record<string, unknown> | string;
  /** Only relevant to the OpenAI-compatible Images route. */
  endpoint?: "generations" | "edits";
  /** Plain Images request only; model-specific size fields belong in body. */
  size?: string;
  [vendorField: string]: unknown;
}

export interface ImageFileReference {
  /** Original, bot-workspace-relative path; do not treat it as a public URL. */
  path: string;
  kind: "image";
  mimeType?: string;
  bytes: number;
  /** Existing Library and Synapse identity, when indexing is available. */
  libraryId?: string;
  unitId?: string;
}

export interface ImageResult {
  text: string;
  kind: "image";
  model: string;
  files: ImageFileReference[];
}

/** These are host/service capabilities, not a promise that every model supports them. */
export const IMAGE_SERVICE_CAPABILITIES = Object.freeze({
  kind: "image" as const,
  routes: ["images", "gemini"] as const,
  operations: ["generate", "edit"] as const,
  body: "vendor-specific-pass-through" as const,
  workspaceReferences: ["workspace:", "workspace-base64:"] as const,
  result: ["text", "files"] as const,
  storage: "existing-library-and-synapse" as const,
});

export interface ImageModelCapabilities {
  id: string;
  route: "images" | "gemini";
  requiresReference: boolean;
  /** Unknown is different from false; catalog metadata is not exhaustive. */
  edits?: boolean;
  declared: {
    sizes?: string[];
    ratios?: string[];
    resolutions?: string[];
    qualities?: string[];
    maxReferences?: number;
  };
  /** Unmodified pricing metadata, including future vendor-specific options. */
  options?: Record<string, unknown>;
}

type ImageModel = Pick<MediaModel, "id" | "route" | "requiresReference" | "options">;

function values(options: Record<string, unknown> | undefined, name: string): string[] | undefined {
  const value = options?.[name];
  return Array.isArray(value) && value.length && value.every(v => typeof v === "string" || typeof v === "number")
    ? value.map(String) : undefined;
}

export function imageModelCapabilities(model: ImageModel): ImageModelCapabilities {
  if (model.route !== "images" && model.route !== "gemini") throw new Error("Model is not an image model");
  const options = model.options;
  const max = options?.max_references;
  const declared: ImageModelCapabilities["declared"] = {};
  const sizes = values(options, "sizes");
  const ratios = values(options, "ratios");
  const resolutions = values(options, "resolutions");
  const qualities = values(options, "qualities");
  if (sizes) declared.sizes = sizes;
  if (ratios) declared.ratios = ratios;
  if (resolutions) declared.resolutions = resolutions;
  if (qualities) declared.qualities = qualities;
  if (typeof max === "number" && Number.isInteger(max) && max >= 0) declared.maxReferences = max;
  return {
    id: model.id,
    route: model.route,
    requiresReference: model.requiresReference,
    ...(typeof options?.supports_edits === "boolean" ? { edits: options.supports_edits } : {}),
    declared,
    ...(options ? { options } : {}),
  };
}

/**
 * Early validation of *declared* constraints only. Unknown settings and
 * unrecognized body shapes MUST pass through to the provider.
 * body is already parsed; do not normalize or delete its vendor fields.
 */
export function validateImageRequest(
  args: Record<string, unknown>,
  model: ImageModel,
  body?: Record<string, unknown>,
): void {
  if (typeof args.prompt !== "string" || !args.prompt.trim()) throw new Error("缺少 prompt");
  if (args.endpoint !== undefined && args.endpoint !== "generations" && args.endpoint !== "edits")
    throw new Error("图片 endpoint 必须是 generations 或 edits");
  if (args.endpoint === "edits" && model.route !== "images")
    throw new Error("该模型不使用 Images edits 端点；请按模型文档在 body 中传参考图");
  const caps = imageModelCapabilities(model);
  if (args.endpoint === "edits" && caps.edits === false)
    throw new Error("该模型明确不支持 Images edits");
  if (model.requiresReference && !body)
    throw new Error("该模型需要参考素材；请按模型文档提供 body");

  const simpleSize = !body && args.size !== undefined;
  if (simpleSize) {
    if (model.route !== "images") throw new Error("此模型的尺寸必须按其文档放在 body 中");
    if (typeof args.size !== "string" || !/^\d{2,5}x\d{2,5}$/.test(args.size))
      throw new Error("size 必须是宽x高，例如 1024x1024");
  }

  const check = (value: unknown, allowed: string[] | undefined, label: string) => {
    if (allowed?.length && (typeof value === "string" || typeof value === "number") &&
        !allowed.includes(String(value)))
      throw new Error("该模型不支持 " + label + "：" + String(value) + "；已公布：" + allowed.join("、"));
  };
  check(body ? body.size : args.size, caps.declared.sizes, "size");
  if (body) {
    check(body.aspect_ratio ?? body.ratio, caps.declared.ratios, "ratio");
    check(body.resolution, caps.declared.resolutions, "resolution");
    check(body.quality, caps.declared.qualities, "quality");
    // Only count explicitly named reference arrays, not arbitrary URLs/content
    // which may represent output paths or undocumented provider conventions.
    for (const name of ["reference_images", "referenceImages", "image_urls", "imageUrls", "input_images", "inputImages"]) {
      const refs = body[name];
      if (Array.isArray(refs) && caps.declared.maxReferences !== undefined &&
          refs.length > caps.declared.maxReferences)
        throw new Error("该模型最多支持 " + caps.declared.maxReferences + " 张参考图");
    }
  }
}
