import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../web/ui");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const composer = read("components/composer.js");
const editor = read("lib/composer-editor.js");
const css = read("css/composer-next.css");
const page = read("index.html");
const chat = read("screens/chat.js");
const discover = read("components/discover-hero.js");
const ui = read("components/ui.js");
const midjourneyTokens = read("design/tokens/site-visual.css");

describe("source-based Composer replacement", () => {
  it("replaces the old active DOM with one contenteditable and explicit states", () => {
    expect(composer).toContain('data-view-composer="true"');
    expect(composer).toContain('data-composer-state=${expanded ? "expanded" : "initial"}');
    expect(composer).toContain('contentEditable="plaintext-only"');
    expect(composer).toContain('data-view-composer-editor="true"');
    expect(composer).toContain('data-view-composer-edit-area="true"');
    expect(composer).toContain('data-compressor-expansion-region="prompt"');
    expect(composer).toContain('data-view-composer-expanded-controls="true"');
    expect(composer).toContain('data-view-composer-attach="true"');
    expect(composer).toContain('data-view-composer-model="true"');
    expect(composer).toContain('data-view-composer-microphone="true"');
    expect(composer).toContain('data-view-composer-send="true"');
    expect(composer).not.toContain("<textarea");
    expect(composer).toContain('const expanded = focused || !!(text || "").trim()');
    expect(composer).toContain("setEditorHeight");
    expect(composer).toContain('"--composer-next-extra-height"');
  });

  it("matches user-supplied initial and expanded geometry / surfaces", () => {
    for (const value of [
      "max-width: 768px;", "height: 52px;", "height: calc(116px + var(--composer-next-extra-height, 0px));",
      "padding: 8px;", "padding: 12px;",
      "border-radius: 12px;", "border: .5px solid var(--glass-edge);",
      "backdrop-filter: blur(40px);", "background: var(--glass-float);",
      "box-shadow: inset 0 0 0 .5px var(--glass-edge), var(--drop-pop);",
      "cubic-bezier(.22, 1, .36, 1)", "420ms",
      "left: 52px;", "right: 52px;", "top: 8px;",
      "left: 12px;", "right: 12px;", "top: calc(68px + var(--composer-next-extra-height, 0px));",
      "bottom: 15px;", "width: 36px;", "width: 30px;",
      "font-size: 16px;", "line-height: 24px;",
    ]) expect(css).toContain(value);
    expect(composer).toContain('"Create an animated story"');
    expect(composer).toContain('"Create anything..."');
    expect(composer).toContain('Create\\u00a0');
    expect(composer).not.toContain("Create&nbsp;");
  });

  it("shares the subtle Midjourney reference corner radius across both composer states", () => {
    expect(css).toContain("border-radius: 12px;");
    expect(css).toContain("font-family: var(--font-system);");
    expect(css).not.toContain('font-family: "Suisse Intl"');
    expect(css).not.toContain("border-radius: 32px;");
    expect(css).toContain('.composer.composer-next[data-composer-state="expanded"],');
    expect(css).toContain(".discover-hero .composer.discover-composer.composer-next[data-composer-state=\"expanded\"]");
  });

  it("follows actual Midjourney light and dark theme tokens in both states", () => {
    expect(midjourneyTokens).toContain("--glass-float: #fcfcfc;");
    expect(midjourneyTokens).toContain("--glass-float: #1e1f25;");
    expect(midjourneyTokens).toContain("--fg: #2e3038;");
    expect(midjourneyTokens).toContain("--fg: #ebecef;");
    expect(css).toContain("--composer-next-ink: var(--fg);");
    expect(css).toContain("--composer-next-control-muted: var(--muted);");
    expect(css).toContain("color: var(--placeholder);");
    expect(css).toContain("background: color-mix(in srgb, var(--glass-float) 80%, transparent);");
    expect(css).toContain("background: var(--glass-float);");
    expect(css).toContain("background: var(--send-bg);");
    expect(css).toContain("color: var(--send-fg);");
    expect(css).not.toContain("background: rgb(33, 33, 33);");
    expect(css).not.toContain("--composer-next-ink: oklch(.97 0 0);");
    expect(css).not.toContain("color: #fff;\n    background: #292929;");
  });

  it("preserves the real action paths, model picker, refs, commands and chat send", () => {
    expect(composer).toContain('<${ModelPicker} anchor=${modelRef.current}');
    expect(composer).toContain('<${ComposerCommand} anchor=${plusRef.current}');
    expect(composer).toContain('<${ComposerCommand} anchor=${ta.current}');
    expect(composer).toContain('<${Menu} anchor=${permRef.current}');
    expect(composer).toContain('onSend()');
    expect(composer).toContain('onStop');
    expect(composer).toContain('onAddReferences?.(e)');
    expect(composer).toContain('onRemoveReference?.(reference.id)');
    expect(discover).toContain("uploadComposerAttachment(bot.id, file)");
    expect(chat).toContain('<${Composer} bot=${bot}');
    expect(chat).toContain('onSelectReference=${selectReference}');
    expect(page).toContain('/amb/static/css/composer-next.css');
    expect(page.indexOf("composer-next.css")).toBeGreaterThan(page.indexOf("discover-hero.css"));
  });

  it("keeps existing ref and selection consumers wired to the editor itself", () => {
    expect(editor).toContain("export function bindComposerEditor(el)");
    expect(editor).toContain("export function selectComposerRange");
    expect(editor).toContain("setSelectionRange");
    expect(editor).toContain("selectionStart:");
    expect(editor).toContain("selectionEnd:");
    expect(editor).toContain("get: () => composerText(el)");
    expect(composer).toContain("if (taRef) taRef.current = el;");
    expect(composer).toContain("setText(next);");
    expect(composer).toContain("onBeforeInput=${onBeforeEdit}");
    expect(composer).toContain('"insertParagraph", "insertLineBreak"');
    expect(composer).toContain("insertNewline();");
    expect(ui).toContain("if (!el || el.isContentEditable) return;");
  });

  it("does not introduce a fictional microphone backend or second prompt store", () => {
    expect(composer).toContain('title="Voice input is not connected" disabled');
    expect(composer).toContain("const convModels = createStore({});");
    expect(composer).toContain("export const useConvModel");
    expect(composer).not.toContain("navigator.mediaDevices.getUserMedia");
  });
});
