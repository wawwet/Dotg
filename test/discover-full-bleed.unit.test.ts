import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

const main = read("web/ui/main.js");
const shell = read("web/ui/css/shell.css");
const hero = read("web/ui/css/discover-hero.css");
const heroUI = read("web/ui/components/discover-hero.js");
const sharedUI = read("web/ui/components/ui.js");

describe("Studio (formerly Discover) edge-to-edge presentation", () => {
  it("applies the bleed class only on the Studio route", () => {
    expect(main).toContain('view === "studio" ? " discover-edge-to-edge" : ""');
    expect(main).toContain('view === "studio" && html');
  });

  it("overrides the shared main-pane gutters without touching other routes", () => {
    expect(shell).toContain('margin: var(--pane-gap) var(--pane-gap) var(--pane-gap) 0;');
    expect(hero).toMatch(/\.app > \.main\.discover-edge-to-edge\s*\{\s*margin: 0;\s*padding-top: 0;/);
    expect(hero).toMatch(/:root\.win-app \.app > \.main\.discover-edge-to-edge\s*\{\s*margin: 0;\s*padding-top: 0;/);
    expect(hero).not.toContain('calc(100svh - 2 * var(--pane-gap))');
  });

  it("positions the existing Explore Composer above mobile tabs, outside the hero clipping layer", () => {
    expect(heroUI).toContain('import { Portal } from "./ui.js";');
    expect(sharedUI).toContain("export function Portal({ children })");
    expect(heroUI).toContain('window.matchMedia("(max-width: 700px)")');
    expect(heroUI).toContain('mobile && el(Portal, null,');
    expect(heroUI).toContain('class: "discover-mobile-composer-dock"');
    expect(heroUI).toContain('!mobile && el("div", { class: "discover-hero-prompt" }, composer)');
    expect(heroUI.match(/el\\(Composer, \\{/g)).toHaveLength(1);
    expect(hero).toContain(".discover-mobile-composer-dock {");
    expect(hero).toContain("z-index: calc(var(--mobile-bottom-nav-z) + 1);");
    expect(hero).toContain("bottom: calc(var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + env(safe-area-inset-bottom, 0px));");
    expect(hero).toContain("padding: 0 var(--space-3);");
    expect(hero).toContain(".discover-mobile-composer-dock .discover-hero-prompt {");
    expect(hero).toContain("pointer-events: auto;");
  });

  it("fills the viewport including the mobile safe-height layout", () => {
    expect(hero).toContain('min-height: max(var(--discover-hero-min-height), 100vh);');
    expect(hero).toContain('.discover-hero { min-height: 100dvh; }');
    expect(hero).toContain('.discover-catalog');
    expect(hero).toContain('.discover-hero-examples');
  });
});
