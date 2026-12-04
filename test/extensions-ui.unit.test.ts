import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExtensionsPage } from "../ui/pages/extensions";
import fs from "node:fs";

const noop = () => {};
const render = () => renderToStaticMarkup(createElement(ExtensionsPage, {
  toolMarks: { library: "folder", skills: "library", templates: "doc" },
  connectors: [
    { id: "builtin", name: "Notion", description: "Workspace", mark: "N",
      action: { label: "Add account", onClick: noop },
      accounts: [{ id: "account-1", label: "Team workspace", stateText: "Needs attention",
        tone: "warn", menuLabel: "Manage Notion", onMenu: noop }] },
    { id: "custom", name: "Custom connector", mark: "C",
      action: { label: "Manage", disabled: true, onClick: noop } },
  ],
  addConnector: { label: "Add connector", onClick: noop },
  addIcon: "+",
  menuIcon: "…",
}));

describe("Extensions on the shared UI system", () => {
  it("renders Tools and Connectors as the same flat list rows, with no Tools actions", () => {
    const html = render();
    const tools = html.slice(html.indexOf('class="tools-section"'), html.indexOf('class="connectors-section"'));
    const connectors = html.slice(html.indexOf('class="connectors-section"'));
    expect(tools.match(/class="connector-row"/g)).toHaveLength(3);
    for (const name of ["Library", "Skills", "Templates"]) expect(tools).toContain(name);
    expect(tools).not.toMatch(/<(button|a)\b/);
    expect(connectors.match(/class="connector-row"/g)).toHaveLength(2);
    expect(connectors).toContain('aria-label="Add account Notion"');
    expect(connectors).toContain('aria-label="Manage Notion"');
    expect(connectors).toContain('aria-label="Manage Custom connector"');
    expect(connectors).toMatch(/<button[^>]+disabled[^>]*aria-label="Manage Custom connector"|<button[^>]+aria-label="Manage Custom connector"[^>]*disabled/);
    expect(connectors).toContain('aria-label="Add connector"');
    expect(connectors).toContain("Team workspace");
    expect(connectors).toContain("Needs attention");
    expect(connectors).toContain("ui-button");
    expect(connectors).toContain("ui-icon-button");
  });

  it("keeps the route on the existing Apps state and dialog actions", () => {
    const adapter = fs.readFileSync(new URL("../web/ui/screens/extensions.js", import.meta.url), "utf8");
    for (const entry of ["useStore(appsStore)", "setInterval(loadApps, 15_000)", "openConnect(entry.id)", "openManage(view.key)", "openCustom()"]) {
      expect(adapter).toContain(entry);
    }
  });

  it("loads the scoped extension styles through the main UI stylesheet", async () => {
    const { prepareGlobalCss } = await import("../ui/build-css.mjs");
    const css = await prepareGlobalCss();
    expect(css).toContain('.extensions[data-screen="extensions"]');
    expect(css).toContain(".extensions .connector-row");
    expect(css).toContain("--extensions-mark: 28px");
    expect(css).toContain("--extensions-glyph: 20px");
    expect(css).toContain("--extensions-text: 13px");
    expect(css).toMatch(/\.extensions \.connector-row\s*\{\s*display: flex/);
    expect(css).toContain("border-block-end: 1px dotted var(--color-line, var(--line))");
    const entry = fs.readFileSync(new URL("../ui/globals.css", import.meta.url), "utf8");
    expect(entry).toContain('@import "../web/ui/css/extensions.css"');
    expect(entry).not.toContain('web/ui/design/index.css');
  });
});
