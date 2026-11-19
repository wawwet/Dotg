/**
 * The user's Krea tab reference is a separate, self-owned component.
 * These static checks guard exact visual values, stylesheet loading,
 * and category-filter wiring. They do not claim browser screenshot parity.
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

describe("standalone Krea tabs", () => {
  it("owns a separate file, classes and stylesheet loaded after page CSS", () => {
    expect(component).toContain("export function StandaloneTabs(");
    expect(component).toContain('import { h } from "preact";');
    expect(component).not.toContain("./ui.js");
    expect(component).toContain('role="tablist"');
    expect(component).toContain('role="tab" aria-selected=${item.value === value}');
    expect(css).toContain(".standalone-tabs {");
    expect(css).toContain('.standalone-tabs > [role="tab"] {');
    expect(page).toContain('/amb/static/css/standalone-tabs.css');
    expect(page.indexOf("/amb/static/css/standalone-tabs.css"))
      .toBeGreaterThan(page.indexOf("/amb/static/css/skills.css"));
    expect(shared).not.toContain("export function Tabs(");
    expect(legacy).not.toContain(".reference-tabs");
  });

  it("keeps original 12px / 8px 12px / 6px and wrap-evenly layout", () => {
    expect(css).toContain("flex-wrap: wrap;");
    expect(css).toContain("justify-content: space-evenly;");
    expect(css).toContain("--st-tab-horizontal: 12px;");
    expect(css).toContain("--st-tab-vertical: 8px;");
    expect(css).toContain("--st-tab-internal-spacing: 6px;");
    expect(css).toContain("--st-tab-type-size: 12px;");
    expect(css).toContain("--st-tab-type-line: 16px;");
    expect(css).toContain("font-weight: 500;");
    expect(css).toContain("--st-tab-curve: 9999px;");
  });

  it("keeps white text, 80% hover and exact 200ms press-scale animation", () => {
    expect(css).toContain("--st-tab-color: white;");
    expect(css).toContain("--st-tab-hover: color-mix(in srgb, white 80%, transparent);");
    expect(css).toContain("--st-tab-time: 200ms;");
    expect(css).toContain("--st-tab-easing: ease-out;");
    expect(css).toContain("--st-tab-downscale: .97;");
    expect(css).toContain("scale: var(--st-tab-downscale);");
    expect(css).not.toContain("var(--fg)");
    expect(css).not.toContain("var(--fs-scale)");
    expect(css).not.toContain(".tabs.flow");
    expect(css).not.toContain('.standalone-tabs > [role="tab"][aria-selected="true"]');
  });

  it("connects Skills category filtering to the standalone tab without style overrides", () => {
    expect(skills).toContain('import { StandaloneTabs } from "./standalone-tabs.js";');
    expect(skills).toContain("<${StandaloneTabs} blend=${true}");
    expect(skills).toContain('value=${category} onChange=${onCategory}');
    expect(skills).not.toContain('<${Tabs}');
    expect(apps).not.toContain(".skill-category-tabs");
    expect(css).toContain("mix-blend-mode: difference;");
  });
});
