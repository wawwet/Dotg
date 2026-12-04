import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const UI = path.resolve(import.meta.dirname, "..", "web", "ui");
const read = (p: string) => fs.readFileSync(path.join(UI, p), "utf8");
const component = read("components/tilted-cards/index.js");
const css = read("css/tilted-cards.css");
const tokens = read("design/tokens/tilted-cards.css");
const content = read("content/tilted-cards-content.js");
const home = read("screens/home.js");

describe("Tilted cards: general component + one content file", () => {
  it("the content file starts with the placeholder notice and has the five reference cards", async () => {
    expect(content.split("\n")[0]).toMatch(/^\/\/ PLACEHOLDER \(temporary\)/);
    expect(content).toContain("Replace this file's cards");
    const mod = await import(path.join(UI, "content/tilted-cards-content.js"));
    expect(mod.tiltedCards.map((c: any) => c.id)).toEqual(["product-ad", "keyframed-portal", "paper-collage", "talking-head", "invisible-glass"]);
    expect(mod.tiltedCards.map((c: any) => c.tilt)).toEqual([-7.164, 7.75, -7.447, 7.429, -19.364]);
    for (const c of mod.tiltedCards) {
      expect(c.placeholder).toBe(true);
      expect(c.source).toBe("cardboard.ai");
      for (const k of ["webm", "mp4", "poster"]) expect(fs.existsSync(new URL(c.media[k]).pathname)).toBe(true);
    }
    expect(mod.tiltedCards[4].desktopOnly).toBe(true);
    expect(mod.tiltedCards[4].mobile).toBeNull();
  });

  it("home.js holds no design values; it only passes content to the component", () => {
    expect(home).toContain('from "../components/tilted-cards/index.js"');
    expect(home).toContain('from "../content/tilted-cards-content.js"');
    const code = home.replace(/\/\/.*$/gm, "").replace(/<\/?h1\b/g, "<h");   // the h1 tag name is markup, not a number
    expect(code).not.toMatch(/\d/);                       // no numbers at all
    expect(code).not.toMatch(/deg|px|rem|style=|onPress/);
  });

  it("the component holds no content numbers and does not import Home or discover code", () => {
    const code = component.replace(/\/\/.*$/gm, "").replace(/.*<svg className="tilted-card-play".*\n/, "").replace("/ 180", "");   // the play glyph path is icon geometry, not content
    expect(code).not.toMatch(/discover|screens\/home/);
    expect(code).not.toMatch(/\b\d+\.\d+\b/);              // no decimals (tilts, sizes)
    expect(code).not.toMatch(/\b(?:\d{3,})\b/);            // no ms / px values
    expect(component).toContain("onPress?.(card)");
  });

  it("CSS follows the reference rules: scale, breakpoint, RTL mirror, reduced motion", () => {
    expect(tokens).toContain("--tilted-cards-scale: min(1px, 0.2488vw);");
    expect(tokens).toContain("--tilted-card-dur: 500ms;");
    expect(css).toContain("@media (min-width: 701px)");
    expect(css).toContain("transform: translate(-50%, -50%)");
    expect(css).toContain("transform: rotate(var(--tc-tilt))");
    expect(css).toContain(".tilted-card:dir(rtl)");
    expect(css).toMatch(/data-motion="reduce"\], \[data-motion="off"\]\) \.tilted-card \{ animation: none/);
    expect(component).toContain('"reduce", "off"');
    expect(component).toContain("<img className=\"tilted-card-media\"");
  });
});
