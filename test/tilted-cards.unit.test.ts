import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const UI = path.resolve(import.meta.dirname, "..", "web", "ui");
const ROOT_UI = path.resolve(UI, "../../ui");
const component = fs.readFileSync(path.join(ROOT_UI, "components/tilted-cards/index.tsx"), "utf8");
const css = fs.readFileSync(path.join(ROOT_UI, "css/tilted-cards.css"), "utf8");
const content = fs.readFileSync(path.join(ROOT_UI, "components/tilted-cards/content.ts"), "utf8");
const home = fs.readFileSync(path.join(ROOT_UI, "pages/home.tsx"), "utf8");
const layout = fs.readFileSync(path.join(ROOT_UI, "live/layout.tsx"), "utf8");

describe("Tilted cards: general component + one content file", () => {
  it("the content file starts with the placeholder notice and has the five reference cards", async () => {
    expect(content.split("\n")[0]).toMatch(/^\/\/ PLACEHOLDER \(temporary\)/);
    expect(content).toContain("Replace this file's cards");
    const mod = await import("../ui/components/tilted-cards/content");
    expect(mod.tiltedCards.map((c: any) => c.id)).toEqual(["product-ad", "keyframed-portal", "paper-collage", "talking-head", "invisible-glass"]);
    expect(mod.tiltedCards.map((c: any) => c.tilt)).toEqual([-7.164, 7.75, -7.447, 7.429, -19.364]);
    for (const c of mod.tiltedCards) {
      expect(c.placeholder).toBe(true);
      expect(c.source).toBe("cardboard.ai");
      for (const k of ["webm", "mp4", "poster"]) expect(fs.existsSync(path.join(ROOT_UI, "assets", "tilted-cards", path.basename(c.media[k as keyof typeof c.media])))).toBe(true);
    }
    expect(mod.tiltedCards[4].desktopOnly).toBe(true);
    expect(mod.tiltedCards[4].mobile).toBeNull();
  });

  it("the React Home page passes content to the card component without design values", () => {
    expect(home).toContain('import { TiltedCards } from "../components/tilted-cards"');
    expect(home).toContain('import { tiltedCards, tiltedCardsConfig } from "../components/tilted-cards/content"');
    const code = home.replace(/<svg[^>]*className="home-orline-icon"[^>]*>[\s\S]*?<\/svg>/g, "").replace(/\/\/.*$/gm, "").replace(/<\/?h1\b/g, "<h");   // the h1 tag name is markup, not a number
    expect(code).not.toMatch(/(?<![\w$])\d/);              // no numeric literals (media.mp4 is a field)
    expect(code).not.toMatch(/deg|px|rem|style=/);
  });

  it("renders the original cards above the Home copy and composer", () => {
    expect(home).toContain('examples={examples}');
    expect(home).not.toContain("<details");
    expect(layout.indexOf("{examples}")).toBeLessThan(layout.indexOf('className="hl-home-copy"'));
    expect(layout.indexOf("{examples}")).toBeLessThan(layout.indexOf('className="hl-home-composer"'));
  });

  it("the component holds no content numbers and does not import Home or discover code", () => {
    const code = component.replace(/\/\/.*$/gm, "").replace(/.*<svg className="tilted-card-play".*\n/, "").replace("/ 180", "");   // the play glyph path is icon geometry, not content
    expect(code).not.toMatch(/discover|screens\/home/);
    expect(code).not.toMatch(/\b\d+\.\d+\b/);              // no decimals (tilts, sizes)
    expect(code).not.toMatch(/\b(?:\d{3,})\b/);            // no ms / px values
    expect(component).toContain("onPress?.(card)");
  });

  it("CSS follows the reference rules: scale, breakpoint, RTL mirror, reduced motion", () => {
    expect(css).toContain("--tilted-cards-scale: min(1px, 0.2488vw);");
    expect(css).toContain("--tilted-card-dur: 500ms;");
    expect(css).toContain("@media (min-width: 701px)");
    expect(css).toContain("transform: translate(-50%, -50%)");
    expect(css).toContain("transform: rotate(var(--tc-tilt))");
    expect(css).toContain(".tilted-card:dir(rtl)");
    expect(css).toMatch(/data-motion="reduce"\], \[data-motion="off"\]\) \.tilted-card \{ animation: none/);
    expect(component).toContain('"reduce", "off"');
    expect(component).toContain("<img className=\"tilted-card-media\"");
  });
});
