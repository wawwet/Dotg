import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../web/ui");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const composer = read("components/composer.js");
const compressor = read("../../ui/components/compressor/index.tsx");
const editor = read("lib/composer-editor.js");
const css = read("css/composer-next.css");
const page = read("index.html");
const chat = read("screens/chat.js");
const ui = read("components/ui.js");
const midjourneyTokens = read("design/tokens/site-visual.css");

describe("source-based Composer replacement", () => {
  it("replaces the old active DOM with one contenteditable and explicit states", () => {
    expect(compressor).toContain('data-view-composer="true"');
    expect(compressor).toContain('data-composer-state={expanded ? "expanded" : "initial"}');
    expect(compressor).toContain('contentEditable="plaintext-only"');
    expect(compressor).toContain('data-view-composer-editor="true"');
    expect(compressor).toContain('data-view-composer-edit-area="true"');
    expect(compressor).toContain('data-compressor-expansion-region="prompt"');
    expect(compressor).toContain('data-view-composer-expanded-controls="true"');
    expect(compressor).toContain('data-view-composer-attach="true"');
    expect(compressor).toContain('data-view-composer-model="true"');
    expect(compressor).toContain('data-view-composer-microphone="true"');
    expect(compressor).toContain('data-view-composer-send="true"');
    expect(compressor).not.toContain("<textarea");
    expect(composer).toContain('const expanded = alwaysExpanded || focused || !!(text || "").trim()');
    expect(composer).toContain("setEditorHeight");
    expect(compressor).toContain('"--composer-next-extra-height"');
  });

  it("Home opts into persistent expansion without changing Chat's default", () => {
    const home = read("../../ui/pages/home.tsx");
    const placement = read("css/home.css");
    expect(composer).toContain("alwaysExpanded = false");
    expect(home).toContain("<Composer alwaysExpanded bot={bot}");
    expect(home).not.toContain('variant=');
    expect(home).toContain("onGenerate?.(text.trim())");
    expect(chat).not.toContain("alwaysExpanded");
    expect(placement).toContain("margin-top: var(--space-8)");
    expect(placement).not.toContain("position: fixed");
    const homeTokens = read("design/tokens/home.css");
    expect(placement).not.toMatch(/@container|anchor|position: absolute/);
    expect(homeTokens).toContain("--home-composer-width: 560px");
    expect(homeTokens).toContain("--home-title-gap: 22px");
    expect(home).toContain('<HomeHero title="Make something" accent="new"');
    expect(read("assets/fonts/fraunces-light-latin.woff2").length).toBeGreaterThan(0);
    expect(page).not.toContain('/amb/static/css/home.css');
    const orline = home;
    expect(home).toContain("<MakeItInLine />");
    expect(home.indexOf("<Composer")).toBeLessThan(home.indexOf("<MakeItInLine"));
    expect(orline).toContain("function MakeItInLine()");
    expect(orline).toContain("or make it in");
    expect(read("main.js")).not.toContain("MakeItInLine");
    expect(orline).toMatch(/href="https:\/\/chatgpt\.com\/" target="_blank" rel="noopener"/);
    expect(orline).toMatch(/href="https:\/\/claude\.ai\/" target="_blank" rel="noopener"/);
    expect(orline).toContain('dir="ltr"');
    expect(placement).toContain("var(--home-or-line-gap) - var(--home-title-gap)");
    expect(placement).toContain("var(--fg) 45%");
    expect(placement).toContain("var(--fg) 80%");
    expect(homeTokens).toContain("--home-or-line-gap: 18px");
  });

  it("restores the Home copy's Hairline typography from the active root CSS", async () => {
    const { prepareGlobalCss } = await import("../ui/build-css.mjs");
    const css = await prepareGlobalCss();
    expect(css).toContain(".hl-home-copy .home-title");
    expect(css).toContain("font-size: clamp(46px, 6.8vw, 104px)");
    expect(css).toContain("letter-spacing: -.068em");
    expect(css).toContain(".hl-home-copy .home-title em");
    expect(css).toContain(".hl-home-copy .hl-home-sub");
  });

  it("serves the Home model links at the original icon size using the UI palette", async () => {
    const { prepareGlobalCss } = await import("../ui/build-css.mjs");
    const css = await prepareGlobalCss();
    expect(css).toMatch(/\.hl-home-composer \.home-orline\s*\{\s*margin-block-start: 18px/);
    expect(css).toMatch(/\.home-orline-text\s*\{[^}]*font-family: var\(--font-sans\)[^}]*color: var\(--color-muted\)/);
    expect(css).toMatch(/\.home-orline-link\s*\{[^}]*color: var\(--color-ink\)/);
    expect(css).toMatch(/\.home-orline-icon\s*\{[^}]*inline-size: 14px[^}]*block-size: 14px/);
  });

  it("compiles the shared React Compressor style through the sole global entry", async () => {
    const { prepareGlobalCss } = await import("../ui/build-css.mjs");
    const css = await prepareGlobalCss();
    expect(css).toContain(".composer-next[data-composer-state=\"expanded\"]");
    expect(css).toContain("box-shadow: var(--card)");
    expect(css).toContain("height: 52px");
    expect(css).toContain("height: calc(116px + var(--compressor-reference-height) + var(--composer-next-extra-height, 0px))");
    expect(css).toContain(".pop.compressor-pop");
    expect(read("../../ui/live/runtime.ts")).toContain('export { Compressor } from "../components/compressor"');
    expect(composer).toContain("return html`<${Compressor}");
    expect(compressor).toContain('from "react"');
  });

  it("uses the UI system primitives instead of a Compressor palette", () => {
    expect(compressor).toContain('import { Button } from "../../modules/button"');
    expect(compressor).toContain('import { IconButton } from "../../modules/icon-button"');
    expect(compressor).toContain('import { Icon } from "../../modules/icon"');
    expect(compressor).toContain('<Button variant="primary" className="composer-next-send"');
    expect(compressor).toContain('<Button variant="ghost" size="sm" className="composer-next-model"');
    expect(compressor).toContain('<IconButton className="composer-next-add"');
    const style = read("../../ui/css/compressor.css");
    expect(style).toContain("background: var(--color-canvas)");
    expect(style).toContain("box-shadow: var(--card)");
    expect(style).not.toMatch(/--compressor-(ink|bg|muted|fill|line|shadow)/);
  });

  it("routes an empty hash to Home while keeping explicit Chat and legacy Home links", () => {
    const main = read("main.js");
    const body = main.slice(main.indexOf("function parseHash()"), main.indexOf("const go ="));
    const parse = new Function("location", "TABS", body + ";return parseHash();");
    for (const hash of ["", "#", "#/", "#/home", "#/studio", "#/discover"]) {
      expect(parse({ hash }, []).view).toBe("home");
    }
    expect(parse({hash: "#/chat"}, []).view).toBe("chat");
    expect(parse({hash: "#/chat/test-bot"}, []).botId).toBe("test-bot");
    expect(parse({hash: "#/library"}, []).view).toBe("chat"); // the old Library screen is gone; old links fall through to Chat
  });

  it("Home's existing send handler opens Chat with a bot, and errors without one", () => {
    const main = read("main.js");
    const body = main.slice(main.indexOf("const generateFromDiscover ="), main.indexOf("/** 应用与技能"));
    const run = (bots: any[], frontendOnly = false) => {
      const sent: any[] = [], errors: any[] = [], opened: string[] = [];
      const handler = new Function("bot", "bots", "frontendOnly", "failed", "setDiscoverRun", "discoverRunNonce", "openChat", body + ";return generateFromDiscover;");
      handler(bots[0], bots, frontendOnly, (e: Error) => errors.push(e.message), (v: any) => sent.push(v), {current: 0}, (id: string) => opened.push(id))("  hello  ");
      return {sent, errors, opened};
    };
    expect(run([{id: "bot-test"}])).toEqual({sent: [{botId: "bot-test", text: "hello", nonce: 1}], errors: [], opened: ["bot-test"]});
    expect(run([]).errors).toHaveLength(1);
    expect(run([], true).opened).toEqual([]);
  });

  it("matches user-supplied initial and expanded geometry / surfaces", () => {
    for (const value of [
      "max-width: 768px;", "height: 52px;", "height: calc(116px + var(--composer-next-extra-height, 0px));",
      "padding: var(--space-2);", "padding: var(--space-3);",
      "border-radius: var(--glass-field-radius);", "border: var(--glass-field-border-w) solid var(--composer-next-border);",
      "backdrop-filter: var(--glass-field-blur);", "background: var(--composer-next-expanded-bg);",
      "box-shadow: var(--composer-next-expanded-shadow);",
      "--composer-next-ease: var(--ease-out);", "--composer-next-motion: 200ms var(--composer-next-ease);",
      "left: var(--space-exact-52);", "right: var(--space-exact-52);", "top: var(--space-2);",
      "left: var(--space-3);", "right: var(--space-3);", "top: calc(var(--space-exact-68) + var(--composer-next-extra-height, 0px));",
      "bottom: var(--space-exact-15);", "width: 36px;", "width: 30px;",
      "font-size: var(--fs-fixed-16px);", "line-height: 24px;",
    ]) expect(css).toContain(value);
    const primitives = read("design/tokens/primitives.css");
    for (const token of ["--space-2: 8px;", "--space-3: 12px;"]) expect(primitives).toContain(token);
    for (const token of ["--space-exact-52: 52px;", "--space-exact-68: 68px;", "--space-exact-15: 15px;", "--fs-fixed-16px: 16px;"]) expect(midjourneyTokens).toContain(token);
    expect(composer).toContain('"Create a visual identity"');
    expect(composer).toContain('"Create anything..."');
    expect(compressor).toContain('Create\\u00a0');
    expect(compressor).not.toContain("Create&nbsp;");
  });

  it("keeps the exact 32px pill in both states and one shared Composer", () => {
    expect(css).toContain("border-radius: var(--glass-field-radius);");
    expect(midjourneyTokens).toContain("--glass-field-radius: var(--r-composer);");
    expect(midjourneyTokens).toContain("--r-composer: 32px;");
    expect(midjourneyTokens).toContain("--site-card-blur: blur(40px);");
    expect(css).toContain("font-family: var(--font-system);");
    expect(css).not.toContain('font-family: "Suisse Intl"');
    expect(css).toContain('.composer.composer-next[data-composer-state="expanded"],');
    expect(css).toContain(".discover-hero .composer.discover-composer.composer-next[data-composer-state=\"expanded\"]");
  });

  it("keeps the same transparent glass surface in initial and expanded Composer", () => {
    expect(css).toContain('[data-theme="dark"] .composer.composer-next');
    expect(css).toContain("--composer-next-ink: var(--fg);");
    expect(css).toContain("--composer-next-border: var(--glass-field-border);");
    expect(midjourneyTokens).toContain("--glass-field-border: var(--line-strong);");
    expect(midjourneyTokens).toContain("--glass-field-border-w: .5px;");
    expect(css).toContain("--composer-next-initial-bg: var(--glass-field-bg);");
    expect(midjourneyTokens).toContain("--glass-field-bg: var(--composer-next-surface-bg);");
    expect(midjourneyTokens).toContain("--composer-next-surface-bg: rgba(33, 33, 33, .28);");
    expect(midjourneyTokens).toContain("--composer-next-surface-bg: rgba(255, 255, 255, .36);");
    expect(css).toContain("--composer-next-expanded-bg: var(--composer-next-initial-bg);");
    expect(css).toContain("--composer-next-expanded-shadow: var(--glass-field-shadow);");
    expect(css).toContain("--composer-next-initial-placeholder: var(--placeholder);");
    expect(css).toContain("--composer-next-expanded-placeholder: var(--placeholder);");
    expect(css).toContain("--composer-next-disabled-bg: var(--pill-hover);");
    expect(css).toContain("--composer-next-disabled-fg: var(--faint);");
    expect(css).toContain("color: var(--composer-next-initial-placeholder);");
    expect(css).toContain("color: var(--composer-next-expanded-placeholder);");
    expect(css).toContain("background: var(--composer-next-initial-bg);");
    expect(css).toContain("background: var(--composer-next-expanded-bg);");
    const expandedSurface = css.split('  .composer.composer-next[data-composer-state="expanded"],')[1]
      ?.split("  /* Reference images")[0];
    expect(expandedSurface).toBeDefined();
    expect(expandedSurface).toContain("border: var(--glass-field-border-w) solid var(--composer-next-border);");
    expect(expandedSurface).toContain("-webkit-backdrop-filter: var(--glass-field-blur);");
    expect(expandedSurface).toContain("backdrop-filter: var(--glass-field-blur);");
    expect(expandedSurface).toContain("box-shadow: var(--composer-next-expanded-shadow);");
    expect(expandedSurface).not.toContain("backdrop-filter: none;");
    expect(css).not.toContain("--composer-next-expanded-bg: rgb(33, 33, 33);");
    expect(css).not.toContain("rgba(255, 0, 0");
    expect(css).not.toContain("outline: rgb(255, 0, 0)");
    expect(midjourneyTokens).toContain("--fg: #0a0a0a;");
    expect(midjourneyTokens).toContain("--fg: #fafafa;");
  });

  it("preserves the real action paths, model picker, refs, commands and chat send", () => {
    expect(composer).toContain('<${ModelPicker} anchor=${modelRef.current}');
    expect(composer).toContain('<${ComposerCommand} anchor=${plusRef.current}');
    expect(composer).toContain('<${ComposerCommand} anchor=${ta.current}');
    expect(composer).toContain('<${Menu} anchor=${permRef.current}');
    expect(composer).toContain('onSend()');
    expect(composer).toContain('onStop');
    expect(compressor).toContain('referenceImages.onAdd?.(e)');
    expect(compressor).toContain('referenceImages.onRemove?.(reference.id)');
    expect(chat).toContain('<${Composer} bot=${bot}');
    expect(chat).toContain('onSelectReference=${selectReference}');
    expect(page).not.toContain('/amb/static/css/composer-next.css');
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
    expect(compressor).toContain('addEventListener("beforeinput", onBeforeEdit)');
    expect(composer).toContain('"insertParagraph", "insertLineBreak"');
    expect(composer).toContain("insertNewline();");
    expect(ui).toContain("if (!el || el.isContentEditable) return;");
  });

  it("does not introduce a fictional microphone backend or second prompt store", () => {
    expect(compressor).toContain('title="Voice input is not connected" disabled');
    expect(composer).toContain("const convModels = createStore({});");
    expect(composer).toContain("export const useConvModel");
    expect(composer).not.toContain("navigator.mediaDevices.getUserMedia");
  });
});
