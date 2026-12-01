// Essential：全局入口的命令目录（第 1 部分：页面与命令作为数据；第 2 部分 a：Library 文件/文件夹）。
// 逻辑在服务端：目录、匹配、过滤、排序都在这里；界面（web/ui/components/essential.js，后续部分）只渲染。
// 显示文案仍由界面按 labelKey 用 t() 翻译；服务端只保存英文基准名与搜索关键词（英文 + 中文合并，第 1 部分的取舍）。
// 依赖界面状态的命令（needs 计数、开关右侧面板、当前 bot 的任务/设置、切换 bot、任务库 searchOnly 条目）属于后续部分，不在此目录。

import type { Asset } from "../library/Asset.js";
import type { LibraryFolder } from "../library/Library.js";

/** 搜索用的大小写折叠，与 web/ui/lib/text-fold.js 同一种折法（土耳其语 İ/I/ı/i 都折成 i）。 */
const DOTLESS = new Set(["İ", "I", "ı", "i"]);
export function foldEssential(value: string): string {
  let out = "";
  for (const ch of String(value ?? "")) out += DOTLESS.has(ch) ? "i" : ch.toLowerCase();
  return out;
}

export class EssentialInputError extends Error {}

export type EssentialKind = "command" | "file" | "folder";

export interface EssentialItem {
  id: string;
  kind: EssentialKind;
  /** 界面执行的动作标识（如 theme:dark、lang:en、route:settings、open-file）。 */
  actionId: string;
  /** 命令：英文基准名（服务端匹配用）；文件/文件夹：名字本身。 */
  label: string;
  /** 命令才有：界面显示用的 i18n key。数据行（文件/文件夹）直接显示 label。 */
  labelKey?: string;
  /** 搜索关键词（命令：英文 + 中文合并；数据行：名字本身）。 */
  keywords: string;
  /** 展示用快捷键，按平台两态存储（界面原来按 isMac 现算）。 */
  kbd?: { mac: string; other: string };
  /** 只在有输入时出现（对齐 Palette 的 searchOnly 语义）。 */
  searchOnly?: boolean;
  /** 数据行的原始字段（assetId/assetKind/size/modifiedAt 或 folderId/count/hue…），格式化在界面做。 */
  payload?: Record<string, unknown>;
}

/** 第 1 部分只收录静态命令。顺序沿用 main.js 的 commands 顺序（Krea 参考：页面/命令在最前）。 */
export const ESSENTIAL_COMMANDS: EssentialItem[] = [
  { id: "scheduled", kind: "command", actionId: "route:scheduled", label: "Scheduled: rules for all bots", labelKey: "scheduled.command", keywords: "定时 规则 提醒 routine schedule rule" },
  { id: "new-rule", kind: "command", actionId: "new-rule", label: "New rule", labelKey: "scheduled.newRule", keywords: "新规则 new routine schedule rule" },
  { id: "routines-library", kind: "command", actionId: "route:routine-library", label: "Task library", labelKey: "routines.library", keywords: "任务库 定时任务 模板 library routine routines task templates" },
  { id: "essential", kind: "command", actionId: "open-essential", label: "Search chat history", labelKey: "search.title", kbd: { mac: "⌘⇧F", other: "Ctrl+Shift+F" }, keywords: "search history messages conversations 搜索 历史 消息 聊天" },
  { id: "settings", kind: "command", actionId: "route:settings", label: "Open Settings", labelKey: "app.cmd.settings", kbd: { mac: "⌘,", other: "Ctrl+," }, keywords: "settings preferences options 设置 偏好" },
  { id: "templates", kind: "command", actionId: "route:templates", label: "Templates", labelKey: "templates.title", keywords: "template role 模板 角色" },
  { id: "new-bot", kind: "command", actionId: "new-bot", label: "New bot", labelKey: "app.cmd.newBot", kbd: { mac: "⌘N", other: "Ctrl+N" }, keywords: "new bot create add 新建 机器人" },
  { id: "discover", kind: "command", actionId: "route:home", label: "Home", labelKey: "botapp.sidebar.discover", keywords: "home" },
  { id: "apps", kind: "command", actionId: "route:apps", label: "Apps & skills", labelKey: "apps.menu", keywords: "apps & skills skills skill library connect apps app mcp connector feishu lark notion github 应用与技能 技能 技能库 连接应用 应用 连接器 飞书" },
  { id: "modelflare", kind: "command", actionId: "route:settings-modelflare", label: "Model settings", labelKey: "app.cmd.modelflare", keywords: "models modelflare official key api 模型 官方 密钥" },
  { id: "appearance", kind: "command", actionId: "route:settings-appearance", label: "Appearance settings", labelKey: "app.cmd.appearance", keywords: "appearance font text size motion animation glass blur width 外观 字体 字号 动画 毛玻璃 宽度" },
  { id: "theme-system", kind: "command", actionId: "theme:system", label: "Theme: System", labelKey: "app.cmd.themeSystem", keywords: "theme appearance 外观 主题" },
  { id: "theme-light", kind: "command", actionId: "theme:light", label: "Theme: Light", labelKey: "app.cmd.themeLight", keywords: "theme light appearance 外观 主题" },
  { id: "theme-dark", kind: "command", actionId: "theme:dark", label: "Theme: Dark", labelKey: "app.cmd.themeDark", keywords: "theme dark night appearance 外观 主题 暗色" },
  { id: "lang-zh-CN", kind: "command", actionId: "lang:zh-CN", label: "Language: 简体中文", labelKey: "app.cmd.lang", keywords: "language 语言 中文 英文 日语 韩语 俄语 西班牙语 葡萄牙语 土耳其语 english chinese japanese korean russian spanish portuguese turkish 简体中文" },
  { id: "lang-en", kind: "command", actionId: "lang:en", label: "Language: English", labelKey: "app.cmd.lang", keywords: "language 语言 中文 英文 日语 韩语 俄语 西班牙语 葡萄牙语 土耳其语 english chinese japanese korean russian spanish portuguese turkish english" },
  { id: "lang-ja", kind: "command", actionId: "lang:ja", label: "Language: 日本語", labelKey: "app.cmd.lang", keywords: "language 语言 中文 英文 日语 韩语 俄语 西班牙语 葡萄牙语 土耳其语 english chinese japanese korean russian spanish portuguese turkish 日本語" },
  { id: "lang-ko", kind: "command", actionId: "lang:ko", label: "Language: 한국어", labelKey: "app.cmd.lang", keywords: "language 语言 中文 英文 日语 韩语 俄语 西班牙语 葡萄牙语 土耳其语 english chinese japanese korean russian spanish portuguese turkish 한국어" },
  { id: "lang-ru", kind: "command", actionId: "lang:ru", label: "Language: Русский", labelKey: "app.cmd.lang", keywords: "language 语言 中文 英文 日语 韩语 俄语 西班牙语 葡萄牙语 土耳其语 english chinese japanese korean russian spanish portuguese turkish русский" },
  { id: "lang-es", kind: "command", actionId: "lang:es", label: "Language: Español", labelKey: "app.cmd.lang", keywords: "language 语言 中文 英文 日语 韩语 俄语 西班牙语 葡萄牙语 土耳其语 english chinese japanese korean russian spanish portuguese turkish español" },
  { id: "lang-pt", kind: "command", actionId: "lang:pt", label: "Language: Português (Brasil)", labelKey: "app.cmd.lang", keywords: "language 语言 中文 英文 日语 韩语 俄语 西班牙语 葡萄牙语 土耳其语 english chinese japanese korean russian spanish portuguese turkish português" },
  { id: "lang-tr", kind: "command", actionId: "lang:tr", label: "Language: Türkçe", labelKey: "app.cmd.lang", keywords: "language 语言 中文 英文 日语 韩语 俄语 西班牙语 葡萄牙语 土耳其语 english chinese japanese korean russian spanish portuguese turkish türkçe" },
];

