import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const discover = read("ui/pages/home.tsx");
const composer = read("web/ui/components/composer.js");
const compressor = read("ui/components/compressor/index.tsx");
const main = read("web/ui/main.js");
const chat = read("web/ui/screens/chat.js");
const css = read("web/ui/css/discover-hero.css");
const tokens = read("web/ui/design/tokens/discover.css");
const designEntry = read("web/ui/design/index.css");
const entry = read("web/ui/index.html");

describe("Discover reference fidelity", () => {
  it("reuses the real Composer and sends via ChatScreen rather than inventing an image engine", () => {
    expect(compressor).toContain("composer-next-refs");
    expect(compressor).toContain("referenceImages.onRemove?.(reference.id)");
    expect(composer).toContain('const hero = variant === "discover-hero"');
    expect(composer).toContain("onAddReferences");
    expect(compressor).toContain("if (hero) referenceImages.onAdd?.(e)");
    expect(compressor).toContain("else if (add.enabled)");
    expect(composer).toContain('menu === "plus" && plusItems');
    expect(composer).toContain('menu === "perm" && permChip');
    expect(main).toContain("generateFromDiscover");
    expect(main).toContain("setDiscoverRun({ botId: target, text: prompt");
    expect(main).toContain("openChat(target)");
    expect(chat).toContain("void send(discoverRun.text)");
    expect(chat).toContain("handledDiscover.current === discoverRun.nonce");
    expect(chat).toContain("items === null");
  });

  it("Home composes tilted cards and the shared expanded Composer", () => {
    expect(discover).toContain("export function HomePage({");
    expect(discover).toContain('data-screen="discover"');
    expect(discover).toContain('from "react"');
    expect(discover).not.toContain("preact");
    expect(main).toContain('<${HomePage}');
    expect(discover).toContain("<TiltedCards");
    expect(discover).toContain("<Composer alwaysExpanded");
    for (const gone of ["DiscoverHero", "StudioBotDefinition", "discover-catalog", "discover-grid", "template-entry", "discoverScroll", 'type="search"'])
      expect(discover).not.toContain(gone);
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
    expect(entry).not.toContain('/amb/static/css/discover-hero.css');
  });
});
