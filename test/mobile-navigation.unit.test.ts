import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../ui");
const main = fs.readFileSync(path.join(root, "main.js"), "utf8");
const nav = fs.readFileSync(path.join(root, "components/capsule.js"), "utf8");
const shell = fs.readFileSync(path.join(root, "css/shell.css"), "utf8");
const chat = fs.readFileSync(path.join(root, "css/chat.css"), "utf8");
const theme = fs.readFileSync(path.join(root, "design/tokens/site-visual.css"), "utf8");
const settings = fs.readFileSync(path.join(root, "screens/settings.js"), "utf8");
const motion = fs.readFileSync(path.join(root, "design/tokens/motion.css"), "utf8");
const settingsCss = fs.readFileSync(path.join(root, "css/settings.css"), "utf8");

describe("mobile bottom navigation (Capsule)", () => {
  it("capsule uses the Composer glass: translucent surface + backdrop blur", () => {
    expect(theme).toContain("--capsule-bg: var(--composer-next-surface-bg);");
    expect(theme).toContain("--capsule-blur: var(--site-card-blur);");
    expect(shell).toContain("backdrop-filter: var(--capsule-blur);");
    expect(theme).toMatch(/data-glass="off"\]\[data-theme="light"\][^{]*\{\s*--capsule-bg: var\(--glass-float\);/);
  });

  it("mounts the Capsule once, mobile only, and the old bar is gone", () => {
    expect(main).toContain('import { Capsule } from "./components/capsule.js";');
    expect(main).toContain("${mobile && html`<${Capsule} view=${view}");
    expect(main.match(/<\$\{Capsule\}/g)).toHaveLength(1);
    expect(main).toContain("home: openDiscover, chat: () => openChat(), customize: openExtensions, library: sidebarFiles");
    expect(main).not.toContain("MobileBottomNav");
    expect(shell).not.toContain(".mobile-bottom-nav");
    expect(shell).toContain(".capsule { display: none; }");
    expect(main).toContain("const sideOff = mobile || home ? true : sideHidden;");
  });

  it("has four icon-only entrances with aria-labels and one icon source", () => {
    for (const id of ["home", "chat", "customize", "library"]) expect(nav).toContain(`id: "${id}"`);
    for (const label of ["Home", "Chat", "Customize", "Library"]) expect(nav).toContain(`label: "${label}"`);
    expect(nav).toContain('aria-label=${item.label}');
    expect(nav).toContain('import { Icon } from "./ui.js";');
    expect(nav).not.toContain("<svg");
    expect(nav).toContain('href: "#/extensions"');
    expect(nav).not.toMatch(/<span>[^<]*<\/span>/);
  });

  it("draws a 52px pill with 52x44 targets, a sliding indicator and RTL support, all from tokens", () => {
    expect(theme).toContain("--capsule-h: 52px;");
    expect(theme).toContain("--capsule-item-w: 52px;");
    expect(theme).toContain("--capsule-item-h: 44px;");
    expect(shell).toContain("border-radius: var(--r-pill); background: var(--capsule-bg);");
    expect(theme).toContain("--r-pill: 999px;");
    expect(shell).toContain("bottom: calc(var(--space-3) + env(safe-area-inset-bottom, 0px));");
    expect(shell).toContain("transform: translateX(calc(var(--tab-i, 0) * var(--capsule-item-w)));");
    expect(shell).toContain(".capsule:dir(rtl) .capsule-indicator");
    expect(shell).toContain(".capsule-idle .capsule-indicator { opacity: 0; }");
    expect(nav).toContain("--tab-i:");
  });

  it("moves with the shared motion tokens and goes still under reduced motion", () => {
    expect(motion).toContain("--dur-capsule-move: 350ms;");
    expect(motion).toContain("--dur-capsule-indicator: 400ms;");
    expect(motion).toContain("--ease-capsule: cubic-bezier(.32, .72, 0, 1);");
    expect(motion).toContain("--ease-capsule-spring: cubic-bezier(.34, 1.3, .64, 1);");
    expect(motion).toMatch(/data-motion="reduce"\], \[data-motion="off"\]\) \{[^}]*--dur-capsule-move: var\(--dur-off\);/);
    expect(shell).toContain("var(--dur-capsule-indicator) var(--ease-capsule-spring)");
  });

  it("keeps the layout tokens the Composer uses and the Capsule above it", () => {
    expect(theme).toContain("--mobile-bottom-nav-h: calc(var(--capsule-h) + var(--space-3));");
    expect(theme).toContain("--mobile-bottom-nav-z: 7;");
    expect(shell).toContain("z-index: var(--mobile-bottom-nav-z);");
    expect(chat).toContain(".composer-dock {");
    expect(chat).toContain("z-index: calc(var(--mobile-bottom-nav-z) + 1);");
    expect(chat).toContain("bottom: calc(var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + env(safe-area-inset-bottom, 0px));");
    expect(chat).toContain("padding-bottom: calc(var(--composer-h) + var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + var(--space-12) + env(safe-area-inset-bottom, 0px));");
    expect(shell).toContain(".app.panel-expanded .capsule { transform:");
    expect(shell).toContain('.main:is([data-view="library"]');
    expect(main).toContain("data-view=${view}");
  });

  it("keeps all four icons fully visible, one stroke, and the indicator a light shade", () => {
    expect(shell).not.toMatch(/\.capsule-item[^{]*\{[^}]*opacity/);
    expect(shell).toContain("stroke-width: var(--capsule-stroke);");
    expect(theme).toContain("--capsule-stroke: 1.75;");
    expect(theme).toContain("--capsule-indicator: color-mix(in oklab, var(--capsule-fg) 8%, transparent);");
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

  it("keeps an explicit 24px physical gap between the Composer border and nav row", () => {
    expect(theme).toContain("--mobile-bottom-nav-h: calc(var(--capsule-h) + var(--space-3));");
    expect(theme).toContain("--mobile-composer-nav-gap: 24px;");
    expect(chat).toContain("bottom: calc(var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + env(safe-area-inset-bottom, 0px));");
    expect(chat).toContain("padding: 0 var(--space-3);");
    expect(chat).toContain("padding-bottom: calc(var(--composer-h) + var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + var(--space-12) + env(safe-area-inset-bottom, 0px));");
    expect(chat).not.toContain("padding: 0 var(--space-3) var(--space-4);");
    expect(chat).not.toContain("bottom: calc(var(--mobile-bottom-nav-h) + env(safe-area-inset-bottom, 0px));");
  });

});
