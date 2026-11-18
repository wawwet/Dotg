import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (name: string) => fs.readFileSync(path.join(root, name), "utf8");

const data = read("web/ui/lib/studio-hex-data.js");
const component = read("web/ui/components/studio-hex-showcase.js");
const screen = read("web/ui/screens/discover.js");
const css = read("web/ui/css/studio-hex.css");
const tokens = read("web/ui/design/tokens/discover.css");
const html = read("web/ui/index.html");

describe("Studio static HEX advertising showcase", () => {
  it("preserves all six source swatches with exact supplied HEX values", () => {
    for (const code of ["#7EC8F2", "#FFC12E", "#D9C3A3", "#2F5D46", "#B9A3E8"])
      expect(data).toContain(code);
    for (const label of ["Original", "Sky blue", "Sunflower", "Sand", "Forest", "Lilac"])
      expect(data).toContain('"label": "' + label + '"');
    expect(component).toContain('useState("sand")');
    expect(component).toContain('role="radiogroup"');
    expect(component).toContain('role="radio"');
    expect(component).toContain('aria-checked=${selected === color.id}');
    expect(component).toContain('onSwatchKeyDown');
    expect(component).toContain('aria-live="polite"');
  });

  it("preserves all nine real sample image pairs, names and source aspect ratios", () => {
    for (const name of ["Plush", "911", "Desk fan", "Dress", "Kitchen island", "Glass stand", "Lip gloss", "Sofa", "Tunnel"])
      expect(data).toContain('"name": "' + name + '"');
    expect((data.match(/https:\/\/s\.krea\.ai\/k3-landing-final\//g) || []).length).toBe(18);
    expect(data).toContain("hexf-5-sunflower.webp");
    expect(data).toContain("hexf-5-sand.webp");
    expect(data).toContain("hexf-3-sunflower-v2.webp");
    expect(data).toContain("hexf-2-sand-v2.webp");
    expect(data).toContain('"ratio": "1400 / 786"');
    expect(data).toContain('"ratio": "1400 / 600"');
    expect(data).toContain('"delay": 0');
    expect(data).toContain('"delay": 560');
  });

  it("keeps swatch selection and the photo preview honest for colors without supplied image files", () => {
    expect(component).toContain('selected === "sunflower" || selected === "sand"');
    expect(component).toContain('if (id === "sunflower" || id === "sand") setAvailablePreview(id)');
    expect(component).toContain('Image samples for ${swatch.label} were not included in the reference.');
    expect(component).toContain('studio-hex-base');
    expect(component).toContain('studio-hex-result');
    expect(component).toContain('studio-hex-edge');
    expect(component).toContain('aspectRatio: item.ratio');
    expect(component).not.toContain("fetch(");
    expect(component).not.toContain("onGenerate");
  });

  it("mounts after the Studio Hero and before the original catalog without altering Composer", () => {
    expect(screen).toContain('import { StudioHexShowcase } from "../components/studio-hex-showcase.js"');
    const heroIndex = screen.indexOf("<${DiscoverHero}");
    const promoIndex = screen.indexOf("<${StudioHexShowcase}");
    const catalogIndex = screen.indexOf('class="discover-catalog"');
    expect(heroIndex).toBeGreaterThan(-1);
    expect(promoIndex).toBeGreaterThan(heroIndex);
    expect(catalogIndex).toBeGreaterThan(promoIndex);
    expect(screen).toContain('document.getElementById("studio-hex-showcase")');
    expect(screen).toContain("cards(featured, true)");
    expect(screen).toContain("cards(rest, false)");
    expect(html).toContain('href="/amb/static/css/studio-hex.css"');
  });

  it("keeps CSS scoped, data-driven, responsive and motion-safe", () => {
    expect(css).toContain("@layer app {");
    expect(css).toContain(".studio-hex {");
    expect(css).toContain("scroll-snap-type: x proximity;");
    expect(css).toContain("--delay");
    expect(css).toContain("@media (max-width: 760px)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).not.toContain("body .composer");
    const referenced = new Set([...css.matchAll(/var\((--studio-hex-[\w-]+)\)/g)].map((m) => m[1]));
    const declared = new Set([...tokens.matchAll(/(--studio-hex-[\w-]+)\s*:/g)].map((m) => m[1]));
    expect([...referenced].filter((name) => !declared.has(name))).toEqual([]);
  });
});
