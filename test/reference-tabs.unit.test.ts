/**
 * Lock the supplied Krea 2 tab reference to a reusable UI primitive.
 * These are source-level parity guards; browser screenshots still require
 * an actual running app and are not implied by these assertions.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "web", "ui");
const read = (name: string) => readFileSync(join(root, name), "utf8");
const css = read("design/components/tabs.css");
const motion = read("design/tokens/motion.css");
const primitives = read("design/tokens/primitives.css");
const component = read("components/ui.js");
const skills = read("components/skill-library.js");
const appsCss = read("css/apps.css");

describe("reference-style shared tabs", () => {
  it("keeps Krea's layout and exact 8px/12px padding, 12px typography, full radius", () => {
    expect(css).toContain(".reference-tabs {");
    expect(css).toContain("flex-wrap: wrap;");
    expect(css).toContain("justify-content: space-evenly;");
    expect(css).toContain("padding: var(--reference-tab-py) var(--reference-tab-px);");
    expect(primitives).toContain("--reference-tab-py: 8px;");
    expect(primitives).toContain("--reference-tab-px: 12px;");
    expect(css).toContain("font-size: var(--reference-tab-font-size);");
    expect(primitives).toContain("--reference-tab-font-size: 12px;");
    expect(css).toContain("font-weight: 500;");
    expect(css).toContain("border-radius: var(--reference-tab-radius);");
    expect(primitives).toContain("--reference-tab-radius: 9999px;");
    expect(css).toContain("--reference-tab-text: var(--reference-tab-ink);");
    expect(primitives).toContain("--reference-tab-ink: #ffffff;");
    expect(css).toContain("color: var(--reference-tab-ink-hover);");
    expect(primitives).toContain("--reference-tab-ink-hover: rgba(255, 255, 255, .8);");
  });

  it("keeps exact 200ms ease-out color/scale and 0.97 press without active backgrounds", () => {
    expect(motion).toContain("--dur-reference-tabs: 200ms;");
    expect(motion).toContain("--t-reference-tabs: var(--dur-reference-tabs) ease-out;");
    expect(css).toContain("transition: color var(--t-reference-tabs), scale var(--t-reference-tabs);");
    expect(css).toContain(":active:not(:disabled) { scale: var(--reference-tab-press-scale); }");
    expect(primitives).toContain("--reference-tab-press-scale: .97;");
    expect(css).not.toContain('.reference-tabs > [role="tab"][aria-selected="true"]');
  });

  it("uses one shared component under Skills search, never legacy pill markup", () => {
    expect(component).toContain('cx("reference-tabs", cls)');
    expect(component).toContain('role="tab" aria-selected=${item.value === value}');
    expect(component).toContain('role="tablist"');
    expect(skills).toContain('<${Tabs} class="skill-category-tabs"');
    expect(skills).not.toContain('class="skill-pills"');
    expect(appsCss).not.toContain("--reference-tab-text: var(--fg);");
    expect(appsCss).toContain("mix-blend-mode: difference;");
    expect(appsCss).not.toContain(".apps-krea-content .skill-pill");
  });
});
