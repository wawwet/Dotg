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

  it("mounts from main.js and keeps the legacy code behind one flag", () => {
    expect(main).toContain('import { AppNav } from "./components/nav.js";');
    expect(main).toContain("const UNIFIED_NAV = true;");
    expect(main).toContain("UNIFIED_NAV && html`<${AppNav}");
    expect(main).toContain("!UNIFIED_NAV && html`<${MobileBottomNav}");
    expect(main).toContain("!mobile && !UNIFIED_NAV && html`<${SideRail}");
    expect(main).toContain('import { MobileBottomNav } from "./components/mobile-bottom-nav.js";');
  });

  it("draws a bottom bar on mobile and a 72px rail on desktop from the same markup", () => {
    expect(shell).toContain(".app-nav-group { display: contents; }");
    expect(shell).toContain("--app-nav-rail-w: 72px;");
    expect(shell).toContain("--app-nav-circle: 44px;");
    expect(shell).toContain("width: var(--app-nav-icon, var(--space-6));");
    expect(shell).toContain(".app.has-app-nav { grid-template-columns: var(--app-nav-rail-w) var(--side-col) minmax(0, 1fr) var(--panel-track); }");
    expect(shell).toContain(".app.nav-hide-side > .side { display: none; }");
    expect(shell).toContain(".app-nav-item[data-desktop-only]");
    expect(main).toContain('UNIFIED_NAV && !mobile ? " has-app-nav"');
    expect(main).toContain('class="app-nav-panel"');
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
