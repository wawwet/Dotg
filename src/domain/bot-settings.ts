/** 每个机器人的身份与行为设置（存在 bots.settings JSON 列，网页可编辑）。 */
import { DEFAULT_QUIET, minuteOf, type QuietHours } from "./quiet.js";
export type PermissionPreset = "readonly" | "workspace" | "full";
export type CuBackend = "cua" | "codex";
export type CuApproval = "auto" | "ask-input";
/** auto = 只在预计花费超过上限时问（视频算不出花费也问）；always = 每次生成前都问 */
export type MediaConfirm = "auto" | "always";
/** The soft SVG characters are the only selectable bot appearances (excluding reserved catalog faces). */
export const PICKABLE_AVATARS = ["soft-mochi", "soft-pebble", "soft-pudding", "soft-bean", "soft-puff", "soft-bloom", "soft-jelly", "soft-bun", "soft-dew", "soft-cloud", "soft-bloop", "soft-cushion", "soft-flora", "soft-orbit", "soft-squish", "soft-dream", "soft-dumpling", "soft-wobble", "soft-noodle", "soft-pearl", "soft-ibrim"] as const;
/** Four signature SVG identities are reserved for their catalog bots. */
export const CATALOG_AVATARS = {
  "soft-petal": "ppt-master",
  "soft-nova": "printfilm",
  "soft-mallow": "company-research",
  "soft-bubble": "us-stock-research"
} as const;
export const BOT_AVATARS = [...PICKABLE_AVATARS, ...(Object.keys(CATALOG_AVATARS) as (keyof typeof CATALOG_AVATARS)[])] as const;
export type BotAvatarKey = (typeof BOT_AVATARS)[number];
/** Read-only migration for persisted sprite avatar keys. No legacy key is pickable. */
export const LEGACY_AVATARS: Readonly<Record<string, BotAvatarKey>> = {
  "blue": "soft-mochi",
  "yellow": "soft-pebble",
  "green": "soft-pudding",
  "red": "soft-bean",
  "purple": "soft-puff",
  "orange": "soft-bloom",
  "law": "soft-jelly",
  "health": "soft-bun",
  "finance": "soft-dew",
  "code": "soft-cloud",
  "design": "soft-bloop",
  "writing": "soft-cushion",
  "education": "soft-flora",
  "science": "soft-orbit",
  "data": "soft-squish",
  "marketing": "soft-dream",
  "cooking": "soft-dumpling",
  "translate": "soft-wobble",
  "slides": "soft-petal",
  "film": "soft-nova",
  "dossier": "soft-mallow",
  "ticker": "soft-bubble"
};

export interface BotSettings {
  /**
   * 权限预设：readonly = 只读（不能改文件、命令只读沙箱）；workspace = 可写本机器人工作区（默认），越界操作需审批；
   * full = 完全权限：命令不进沙箱、不再请求提权，以用户身份读写任何文件，只有递归删除仍要用户确认
   */
  permission: PermissionPreset;
  memory: {
    enabled: boolean;
    /** 回合结束后自动整理记忆 */
    review: boolean;
  };
  steward: {
    enabled: boolean;
  };
  /** 电脑操作 */
  computerUse: {
    enabled: boolean;
    /** cua = 随附的 Cua Driver（默认，三个平台）；codex = macOS 上的 Codex Computer Use 桥（kimi-computer-use） */
    backend: CuBackend;
    /** auto = 所有操作自动执行（默认）；ask-input = 点击/输入等改变界面的操作先问用户，读取界面仍自动 */
    approval: CuApproval;
  };
  /** 生图 / 生视频 */
  media: {
    /** 生成前什么时候问用户用哪个模型（manager.ts mediaAsk） */
    confirm: MediaConfirm;
  };
  /** 后台小任务（记忆整理、上下文管家、交接摘要）用的模型；空 = 用对话模型 */
  utilityModel: string;
  /** 头像角色；空 = 由机器人 id 决定 */
  avatar: BotAvatarKey | "";
  /**
   * 预算（需要登录 Modelflare 账户）：开启后机器人用自己的 API Key，最多花 limitUsd 美元
   * （包括这把 Key 已经花掉的）；关闭时与其他机器人共用本机的 Key。
   */
  budget: { enabled: boolean; limitUsd: number };
  /** 后台任务最多同时跑几个（聊天不占名额；见 tasks/slots.ts） */
  taskSlots: number;
  /** 免打扰（主人的时区）：期间的后台结果、规则命中排到结束再发；聊天回复不受影响（delivery/index.ts） */
  quietHours: QuietHours;
  /** 微信续期提醒：24 小时窗口快关时，还有消息要发就请用户回一句 */
  nudge: boolean;
  /**
   * 暂停后台工作：不开始新的任务 run（排着的等着），规则到点不跑（记为跳过、之后不补），主动消息排着等恢复；
   * 聊天照常，正在跑的那一轮照常做完（tasks/service.ts setPaused、delivery/index.ts）
   */
  paused: boolean;
  /** 连接应用（tools/apps/service.ts）：这个机器人能用哪些应用和工具 */
  apps: BotApps;
}

