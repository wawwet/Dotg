/**
 * 生图 / 生视频工具的结构化契约：模型输入说明（inputContract）、请求校验（validateRequest）、
 * 结构化结果（MediaGenerationResult）。所有调用方共用同一份：DSH 代理（amb-media 插件经 bridge）、
 * 管理器、以后的 Workflow / 界面工具卡，都按它预校验与理解请求，不各自重写一套。
 *
 * 校验只认价格目录 media_options 里声明过的范围；目录没声明的键原样放行——各模型请求格式仍以
 * 该模型的 media_docs 为准（body 原样透传，不做全量 schema 校验）。图片模型按声明严格校验
 * 尺寸 / 分辨率 / 比例 / 参考素材数量；视频模型只拦结构性错误（endpoint 用错、seconds 不是正数、
 * 必须带参考素材却没带、参考素材超过声明上限），body 里的厂商参数不额外限制。
 */
import type { MediaKind, MediaModel } from "./index.js";

/** 生成结果里的一个文件：相对工作区的路径、字节数、MIME */
export interface MediaFileRef {
  /** 相对工作区，如 "media/image-20261124-120000.png" */
  path: string;
  bytes: number;
  mime: string;
}

/** 一次生成的结构化结果：text 是给代理看的那段话（与历来一致），其余字段给程序用 */
export interface MediaGenerationResult {
  kind: MediaKind;
  model: string;
  /** Images API 模型实际命中的接口；gemini / videos 路由为空 */
  endpoint?: "generations" | "edits";
  files: MediaFileRef[];
  /** 与 execute() / recover() 返回的相同文字 */
  text: string;
  /** 本次调用带 request_id 时原样带回 */
  requestId?: string;
  /** true = 没有新发请求，复用了已完成的结果（recover 命中或同 request_id 重放） */
  reused: boolean;
}

/** 一个模型接受哪些输入：给确认卡、Workflow、界面工具等任何调用方渲染与预校验用 */
export interface MediaInputContract {
  model: string;
  kind: MediaKind;
  route: MediaModel["route"];
  prompt: { required: true };
  /** 支持的尺寸 / 分辨率 / 比例；空数组 = 目录没声明，按该模型的 media_docs 写 */
  sizes: string[];
  resolutions: string[];
  ratios: string[];
  /** 支持的秒数范围（目录里 seconds 的正数部分）；variable = 目录含 -1（自动时长） */
  seconds?: { min: number; max: number; variable: boolean };
  reference: {
    /** 必须带参考素材（图生视频之类），纯文字不能用 */
    required: boolean;
    /** 目录声明的参考素材数量上限；没声明为空 */
    max?: number;
    /** 目录声明接受的参考素材类型（如 image / video） */
    media: string[];
  };
  /** 允许选的接口；只有 Images API 的图片模型可选 edits */
  endpoints: Array<"generations" | "edits">;
  /** 不写 body 时生效的顶层简写参数 */
  shorthand: { size: boolean; seconds: boolean };
  /** body 原样透传：目录没声明的键不校验，格式以该模型的 media_docs 为准 */
  bodyPassthrough: true;
}

const optList = (o: Record<string, unknown> | undefined, k: string): string[] => (Array.isArray(o?.[k]) ? (o![k] as unknown[]).map(String).filter((s) => s) : []);

/** 模型的输入契约：从价格目录的 media_options 推出，目录没声明的能力留空 */
export function inputContract(model: MediaModel): MediaInputContract {
  const o = model.options;
  const secsRaw = optList(o, "seconds").map(Number);
  const secs = secsRaw.filter((n) => n > 0);
  const maxRefs = Number(o?.max_references);
  return {
    model: model.id,
    kind: model.kind,
    route: model.route,
    prompt: { required: true },
    sizes: optList(o, "sizes"),
    resolutions: optList(o, "resolutions"),
    ratios: optList(o, "ratios"),
    seconds: secs.length ? { min: Math.min(...secs), max: Math.max(...secs), variable: secsRaw.includes(-1) } : undefined,
    reference: {
      required: model.requiresReference,
      ...(Number.isFinite(maxRefs) && maxRefs > 0 ? { max: maxRefs } : {}),
      media: optList(o, "reference_media"),
    },
    endpoints: model.kind === "image" && model.route === "images" ? ["generations", "edits"] : [],
    shorthand: { size: model.route !== "gemini", seconds: model.kind === "video" },
    bodyPassthrough: true,
  };
}

