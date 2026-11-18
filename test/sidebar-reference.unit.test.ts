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

  it("keeps every page panel below the independent sidebar header", () => {
    expect(shell).toContain("--page-surface-top: calc(var(--pane-gap) + var(--head-h) + var(--space-4))");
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
