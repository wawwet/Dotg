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
  it("owns tab and radio semantics, roving focus, disabled skipping and keyboard navigation", () => {
    for (const token of ['"tablist"', '"radiogroup"', '"tab"', '"radio"', '"aria-selected"', '"aria-checked"', '"aria-controls"',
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
  it("owns variant styling in the design primitive: rail indicator, trackless, chips and seg shapes", () => {
    for (const token of [".tabs {", ".tabs.bare", ".tabs.tabs-chips", ".tabs.seg", ".tabs__active", '[role="radio"]', ".pv-tab-strip", "overflow-x: auto", "prefers-reduced-motion"]) expect(css).toContain(token);
    expect(existsSync(join(root, "css/standalone-tabs.css"))).toBe(false);
    expect(read("index.html")).not.toContain("css/standalone-tabs.css");
    expect(read("css/preview.css")).not.toContain(".pv-tab-strip {");
  });
  it("keeps every value selector on the same shared radio implementation", () => {
    const ui = read("components/ui.js");
    expect(ui).toContain("export function Seg(");
    expect(ui).toContain('semantics="radio"');
    expect(existsSync(join(root, "design/components/seg.css"))).toBe(false);
    expect(read("design/index.css")).not.toContain("seg.css");
    for (const file of ["screens/settings.js", "screens/account.js", "screens/routines.js", "screens/scheduled.js",
      "screens/bot-settings.js", "components/model-picker.js", "components/rules.js", "components/feedback.js",
      "components/app-dialogs.js", "components/custom-connector.js", "components/skill-draft-card.js"])
      expect(read(file)).toContain("<${Seg}");
    const draft = read("components/skill-draft-card.js");
    expect(draft).not.toContain('role="radiogroup"');
    const skills = read("components/skills.js");
    expect(skills).toContain('variant="chips"');
    expect(skills).toContain('semantics="radio"');
    expect(skills).not.toContain('role="radiogroup"');
    const mySkillsCss = read("css/my-skills.css");
    expect(mySkillsCss).not.toContain(".draft-personal-seg");
    expect(mySkillsCss).not.toContain(".skill-chips");
  });
  it("retains document actions and keeps panel tabs and value radios wired", () => {
    const preview = read("screens/resource-preview.js");
    for (const token of ["renderItem=", "...${tabProps}", "onContextMenu=", "onAuxClick=", 'class="pv-tab-x"']) expect(preview).toContain(token);
  });
});
