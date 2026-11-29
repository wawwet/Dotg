// Every catalog bot must provide localized metadata, UI, samples and its SVG identity.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
const LANGS = ["zh-CN", "en", "ja", "ko", "ru", "es", "pt", "tr"];
const ids = fs.readdirSync(path.join(ROOT, "bots")).filter((d) => fs.existsSync(path.join(ROOT, "bots", d, "bot.json"))).sort();
const manifest = (id: string) => JSON.parse(fs.readFileSync(path.join(ROOT, "bots", id, "bot.json"), "utf8"));

describe.each(ids)("Bot %s", (id) => {
  it.each(LANGS)("%s：文案、界面和示例都有", (lang) => {
    const m = manifest(id);
    for (const field of ["name", "summary", "about", "starters"]) expect(m[field][lang], field).toBeTruthy();
    expect(m.starters[lang]).toHaveLength(m.starters.en.length);
    const en = Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, "bots", id, "ui/locales/en.json"), "utf8"))).sort();
    expect(Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, "bots", id, `ui/locales/${lang}.json`), "utf8"))).sort()).toEqual(en);
    expect(fs.existsSync(path.join(ROOT, "bots", id, `sample.${lang}.json`))).toBe(true);
  });
  it("has a valid SVG avatar key", () => {
    const avatar = manifest(id).avatar;
    expect(avatar).toMatch(/^soft-/);
    expect(fs.readFileSync(path.join(ROOT, "web/ui/components/bot-shapes.js"), "utf8")).toContain(`"${avatar}"`);
  });
});
