import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../web/ui");
const main = fs.readFileSync(path.join(root, "main.js"), "utf8");
const shell = fs.readFileSync(path.join(root, "css/shell.css"), "utf8");
const board = fs.readFileSync(path.join(root, "css/board.css"), "utf8");
const chat = fs.readFileSync(path.join(root, "css/chat.css"), "utf8");
const theme = fs.readFileSync(path.join(root, "design/tokens/site-visual.css"), "utf8");
const settings = fs.readFileSync(path.join(root, "screens/settings.js"), "utf8");

describe("mobile bottom navigation", () => {
  it("reuses Dotg's existing router, Sidebar and settings rather than creating pages", () => {
    expect(main).toContain("function MobileBottomNav(");
    expect(main).toContain('href="#/studio"');
    expect(main).toContain('href="#/settings/general"');
    expect(main).toContain("onMenu=${toggleSide}");
    expect(main).toContain("onExplore=${() => { closeMobileMenu(); setBoardSiteMenuOpen(false); openDiscover(); }}");
    expect(main).toContain('aria-controls="dotg-mainsidnav-menu"');
    expect(settings).toContain('<aside id="dotg-sidebar"');
    expect(main).toContain("const sideOff = mobile ? true : sideHidden;");
  });

  it("opens only the unboxed mainsidnav menu on mobile, never the old sidebar or a bottom sheet", () => {
    expect(main).toContain('import { MainSidNavMenu } from "./components/mainsidnav/menu.js";');
    expect(main).toContain('const [mobileMenuOpen, setMobileMenuOpen] = useState(false);');
    expect(main).toContain('!mobile && (view === "settings"');
    expect(main).toContain('open=${mobileMenuOpen} onClose=${closeMobileMenu}');
    expect(main).toContain('onMenu=${toggleSide}');
    expect(main).toContain('onMenu=${toggleSide}');
    expect(main).toContain('siteMenuOpen=${!mobile && boardSiteMenuOpen}');
    expect(main).toContain('<${MainSidNavMenu} open=${mobileMenuOpen}');
    expect(main).toContain('mobile && mobileMenuOpen ? " mobile-menu-open" : ""');
    expect(main).toContain('M4.293 4.293a1 1 0 011.414 0');
    expect(main).not.toContain("MainSidNavSheet");
    expect(main).not.toContain('class="mobile-side-scrim"');
    expect(main).not.toContain("mobileSideOpen");
    expect(shell).not.toContain(".mobile-side-scrim");
    expect(shell).not.toContain(".app.side-off > .side { translate: -105% 0;");
  });

  it("uses the exact reference paths, not generated library icons", () => {
    expect(main).toContain('id="Compass"');
    expect(main).toContain("M19.834 12C19.834 7.6734");
    expect(main).toContain('id="UserCircleIcon"');
    expect(main).toContain("M5.121 17.804A13.937");
    expect(main).toContain("M3 5a1 1 0 011-1h12");
  });

  it("keeps the 58px bar unboxed and the chat composer above it", () => {
    expect(theme).toContain("--mobile-bottom-nav-h: 58px;");
    expect(theme).toContain("--mobile-bottom-nav-label: 10px;");
    expect(theme).toContain("--mobile-bottom-nav-idle: #454954;");
    expect(theme).toContain("--mobile-bottom-nav-idle: #8f94a3;");
    expect(shell).toContain("position: fixed;");
    expect(shell).toContain("height: calc(var(--mobile-bottom-nav-spacer) + var(--mobile-bottom-nav-fade-overlap) + var(--mobile-bottom-nav-h) + env(safe-area-inset-bottom, 0px));");
    expect(shell).toContain("background: transparent;");
    expect(shell).toContain(".mobile-bottom-nav { display: none; }");
    expect(chat).toContain(".composer-dock {");
    expect(chat).toContain("position: fixed;");
    expect(chat).toContain("bottom: calc(var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + env(safe-area-inset-bottom, 0px));");
  });

  it("pins the Composer above the mobile tabs while it grows upward", () => {
    expect(chat).toContain("position: fixed;");
    expect(chat).toContain("left: 0;");
    expect(chat).toContain("right: 0;");
    expect(chat).toContain("bottom: calc(var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + env(safe-area-inset-bottom, 0px));");
    expect(chat).toContain("padding: 0 var(--space-3);");
    expect(chat).toContain("position: fixed;");
    expect(chat).toContain("overflow: visible;");
    expect(chat).toContain("pointer-events: none;");
    expect(chat).toContain("padding-bottom: calc(var(--composer-h) + var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + var(--space-12) + env(safe-area-inset-bottom, 0px));");
    expect(chat).toContain("z-index: calc(var(--mobile-bottom-nav-z) + 1);");
    expect(shell).toContain("height: calc(var(--mobile-bottom-nav-spacer) + var(--mobile-bottom-nav-fade-overlap) + var(--mobile-bottom-nav-h) + env(safe-area-inset-bottom, 0px));");
    expect(shell).toContain(".mobile-bottom-nav-item {");
  });

  it("keeps an explicit 24px physical gap between the Composer border and nav row", () => {
    expect(theme).toContain("--mobile-bottom-nav-h: 58px;");
    expect(theme).toContain("--mobile-composer-nav-gap: 24px;");
    expect(chat).toContain("bottom: calc(var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + env(safe-area-inset-bottom, 0px));");
    expect(chat).toContain("padding: 0 var(--space-3);");
    expect(chat).toContain("padding-bottom: calc(var(--composer-h) + var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + var(--space-12) + env(safe-area-inset-bottom, 0px));");
    expect(chat).not.toContain("padding: 0 var(--space-3) var(--space-4);");
    expect(chat).not.toContain("bottom: calc(var(--mobile-bottom-nav-h) + env(safe-area-inset-bottom, 0px));");
  });

  it("extends the same full-width soft footer up behind the composer, without a second blur", () => {
    expect(theme).toContain("--mobile-bottom-nav-spacer: 56px;");
    expect(theme).toContain("--mobile-bottom-nav-fade-overlap: var(--space-16);");
    expect(theme).toContain("--mobile-bottom-nav-h: 58px;");
    expect(shell).toContain("inset: auto 0 0;");
    expect(shell).toContain("width: 100%;");
    expect(shell).toContain("flex: 0 0 calc(var(--mobile-bottom-nav-spacer) + var(--mobile-bottom-nav-fade-overlap));");
    expect(shell).toContain("height: calc(var(--mobile-bottom-nav-spacer) + var(--mobile-bottom-nav-fade-overlap));");
    expect(shell).toContain("background-image: var(--mobile-bottom-nav-gradient);");
    expect(shell).toContain("mask: var(--mobile-bottom-nav-mask);");
    expect(shell).not.toContain(".app:not(.board-fullscreen) > .main::after");
    expect(chat).toContain("z-index: calc(var(--mobile-bottom-nav-z) + 1);");
  });

  it("never paints a rectangular background on selected or touched nav items", () => {
    expect(shell).toContain(".mobile-bottom-nav-item:is(:hover, :active, :focus, :focus-visible, .active, [aria-current=\"page\"])");
    expect(shell).toContain("background: transparent;");
    expect(shell).not.toContain(".mobile-bottom-nav-item:is(:hover, :focus-visible) { background: var(--side-hover);");
    expect(shell).toContain(".mobile-bottom-nav-item.active { color: var(--accent); }");
    expect(main).toContain('class="mobile-bottom-nav-item"');
    expect(main).not.toContain('menuOpen ? " active" : ""');
  });

  it("stacks the mobile composer above the soft footer without blurring its controls", () => {
    expect(theme).toContain("--mobile-bottom-nav-z: 7;");
    expect(shell).toContain("z-index: var(--mobile-bottom-nav-z);");
    expect(chat).toContain("z-index: calc(var(--mobile-bottom-nav-z) + 1);");
    expect(chat).toContain(".composer-dock {");
    expect(shell).toContain("backdrop-filter: var(--mobile-bottom-nav-blur);");
    expect(shell).toContain("mask: var(--mobile-bottom-nav-mask);");
  });

  it("uses only the exact reference glass, background gradients and 16-stop mask", () => {
    expect(theme).toContain("--mobile-bottom-nav-spacer: 56px;");
    expect(theme).toContain("--mobile-bottom-nav-blur: blur(12px);");
    expect(theme).toContain("--mobile-bottom-nav-glass: color-mix(in oklab, #fcfcfd 50%, transparent);");
    expect(theme).toContain("--mobile-bottom-nav-glass: color-mix(in oklab, #0d0e12 70%, transparent);");
    expect(theme).toContain("--mobile-bottom-nav-gradient: linear-gradient(to top,#fcfcfd 0%,#fcfcfdfc 14%");
    expect(theme).toContain("--mobile-bottom-nav-gradient: linear-gradient(to top,#0b0c0f 0%,#0b0c0ffc 14%");
    const mask = theme.split("--mobile-bottom-nav-mask: linear-gradient(")[1]?.split(");")[0] || "";
    expect(mask.match(/rgba?\(/g)).toHaveLength(16);
    expect(mask).toContain("rgba(0, 0, 0, .01) 95.3%");
    expect(mask).toContain("rgba(0, 0, 0, 0) 100%");
    expect(shell).toContain("background-image: var(--mobile-bottom-nav-gradient);");
    expect(shell).toContain("background: var(--mobile-bottom-nav-glass);");
    expect(shell).toContain("-webkit-mask: var(--mobile-bottom-nav-mask);");
    expect(shell).toContain("mask: var(--mobile-bottom-nav-mask);");
    expect(shell).toContain("backdrop-filter: var(--mobile-bottom-nav-blur);");
    expect(main).toContain('<div class="mobile-bottom-nav-spacer" aria-hidden="true"></div>');
    expect(shell).not.toContain(".app:not(.board-fullscreen) > .main::after");
    expect(chat).not.toContain("--mobile-bottom-nav-fade-height");
    expect(chat).toContain(".chat-scroll { mask-image: none; -webkit-mask-image: none; }");
  });

  it("preserves Board canvas without a duplicate mobile nav grid row", () => {
    expect(board).not.toContain(".app.board-fullscreen > .mobile-bottom-nav { grid-area: 2 / 1; }");
    expect(board).toContain(".app.board-fullscreen .board-chrome .side-ref-toggle,");
    expect(board).toContain(".app.board-fullscreen .board-stage-controls {");
    expect(main).toContain("sideOff && !mobile &&");
  });
});
