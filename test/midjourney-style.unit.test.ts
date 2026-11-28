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

  it("keeps the current font names while controls use Krea-scale radii", () => {
    expect(tokens).toContain('font-family: "DM Sans"');
    expect(tokens).toContain('font-family: "JetBrains Mono"');
    expect(tokens).toContain("--r-ctl: 10px;");
    expect(tokens).toContain("--r-composer: 32px;");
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


/** Consumer regressions: changing tokens alone does not migrate local styles. */
describe("Krea consumer adoption across app surfaces", () => {
  const read = (file: string) => fs.readFileSync(path.join(ui, file), "utf8");
  it("uses the shared palette and motion in the active Chat and Studio composer", () => {
    const text = read("css/composer-next.css");
    for (const role of ["ink: var(--fg)", "control-muted: var(--muted)", "border: var(--line-strong)", "initial-caret: var(--accent)", "ease: var(--ease-out)"])
      expect(text).toContain("--composer-next-" + role);
    expect(text).not.toContain("oklch(.579 .2497 257.07)");
    expect(text).toContain("border-radius: var(--r-composer)");
  });
  it("reserves reference-image space at Discover selector specificity", () => {
    const text = read("css/composer-next.css");
    expect(text).toContain('.discover-hero .composer.discover-composer.composer-next[data-has-references="true"]');
    expect(text).toContain("height: calc(116px + var(--composer-next-ref-height) + var(--composer-next-extra-height, 0px))");
  });
  it("keeps Board geometry and optional card styles in the single workspace Board", () => {
    const board = fs.readFileSync(path.resolve(import.meta.dirname, "../src/workspace/board/board.css"), "utf8");
    const cards = fs.readFileSync(path.resolve(import.meta.dirname, "../src/workspace/board/cards.css"), "utf8");
    expect(board).toContain("@scope (.dotg-board)");
    const dock = fs.readFileSync(path.resolve(import.meta.dirname, "../src/workspace/ui/dock.css"), "utf8");
    expect(dock).toContain("var(--composer-next-surface-bg");
    expect(board).not.toContain("#board-toolbar");
    expect(dock).toContain("#board-toolbar");
    expect(cards).toContain("border-radius: var(--r-card)");
    expect(cards).toContain("box-shadow: var(--shadow-card)");
    expect(fs.existsSync(path.resolve(import.meta.dirname, "../web/ui/css/board.css"))).toBe(false);
  });
  it("does not pin Apps actions or Library filters to a separate theme", () => {
    const apps = read("css/apps.css");
    expect(apps).not.toContain("--btn-bg: #ffffff");
    expect(apps).toContain("--btn-fg: var(--on-primary)");
    expect(apps).toContain("box-shadow: var(--ring)");
    const library = read("css/library.css");
    expect(library).not.toContain('[data-theme="dark"] .lib-filter-pill');
    expect(library).toContain("outline: 1px solid var(--line-strong)");
  });
  it("uses app theme and accessibility preferences in Studio definition text", () => {
    const text = read("css/studio-bot-definition.css");
    for (const role of ["--bot-def-bg: var(--bg)", "--bot-def-ink: var(--fg)", "--bot-def-blue: var(--accent)", "--bot-def-done-ink: var(--green)", '[data-motion="off"]'])
      expect(text).toContain(role);
  });
  it("keeps floating consumers on shared shadow owners", () => {
    expect(read("design/components/popover.css")).not.toContain("0 20px 50px -12px var(--site-picker-shadow)");
    expect(read("design/tokens/discover.css")).toContain("--discover-hero-prompt-shadow: var(--drop-pop)");
    for (const file of ["css/apps.css", "css/library.css", "css/settings.css"])
      expect(read(file)).toContain("box-shadow: var(--seg-edge)");
  });
});
