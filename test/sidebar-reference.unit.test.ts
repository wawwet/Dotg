import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
const sidebar = read("web/ui/screens/sidebar.js");
const shell = read("web/ui/css/shell.css");
const main = read("web/ui/main.js");
const chat = read("web/ui/screens/chat.js");

describe("reference sidebar replacement", () => {
  it("renders one complete sidebar, not a standalone duplicate header", () => {
    for (const slot of ["sidebar", "sidebar-inner", "sidebar-header", "sidebar-content", "sidebar-footer"])
      expect(sidebar.match(new RegExp('data-slot="' + slot + '"', "g"))).toHaveLength(1);
    expect(sidebar).not.toContain("SidebarAgentMenu");
    expect(sidebar).toContain('data-mode-selector="true"');
  });

  it("places the existing Search and New tools in the sidebar header only", () => {
    const headerStart = sidebar.indexOf('data-slot="sidebar-header"');
    const contentStart = sidebar.indexOf('data-slot="sidebar-content"');
    const header = sidebar.slice(headerStart, contentStart);
    expect(headerStart).toBeGreaterThan(-1);
    expect(contentStart).toBeGreaterThan(headerStart);
    expect(header).toContain("side-reference-header-actions");
    expect(header).toContain("<${SideActions} hideToggle");
    expect(header).toContain("onOpenSearch=${onOpenSearch}");
    expect(header).toContain("onNew=${onNew}");
    expect(sidebar).not.toContain("side-reference-secondary");
    expect(sidebar.match(/<\$\{SideActions\} hideToggle/g)).toHaveLength(1);
  });

  it("shares the same row and icon styling across both navigation groups", () => {
    expect(shell).toContain(".side-reference .side-reference-link,\n  .side-reference .side-reference-extra .nav-item {");
    expect(shell).toContain(".side-reference .side-reference-extra .nav-item > .ic {");
    expect(shell).toContain(".side-reference .side-reference-extra .nav-item.sel {");
    expect(shell).toContain("font-weight: var(--fw-regular);");
    expect(sidebar).toContain('<${ScheduledButton} active=');
    expect(sidebar).toContain('<${NeedsRow} count=');
  });

  it("uses the exact supplied Chat bubble and Discover grid instead of the old icons", () => {
    const nav = sidebar.slice(sidebar.indexOf('class="side-nav side-reference-extra"'));
    expect(nav).toContain('<${ReferenceSidebarIcon} kind="chat" />');
    expect(nav).toContain('<${ReferenceSidebarIcon} kind="discover" />');
    expect(nav).not.toContain('<${Icon} name="chat" size="md" />');
    expect(nav).not.toContain('<${Icon} name="compass" size="md" />');
    expect(sidebar).toContain("M21.5 12C21.5 17.2467 17.2467 21.5 12 21.5");
    expect(sidebar).toContain("M12.1257 12H12.0007M8.125 12H8M16.125 12H16");
    expect(sidebar).toContain("M13.6903 19.4567C13.5 18.9973");
    expect(sidebar).toContain('kind === "discover" ? "square" : "round"');
  });

  it("matches the four supplied destinations through existing application actions", () => {
    for (const name of ["New session", "Files", "Skills & Integrations", "Custom apps"])
      expect(sidebar).toContain(">" + name + "</span>");
    expect(sidebar).toContain("onClick=${onNewSession}");
    expect(sidebar).toContain("onClick=${onOpenFiles}");
    expect(sidebar).toContain("onClick=${onOpenApps}");
    expect(sidebar).toContain("onClick=${onOpenCustomApps}");
    expect(main).toContain('tab === "custom" ? "/apps/custom"');
  });

  it("retains legacy bot, group, section and account operations", () => {
    for (const handler of ["itemDnd", "onSelectGroup", "onOpenCatalog", "setCtx", "setGroupCtx", "setSecCtx", "moveItem", "onDeletedGroup"])
      expect(sidebar).toContain(handler);
    expect(sidebar).toContain("AccountButton");
    expect(sidebar).toContain("ReferenceSidebarTrigger");
  });

  it("uses the original session workflow rather than resetting state from the sidebar", () => {
    expect(main).toContain("sidebarSessionRequest");
    expect(chat).toContain("void newConversation()");
    expect(chat).toContain('api(`/bots/${encodeURIComponent(bot?.id)}/chat/new`');
  });

  it("keeps the page host unboxed, while retaining routing and the sidebar", () => {
    const shellStart = shell.indexOf("/* Compact unboxed page layout:");
    expect(shellStart).toBeGreaterThan(0);
    const host = shell.slice(shellStart);
    expect(host).toMatch(/\.app\s*>\s*\.main\s*\{[^}]*border:\s*0;/);
    expect(host).toMatch(/\.app\s*>\s*\.main\s*\{[^}]*border-radius:\s*0;/);
    expect(host).toMatch(/\.app\s*>\s*\.main\s*\{[^}]*background:\s*transparent;/);
    expect(host).toMatch(/\.app\s*>\s*\.main\s*\{[^}]*box-shadow:\s*none;/);
    expect(shell).toContain("overflow: hidden;");
    expect(sidebar).toContain('data-slot="sidebar-content"');
  });

  it("keeps every page panel below the independent sidebar header", () => {
    expect(shell).toContain("--page-surface-top: var(--pane-gap);");
    expect(shell).not.toContain("--page-surface-top: calc(var(--pane-gap) + var(--head-h) + var(--space-4))");
    expect(shell).toMatch(/\.app\s*>\s*\.main\s*\{\s*margin-top:\s*var\(--page-surface-top\)/);
    expect(shell).toContain(":root.win-app .app > .main");
    expect(shell).toContain(".app.side-off > .main .chat-head { padding-left: var(--head-px); }");
    expect(shell).toContain("@media (max-width: 700px)");
  });

  it("keeps sidebar styling isolated and resizable through existing tokens", () => {
    expect(shell).toContain(".side.side-reference");
    expect(shell).toContain(".side-reference .side-reference-content");
    expect(shell).toContain(".side-reference .side-reference-footer");
    expect(shell).toContain("--rail-w");
    expect(shell).toContain("var(--side-solid)");
  });
});
