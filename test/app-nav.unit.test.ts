import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../web/ui");
const main = fs.readFileSync(path.join(root, "main.js"), "utf8");
const nav = fs.readFileSync(path.join(root, "components/nav.js"), "utf8");
const shell = fs.readFileSync(path.join(root, "css/shell.css"), "utf8");

describe("unified app nav", () => {
  it("keeps one item list with groups, aria-labels and no text labels", () => {
    expect(nav).toContain("export const NAV_ITEMS = [");
    for (const id of ["menu", "chat", "explore", "files", "generations", "skills", "workflow", "new-side-chat", "scheduled", "needs", "account"]) expect(nav).toContain(`id: "${id}"`);
    expect(nav).toContain('group: "primary"');
    expect(nav).toContain('group: "bottom"');
    expect(nav).toContain('"aria-label": item.label');
    expect(nav).not.toMatch(/<span>[^<]*<\/span>/);
  });

  it("is the only navigation: no legacy bottom nav, rail, menu screen or flag", () => {
    expect(main).toContain('import { AppNav, NavPanelItems } from "./components/nav.js";');
    expect(main).toContain("<${AppNav} view=${view}");
    for (const gone of ["UNIFIED_NAV", "MobileBottomNav", "SideRail", "MenuScreen", "mainsidnav"]) expect(main).not.toContain(gone);
    expect(main).toContain('<aside class="app-nav-panel" id="dotg-nav-panel"');
    expect(main).toContain("(mobile ? mobileMenuOpen : view !== \"settings\" && !sideOff)");
    expect(nav).toContain('"dotg-nav-panel"');
    expect(shell).toContain(".app-nav-panel {");
    expect(main).toContain("<${NavPanelItems}");
    expect(nav).toContain("NAV_ITEMS.filter((i) => i.desktop)");
    expect(shell).toContain(".app-nav-panel-items {");
    for (const f of ["components/mobile-bottom-nav.js", "components/mainsidnav", "screens/menu.js", "css/mainsidnav.css"]) expect(fs.existsSync(path.join(root, f))).toBe(false);
  });

  it("draws a bottom bar on mobile and a 72px rail on desktop from the same markup", () => {
    expect(shell).toContain(".app-nav-group { display: contents; }");
    expect(shell).toContain("--app-nav-rail-w: 72px;");
    expect(shell).toContain("--app-nav-circle: 44px;");
    expect(shell).toContain("width: var(--app-nav-icon, var(--space-6));");
    expect(shell).toContain(".app.has-app-nav { grid-template-columns: var(--app-nav-rail-w) var(--side-col) minmax(0, 1fr) var(--panel-track); }");
    expect(shell).toContain(".app.nav-hide-side > .side { display: none; }");
    expect(shell).toContain(".app-nav-item[data-desktop-only]");
    expect(main).toContain('!mobile ? " has-app-nav"');
    expect(nav).toContain("disabled: true");
    expect(nav).not.toContain("M21 11.5a8.38");
    expect(shell).toContain(".app-nav-primary { margin-block: auto;");
    expect(shell).toContain("background: var(--fill-field-hover);");
    expect(shell).not.toMatch(/\.app-nav-item\.active\s*\{[^}]*var\(--accent\)/);
  });
});

describe("nav icons", () => {
  const icons = fs.readFileSync(path.join(root, "components/nav-icons.js"), "utf8");
  it("nav.js reads icons only from nav-icons.js, all in one 24px stroke style", () => {
    expect(nav).toContain('from "./nav-icons.js"');
    expect(nav.match(/^import .*$/gm)).toEqual(expect.not.arrayContaining([expect.stringContaining("mainsidnav")]));
    expect(nav).not.toMatch(/^import .*(Icon|icons).*ui\.js/m);
    expect(icons).toContain('viewBox="0 0 24 24"');
    expect(icons).toContain('stroke-width="1.5"');
    expect((icons.match(/<svg/g) || []).length).toBe(1);
  });
});

