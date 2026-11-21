import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../web/ui");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const nav = read("components/mainsidnav/index.js");
const motion = read("components/mainsidnav/motion.js");
const sheet = read("components/mainsidnav/sheet.js");
const main = read("main.js");
const item = read("components/mainsidnav/item.js");
const icons = read("components/mainsidnav/icons.js");
const css = read("css/mainsidnav.css");
const sidebar = read("screens/sidebar.js");
const html = read("index.html");

describe("mainsidnav source-faithful navigation", () => {
  it("owns exactly the five primary and eight extended reference labels in order", () => {
    const primary = ["Files", "Generations", "Motion", "Skills", "New side chat"];
    const extended = ["Image", "Video", "Enhancer", "Realtime", "Edit", "Node Editor", "Pinterest", "Are.na"];
    for (const [label, group] of [...primary.map((x) => [x, "primary"]), ...extended.map((x) => [x, "extra"])]) {
      expect(nav).toContain('label: "' + label + '"');
      expect(nav).toContain('mainSidNav' + (group === "primary" ? "Primary" : "Extra"));
    }
    expect(nav).toContain('id: "new-side-chat", label: "New side chat", disabled: true');
    expect(nav).toContain('id: "pinterest", label: "Pinterest", hint: "Connect"');
    expect(nav).toContain('id: "are-na", label: "Are.na", hint: "Connect"');
    expect(nav).toContain("useState(true)");
    expect(nav).toContain('"Show less" : "Show more"');
    const position = [...primary, ...extended].map((label) => nav.indexOf('label: "' + label + '"'));
    for (let i = 1; i < position.length; i++) expect(position[i]).toBeGreaterThan(position[i - 1]);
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
    expect(nav).toContain('items=${mainSidNavExtra}');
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

  it("renders the only mobile Menu as an upward-animated mainsidnav bottom sheet", () => {
    expect(sheet).toContain("export function MainSidNavSheet");
    expect(sheet).toContain('<${mainsidnav} selected=${selected} actions=${sheetActions} />');
    expect(sheet).toContain('id="dotg-mainsidnav-sheet"');
    expect(sheet).toContain('role="dialog"');
    expect(sheet).toContain('aria-modal=${open ? "true" : undefined}');
    expect(sheet).toContain('onClick=${() => onClose?.()}');
    expect(sheet).toContain('event.key === "Escape"');
    expect(sheet).toContain("onClose?.(); action();");
    expect(main).toContain('<${MainSidNavSheet} open=${mobileMenuOpen}');
    expect(main).toContain('aria-controls="dotg-mainsidnav-sheet"');
    expect(main).toContain('const sideOff = mobile ? true : sideHidden;');
    expect(main).toContain('!mobile && (view === "settings"');
    expect(main).not.toContain("mobileSideOpen");
    expect(main).not.toContain('class="mobile-side-scrim"');
    expect(css).toContain(".mainsidnav-sheet-layer[data-open=\"true\"]");
    expect(css).toContain("transform: translateY(105%);");
    expect(css).toContain("transform: translateY(0);");
    expect(css).toContain("inset: auto 0 0;");
    expect(css).toContain("padding-bottom: env(safe-area-inset-bottom, 0px);");
    expect(css).toContain("z-index: 80;");
    expect(css).toContain(".mainsidnav-sheet .mainsidnav {");
    expect(css).toContain('  .mainsidnav {');
  });

  it("mounts once inside Dotg's current Sidebar with existing routes and history intact", () => {
    expect(sidebar).toContain('import { mainsidnav } from "../components/mainsidnav/index.js";');
    expect(sidebar.match(/<\$\{mainsidnav\}/g)).toHaveLength(1);
    expect(sidebar).toContain("files: onOpenFiles");
    expect(sidebar).toContain("generations: onDiscover");
    expect(sidebar).toContain("motion: onOpenBoard");
    expect(sidebar).toContain("skills: onOpenApps");
    expect(sidebar).toContain('class="side-list side-reference-history"');
    expect(sidebar).toContain("AccountButton");
    expect(sidebar).toContain("onSelectGroup");
    expect(html).toContain('/amb/static/css/mainsidnav.css');
  });
});
