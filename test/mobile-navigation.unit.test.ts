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
    expect(main).toContain("onMenu=${view === \"board\" ? toggleBoardSiteMenu : toggleSide}");
    expect(main).toContain("onExplore=${() => { setBoardSiteMenuOpen(false); setMobileSideOpen(false); openDiscover(); }}");
    expect(main).toContain('aria-controls="dotg-sidebar"');
    expect(settings).toContain('<aside id="dotg-sidebar"');
    expect(main).toContain("const sideOff = mobile ? !(view === \"board\" ? boardSiteMenuOpen : mobileSideOpen) : sideHidden;");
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
    expect(shell).toContain("grid-template-rows: minmax(0, 1fr) calc(var(--mobile-bottom-nav-h) + env(safe-area-inset-bottom, 0px));");
    expect(shell).toContain("background: transparent;");
    expect(shell).toContain(".mobile-bottom-nav { display: none; }");
    expect(chat).toContain(".composer-dock {");
    expect(chat).toContain("position: relative;");
  });

  it("has a gradual frosted backdrop directly under the mobile composer", () => {
    expect(theme).toContain("--mobile-bottom-nav-fade-height: var(--space-4);");
    expect(theme).toContain("--mobile-bottom-nav-blur: blur(var(--blur-md));");
    expect(shell).toContain(".mobile-bottom-nav::before {");
    expect(shell).toContain("backdrop-filter: var(--mobile-bottom-nav-blur);");
    expect(shell).toContain("-webkit-backdrop-filter: var(--mobile-bottom-nav-blur);");
    expect(shell).toContain("mask-image: linear-gradient(to bottom, transparent, var(--black) 65%);");
    expect(shell).toContain("pointer-events: none;");
    expect(shell).toContain("isolation: isolate;");
    expect(chat).toContain("padding: var(--space-2) 0 var(--dock-pb);");
  });

  it("reserves Board space but avoids duplicate sidebar triggers on mobile", () => {
    expect(board).toContain(".app.board-fullscreen > .mobile-bottom-nav { grid-area: 2 / 1; }");
    expect(board).toContain(".app.board-fullscreen .board-chrome .side-ref-toggle,");
    expect(board).toContain(".app.board-fullscreen > .main,");
    expect(main).toContain("sideOff && !mobile &&");
  });
});
