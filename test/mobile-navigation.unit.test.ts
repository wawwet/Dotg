import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../web/ui");
const main = fs.readFileSync(path.join(root, "main.js"), "utf8");
const dock = path.join(import.meta.dirname, "../ui/components/dock");
const nav = fs.readFileSync(path.join(dock, "index.tsx"), "utf8");
const icons = fs.readFileSync(path.join(dock, "icons.tsx"), "utf8");
const style = fs.readFileSync(path.resolve(import.meta.dirname, "../ui/css/dock.css"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const chat = fs.readFileSync(path.join(root, "css/chat.css"), "utf8");
const settings = fs.readFileSync(path.join(root, "screens/settings.js"), "utf8");
const settingsCss = fs.readFileSync(path.join(root, "css/settings.css"), "utf8");

describe("mobile bottom navigation", () => {
  it("mounts one React dock below the mobile layout with dock styles compiled into globals.css", () => {
    expect(main.match(/<\$\{Dock\}/g)).toHaveLength(1);
    expect(main).toContain('${mobile && html`<${Dock} view=${view}');
    expect(main).toContain('home: openDiscover, chat: () => openChat(), customize: openExtensions');
    expect(html).not.toContain('/amb/vendor/hairline-dock.css');
    expect(style).toContain('.hl-dock { display: none; }');
    expect(main).not.toContain("Capsule");
  });

  it("uses three labelled links, inline SVG and a visible current tab", () => {
    expect(nav.match(/id: "(home|chat|customize)"/g)).toHaveLength(3);
    expect(nav).toContain('aria-label="Main navigation"');
    expect(nav).toContain('aria-label={label}');
    expect(nav).toContain('aria-current={active ? "page" : undefined}');
    expect(nav).toContain('<DockIcon tab={id} active={active} />');
    expect(icons).toContain('const fill = active ? "currentColor" : "none"');
    expect(icons).toContain('viewBox="0 0 24 24"');
    expect(style).toContain('[aria-current="page"]');
    expect(style).toContain('grid-template-columns: repeat(3, minmax(0, 1fr))');
    expect(style).toContain('height: 44px');
    expect(style).toContain('--hl-dock-width: min(calc(var(--hl-dock-viewport-width, 100vw) * 0.65), 252px);');
    expect(style).toContain('inset: 2px 1px;');
    expect(icons).toContain('phosphorPaths[tab][variant]');
    expect(style).toContain('--hl-dock-icon-size: 24px;');
    expect(style).toContain('--hl-dock-chat-size: 23px;');
    expect(icons).toContain('hl-dock-icon--${tab}');
    expect(style).toContain('prefers-reduced-motion');
  });

  it("hides only the dock for the keyboard without styling the Composer", () => {
    expect(nav).toContain('window.visualViewport');
    expect(nav).toContain('viewport.offsetTop + viewport.height');
    expect(nav).toContain('viewport.addEventListener("scroll", update)');
    expect(style.match(/top: calc\(var\(--hl-dock-viewport-bottom, 100dvh\)/g)).toHaveLength(2);
    expect(nav).toContain('removeEventListener("resize", update)');
    expect(style).toContain('env(safe-area-inset-bottom, 0px)');
    expect(style).toContain('.hl-dock[hidden] { display: none; }');
    expect(nav).toContain('hidden={keyboardOpen}');
    expect(style).not.toMatch(/composer|--mobile-bottom-nav-h\s*:/i);
    expect(chat).toContain('bottom: calc(var(--mobile-bottom-nav-h) + var(--mobile-composer-nav-gap) + env(safe-area-inset-bottom, 0px));');
  });

  it("applies a fading non-interactive backdrop only on mobile", () => {
    expect(style).toContain(".hl-dock::before");
    expect(style).toContain("pointer-events: none");
    expect(style).toContain("backdrop-filter: var(--hl-dock-veil-blur)");
    expect(style).toContain("mask-image: linear-gradient(to bottom, transparent, #000 72%)");
    expect(style).toContain('[data-glass="off"] .hl-dock::before');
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

});
