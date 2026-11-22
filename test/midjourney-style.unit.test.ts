import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/** Guards the Midjourney styling transplanted into the existing Dotg design
 *  system. The JS application is intentionally NOT replaced or imported. */
const ui = path.resolve(import.meta.dirname, "../web/ui");
const tokens = fs.readFileSync(path.join(ui, "design/tokens/site-visual.css"), "utf8");
const primitives = fs.readFileSync(path.join(ui, "design/tokens/primitives.css"), "utf8");
const composer = fs.readFileSync(path.join(ui, "css/chat.css"), "utf8");
const entry = fs.readFileSync(path.join(ui, "design/index.css"), "utf8");

const light = tokens.split(':root, [data-theme="light"] {')[1]?.split('[data-theme="dark"] {')[0] || "";
const dark = tokens.split('[data-theme="dark"] {')[1]?.split('/* Keep reduced-transparency')[0] || "";

describe("Dotg Midjourney theme integration", () => {
  it("keeps Midjourney typography and accent while adopting Reach surface palette", () => {
    for (const fragment of [
      "--bg: #ffffff;", "--composer-next-surface-bg: rgba(255, 255, 255, .36);", "--site-surface-bg: var(--composer-next-surface-bg);",
      "--fg: #0a0a0a;", "--accent: #f2330d;",
    ]) expect(light).toContain(fragment);
    for (const fragment of [
      "--bg: #0a0a0a;", "--composer-next-surface-bg: rgba(33, 33, 33, .28);", "--site-surface-bg: var(--composer-next-surface-bg);",
      "--fg: #fafafa;", "--accent: #f2330d;",
    ]) expect(dark).toContain(fragment);
  });

  it("uses the original font names and compact rounded rectangle controls", () => {
    expect(tokens).toContain('font-family: "DM Sans"');
    expect(tokens).toContain('font-family: "JetBrains Mono"');
    expect(tokens).toContain("--r-ctl: 8px;");
    expect(tokens).toContain("--r-composer: 12px;");
    expect(tokens).toContain("--glass-filter: blur(20px) saturate(170%);");
  });

  it("retains one shared design authority and existing composer behavior", () => {
    expect(entry).toContain('"tokens/site-visual.css"');
    expect(composer).toContain("--composer-bg: var(--glass-float);");
    expect(composer).toContain("--composer-shadow: var(--drop-float);");
    expect(primitives).toContain("--lime-500: #f2330d;");
    expect(tokens).toContain('--site-surface-blur: none;');
  });
});
