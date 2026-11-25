/** SVG bot identity contracts: appearance stays separate from agent capabilities. */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { BOT_AVATARS, CATALOG_AVATARS, PICKABLE_AVATARS, LEGACY_AVATARS, normalizeSettings } from "../src/agent/settings.js";
// @ts-expect-error Native browser JS module.
import { SOFT_KEYS, SOFT_SHAPES, SOFT_CHARS } from "../web/ui/components/bot-shapes.js";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root,p),"utf8");
const avatarSource = read("web/ui/components/avatar.js");
const style = read("web/ui/design/components/avatar.css");

describe("Dotg SVG avatars", () => {
  it("offers 25 SVG characters, including 4 exclusive catalog identities", () => {
    expect(SOFT_KEYS).toHaveLength(25);
    expect(new Set(SOFT_KEYS).size).toBe(SOFT_KEYS.length);
    expect(Object.keys(SOFT_CHARS)).toEqual(SOFT_KEYS);
    expect([...PICKABLE_AVATARS]).toHaveLength(21);
    expect(Object.keys(CATALOG_AVATARS)).toHaveLength(4);
    expect([...BOT_AVATARS].sort()).toEqual([...SOFT_KEYS].sort());
    expect(PICKABLE_AVATARS).not.toContain("blue");
    for (const key of SOFT_KEYS) {
      const c = SOFT_SHAPES[key];
      expect(c.path).toMatch(/^M\d/);
      expect(c.path).toContain("C");
      expect(c.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.about.length).toBeGreaterThan(0);
      expect(SOFT_CHARS[key].eyes).toEqual(c.eyes ?? [[39,c.eyeY],[61,c.eyeY]]);
      expect(normalizeSettings({avatar:key}).avatar).toBe(key);
    }
  });
  it("keeps ibrim's source SVG silhouette, transparent body and custom eye geometry", () => {
    const ghost = SOFT_SHAPES["soft-ibrim"];
    expect(PICKABLE_AVATARS).toContain("soft-ibrim");
    expect(ghost.name).toBe("ibrim");
    expect(ghost.color).toBe("#FFFFFF");
    expect(ghost.eyeColor).toBe("#050505");
    expect(ghost.viewBox).toBe("24 17 106 119");
    expect(ghost.eyes).toEqual([[54.11765,37.89916],[68.99160,37.89916]]);
    expect(ghost.eyeRadius).toBe(4.12);
    expect(ghost.eyeStretch).toBe(1.63);
    expect(ghost.path).toMatch(/^M93\.50,27\.20 C91\.27,26\.40/);
    expect(SOFT_CHARS["soft-ibrim"].eyes).toEqual(ghost.eyes);
    expect(avatarSource).toContain('viewBox=${shape.viewBox || "0 0 100 100"}');
    expect(avatarSource).toContain('"--bf-eye": shape.eyeColor || "#231a2e"');
    expect(avatarSource).toContain('shape.eyeStretch || 1.55');
  });

  it("migrates saved sprite keys without exposing them as options", () => {
    expect(Object.keys(LEGACY_AVATARS)).toHaveLength(22);
    for (const [oldKey,newKey] of Object.entries(LEGACY_AVATARS)) {
      expect(SOFT_KEYS).toContain(newKey);
      expect(normalizeSettings({avatar:oldKey}).avatar).toBe(newKey);
      expect(PICKABLE_AVATARS).not.toContain(oldKey);
    }
    expect(normalizeSettings({avatar:"unknown"}).avatar).toBe("");
    expect(avatarSource).toContain('export const MAIN_CHAR = BASE_KEYS[0]');
    expect(avatarSource).not.toContain('spriteUrl(');
    expect(avatarSource).not.toContain('class="bf-img"');
  });
  it("gives all four catalog bots unique SVG identities", () => {
    const vals = Object.values(CATALOG_AVATARS);
    expect(new Set(vals).size).toBe(vals.length);
    for (const [key, owner] of Object.entries(CATALOG_AVATARS)) {
      expect(JSON.parse(read(`bots/${owner}/bot.json`)).avatar).toBe(key);
      expect(PICKABLE_AVATARS).not.toContain(key);
    }
  });
  it("retains one state/reactivity system and native SVG eye animation", () => {
    for (const fragment of ['class="bf-figure"', 'class="bf-lid"', "watchPointer()", "SHOT_EYES", "STATE_EYES", 'data-shot=', 'data-state=', 'SOFT_KEYS.filter'])
      expect(avatarSource).toContain(fragment);
    for (const fragment of ['.bot-face .bf-figure', '.bf-eyes .e', 'bf-blink', 'bf-breathe', 'bf-done', 'bf-error', 'bf-poke', 'bf-hop', 'bf-snore'])
      expect(style).toContain(fragment);
  });
  it("keeps the site's SVG shapes synchronized with the app", () => {
    const site = read("site/src/lib/bots.ts");
    for (const key of SOFT_KEYS) {
      expect(site).toContain(JSON.stringify(key));
      expect(site).toContain(JSON.stringify(SOFT_SHAPES[key].path));
    }
    expect(read("site/src/components/BotFace.astro")).toContain('class="bf-figure"');
    expect(read("site/src/lib/catalog.ts")).toContain("data:image/svg+xml");
  });
});
