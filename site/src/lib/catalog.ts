// 官网的 Bot 目录：内容来自 bots/*/bot.json，由 scripts/sync-from-app.ts 同步到 data/catalog-bots.json。
import data from "../data/catalog-bots.json";
import type { Lang } from "../i18n";
import { BOT_CHARS } from "./bots";

type Localized<T> = Record<string, T>;
export interface CatalogBot {
  id: string;
  minAppVersion: string;
  avatar: string;
  name: Localized<string>;
  summary: Localized<string>;
  about: Localized<string[]>;
  starters: Localized<string[]>;
}
export const catalogBots = data as CatalogBot[];

const CODE: Record<Lang, string> = { zh: "zh-CN", en: "en", ja: "ja", ko: "ko", ru: "ru", es: "es", pt: "pt", tr: "tr" };
/** 各种语言都有；万一缺了退回英文，和 App 的规则一样 */
export const textOf = <T>(field: Localized<T>, lang: Lang): T => field[CODE[lang]] ?? field.en;
/** Static SVG data URI, so catalog cards never fetch an obsolete sprite image. */
export const stillOf = (bot: CatalogBot): string => {
  const c = BOT_CHARS[bot.avatar as keyof typeof BOT_CHARS] ?? BOT_CHARS["soft-mochi"];
  const eyes = [39, 61].map((x) => `<ellipse cx="${x}" cy="${c.eyeY}" rx="5.5" ry="8.5" fill="#231a2e"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${c.path}" fill="${c.color}"/>${eyes}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};