export interface BotApps {
  /** all = 使用全部已连接的应用（默认，之后新连的也算）；selected = 只用选定的（之后新连的不自动加进来） */
  mode: "all" | "selected";
  /** mode = selected 时选中的应用：内置应用的 id，或 custom:<连接 id> */
  selected: string[];
  /** 这个机器人关掉的工具：应用 → 工具名 */
  toolsOff: Record<string, string[]>;
  /** 「以后这个工具都允许」：应用 → 工具名 → 当时工具定义的指纹（定义变了就不算数，重新问） */
  alwaysAllow: Record<string, Record<string, string>>;
}

const APP_KEY = /^[A-Za-z0-9:_-]{1,80}$/;
const TOOL_NAME_MAX = 200;

export function normalizeBotApps(raw: unknown): BotApps {
  const r = (raw && typeof raw === "object" ? raw : {}) as any;
  const keys = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && APP_KEY.test(x)))].slice(0, 200) : []);
  const toolsOff: Record<string, string[]> = {};
  if (r.toolsOff && typeof r.toolsOff === "object") {
    for (const [k, v] of Object.entries(r.toolsOff)) {
      if (!APP_KEY.test(k) || !Array.isArray(v)) continue;
      const names = [...new Set(v.filter((x): x is string => typeof x === "string" && !!x && x.length <= TOOL_NAME_MAX))].slice(0, 2000);
      if (names.length) toolsOff[k] = names;
    }
  }
  const alwaysAllow: Record<string, Record<string, string>> = {};
  if (r.alwaysAllow && typeof r.alwaysAllow === "object") {
    for (const [k, v] of Object.entries(r.alwaysAllow)) {
      if (!APP_KEY.test(k) || !v || typeof v !== "object") continue;
      const tools: Record<string, string> = {};
      for (const [name, hash] of Object.entries(v as Record<string, unknown>)) if (name && name.length <= TOOL_NAME_MAX && typeof hash === "string" && hash) tools[name] = hash.slice(0, 64);
      if (Object.keys(tools).length) alwaysAllow[k] = tools;
    }
  }
  return { mode: r.mode === "selected" ? "selected" : "all", selected: keys(r.selected), toolsOff, alwaysAllow };
}

export const DEFAULT_SETTINGS: BotSettings = {
  permission: "workspace",
  memory: { enabled: true, review: true },
  steward: { enabled: true },
  computerUse: { enabled: true, backend: "cua", approval: "auto" },
  media: { confirm: "auto" },
  utilityModel: "",
  avatar: "",
  budget: { enabled: false, limitUsd: 5 },
  taskSlots: 2,
  quietHours: { ...DEFAULT_QUIET },
  nudge: true,
  paused: false,
  apps: { mode: "all", selected: [], toolsOff: {}, alwaysAllow: {} },
};

export function normalizeSettings(raw: unknown): BotSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as any;
  const m = r.memory && typeof r.memory === "object" ? r.memory : {};
  const st = r.steward && typeof r.steward === "object" ? r.steward : {};
  const cu = r.computerUse && typeof r.computerUse === "object" ? r.computerUse : {};
  const bg = r.budget && typeof r.budget === "object" ? r.budget : {};
  const md = r.media && typeof r.media === "object" ? r.media : {};
  const qh = r.quietHours && typeof r.quietHours === "object" ? r.quietHours : {};
  const limit = Number(bg.limitUsd);
  const slots = Number(r.taskSlots);
  const b = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  return {
    permission: r.permission === "readonly" || r.permission === "full" ? r.permission : "workspace",
    memory: {
      enabled: b(m.enabled, DEFAULT_SETTINGS.memory.enabled),
      review: b(m.review, DEFAULT_SETTINGS.memory.review),
    },
    steward: { enabled: b(st.enabled, DEFAULT_SETTINGS.steward.enabled) },
    computerUse: {
      enabled: b(cu.enabled, DEFAULT_SETTINGS.computerUse.enabled),
      backend: cu.backend === "codex" ? "codex" : "cua",
      // 旧值（always / readonly-free）一律迁移为自动执行
      approval: cu.approval === "ask-input" ? "ask-input" : "auto",
    },
    // 以前每次都问；升级后默认只在花费高时问
    media: { confirm: md.confirm === "always" ? "always" : "auto" },
    utilityModel: typeof r.utilityModel === "string" ? r.utilityModel.trim().slice(0, 200) : "",
    avatar: (BOT_AVATARS as readonly string[]).includes(r.avatar) ? r.avatar : LEGACY_AVATARS[r.avatar] ?? "",
    budget: {
      enabled: b(bg.enabled, DEFAULT_SETTINGS.budget.enabled),
      limitUsd: Number.isFinite(limit) && limit >= 0 && limit <= 100_000 ? Math.round(limit * 100) / 100 : DEFAULT_SETTINGS.budget.limitUsd,
    },
    taskSlots: Number.isInteger(slots) && slots >= 1 && slots <= 8 ? slots : DEFAULT_SETTINGS.taskSlots,
    quietHours: {
      enabled: b(qh.enabled, DEFAULT_QUIET.enabled),
      from: typeof qh.from === "string" && minuteOf(qh.from) !== undefined ? qh.from : DEFAULT_QUIET.from,
      to: typeof qh.to === "string" && minuteOf(qh.to) !== undefined ? qh.to : DEFAULT_QUIET.to,
    },
    nudge: b(r.nudge, DEFAULT_SETTINGS.nudge),
    paused: b(r.paused, DEFAULT_SETTINGS.paused),
    apps: normalizeBotApps(r.apps),
  };
}
