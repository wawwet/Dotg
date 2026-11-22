import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const ui = (p: string) => fs.readFileSync(path.join(root, "web/ui", p), "utf8");
const site = (p: string) => fs.readFileSync(path.join(root, "site", p), "utf8");
const tokens = ui("design/tokens/site-visual.css");
const light = tokens.split(':root, [data-theme="light"] {')[1]?.split('[data-theme="dark"] {')[0] || "";
const dark = tokens.split('[data-theme="dark"] {')[1]?.split("/* Keep reduced-transparency")[0] || "";

describe("Reach glass surface shared across Dotg", () => {
  it("keeps one canonical lighter Reach material for both site and app", () => {
    const marketing = site("src/styles/tokens.css");
    expect(marketing).toContain("--glass: #262626;");
    expect(marketing).toContain("--glass: #f5f5f5;");
    expect(dark).toContain("--bg: #060706;");
    expect(dark).toContain("--site-surface-bg: #262626;");
    expect(light).toContain("--bg: #f4f5f7;");
    expect(light).toContain("--site-surface-bg: #f5f5f5;");
    expect(light).toContain("--glass-settings: var(--bg);");
    expect(dark).toContain("--glass-settings: var(--bg);");
    expect(tokens).toContain("--site-surface-blur: blur(20px) saturate(170%);");
    expect(tokens).toContain("--glass-filter-lg: blur(36px) saturate(180%);");
    expect(tokens).toContain("--site-glass-ring: inset 0 1px 0 var(--site-glass-hi), inset 0 0 0 1px var(--site-glass-edge);");
    expect(light).toContain("opacity=\'.035\'");
    expect(dark).toContain("opacity=\'.05\'");
  });

  it("styles existing surfaces instead of introducing parallel UI components", () => {
    const files = [
      "design/components/list.css", "css/settings.css", "css/apps.css",
      "css/chat.css", "css/shell.css", "design/components/sheet.css",
      "css/templates.css", "css/scheduled.css", "css/guide.css", "css/skills.css",
    ];
    for (const p of files) {
      const css = ui(p);
      expect(css, p).toContain("var(--site-glass-ring)");
      expect(css, p).toContain("var(--site-grain)");
    }
    expect(ui("design/components/list.css")).toContain("backdrop-filter: var(--site-surface-blur);");
    expect(ui("css/settings.css")).toContain("box-shadow: var(--site-glass-ring);");
  });

  it("keeps reduced-transparency mode solid and preserves composer-specific surface", () => {
    expect(tokens).toContain("--site-surface-blur: none;");
    expect(tokens).toContain("--site-grain: none;");
    expect(tokens).toContain("--site-surface-bg: #f5f5f5;");
    expect(tokens).toContain("--site-surface-bg: #262626;");
    expect(ui("css/chat.css")).toContain("--composer-bg: var(--glass-float);");
    expect(ui("css/chat.css")).toContain("--composer-shadow: var(--drop-float);");
  });
});
