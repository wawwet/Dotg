import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../web/ui");
const main = fs.readFileSync(path.join(root, "main.js"), "utf8");
const nav = fs.readFileSync(path.join(root, "components/mobile-bottom-nav.js"), "utf8");
const shell = fs.readFileSync(path.join(root, "css/shell.css"), "utf8");
const chat = fs.readFileSync(path.join(root, "css/chat.css"), "utf8");
const theme = fs.readFileSync(path.join(root, "design/tokens/site-visual.css"), "utf8");
const settings = fs.readFileSync(path.join(root, "screens/settings.js"), "utf8");
const settingsCss = fs.readFileSync(path.join(root, "css/settings.css"), "utf8");

describe("mobile bottom navigation", () => {
  it("reuses Dotg's existing router, Sidebar and settings rather than creating pages", () => {
    expect(main).toContain('import { MobileBottomNav } from "./components/mobile-bottom-nav.js";');
    expect(main).not.toContain("function MobileBottomNav(");
    expect(nav).toContain("export function MobileBottomNav(");
    expect(nav).toContain('href="#/studio"');
    expect(nav).toContain('href="#/settings/general"');
    expect(main).toContain("onMenu=${toggleSide}");
    expect(main).toContain("onExplore=${() => { closeMobileMenu(); openDiscover(); }}");
    expect(nav).toContain('aria-controls="dotg-mainsidnav-menu"');
    expect(settings).toContain('<aside id="dotg-sidebar"');
    expect(main).toContain("const sideOff = mobile ? true : sideHidden;");
  });

  it("uses one mobile Settings dropdown linked to existing TABS, while keeping the desktop sidebar", () => {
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

  it("opens only the unboxed mainsidnav menu on mobile, never the old sidebar or a bottom sheet", () => {
    expect(main).toContain('import { MenuScreen } from "./screens/menu.js";');
    expect(main).toContain('const [mobileMenuOpen, setMobileMenuOpen] = useState(false);');
    expect(main).toContain('!mobile && (view === "settings"');
    expect(main).toContain('open=${mobileMenuOpen} onClose=${closeMobileMenu}');
    expect(main).toContain('onMenu=${toggleSide}');
    expect(main).toContain('onMenu=${toggleSide}');
    expect(main).toContain('<${MenuScreen} open=${mobileMenuOpen}');
    expect(main).toContain('mobile && mobileMenuOpen ? " mobile-menu-open" : ""');
    expect(nav).toContain('M4.293 4.293a1 1 0 011.414 0');
    expect(main).not.toContain("MainSidNavSheet");
    expect(main).not.toContain('class="mobile-side-scrim"');
    expect(main).not.toContain("mobileSideOpen");
    expect(shell).not.toContain(".mobile-side-scrim");
    expect(shell).not.toContain(".app.side-off > .side { translate: -105% 0;");
  });

  it("uses the exact reference paths, not generated library icons", () => {
    expect(nav).toContain('id="Compass"');
    expect(nav).toContain("M19.834 12C19.834 7.6734");
    expect(nav).toContain('id="UserCircleIcon"');
    expect(nav).toContain("M5.121 17.804A13.937");
    expect(nav).toContain("M21.5 15.13C21.98 15.13");
    expect(nav).toContain("M21.5 7.13C21.98 7.13");
  });

  it("shows four icon-only items, each with an aria-label", () => {
    expect((nav.match(/class="mobile-bottom-nav-item"|class=\$\{`mobile-bottom-nav-item/g) || [])).toHaveLength(4);
    for (const label of ["Menu", "Chat", "Explore", "Account"]) expect(nav).toContain(`aria-label="${label}"`);
    expect(nav).toContain('href="#/chat"');
    expect(nav).not.toMatch(/<span>[^<]*<\/span>/);
  });

  it("keeps the 58px bar unboxed and the chat composer above it", () => {
    expect(theme).toContain("--mobile-bottom-nav-h: 58px;");
    expect(theme).toContain("--mobile-bottom-nav-label: 10px;");
    expect(theme).toContain("--mobile-bottom-nav-idle: #404040;");
    expect(theme).toContain("--mobile-bottom-nav-idle: #a1a1a1;");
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

  it("keeps a shorter translucent blur behind the composer without a second layer", () => {
    expect(theme).toContain("--mobile-bottom-nav-spacer: 48px;");
    expect(theme).toContain("--mobile-bottom-nav-fade-overlap: var(--space-12);");
    expect(theme).toContain("--mobile-bottom-nav-h: 58px;");
    expect(shell).toContain("inset: auto 0 0;");
    expect(shell).toContain("width: 100%;");
    expect(shell).toContain("flex: 0 0 calc(var(--mobile-bottom-nav-spacer) + var(--mobile-bottom-nav-fade-overlap));");
    expect(shell).toContain("height: calc(var(--mobile-bottom-nav-spacer) + var(--mobile-bottom-nav-fade-overlap));");
    expect(shell).toContain("background: transparent;");
    expect(shell).toContain("mask: var(--mobile-bottom-nav-mask);");
    expect(shell).not.toContain(".app > .main::after");
    expect(chat).toContain("z-index: calc(var(--mobile-bottom-nav-z) + 1);");
  });

  it("never paints a rectangular background on selected or touched nav items", () => {
    expect(shell).toContain(".mobile-bottom-nav-item:is(:hover, :active, :focus, :focus-visible, .active, [aria-current=\"page\"])");
    expect(shell).toContain("background: transparent;");
    expect(shell).not.toContain(".mobile-bottom-nav-item:is(:hover, :focus-visible) { background: var(--side-hover);");
    expect(shell).toContain(".mobile-bottom-nav-item.active { color: var(--accent); }");
    expect(nav).toContain('class="mobile-bottom-nav-item"');
    expect(nav).not.toContain('menuOpen ? " active" : ""');
  });

  it("stacks the mobile composer above the soft footer without blurring its controls", () => {
    expect(theme).toContain("--mobile-bottom-nav-z: 7;");
    expect(shell).toContain("z-index: var(--mobile-bottom-nav-z);");
    expect(chat).toContain("z-index: calc(var(--mobile-bottom-nav-z) + 1);");
    expect(chat).toContain(".composer-dock {");
    expect(shell).toContain("backdrop-filter: var(--mobile-bottom-nav-blur);");
    expect(shell).toContain("mask: var(--mobile-bottom-nav-mask);");
  });

  it("uses transparent glass and the original 16-stop fade without an opaque background gradient", () => {
    expect(theme).toContain("--mobile-bottom-nav-spacer: 48px;");
    expect(theme).toContain("--mobile-bottom-nav-blur: blur(20px);");
    expect(theme).toContain("--mobile-bottom-nav-glass: color-mix(in oklab, #fafafa 22%, transparent);");
    expect(theme).toContain("--mobile-bottom-nav-glass: color-mix(in oklab, #0a0a0a 26%, transparent);");
    expect(theme).not.toContain("--mobile-bottom-nav-gradient:");
    const mask = theme.split("--mobile-bottom-nav-mask: linear-gradient(")[1]?.split(");")[0] || "";
    expect(mask.match(/rgba?\(/g)).toHaveLength(16);
    expect(mask).toContain("rgba(0, 0, 0, .01) 95.3%");
    expect(mask).toContain("rgba(0, 0, 0, 0) 100%");
    expect(shell).not.toContain("background-image: var(--mobile-bottom-nav-gradient);");
    expect(shell).toContain("background: var(--mobile-bottom-nav-glass);");
    expect(shell).toContain("-webkit-mask: var(--mobile-bottom-nav-mask);");
    expect(shell).toContain("mask: var(--mobile-bottom-nav-mask);");
    expect(shell).toContain("backdrop-filter: var(--mobile-bottom-nav-blur);");
    expect(nav).toContain('<div class="mobile-bottom-nav-spacer" aria-hidden="true"></div>');
    expect(shell).not.toContain(".app > .main::after");
    expect(chat).not.toContain("--mobile-bottom-nav-fade-height");
    expect(chat).toContain(".chat-scroll { mask-image: none; -webkit-mask-image: none; }");
  });


});
