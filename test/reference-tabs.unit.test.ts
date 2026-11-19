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
const component = read("components/ui.js");
const skills = read("components/skill-library.js");
const appsCss = read("css/apps.css");

describe("reference-style shared tabs", () => {
  it("keeps Krea's layout and exact 8px/12px padding, 12px typography, full radius", () => {
    expect(css).toContain(".reference-tabs {");
    expect(css).toContain("flex-wrap: wrap;");
    expect(css).toContain("justify-content: space-evenly;");
    expect(css).toContain("padding: var(--space-2) var(--space-3);");
    expect(css).toContain("font-size: var(--fs-2xs);");
    expect(css).toContain("font-weight: var(--fw-medium);");
    expect(css).toContain("border-radius: var(--r-ctl);");
    expect(css).toContain("--reference-tab-text: var(--white);");
    expect(css).toContain("color: color-mix(in srgb, var(--reference-tab-text) 80%, transparent);");
  });

  it("keeps exact 200ms ease-out color/scale and 0.97 press without active backgrounds", () => {
    expect(motion).toContain("--dur-reference-tabs: 200ms;");
    expect(motion).toContain("--t-reference-tabs: var(--dur-reference-tabs) ease-out;");
    expect(css).toContain("transition: color var(--t-reference-tabs), scale var(--t-reference-tabs);");
    expect(css).toContain(":active:not(:disabled) { scale: .97; }");
    expect(css).not.toMatch(/\\.reference-tabs[^{}]*\\[aria-selected="true"\\][^{]*\\{/);
  });

  it("uses one shared component under Skills search, never legacy pill markup", () => {
    expect(component).toContain('cx("reference-tabs", cls)');
    expect(component).toContain('role="tab" aria-selected=${item.value === value}');
    expect(component).toContain('role="tablist"');
    expect(skills).toContain('<${Tabs} class="skill-category-tabs"');
    expect(skills).not.toContain('class="skill-pills"');
    expect(appsCss).toContain("--reference-tab-text: var(--fg);");
    expect(appsCss).not.toContain(".apps-krea-content .skill-pill");
  });
});
