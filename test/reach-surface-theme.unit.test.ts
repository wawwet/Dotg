import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const ui = (p: string) => fs.readFileSync(path.join(root, "web/ui", p), "utf8");
const site = (p: string) => fs.readFileSync(path.join(root, "site", p), "utf8");
const tokens = ui("design/tokens/site-visual.css");
const light = tokens.split(':root, [data-theme="light"] {')[1]?.split('[data-theme="dark"] {')[0] || "";
const dark = tokens.split('[data-theme="dark"] {')[1]?.split("/* Keep reduced-transparency")[0] || "";

describe("Shared settings-card surface", () => {
  it("uses solid neutral colors with one Krea hairline border", () => {
    const marketing = site("src/styles/tokens.css");
    expect(light).toContain("--site-surface-bg: #ffffff;");
    expect(dark).toContain("--site-surface-bg: #171717;");
    expect(light).toContain("--site-card-border: rgba(0, 0, 0, .10);");
    expect(dark).toContain("--site-card-border: rgba(255, 255, 255, .15);");
    expect(tokens).toContain("--site-card-ring: inset 0 0 0 1px var(--site-card-border);");
    expect(tokens).toContain("--site-card-blur: none;");
    expect(marketing).toContain("--glass: #171717;");
    expect(marketing).toContain("--glass: #ffffff;");
    expect(marketing).toContain("--glass-ring: inset 0 0 0 1px var(--glass-edge);");
  });

  it("does not stack the prior double glass outline on cards", () => {
    const files = [
      "design/components/list.css", "css/settings.css", "css/apps.css",
      "css/chat.css", "css/shell.css", "design/components/sheet.css",
      "css/templates.css", "css/scheduled.css", "css/guide.css", "css/skills.css",
    ];
    for (const p of files) {
      expect(ui(p), p).toContain("var(--site-card-ring)");
    }
    expect(ui("design/components/list.css")).toContain("background: var(--site-surface-bg);");
    expect(ui("design/components/list.css")).not.toContain("var(--site-glass-ring)");
    expect(ui("css/settings.css")).toContain("box-shadow: none; /* Background host, not a second outlined card */");
    expect(ui("css/settings.css")).not.toContain("var(--site-glass-ring)");
    expect(ui("screens/settings.js")).toContain('class="list settings-card settings-card-rows"');
    expect(ui("css/settings.css")).toContain("border: 1px solid var(--site-card-border);");
    expect(ui("css/settings.css")).toContain("border-top: var(--hairline) solid var(--site-card-border);");
    expect(ui("css/settings.css")).toContain("box-shadow: none;");

    expect(ui("css/apps.css")).not.toContain("var(--site-glass-ring)");
    expect(ui("css/templates.css")).not.toContain("var(--site-glass-ring)");
  });

  it("preserves independent composer and floating glass controls", () => {
    const chat = ui("css/chat.css");
    expect(chat).toContain("--composer-bg: var(--glass-float);");
    expect(chat).toContain("--composer-shadow: var(--drop-float);");
    expect(chat).toContain("box-shadow: var(--site-glass-ring), var(--composer-shadow);");
    expect(tokens).toContain("--glass-filter-lg: blur(36px) saturate(180%);");
    expect(tokens).toContain("--site-grain: none;");
    expect(tokens).toContain("--site-surface-bg: #ffffff;");
    expect(tokens).toContain("--site-surface-bg: #171717;");
  });
});
