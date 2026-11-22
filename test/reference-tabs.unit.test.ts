/** Shared Tabs ownership guards. Browser/DOM interaction tests are separate. */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
const root = join(import.meta.dirname, "..", "web", "ui");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const component = read("components/tabs.js");
const css = read("design/components/tabs.css");
describe("shared UI Tabs", () => {
  it("exports one owner through ui.js and keeps the old entry point as a thin adapter", () => {
    expect(read("components/ui.js")).toContain('export { Tabs } from "./tabs.js"');
    expect(component).toContain("export function Tabs(");
    const shim = read("components/standalone-tabs.js");
    expect(shim).toContain('variant: "chips"');
    expect(shim).not.toContain("onKeyDown");
    expect(shim).not.toContain("useLayoutEffect");
  });
  it("owns semantics, roving focus, disabled skipping and keyboard navigation", () => {
    for (const token of ['role="tablist"', 'role: "tab"', '"aria-selected"', '"aria-controls"',
      'tabIndex: item === selected ? 0 : -1', 'items.filter((item) => !item.disabled)',
      '"ArrowRight"', '"ArrowLeft"', '"Home"', '"End"', 'direction === "rtl"']) expect(component).toContain(token);
  });
  it("migrates the content-tab consumers without local tab keyboard implementations", () => {
    for (const file of ["screens/work-panel.js", "components/krea-integration-dialog.js", "components/skill-library.js", "screens/resource-preview.js"]) {
      const text = read(file);
      expect(text).toContain("<${Tabs}");
      expect(text).not.toContain('role="tablist"');
      expect(text).not.toContain("const onTabKey =");
    }
    expect(read("screens/work-panel.js")).toContain('variant="bare"');
    expect(read("components/skill-library.js")).toContain('variant="chips"');
    expect(read("screens/resource-preview.js")).toContain('variant="document"');
  });
  it("owns variant styling in the design primitive: rail indicator, trackless and chips shapes", () => {
    for (const token of [".tabs {", ".tabs.bare", ".tabs.tabs-chips", ".tabs__active", ".pv-tab-strip", "overflow-x: auto", "prefers-reduced-motion"]) expect(css).toContain(token);
    expect(existsSync(join(root, "css/standalone-tabs.css"))).toBe(false);
    expect(read("index.html")).not.toContain("css/standalone-tabs.css");
    expect(read("css/preview.css")).not.toContain(".pv-tab-strip {");
  });
  it("retains document actions and keeps value selectors separate", () => {
    const preview = read("screens/resource-preview.js");
    for (const token of ["renderItem=", "...${tabProps}", "onContextMenu=", "onAuxClick=", 'class="pv-tab-x"']) expect(preview).toContain(token);
    expect(read("components/ui.js")).toContain("export function Seg(");
    expect(component).not.toContain('role="radiogroup"');
  });
});