describe("mobile layout around the nav", () => {
  const chat = fs.readFileSync(path.join(root, "css/chat.css"), "utf8");
  const theme = fs.readFileSync(path.join(root, "design/tokens/site-visual.css"), "utf8");
  const settings = fs.readFileSync(path.join(root, "screens/settings.js"), "utf8");
  const settingsCss = fs.readFileSync(path.join(root, "css/settings.css"), "utf8");

  it("keeps the mobile Settings dropdown linked to existing TABS, while keeping the desktop sidebar", () => {
    expect(main).toContain('!mobile && (view === "settings"');
    expect(main).toContain('<${SettingsSide} tab=${route.tab}');
    expect(main).toContain('<${SettingsScreen} tab=${route.tab}');
    expect(settings).toContain('export function SettingsSide(');
    expect(settings).toContain('export const TABS = [');
    expect(settings).toContain('function SettingsMobileNav({ tab, onTab, onQuery })');
    expect(settings).toContain('<${SettingsMobileNav} tab=${tab} onTab=${onTab} onQuery=${setQ} />');
    expect(settings).toContain('class="settings-mobile-nav-trigger"');
    expect(settings).toContain('aria-haspopup="menu" aria-expanded=${open}');
    expect(settings).toContain('class="settings-mobile-select-pop"');
    expect(settings).toContain('<${Menu} anchor=${trigger.current}');
    expect(settings).toContain('width=${trigger.current?.offsetWidth || 280} align="left"');
    expect(settings).toContain('align="left" maxHeight=${600}');
    expect(settings).toContain('cur: id === tab');
    expect(settings).toContain('onSelect: () => { onQuery(""); if (id !== tab) onTab(id); }');
    const groups = settings.split("const MOBILE_SETTINGS_GROUPS = [")[1]?.split("];")[0] || "";
    const ids = ["aboutMe", "general", "appearance", "modelflare", "computer", "connections",
      "collab", "privacy", "network", "data", "troubleshoot", "about"];
    for (const id of ids) {
      expect((groups.match(new RegExp('"' + id + '"', "g")) || [])).toHaveLength(1);
    }
    expect(settingsCss).toContain('.settings-mobile-nav { display: none; }');
    expect(settingsCss).toContain('@media (max-width: 700px) {');
    expect(settingsCss).toContain('.settings[data-screen="settings"] > .settings-mobile-nav {');
    expect(settingsCss).toContain('height: 36px;');
    expect(settingsCss).toContain('--pop-r: 12px;');
    expect(settingsCss).toContain('backdrop-filter: blur(40px);');
    expect(settingsCss).toContain("background: color-mix(in srgb, var(--glass-menu) 94%, transparent);");
    expect(settingsCss).toContain("--ic-size: 20;");
    expect(settingsCss).not.toContain("--ic-size: 20px;");
    expect(settingsCss).toContain('.settings[data-screen="settings"] > .set-head { display: none; }');
  });

  it("keeps the 58px bar unboxed and the chat composer above it", () => {
    expect(theme).toContain("--mobile-bottom-nav-h: 58px;");
    expect(theme).toContain("--mobile-bottom-nav-idle: #404040;");
    expect(theme).toContain("--mobile-bottom-nav-idle: #a1a1a1;");
    expect(shell).toContain("position: fixed;");
    expect(shell).toContain("height: calc(var(--mobile-bottom-nav-spacer) + var(--mobile-bottom-nav-fade-overlap) + var(--mobile-bottom-nav-h) + env(safe-area-inset-bottom, 0px));");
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
    expect(shell).toContain(".app-nav-item {");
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

  it("keeps a shorter translucent blur behind the composer without a second layer", () => {
    expect(theme).toContain("--mobile-bottom-nav-spacer: 48px;");
    expect(theme).toContain("--mobile-bottom-nav-fade-overlap: var(--space-12);");
    expect(theme).toContain("--mobile-bottom-nav-h: 58px;");
    expect(shell).toContain("inset: auto 0 0;");
    expect(shell).toContain("width: 100%;");
    expect(shell).toContain("flex: 0 0 calc(var(--mobile-bottom-nav-spacer) + var(--mobile-bottom-nav-fade-overlap));");
    expect(shell).toContain("mask: var(--mobile-bottom-nav-mask);");
    expect(shell).not.toContain(".app > .main::after");
    expect(chat).toContain("z-index: calc(var(--mobile-bottom-nav-z) + 1);");
  });

});
