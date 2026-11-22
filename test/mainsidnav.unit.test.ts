import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../web/ui");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const nav = read("components/mainsidnav/index.js");
const motion = read("components/mainsidnav/motion.js");
const sessions = read("components/mainsidnav/sessions.js");
const menu = read("components/mainsidnav/menu.js");
const main = read("main.js");
const item = read("components/mainsidnav/item.js");
const icons = read("components/mainsidnav/icons.js");
const css = read("css/mainsidnav.css");
const sidebar = read("screens/sidebar.js");
const html = read("index.html");

describe("mainsidnav source-faithful navigation", () => {
  it("keeps the five primary tools and replaces Show more icons with Sessions", () => {
    const primary = ["Files", "Generations", "Motion", "Skills", "New side chat"];
    for (const label of primary) expect(nav).toContain('label: "' + label + '"');
    expect(nav).toContain('id: "new-side-chat", label: "New side chat", disabled: true');
    expect(nav).toContain("mainSidNavPrimary");
    expect(nav).not.toContain("mainSidNavExtra");
    expect(nav).not.toContain('label: "Pinterest"');
    expect(nav).not.toContain('label: "Video"');
    expect(nav).toContain('import { MainSidNavSessions } from "./sessions.js";');
    expect(nav).toContain("<${MainSidNavSessions}");
    expect(nav).toContain("useState(false)");
    expect(nav).toContain('"Show less" : "Show more"');
  });

  it("shows real session rows with search, thumbnails, types and active state", () => {
    expect(sessions).toContain('data-slot="sidebar-group"');
    expect(sessions).toContain('class="mainsidnav-sessions-toggle"');
    expect(sessions).toContain("aria-expanded=${!folded}");
    expect(sessions).toContain("Search sessions");
    expect(sessions).toContain('data-slot="sidebar-menu"');
    expect(sessions).toContain('data-size="lg"');
    expect(sessions).toContain("updatedAt");
    expect(sessions).toContain("session.title");
    expect(sessions).toContain("BotAvatar");
    expect(sessions).toContain('data-active=${session.id === selectedSession ? "true" : "false"}');
    expect(sessions).toContain("onSession?.(session)");
    expect(sessions).not.toContain("Sneaker Campaign");
    expect(css).toContain("height: 48px;");
    expect(css).toContain("width: 36px;");
    expect(css).toContain("font-size: 14px;");
    expect(css).toContain("font-size: 12px;");
    expect(css).toContain(".mainsidnav-sessions-list[hidden] { display: none; }");
  });

  it("keeps its own icon and item components, including supplied source SVGs", () => {
    expect(icons).toContain('export function MainSidNavIcon');
    expect(item).toContain('export function MainSidNavItem');
    expect(icons).toContain("M8 7H16.75C18.8567");
    expect(icons).toContain("M3 16L7.46967 11.5303");
    expect(icons).toContain("M19 5C8.89 5 15.11 19 5 19");
    expect(icons).toContain("M7.99988 4.98096H6");
    expect(icons).toContain("M21.5 12C21.5 17.2467");
    expect(icons).toContain("M148.93 62.356l-20.847-16.384");
    for (const file of ["imageV4", "videoV2", "Enhance", "realtimeV2", "Edit", "NodeEditor", "Pinterest-iOS"])
      expect(icons).toContain(file);
    expect(icons).toContain('width="15" height="15"');
    expect(icons).toContain('width="16" height="16"');
  });

  it("matches source geometry and container behavior without cloning the sidebar", () => {
    expect(css).toContain("container: mainsidnav / inline-size;");
    expect(css).toContain("@container mainsidnav (min-width: 150px)");
    expect(css).toContain("@container mainsidnav (min-width: 240px)");
    expect(css).toContain("width: 40px;");
    expect(css).toContain("height: 40px;");
    expect(css).toContain("gap: 16px;");
    expect(css).toContain("border-radius: 8px;");
    expect(css).toContain("width: 15px;");
    expect(css).toContain("padding: 16px;");
    expect(css).toContain("transform: scale(1.02);");
    expect(css).toContain("transform: scale(.99);");
    expect(css).toContain("overflow-y: auto;");
    expect(css).toContain("--mainsidnav-pill-bg: var(--pill);");
    expect(item).toContain('class="mainsidnav-item"');
    expect(item).toContain("disabled=${disabled}");
    expect(nav).toContain('data-component="mainsidnav"');
  });

  it("slides Show more and Show less by measured height using Svelte-style timing and easing", () => {
    expect(nav).toContain('aria-expanded=${expanded}');
    expect(nav).toContain('ref=${extraRef}');
    expect(nav).toContain('useMainSidNavSlide(expanded)');
    expect(nav).toContain('data-expanded=${expanded ? "true" : "false"}');
    expect(nav).toContain('aria-hidden=${!expanded}');
    expect(nav).toContain('inert=${!expanded || undefined}');
    expect(nav).toContain('sessions=${sessions} bots=${bots}');
    expect(nav).toContain('selectedSession=${selectedSession} onSession=${onSession}');
    expect(nav).not.toContain('expanded && html`<div id="mainsidnav-extra"');
    expect(motion).toContain('const DURATION = 400;');
    expect(motion).toContain('const GAP = 8;');
    expect(motion).toContain('const cubicOut = (t) => 1 - Math.pow(1 - t, 3);');
    expect(motion).toContain("const full = node.scrollHeight;");
    expect(motion).toContain("node.getBoundingClientRect().height");
    expect(motion).toContain("node.style.height =");
    expect(motion).toContain("node.style.marginTop =");
    expect(motion).toContain("Math.min(value * 20, 1)");
    expect(motion).toContain("requestAnimationFrame(tick)");
    expect(motion).toContain('node.style.height = "auto"');
    expect(motion).toContain('window.matchMedia("(prefers-reduced-motion: reduce)")');
    expect(css).toContain(".mainsidnav-extra {");
    expect(css).toContain("overflow: hidden;");
    expect(css).toContain('.mainsidnav-extra[data-expanded="false"]');
    expect(css).not.toContain("grid-template-rows: 0fr;");
    expect(css).not.toContain("opacity 220ms ease-in-out");
  });

  it("renders a transparent full-height mobile scroll viewport without an upper seam", () => {
    expect(menu).toContain("export function MainSidNavMenu");
    expect(menu).toContain('<${mainsidnav} selected=${selected} actions=${menuActions}');
    expect(menu).toContain('onSession=${selectSession}');
    expect(menu).toContain('id="dotg-mainsidnav-menu"');
    expect(menu).toContain('class="mainsidnav-screen"');
    expect(menu).not.toContain('class="mainsidnav-screen-tint"');
    expect(menu).not.toContain('class="mainsidnav-screen-blur"');
    expect(menu).toContain('role="dialog"');
    expect(menu).toContain('event.key === "Escape"');
    expect(menu).toContain("onClose?.(); action();");
    expect(main).toContain('<${MainSidNavMenu} open=${mobileMenuOpen}');
    expect(main).toContain('aria-controls="dotg-mainsidnav-menu"');
    expect(main).toContain('const sideOff = mobile ? true : sideHidden;');
    expect(main).toContain('!mobile && (view === "settings"');
    expect(main).toContain('mobile && mobileMenuOpen ? " mobile-menu-open" : ""');
    expect(main).not.toContain("MainSidNavSheet");
    expect(main).not.toContain('class="mobile-side-scrim"');
    expect(css).toContain('.mainsidnav-screen[data-open="true"]');
    expect(css).toContain("inset: 0 0 calc(var(--mobile-bottom-nav-h) + env(safe-area-inset-bottom, 0px));");
    expect(css).toContain("height: auto;");
    expect(css).toContain("max-height: none;");
    expect(css).toContain("flex: 1 1 auto;");
    expect(css).toContain("height: 100%;");
    expect(css).toContain(".mainsidnav-inner {");
    expect(css).toContain("margin: auto;");
    expect(css).not.toContain(".mainsidnav-screen .mainsidnav-inner {");
    expect(css).not.toContain("height: max-content;");
    expect(css).not.toContain("inset: auto 0 calc(var(--mobile-bottom-nav-h)");
    expect(css).toContain(".mainsidnav-screen .mainsidnav {");
    expect(css).toContain("background: transparent;");
    expect(css).toContain("background-image: none;");
    expect(css).toContain("-webkit-backdrop-filter: none;");
    expect(css).toContain("backdrop-filter: none;");
    expect(css).not.toContain("background: color-mix(in srgb, var(--bg) 90%, transparent);");
    expect(css).not.toContain("background: var(--mobile-bottom-nav-glass);");
    expect(css).toContain("isolation: isolate;");
    expect(css).not.toContain(".mainsidnav-screen-blur {");
    expect(css).not.toContain(".mainsidnav-screen-tint {");
    expect(css).toContain(".mainsidnav-screen-content {");
    expect(css).toContain("z-index: 2;");
    expect(css).not.toContain("backdrop-filter: var(--mobile-bottom-nav-blur);");
    expect(css).not.toContain(".mainsidnav-screen::before {");
    expect(css).not.toContain("inset: -144px 0 auto;");
    expect(css).not.toContain('.mainsidnav-screen[data-scroll-top="true"]');
    expect(css).not.toContain('.mainsidnav-screen[data-scroll-bottom="true"]');
    expect(css).toContain("z-index: 18;");
    expect(css).toContain(".app.mobile-menu-open .mobile-bottom-nav");
    expect(css).toContain("z-index: 19;");
    expect(css).not.toContain(".mainsidnav-sheet");
    expect(css).not.toContain("translateY(105%)");
    expect(css).not.toContain("border-radius: 20px 20px 0 0;");
    expect(menu).not.toContain("mainsidnav-sheet-handle");
    expect(menu).not.toContain("mainsidnav-sheet-close");
  });

  it("keeps blur behind the navigation rather than masking or covering the icons", () => {
    expect(menu).toContain('const navRoot = useRef(null);');
    expect(menu).toContain('scroll.scrollTop = 0;');
    expect(menu).not.toContain('const menuRoot = useRef(null);');
    expect(menu).not.toContain('region.dataset.scrollTop');
    expect(menu).not.toContain('new ResizeObserver(updateEdges)');
    expect(css).toContain('isolation: isolate;');
    expect(css).toContain('z-index: 2;');
    expect(css).toContain('background: transparent;');
    expect(css).not.toContain(".mainsidnav-screen-blur");
    expect(css).not.toContain(".mainsidnav-screen-tint");
    expect(css).not.toContain('.mainsidnav-screen::before');
    expect(css).not.toContain('inset: -144px 0 auto;');
    expect(css).not.toContain('[data-scroll-top="true"]');
    expect(css).not.toContain('[data-scroll-bottom="true"]');
    expect(menu).not.toContain("mainsidnav-screen-blur");
    expect(menu).not.toContain("mainsidnav-screen-tint");
    expect(css).not.toContain('max-height: min(70dvh, 560px);');
    expect(css).not.toContain('translateY(105%)');
  });

  it("shows the Krea item pills directly above the overlay with no menu background", () => {
    expect(menu).toContain('class="mainsidnav-overlay"');
    expect(menu).not.toContain('mainsidnav-screen-tint');
    expect(menu).not.toContain('mainsidnav-screen-blur');
    expect(css).toContain('.mainsidnav-screen,\n    .mainsidnav-screen-content,\n    .mainsidnav-screen .mainsidnav {');
    expect(css).toContain('background: transparent;');
    expect(css).toContain('background-image: none;');
    expect(css).toContain('backdrop-filter: none;');
    expect(css).toContain('background: rgb(0 0 0 / 10%);');
    expect(css).toContain('backdrop-filter: blur(4px);');
    expect(css).toContain('background: var(--mainsidnav-pill-bg);');
  });

  it("allows mobile nav items to scroll up to the screen top without a clipping seam", () => {
    expect(css).toContain("inset: 0 0 calc(var(--mobile-bottom-nav-h) + env(safe-area-inset-bottom, 0px));");
    expect(css).toContain("height: auto;");
    expect(css).toContain("max-height: none;");
    expect(css).not.toContain("inset: auto 0 calc(var(--mobile-bottom-nav-h)");
    expect(css).not.toContain("height: min(70dvh, 560px);");
    expect(css).not.toContain("max-height: min(70dvh, 560px);");
    expect(css).toContain("background: transparent;");
    expect(css).toContain("overflow-y: auto;");
    expect(css).toContain("overscroll-behavior: contain;");
    expect(css).toContain("margin: auto;");
    expect(css).toContain("background: rgb(0 0 0 / 10%);");
    expect(css).toContain("backdrop-filter: blur(4px);");
    expect(menu).toContain("mainsidnav-sessions");
    expect(menu).toContain("onClose?.();");
  });

  it("dims and blurs the entire viewport behind the open mobile menu", () => {
    expect(menu).toContain('import { Fragment } from "preact";');
    expect(menu).toContain('data-slot="drawer-overlay"');
    expect(menu).toContain('class="mainsidnav-overlay"');
    expect(menu).toContain('data-state=${open ? "open" : "closed"}');
    expect(menu).toContain('aria-label="Close main menu"');
    expect(menu).toContain('onClick=${() => onClose?.()}');
    expect(css).toContain(".mainsidnav-overlay {");
    expect(css).toContain("position: fixed;");
    expect(css).toContain("inset: 0;");
    expect(css).toContain("z-index: 17;");
    expect(css).toContain("background: rgb(0 0 0 / 10%);");
    expect(css).toContain("-webkit-backdrop-filter: blur(4px);");
    expect(css).toContain("backdrop-filter: blur(4px);");
    expect(css).toContain('.mainsidnav-overlay[data-state="open"]');
    expect(css).toContain("pointer-events: auto;");
    expect(css).toContain(".app.mobile-menu-open .mobile-bottom-nav");
    expect(css).toContain("z-index: 18;");
    expect(css).toContain("z-index: 19;");
    expect(css).toContain(".mainsidnav-screen-content {");
    expect(css).toContain("z-index: 2;");
  });

  it("fills the desktop sidebar with Krea's scroll viewport and auto-centred group", () => {
    expect(css).toContain("container: mainsidnav / inline-size;");
    expect(css).toContain("height: 100%;");
    expect(css).toContain("min-height: 0;");
    expect(css).toContain("flex: 1 1 auto;");
    expect(css).toContain("overflow-y: auto;");
    expect(css).toContain("margin: auto;");
    expect(css).toContain("@media (min-width: 701px)");
    expect(css).toContain(".side-reference .side-reference-content {");
    expect(css).toContain(".side-reference .side-reference-content > .mainsidnav {");
    expect(css).toContain("max-height: none;");
    expect(css).toContain(".side-reference .side-reference-content > .side-reference-history {");
    expect(css).toContain("max-height: min(30%, 280px);");
    expect(sidebar).toContain('data-slot="sidebar-content"');
    expect(sidebar).toContain("<${mainsidnav}");
    expect(sidebar.match(/<\$\{mainsidnav\}/g)).toHaveLength(1);
    expect(main).toContain('!mobile && (view === "settings"');
  });

  it("mounts once inside Dotg's current Sidebar with existing routes and history intact", () => {
    expect(sidebar).toContain('import { mainsidnav } from "../components/mainsidnav/index.js";');
    expect(sidebar.match(/<\$\{mainsidnav\}/g)).toHaveLength(1);
    expect(sidebar).toContain("files: onOpenFiles");
    expect(sidebar).toContain("generations: onDiscover");
    expect(sidebar).toContain("motion: onOpenBoard");
    expect(sidebar).toContain("skills: onOpenApps");
    expect(sidebar).toContain('class="side-list side-reference-history"');
    expect(sidebar).toContain('sessions=${sessions} bots=${bots || []}');
    expect(main).toContain('setSessions((d.conversations || []).filter');
    expect(main).toContain('onSession=${openSidebarSession}');
    expect(sidebar).toContain("AccountButton");
    expect(sidebar).toContain("onSelectGroup");
    expect(html).toContain('/amb/static/css/mainsidnav.css');
  });
});
