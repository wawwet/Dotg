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
const entry = read("web/ui/index.html");

describe("Studio HEX showcase — exact source DOM structure", () => {
  it("uses the original section/head/controls/track structure, without invented display blocks", () => {
    expect(component).toContain('class="hex studio-hex"');
    expect(component).toContain('id="k3-hex-heading" class="k3-title"');
    expect(component).toContain('class="head k3-grid k3-head"');
    expect(component).toContain('class="k3-sub"');
    expect(component).toContain('class="controls"');
    expect(component).toContain('class="prompt" aria-live="polite"');
    expect(component).toContain('class="prompt-dot"');
    expect(component).toContain('class="prompt-text"');
    expect(component).toContain('class="ghost" aria-hidden="true"');
    expect(component).toContain('class="swatches" role="radiogroup"');
    expect(component).toContain('class="track"');
    expect(component).toContain('class="card"');
    expect(component).toContain('class="frame"');
    expect(component).toContain('class="edge"');
    expect(component).toContain('class="name"');
    expect(component).not.toContain("studio-hex-preview-note");
    const header = component.indexOf('class="head k3-grid k3-head"');
    const controls = component.indexOf('class="controls"');
    const track = component.indexOf('class="track"');
    expect(header).toBeLessThan(controls);
    expect(controls).toBeLessThan(track);
  });

  it("preserves six swatches with their exact HEX codes and accessible selected state", () => {
    for (const code of ["#7EC8F2", "#FFC12E", "#D9C3A3", "#2F5D46", "#B9A3E8"])
      expect(data).toContain(code);
    for (const name of ["Original", "Sky blue", "Sunflower", "Sand", "Forest", "Lilac"])
      expect(data).toContain('"label": "' + name + '"');
    expect(component).toContain('useState("sand")');
    expect(component).toContain('role="radio"');
    expect(component).toContain('aria-checked=${item.id === selected}');
    expect(component).toContain("keyColor(event, i)");
    expect(component).toContain('aria-live="polite"');
    expect(component).toContain('"--hex": color.hex');
    expect(component).toContain('class="chip"');
    expect(component).toContain('class="label"');
  });

  it("uses the nine original sample pairs and the EXACT independent aspect ratios", () => {
    for (const name of ["Plush", "911", "Desk fan", "Dress", "Kitchen island", "Glass stand", "Lip gloss", "Sofa", "Tunnel"])
      expect(data).toContain('"name": "' + name + '"');
    expect((data.match(/https:\/\/s\.krea\.ai\/k3-landing-final\//g) || []).length).toBe(18);
    for (const asset of ["hexf-5-sunflower.webp", "hexf-5-sand.webp", "hexf-3-sunflower-v2.webp", "hexf-2-sand-v2.webp"])
      expect(data).toContain(asset);
    expect(data).toContain('"ratio": "1400 / 786"');
    expect(data).toContain('"ratio": "1400 / 600"');
    expect(data).toContain('"delay": 0');
    expect(data).toContain('"delay": 560');
    expect(component).toContain('"--first-ratio"');
    expect(component).toContain('"--ratio": item.width / item.height');
    expect(component).toContain('aspectRatio: item.ratio');
    expect(component).toContain('"--delay": item.delay + "ms"');
  });

  it("never invents nonexistent photos or invokes AI generation for this ad", () => {
    expect(component).toContain('if (id === "sunflower" || id === "sand") setPreview(id)');
    expect(component).toContain("No corresponding photo set was supplied");
    expect(css).toContain(".studio-hex .studio-hex-sr");
    expect(css).not.toContain("studio-hex-preview-note");
    expect(component).not.toContain("fetch(");
    expect(component).not.toContain("onGenerate");
  });

  it("places showcase after Studio Hero, before its original Featured / Latest catalog", () => {
    expect(screen).toContain('import { StudioHexShowcase } from "../components/studio-hex-showcase.js"');
    const hero = screen.indexOf("<${DiscoverHero}");
    const ad = screen.indexOf("<${StudioHexShowcase}");
    const catalog = screen.indexOf('class="discover-catalog"');
    expect(hero).toBeGreaterThan(-1);
    expect(ad).toBeGreaterThan(hero);
    expect(catalog).toBeGreaterThan(ad);
    expect(screen).toContain('document.getElementById("studio-hex-showcase")');
    expect(screen).toContain("cards(featured, true)");
    expect(screen).toContain("cards(rest, false)");
    expect(entry).toContain('href="/amb/static/css/studio-hex.css"');
  });

  it("uses reference-captured white palette, inline prompt/swatches, exact photo ratios", () => {
    expect(tokens).toContain("--studio-hex-bg: #ffffff;");
    expect(tokens).toContain("--studio-hex-ink: #0a0a0a;");
    expect(css).toContain(".studio-hex > .head.k3-grid.k3-head");
    expect(css).toContain(".studio-hex > .controls");
    expect(css).toContain("flex-wrap: wrap;");
    expect(css).toContain(".studio-hex .swatches");
    expect(css).toContain(".studio-hex > .track");
    expect(css).toContain("calc(var(--studio-hex-track-height) * var(--ratio))");
    expect(css).toContain("animation: studio-hex-edge 650ms");
    expect(css).toContain("@media (max-width: 760px)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).not.toContain("body .composer");
    const referenced = new Set([...css.matchAll(/var\((--studio-hex-[\w-]+)\)/g)].map((m) => m[1]));
    const defined = new Set([...tokens.matchAll(/(--studio-hex-[\w-]+)\s*:/g)].map((m) => m[1]));
    expect([...referenced].filter((name) => !defined.has(name))).toEqual([]);
  });
});
