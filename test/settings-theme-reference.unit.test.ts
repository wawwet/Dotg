import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../web/ui");
const source = fs.readFileSync(path.join(root, "screens/settings.js"), "utf8");
const css = fs.readFileSync(path.join(root, "css/settings.css"), "utf8");

describe("Appearance theme reference", () => {
  it("renders the reference's three original image URLs, not the old CSS sketches", () => {
    expect(source).toContain("https://optim-images.krea.ai/https---s-krea-ai-ThemeSystem-png-512.webp");
    expect(source).toContain("https://optim-images.krea.ai/https---s-krea-ai-ThemeLight-png-512.webp");
    expect(source).toContain("https://optim-images.krea.ai/https---s-krea-ai-ThemeDark-png-512.webp");
    expect(source).not.toContain("ThemeSketch");
    expect(css).not.toContain(".tsk-main");
  });

  it("uses labelled three-way radios wired to the existing theme setter", () => {
    expect(source).toContain('data-slot="radio-group"');
    expect(source).toContain('role="radiogroup"');
    expect(source).toContain('data-slot="label"');
    expect(source).toContain('data-slot="radio-group-item"');
    expect(source).toContain('role="radio"');
    expect(source).toContain('data-state=${value === v ? "checked" : "unchecked"}');
    expect(source).toContain('aria-checked=${value === v ? "true" : "false"}');
    expect(source).toContain('data-slot="radio-group-indicator"');
    expect(source).toContain('onClick=${() => v !== value && onChange(v)}');
    expect(source).toContain('onChange=${(m) => { setThemeMode(m); saved(); }}');
  });

  it("preserves the exact three-column sizes and hover motion", () => {
    expect(css).toContain("grid-template-columns: repeat(3, minmax(0, 1fr));");
    expect(css).toContain("gap: var(--space-1-5);");
    expect(css).toContain(".theme-cards { gap: var(--space-3); }");
    expect(css).toContain("border-radius: var(--r-card);");
    expect(css).toContain("width: 16px;");
    expect(css).toContain("height: 16px;");
    expect(css).toContain("width: 6px;");
    expect(css).toContain("height: 6px;");
    expect(css).toContain("transition: transform var(--dur-exact-200) var(--ease-native-ease-out);");
    const visualTokens = fs.readFileSync(path.resolve(import.meta.dirname, "../web/ui/design/tokens/site-visual.css"), "utf8");
    for (const token of ["--dur-exact-200: 200ms;","--ease-native-ease-out: ease-out;"]) expect(visualTokens).toContain(token);
    const primitives = fs.readFileSync(path.resolve(import.meta.dirname, "../web/ui/design/tokens/primitives.css"), "utf8");
    expect(primitives).toContain("--space-1-5: 6px;");
    expect(primitives).toContain("--space-3: 12px;");
    expect(css).toContain("transform: scale(1.03);");
  });
});
