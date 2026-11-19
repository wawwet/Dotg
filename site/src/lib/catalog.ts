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
  type Variant = { viewBox?: string; eyes?: readonly (readonly [number, number])[]; eyeRadius?: number; eyeStretch?: number; eyeColor?: string };
  const face = c as typeof c & Variant;
  const r = face.eyeRadius ?? 5.5;
  const eyes = (face.eyes ?? [[39, face.eyeY], [61, face.eyeY]])
    .map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * (face.eyeStretch ?? 1.55)}" fill="${face.eyeColor ?? "#231a2e"}"/>`).join("");
  const body = `<svg x="0" y="0" width="100" height="100" viewBox="${face.viewBox ?? "0 0 100 100"}"><path d="${face.path}" fill="${face.color}"/></svg>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}${eyes}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};
