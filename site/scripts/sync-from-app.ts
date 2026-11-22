// Sync catalog and notices; native SVG character geometry is mirrored from the app.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOT_CHARS } from "../src/lib/bots";

const site = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = path.dirname(site);

// When building the site alone, the source JS registry may not be present.
const shapeSource = path.join(app, "web/ui/components/bot-shapes.js");
if (!fs.existsSync(shapeSource)) {
  console.log("Using checked-in SVG characters (standalone site build)");
  process.exit(0);
}
for (const [key, shape] of Object.entries(BOT_CHARS)) {
  const raw = fs.readFileSync(shapeSource, "utf8");
  if (!raw.includes(JSON.stringify(key)) || !raw.includes(JSON.stringify(shape.path)))
    throw new Error(`SVG character ${key} differs from the app registry`);
}
fs.copyFileSync(path.join(app, "THIRD_PARTY_NOTICES.md"), path.join(site, "src/data/third-party.md"));
// 英文页用英文译本（英文页整页不出现中文）；改了中文版记得同步改 THIRD_PARTY_NOTICES_en.md
fs.copyFileSync(path.join(app, "THIRD_PARTY_NOTICES_en.md"), path.join(site, "src/data/third-party.en.md"));
// 更新日志页：英文页不出现微信、飞书（用户 2026-11-01 定的），提到它们的行不带过去
fs.copyFileSync(path.join(app, "CHANGELOG.md"), path.join(site, "src/data/changelog.md"));
const englishSource = path.join(app, "CHANGELOG_en.md");
const englishTarget = path.join(site, "src/data/changelog.en.md");
// English is a separately maintained site file until the canonical source exists.
if (fs.existsSync(englishSource)) {
  const changelogEn = fs.readFileSync(englishSource, "utf8").split("\n").filter((line) => !/wechat|weixin|feishu/i.test(line)).join("\n");
  fs.writeFileSync(englishTarget, changelogEn);
} else if (!fs.existsSync(englishTarget)) {
  throw new Error("Missing English changelog source and site fallback");
}

// Additional languages are independently authored; only the English channel policy filters its own changelog.
for (const lang of ["ja", "ko", "ru", "es", "pt", "tr"]) {
  if (fs.existsSync(path.join(app, `THIRD_PARTY_NOTICES_${lang}.md`))) fs.copyFileSync(path.join(app, `THIRD_PARTY_NOTICES_${lang}.md`), path.join(site, `src/data/third-party.${lang}.md`));
  if (fs.existsSync(path.join(app, `CHANGELOG_${lang}.md`))) fs.copyFileSync(path.join(app, `CHANGELOG_${lang}.md`), path.join(site, `src/data/changelog.${lang}.md`));
}

// 首页的演示视频：只要 MP4（GIF 大 3 倍多，官网不用）
fs.mkdirSync(path.join(site, "public/demo"), { recursive: true });
for (const f of fs.readdirSync(path.join(app, "docs/assets/demo")).filter((f) => f.endsWith(".mp4"))) {
  fs.copyFileSync(path.join(app, "docs/assets/demo", f), path.join(site, "public/demo", f));
}

// Bot 目录页（/bots）：名称、简介、说明和可点的话都来自 bots/*/bot.json，官网和 App 用同一份文案。容器里没有 bots/，用已提交的副本
const removed = (() => {
  try {
    return Object.keys(JSON.parse(fs.readFileSync(path.join(app, "catalog.json"), "utf8")).removed ?? {});
  } catch {
    return [] as string[];
  }
})();
const catalogBots = fs.readdirSync(path.join(app, "bots"), { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(app, "bots", e.name, "bot.json")))
  .map((e) => e.name)
  .sort()
  .map((id) => JSON.parse(fs.readFileSync(path.join(app, "bots", id, "bot.json"), "utf8")))
  .filter((m) => !removed.includes(m.id))
  .map(({ id, minAppVersion, avatar, name, summary, about, starters }) => ({ id, minAppVersion, avatar, name, summary, about, starters }));
fs.writeFileSync(path.join(site, "src/data/catalog-bots.json"), `${JSON.stringify(catalogBots, null, 2)}\n`);

console.log("SVG character registry and site catalog synchronized");
