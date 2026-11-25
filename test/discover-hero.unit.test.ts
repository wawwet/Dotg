import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const samples = read("web/ui/lib/discover-examples.js");
const hero = read("web/ui/components/discover-hero.js");
const discover = read("web/ui/screens/discover.js");
const composer = read("web/ui/components/composer.js");
const main = read("web/ui/main.js");
const chat = read("web/ui/screens/chat.js");
const css = read("web/ui/css/discover-hero.css");
const tokens = read("web/ui/design/tokens/discover.css");
const designEntry = read("web/ui/design/index.css");
const entry = read("web/ui/index.html");

describe("Discover hero reference fidelity", () => {
  it("keeps all twelve supplied real image sources and exact first example", () => {
    const url = /https:\/\/optim-images\.krea\.ai\//g;
    expect((samples.match(url) || []).length).toBe(15); // 12 examples + 3 style references
    expect((samples.match(/"id":/g) || []).length).toBe(12);
    expect(samples.indexOf('"id": "yellowrunners"')).toBeLessThan(samples.indexOf('"id": "trench"'));
    expect(samples.indexOf('"id": "trench"')).toBeLessThan(samples.indexOf('"id": "tiger"'));
    expect(samples).toContain("People running. extremely exaggerated wide camera angle");
    expect(samples).toContain("risograph poster");
    expect(samples).toContain("k2-landing-hydra-png-1024.webp");
  });

  it("synchronizes hero image, carousel selection and editor prompt", () => {
    expect(hero).toContain("const [active, setActive] = useState(0)");
    expect(hero).toContain("const current = examples[active]");
    expect(hero).toContain("setActive(i)");
    expect(hero).toContain("setPrompt(examples[i].prompt)");
    expect(hero).toContain("src: current.image");
    expect(hero).toContain('"aria-pressed": i === active');
    expect(hero).toContain('data-slot": "discover-examples"');
    expect(hero).toContain("Math.random()");
    expect(hero).toContain("scrollBy({ left:");
    expect(hero).toContain("scrollIntoView");
  });

  it("retains random, arrows, Learn more and the new reference editor controls", () => {
    for (const label of ["Examples", "Choose random", "Previous examples", "Next examples", "Scroll to learn more"])
      expect(hero).toContain(label);
    expect(hero).toContain("references, onAddReferences: uploadReferences");
    expect(composer).toContain("composer-next-refs");
    expect(composer).toContain("onRemoveReference?.(reference.id)");
    expect(hero).toContain("discover-hero-example");
    expect(hero).toContain("discover-hero-learn");
    expect(hero).toContain('variant: "discover-hero"');
    expect(hero).toContain("prompt.trim() || current.prompt");
  });

  it("reuses the real Composer and sends via ChatScreen rather than inventing an image engine", () => {
    expect(hero).toContain('import { Composer } from "./composer.js"');
    expect(composer).toContain('const hero = variant === "discover-hero"');
    expect(composer).toContain("onAddReferences");
    expect(composer).toContain("if (hero) onAddReferences?.(e)");
    expect(composer).toContain("else if (plusItems)");
    expect(composer).toContain('menu === "plus" && plusItems');
    expect(composer).toContain('menu === "perm" && permChip');
    expect(main).toContain("generateFromDiscover");
    expect(main).toContain("setDiscoverRun({ botId: target, text: prompt");
    expect(main).toContain("openChat(target)");
    expect(chat).toContain("void send(discoverRun.text)");
    expect(chat).toContain("handledDiscover.current === discoverRun.nonce");
    expect(chat).toContain("items === null");
  });

  it("preserves Featured, Latest, search, templates and scroll-to-library", () => {
    expect(discover).toContain('class="discover-grid big"');
    expect(discover).toContain('class="discover-grid"');
    expect(discover).toContain('class="discover-catalog"');
    expect(discover).toContain('id="discover-library"');
    expect(discover).toContain("discoverScroll");
    expect(discover).toContain('type="search"');
    expect(discover).toContain('class="template-entry"');
    expect(discover).toContain('document.getElementById("studio-bot-definition")?.scrollIntoView');
  });

  it("matches source geometry and mobile breakpoints without overwriting the global composer", () => {
    expect(tokens).toContain("--discover-hero-title-size: 88px");
    expect(tokens).toContain("--discover-hero-title-size-sm: 48px");
    expect(tokens).toContain("--discover-hero-example-w: 192px");
    expect(tokens).toContain("--discover-hero-example-h: 120px");
    expect(tokens).toContain("--discover-hero-example-w-sm: 128px");
    expect(tokens).toContain("--discover-hero-example-h-sm: 80px");
    expect(tokens).toContain("--discover-hero-example-w-xs: 112px");
    expect(tokens).toContain("--discover-hero-example-h-xs: 64px");
    expect(css).toContain("font-size: var(--discover-hero-title-size)");
    expect(css).toContain("width: var(--discover-hero-example-w)");
    expect(css).toContain("background: var(--discover-hero-overlay)");
    expect(designEntry).toContain('tokens/discover.css');
    expect(css).toContain("scroll-snap-type: x mandatory");
    expect(css).toContain("@media (max-width: 1023px)");
    expect(css).toContain("@media (max-width: 639px)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain(".discover-hero .composer.discover-composer");
    expect(css).not.toContain("body .composer {");
    expect(entry).toContain('/amb/static/css/discover-hero.css');
  });
});
