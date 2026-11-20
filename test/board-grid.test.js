import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { gridLevels, gridStyle } from "../web/ui/lib/board-grid.js";

describe("adaptive infinite board grid", () => {
  it("keeps the visible dot spacing bounded at every supported zoom level", () => {
    const samples = [0.05, 0.0625, 0.1, 0.2, 0.25, 0.5, 0.75, 1, 2, 4, 8, 16];
    for (const zoom of samples) {
      const { worldStep, screenStep, fineStep, coarseOpacity, fineOpacity } = gridLevels(zoom);
      expect(screenStep).toBeGreaterThanOrEqual(28 - 1e-8);
      expect(screenStep).toBeLessThan(56 + 1e-8);
      expect(screenStep).toBeCloseTo(worldStep * zoom);
      expect(fineStep).toBeCloseTo(screenStep / 2);
      expect(coarseOpacity + fineOpacity).toBeCloseTo(0.46);
    }
    // The old grid used 24 * zoom = 1.2 screen pixels at minimum zoom.
    expect(gridLevels(0.05).screenStep).toBeGreaterThanOrEqual(28);
  });

  it("switches between nested power-of-two world levels, never arbitrary drifting cells", () => {
    const levels = [1, 0.5, 0.25, 0.125, 0.0625].map(zoom => gridLevels(zoom));
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i].worldStep).toBe(levels[i - 1].worldStep * 2);
      expect(levels[i].screenStep).toBeCloseTo(levels[0].screenStep);
    }
    expect(levels[0].worldStep).toBe(32);
  });

  it("crossfades between identical grid points on either side of a detail threshold", () => {
    const transition = 28 / 32;
    const before = gridLevels(transition - 1e-8);
    const after = gridLevels(transition + 1e-8);
    // Just before the threshold, the finer dots match the next major level.
    expect(before.worldStep / 2).toBe(after.worldStep);
    expect(before.coarseOpacity).toBeCloseTo(0, 6);
    expect(before.fineOpacity).toBeCloseTo(after.coarseOpacity, 6);
    expect(after.fineOpacity).toBeCloseTo(0, 6);
  });

  it("aligns all LOD layers to the same world origin during pan and pinch", () => {
    const one = gridStyle({ zoom: 1, offsetX: 175, offsetY: -32 });
    const out = gridStyle({ zoom: 0.05, offsetX: 175, offsetY: -32 });
    expect(one.backgroundPosition).toBe("175px -32px, 175px -32px");
    expect(out.backgroundPosition).toBe(one.backgroundPosition);
    expect(one.backgroundImage).toContain("circle at 1.5px 1.5px");
    expect(one.backgroundSize.split(", ")).toHaveLength(2);
    expect(out.backgroundSize.split(", ")).toHaveLength(2);
    expect(one.backgroundImage).toContain("rgba(166, 166, 166,");
    expect(gridStyle({ zoom: 2, offsetX: 205, offsetY: -62 }).backgroundPosition)
      .toBe("205px -62px, 205px -62px");
  });

  it("renders perceptible dots at first load and after zooming out", () => {
    for (const zoom of [0.05, 0.125, 0.5, 1, 4, 16]) {
      const visual = gridStyle({ zoom, offsetX: 30, offsetY: 60 });
      expect(visual.backgroundImage).toContain("rgba(166, 166, 166,");
      expect(visual.backgroundImage).toContain("1.15px");
      expect(visual.backgroundImage).not.toContain("color-mix");
      expect(visual.backgroundSize).toContain("px");
      const { coarseOpacity, fineOpacity } = gridLevels(zoom);
      expect(Math.max(coarseOpacity, fineOpacity)).toBeGreaterThanOrEqual(0.23);
    }
  });

  it("rejects nonsensical zoom/offset inputs without throwing for real viewport bounds", () => {
    expect(() => gridLevels(0)).toThrow("invalid grid zoom");
    expect(() => gridLevels(Number.NaN)).toThrow("invalid grid zoom");
    expect(() => gridLevels(Infinity)).toThrow("invalid grid zoom");
    expect(() => gridStyle({ zoom: 1, offsetX: Number.NaN, offsetY: 0 }))
      .toThrow("invalid grid offset");
  });

  it("only modifies the web grid presentation; the viewport still controls real assets", () => {
    const screen = fs.readFileSync(path.resolve("web/ui/screens/board.js"), "utf8");
    const css = fs.readFileSync(path.resolve("web/ui/css/board.css"), "utf8");
    expect(screen).toContain("showGrid ? gridStyle(view) : undefined");
    expect(screen).toContain("const [showGrid, setShowGrid] = useState(true)");
    expect(screen).toContain('showGrid ? " has-grid" : ""');
    expect(screen).not.toContain("view.zoom * 24");
    expect(css).toContain(".board-stage.has-grid");
    expect(css).toContain("background-color: #111111");
    expect(css).toContain("rgba(166, 166, 166, .46)");
    expect(css).toContain("background-size: 32px 32px");
    expect(css).not.toContain('[style*="background-size"]');
  });
});