/** 请求体里引用本地 / 远程参考素材的写法："workspace:路径"、"workspace-base64:路径"、https 地址、data URL */
const REF_VALUE = /^(?:workspace(?:-base64)?:|https?:\/\/|data:)/i;

/** 数一数 body 里带了几份参考素材（与 describeBody 的口径一致） */
export function countReferences(body: unknown): number {
  let n = 0;
  const walk = (v: unknown, depth: number) => {
    if (typeof v === "string") {
      if (REF_VALUE.test(v)) n++;
      return;
    }
    if (!v || typeof v !== "object" || depth > 6) return;
    for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(body, 0);
  return n;
}

/** body 里的常见参数键（各模型写法不同，只认这几种常见拼写，取第一个出现的） */
function knownParams(body: Record<string, unknown>): { size?: string; resolution?: string; ratio?: string; seconds?: number } {
  const out: { size?: string; resolution?: string; ratio?: string; seconds?: number } = {};
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 6) return;
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (typeof x !== "string" && typeof x !== "number") {
        walk(x, depth + 1);
        continue;
      }
      if (k === "size" || k === "imageSize") out.size ??= String(x);
      else if (k === "resolution") out.resolution ??= String(x);
      else if (k === "ratio" || k === "aspect_ratio" || k === "aspectRatio") out.ratio ??= String(x);
      else if ((k === "seconds" || k === "duration") && Number(x) > 0) out.seconds ??= Number(x);
    }
  };
  walk(body, 0);
  return out;
}

/**
 * 校验一次请求，返回全部问题（空数组 = 通过）。只拦能确定是错的：
 * - 任何模型：endpoint 用错路由、seconds 简写不是正数、必须带参考素材却没带、参考素材超过声明上限；
 * - 图片模型：尺寸 / 分辨率 / 比例与目录声明的范围不符（目录没声明就不拦）；
 * - 视频模型：body 里的厂商参数原样放行，不按目录范围拦。
 * 调用方（prepare / executeDetailed）把问题拼成 MediaError 抛出。
 */
export function validateRequest(model: MediaModel, body: Record<string, unknown> | undefined, args: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const c = inputContract(model);
  const unsupported = (what: string, value: string, supported: string[]) => problems.push(`模型 ${model.id} 不支持${what} ${value}（支持：${supported.join("、")}）`);

  if (args.endpoint !== undefined) {
    if (args.endpoint !== "generations" && args.endpoint !== "edits") problems.push(`endpoint 只能是 generations 或 edits`);
    else if (!c.endpoints.includes(args.endpoint)) problems.push(`endpoint 只对 Images API 的图片模型有效；${model.id} 的参考素材写法见它的 media_docs`);
  }
  if (args.size !== undefined) {
    const s = String(args.size);
    if (!c.shorthand.size) problems.push(`size 简写对 ${model.id} 无效：尺寸按它的 media_docs 写进 body`);
    else if (!/^\d{2,5}x\d{2,5}$/.test(s)) problems.push(`size 格式不对：${s}（例如 1024x1024）`);
    else if (model.kind === "image" && c.sizes.length && !c.sizes.includes(s)) unsupported("尺寸", s, c.sizes);
  }
  if (args.seconds !== undefined) {
    const n = Number(args.seconds);
    if (model.kind !== "video") problems.push(`seconds 简写只对视频模型有效`);
    else if (!Number.isFinite(n) || n <= 0) problems.push(`seconds 必须是正数（秒）`);
  }

  if (model.kind === "image" && body) {
    const p = knownParams(body);
    if (p.size && c.sizes.length && !c.sizes.includes(p.size)) unsupported("尺寸", p.size, c.sizes);
    if (p.resolution && c.resolutions.length && !c.resolutions.includes(p.resolution)) unsupported("分辨率", p.resolution, c.resolutions);
    if (p.ratio && c.ratios.length && !c.ratios.includes(p.ratio)) unsupported("比例", p.ratio, c.ratios);
  }

  const refs = countReferences(body);
  if (model.requiresReference && refs === 0) problems.push(`${model.id} 必须带参考素材：把参考文件写进 body（"workspace:路径"，格式见 media_docs），纯文字不能用这个模型`);
  const max = c.reference.max;
  if (max !== undefined && refs > max) problems.push(`${model.id} 最多带 ${max} 个参考素材（这次带了 ${refs} 个）`);
  return problems;
}
