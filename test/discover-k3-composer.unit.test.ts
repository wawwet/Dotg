import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const source = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const composer = source("web/ui/components/composer.js");
const hero = source("web/ui/components/discover-hero.js");
const command = source("web/ui/components/command-picker.js");
const upload = source("web/ui/lib/composer-attachments.js");
const css = source("web/ui/css/discover-hero.css");
const tokens = source("web/ui/design/tokens/discover.css");
const discover = source("web/ui/screens/home.js");
const main = source("web/ui/main.js");

describe("Discover Composer Krea 3 variant", () => {
  it("uses one shared source-based Composer for Chat and Discover", () => {
    expect(hero).toContain("el(Composer, {");
    expect(hero).toContain('variant: "discover-hero"');
    expect(composer).toContain('const hero = variant === "discover-hero"');
    expect(composer).toContain('composer composer-next');
    expect(composer).toContain('data-composer-state=${expanded ? "expanded" : "initial"}');
    expect(composer).toContain('class="composer-next-refs"');
    expect(composer).toContain('class="composer-next-model"');
    expect(composer).toContain('class="composer-next-original"');
    expect(composer).toContain('contentEditable="plaintext-only"');
    expect(composer).toContain('bindComposerEditor(el)');
    expect(composer).toContain('onAddReferences?.(e)');
    expect(composer).toContain('onRemoveReference?.(reference.id)');
    expect(composer).toContain('onShowOriginal');
    expect(composer).toContain('onSend()');
    expect(composer).toContain('onStop');
    expect(composer).not.toContain('leading = null');
  });

  it("wires real reference upload and numbered context, not placeholder attachments", () => {
    expect(composer).toContain('type="file" multiple accept=${hero ? "image/*" : "*/*"} hidden');
    expect(composer).toContain("onChange=${(e) => { if (hero) onAddReferences?.(e); }}");
    expect(composer).toContain("onClick=${() => onRemoveReference?.(reference.id)}");
    expect(composer).toContain("references.map((reference, i)");
    expect(hero).toContain("uploadComposerAttachment(bot.id, file)");
    expect(hero).toContain("URL.createObjectURL(file)");
    expect(hero).toContain("URL.revokeObjectURL(");
    expect(hero).toContain("promptWithReferences(prompt.trim() || current.prompt, references)");
    expect(hero).toContain('workspace file "');
    expect(upload).toContain('"/chat/attachments?name="');
    expect(upload).toContain('"application/octet-stream"');
    expect(upload).toContain("10 * 1024 * 1024");
    expect(command).toContain("uploadComposerAttachment(bot.id, file)");
  });

  it("keeps original image gallery, current model picker and existing chat send runtime", () => {
    expect(hero).toContain('class: "discover-hero-background"');
    expect(hero).toContain('class: "discover-hero-examples"');
    expect(hero).toContain("setActive(i)");
    expect(hero).toContain("setPrompt(examples[i].prompt)");
    expect(composer).toContain("<${ModelPicker} anchor=${modelRef.current}");
    expect(discover).not.toContain("DiscoverHero");   // Home no longer mounts the hero; the component file is kept for reuse
    expect(main).toContain("models=${models}");
    expect(main).toContain("onGenerate=${generateFromDiscover}");
    expect(main).toContain("setDiscoverRun({ botId: target, text: prompt, nonce:");
  });

  it("preserves the original dark glass palette instead of the accidentally added light shell", () => {
    expect(tokens).toContain("--discover-edit-bg: var(--discover-hero-prompt-bg);");
    expect(tokens).toContain("--discover-hero-prompt-bg: rgba(24, 26, 29, .80);");
    expect(tokens).toContain("--discover-edit-text: var(--discover-hero-ink);");
    expect(tokens).toContain("--discover-edit-placeholder: var(--discover-hero-ink-50);");
    expect(tokens).toContain("--discover-edit-model-bg: var(--discover-hero-ink);");
    expect(tokens).toContain("--discover-edit-send-bg: var(--discover-hero-ink);");
    expect(tokens).toContain("--discover-edit-send-fg: var(--discover-hero-button-ink);");
    expect(tokens).not.toContain("--discover-edit-bg: rgba(245, 245, 245, .85);");
  });

  it("defines every new Discover-only style token with mobile reference dimensions", () => {
    const vars = new Set([...css.matchAll(/var\((--discover-edit-[\w-]+)\)/g)].map((m) => m[1]));
    const defined = new Set([...tokens.matchAll(/(--discover-edit-[\w-]+)\s*:/g)].map((m) => m[1]));
    expect(vars.size).toBeGreaterThan(15);
    expect([...vars].filter((v) => !defined.has(v))).toEqual([]);
    expect(css).toContain("width: var(--discover-edit-ref-size)");
    expect(css).toContain("width: var(--discover-edit-ref-size-lg)");
    expect(css).toContain("resize: none;");
    expect(css).toContain("background: var(--discover-edit-bg)");
    expect(css).toContain(".app > .main.discover-edge-to-edge");
    expect(css).toContain(".discover-hero-examples");
  });
});
