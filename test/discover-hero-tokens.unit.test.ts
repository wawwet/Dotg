import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const hero = read("web/ui/css/discover-hero.css");
const tokens = read("web/ui/design/tokens/site-visual.css");
const design = read("web/ui/design/index.css");
const index = read("web/ui/index.html");
const discover = read("web/ui/screens/discover.js");

describe("Discover hero stylesheet tokens", () => {
  it("defines every referenced Discover-specific variable in the loaded design token layer", () => {
    const used = new Set([...hero.matchAll(/var\((--discover-hero-[\w-]+)\)/g)].map((m) => m[1]));
    const declared = new Set([...tokens.matchAll(/(--discover-hero-[\w-]+)\s*:/g)].map((m) => m[1]));
    expect(used.size).toBe(80);
    expect([...used].filter((v) => !declared.has(v))).toEqual([]);
    expect([...declared].filter((v) => !used.has(v))).toEqual([]);
    expect(design).toContain('@import url("tokens/site-visual.css") layer(tokens)');
    expect(index).toContain('href="/amb/static/css/discover-hero.css"');
  });

  it("keeps the supplied full-screen visual hierarchy and responsive examples", () => {
    expect(tokens).toContain("--discover-hero-min-height: 700px;");
    expect(tokens).toContain("--discover-hero-title-size: 88px;");
    expect(tokens).toContain("--discover-hero-style-image-step: 22px;");
    expect(tokens).toContain("--discover-hero-example-w: 192px;");
    expect(tokens).toContain("--discover-hero-example-h: 120px;");
    expect(tokens).toContain("--discover-hero-prompt-bg: rgba(24, 26, 29, .8);");
    expect(tokens).toContain("--discover-hero-bg: #151719;");
    expect(hero).toContain("@media (max-width: 1023px)");
    expect(hero).toContain("@media (max-width: 639px)");
  });

  it("preserves the existing Discover catalog below the Hero", () => {
    expect(discover).toContain("<${DiscoverHero}");
    expect(discover).toContain('class="discover-catalog"');
    expect(discover).toContain("cards(featured, true)");
    expect(discover).toContain("cards(rest, false)");
  });
});
