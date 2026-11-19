/**
 * Krea-inspired Skills category tabs must show an ACTIVE tab and glass rail.
 * This unit guard covers source integration and styling; screenshot parity is
 * not asserted without running the real browser UI.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "web", "ui");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const css = read("css/standalone-tabs.css");
const component = read("components/standalone-tabs.js");
const skills = read("components/skill-library.js");
const page = read("index.html");
const shared = read("components/ui.js");
const legacy = read("design/components/tabs.css");
const apps = read("css/apps.css");

describe("standalone glass tabs", () => {
  it("is loaded separately after all page CSS and remains independent of legacy components", () => {
    expect(component).toContain("export function StandaloneTabs(");
    expect(component).not.toContain("./ui.js");
    expect(component).toContain('role="tablist"');
    expect(component).toContain('role="tab" aria-selected=${item.value === value}');
    expect(css).toContain(".standalone-tabs {");
    expect(page).toContain("/amb/static/css/standalone-tabs.css");
    expect(page.indexOf("/amb/static/css/standalone-tabs.css"))
      .toBeGreaterThan(page.indexOf("/amb/static/css/skills.css"));
    expect(shared).not.toContain("export function Tabs(");
    expect(legacy).not.toContain(".reference-tabs");
    expect(css).not.toContain("var(--fg)");
    expect(css).not.toContain("var(--fs-scale)");
  });

  it("keeps the reference tab dimensions, spacing, type and press feedback", () => {
    expect(css).toContain("flex-wrap: wrap;");
    expect(css).toContain("justify-content: space-evenly;");
    expect(css).toContain("--st-tab-horizontal: 12px;");
    expect(css).toContain("--st-tab-vertical: 8px;");
    expect(css).toContain("--st-tab-internal-spacing: 6px;");
    expect(css).toContain("--st-tab-type-size: 12px;");
    expect(css).toContain("--st-tab-type-line: 16px;");
    expect(css).toContain("font-weight: 500;");
    expect(css).toContain("--st-tab-curve: 9999px;");
    expect(css).toContain("--st-tab-downscale: .97;");
    expect(css).toContain("--st-tab-time: 200ms;");
  });

  it("renders the actual blur behind every tab instead of a transparent track", () => {
    expect(css).toContain("--st-track-surface: color-mix(in srgb, black 66%, transparent);");
    expect(css).toContain("background: var(--st-track-surface);");
    expect(css).toContain("-webkit-backdrop-filter: blur(20px) saturate(150%);");
    expect(css).toContain("backdrop-filter: blur(20px) saturate(150%);");
    expect(css).toContain(".standalone-tabs__active {");
    expect(css).toContain("--st-active-surface: white;");
    expect(css).toContain("--st-active-text: black;");
    expect(css).toContain("color: var(--st-active-text);");
    expect(css).toContain('[role="tab"][aria-selected="true"]:hover:not(:disabled)');
    expect(css).toContain('hover:not([aria-selected="true"]):not(:disabled)');
    expect(css).toContain("background: var(--st-active-surface);");
    expect(css).toContain("backdrop-filter: blur(12px);");
    expect(css).toContain("transition: transform var(--st-tab-time)");
  });

  it("shows a selected pill and keeps its moving rectangle in sync with wrapped tabs", () => {
    expect(component).toContain("useLayoutEffect(");
    expect(component).toContain("new ResizeObserver(measure)");
    expect(component).toContain("selected.offsetLeft");
    expect(component).toContain("selected.offsetTop");
    expect(component).toContain("selected.offsetWidth");
    expect(component).toContain("selected.offsetHeight");
    expect(component).toContain('class="standalone-tabs__active"');
    expect(component).toContain('data-active-ready=${active ? "true" : "false"}');
    expect(css).toContain('[aria-selected="true"] {');
    expect(css).toContain("transition: transform var(--st-tab-time)");
    expect(css).toContain("pointer-events: none;");
  });

  it("lifts the active white pill above the glass rail but keeps it overlapping the tabs", () => {
    expect(css).toContain("--st-active-lift: 12px;");
    expect(css).toContain("overflow: visible;");
    const lift = "translate: 0 calc(-1 * var(--st-active-lift));";
    expect(css.split(lift).length - 1).toBe(2); // white pill and selected text move together
    expect(css).toContain('translate var(--st-tab-time) var(--st-tab-easing)');
    expect(css).toContain('--st-active-surface: white;');
    expect(css).toContain('--st-active-text: black;');
    expect(component).toContain('selected.offsetTop'); // measured alignment is based on layout
  });

  it("binds the selected tab to the existing Skills category filter", () => {
    expect(skills).toContain('import { StandaloneTabs } from "./standalone-tabs.js";');
    expect(skills).toContain("<${StandaloneTabs} label=${t(\"skills.categoryLabel\")}");
    expect(skills).toContain('value=${category} onChange=${onCategory}');
    expect(skills).not.toContain('<${Tabs}');
    expect(apps).not.toContain(".skill-category-tabs");
  });
});