/** Library 的数据口：路由用 ctx.app.library 填进来，引擎不直接摸 Store。 */
export interface EssentialLibraryProvider {
  listAssets(query: { query?: string; limit: number }): { items: Asset[]; total: number };
  folders(query?: { name?: string }): LibraryFolder[];
}

export const ESSENTIAL_FILTERS = ["all", "commands", "files", "folders"] as const;
export type EssentialFilter = (typeof ESSENTIAL_FILTERS)[number];

export interface EssentialQuery {
  q?: string;
  filter?: string;
  limit?: number;
}

const MAX_LIMIT = 200;
const LIBRARY_SECTION_LIMIT = 48;

const fileItem = (a: Asset): EssentialItem => ({
  id: `file:${a.id}`,
  kind: "file",
  actionId: "open-file",
  label: a.name,
  keywords: a.name,
  payload: { assetId: a.id, assetKind: a.kind, size: a.size, modifiedAt: a.modifiedAt, favorite: a.favorite, folderId: a.folderId },
});

const folderItem = (f: LibraryFolder): EssentialItem => ({
  id: `folder:${f.id}`,
  kind: "folder",
  actionId: "open-folder",
  label: f.name,
  keywords: f.name,
  payload: { folderId: f.id, count: f.count, hue: f.hue, favorite: f.favorite },
});

export class Essential {
  constructor(
    private readonly catalog: EssentialItem[] = ESSENTIAL_COMMANDS,
    private readonly library?: EssentialLibraryProvider,
  ) {}

  items(query: EssentialQuery = {}): EssentialItem[] {
    const filter = query.filter || "all";
    if (!(ESSENTIAL_FILTERS as readonly string[]).includes(filter)) throw new EssentialInputError(`Unknown filter: ${filter}`);
    const raw = (query.q || "").trim();
    const needle = foldEssential(raw);
    const limit = query.limit === undefined ? MAX_LIMIT : Math.max(0, Math.min(query.limit, MAX_LIMIT));
    const rows: EssentialItem[] = [];
    // 顺序对齐 Krea：页面/命令在前，数据行在后。
    if (filter === "all" || filter === "commands") {
      rows.push(...this.catalog.filter((c) => (!needle ? !c.searchOnly : foldEssential(`${c.label} ${c.keywords}`).includes(needle))));
    }
    // all 且没有输入时不倒出整个库：文件/文件夹只在有输入或选了自己的过滤器时出现。
    if (this.library && (filter === "files" || (filter === "all" && needle))) {
      rows.push(...this.library.listAssets({ query: raw || undefined, limit: LIBRARY_SECTION_LIMIT }).items.map(fileItem));
    }
    if (this.library && (filter === "folders" || (filter === "all" && needle))) {
      rows.push(...this.library.folders(raw ? { name: raw } : {}).map(folderItem));
    }
    return rows.slice(0, limit);
  }
}
