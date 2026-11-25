import { afterEach, describe, expect, it, vi } from "vitest";
import { brushSurfacePoint, mountBrushSurface, installPageBrush } from "../web/ui/lib/brush-overlay.js";
import { surfaceStroke } from "../src/tools/drawing/brush.js";
import fs from "node:fs";
import path from "node:path";

afterEach(() => vi.unstubAllGlobals());

function environment() {
  class FakeElement {
    constructor(tag = "div") {
      this.tag = tag;
      this.style = {};
      this.dataset = {};
      this.children = [];
      this.listeners = new Map();
      this.clientWidth = 100;
      this.clientHeight = 50;
      this.scrollLeft = 0;
      this.scrollTop = 0;
      this.isConnected = true;
      this.width = 0;
      this.height = 0;
    }
    getBoundingClientRect() { return { left: 30, top: 40, width: 200, height: 100 }; }
    getContext() { return this.context; }
    setAttribute(key, value) { this[key] = value; }
    addEventListener(name, cb) { this.listeners.set(name, cb); }
    removeEventListener(name) { this.listeners.delete(name); }
    append(...children) { this.children.push(...children); }
    remove() { this.isConnected = false; }
    setPointerCapture(id) { this.captured = id; }
    fire(name, extras = {}) {
      const event = { pointerId: 1, clientX: 25, clientY: 60,
        pointerType: "mouse", button: 0, preventDefault() {}, stopPropagation() {}, ...extras };
      this.listeners.get(name)?.(event);
      return event;
    }
  }
  const context = {
    setTransform: vi.fn(), clearRect: vi.fn(), save: vi.fn(),
    restore: vi.fn(), scale: vi.fn(), translate: vi.fn(),
  };
  const canvas = new FakeElement("canvas");
  canvas.context = context;
  const body = new FakeElement("body");
  const doc = { body, documentElement: new FakeElement("html"),
    createElement(tag) { return tag === "canvas" ? canvas : new FakeElement(tag); } };
  const events = new Map();
  const callbacks = [];
  const win = {
    innerWidth: 800, innerHeight: 600, devicePixelRatio: 2, scrollX: 0, scrollY: 0,
    addEventListener(name, cb) { events.set(name, cb); },
    removeEventListener(name) { events.delete(name); },
    requestAnimationFrame(cb) { callbacks.push(cb); return callbacks.length; },
    cancelAnimationFrame() {},
    fire(name, event) { events.get(name)?.(event); },
  };
  vi.stubGlobal("Element", FakeElement);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  return { doc, win, body, canvas, context, callbacks, FakeElement };
}

describe("portable Brush overlay for web pages and arbitrary elements", () => {
  it("maps CSS-transformed element coordinates and document scrolling", () => {
    expect(brushSurfacePoint(50, 80, {
      left: 30, top: 40, scaleX: 2, scaleY: 2, offsetX: 5, offsetY: 8,
    })).toEqual([15, 28]);
    expect(brushSurfacePoint(20, 30, {
      left: 0, top: 0, scaleX: 1, scaleY: 1, offsetX: 100, offsetY: 400,
    })).toEqual([120, 430]);
    expect(() => brushSurfacePoint(10, 10, {
      left: 0, top: 0, scaleX: 0, scaleY: 1, offsetX: 0, offsetY: 0,
    })).toThrow("geometry");
  });

  it("starts inactive, draws across the whole page after opt-in, and exits without intercepting clicks", () => {
    const { doc, win, canvas, context } = environment();
    const recorded = [];
    const paint = vi.fn();
    const host = mountBrushSurface({
      target: doc, paintStrokes: paint, surfaceStroke,
      onStroke: stroke => recorded.push(stroke),
    });
    expect(canvas.style.pointerEvents).toBe("none");
    host.enable();
    expect(canvas.style.pointerEvents).toBe("auto");
    win.scrollX = 15; win.scrollY = 120;
    canvas.fire("pointerdown", { clientX: 25, clientY: 60 });
    canvas.fire("pointermove", { clientX: 35, clientY: 70 });
    canvas.fire("pointerup", { clientX: 40, clientY: 80 });
    expect(recorded).toHaveLength(1);
    expect(recorded[0].points).toEqual([40, 180, 50, 190, 55, 200]);
    expect(host.strokes).toHaveLength(1);
    expect(context.translate).toHaveBeenCalledWith(0, 0);
    expect(paint).toHaveBeenCalled();
    host.disable();
    expect(canvas.style.pointerEvents).toBe("none");
    expect(host.strokes).toHaveLength(1);
    host.clear();
    expect(host.strokes).toHaveLength(0);
    host.destroy();
    expect(canvas.isConnected).toBe(false);
  });

  it("attaches to a specific image/editor element, with coordinate translation and cleanup", () => {
    const { canvas, FakeElement } = environment();
    const target = new FakeElement("img");
    target.scrollLeft = 5; target.scrollTop = 8;
    const host = mountBrushSurface({ target, paintStrokes: vi.fn(), surfaceStroke });
    host.enable();
    canvas.fire("pointerdown", { clientX: 50, clientY: 80 });
    canvas.fire("pointerup", { clientX: 60, clientY: 90 });
    expect(host.strokes[0].points).toEqual([15, 28, 20, 33]);
    expect(canvas.style.left).toBe("30px");
    expect(canvas.style.top).toBe("40px");
    host.destroy();
  });

  it("installPageBrush works on every app route and clears stale page annotations on navigation", () => {
    const { doc, win, canvas, body } = environment();
    const host = installPageBrush({ paintStrokes: vi.fn(), surfaceStroke });
    const controls = body.children.find(x => x["data-dotg-brush-controls"] === "");
    expect(controls).toBeDefined();
    const [toggle, clear] = controls.children;
    expect(toggle.textContent).toBe("Brush");
    toggle.fire("click");
    expect(canvas.style.pointerEvents).toBe("auto");
    expect(toggle.textContent).toBe("Done");
    canvas.fire("pointerdown", { clientX: 4, clientY: 5 });
    canvas.fire("pointerup", { clientX: 6, clientY: 7 });
    expect(host.surface.strokes).toHaveLength(1);
    expect(clear.hidden).toBe(false);
    win.fire("hashchange");
    expect(host.surface.strokes).toHaveLength(0);
    expect(toggle.textContent).toBe("Brush");
    expect(canvas.style.pointerEvents).toBe("none");
    host.destroy();
  });

  it("validates generic surface strokes beyond 2D frame size without altering FrameTool ownership", () => {
    const stroke = surfaceStroke({
      points: [[20000, 30000], [20050, 30050]], color: "#112233", size: 6,
    });
    expect(stroke.points).toEqual([20000, 30000, 20050, 30050]);
    expect(() => surfaceStroke({ points: [[Infinity, 3]], color: "#112233", size: 4 }))
      .toThrow("point");
    expect(() => surfaceStroke({ points: [[1, 2]], color: "red", size: 4 }))
      .toThrow("stroke");
    expect(() => surfaceStroke({
      points: Array.from({ length: 129 }, (_, i) => [i, i]),
      color: "#112233", size: 4,
    })).toThrow("stroke");
  });

  it("ships the same Brush source to browser in dev and Pages without a second engine", () => {
    const root = process.cwd();
    const build = fs.readFileSync(path.join(root, "web/scripts/build.mjs"), "utf8");
    const server = fs.readFileSync(path.join(root, "web/src/server.ts"), "utf8");
    const main = fs.readFileSync(path.join(root, "web/ui/main.js"), "utf8");
    expect(build).toContain('src", "tools", "drawing", "brush.ts"');
    expect(build).toContain('brush-core.js');
    expect(server).toContain('src", "tools", "drawing", "brush.ts"');
    // Drawing remains available to explicit hosts, without an always-visible page overlay.
    expect(fs.existsSync(path.join(root, "web/ui/screens/board.js"))).toBe(false);
    const board = fs.readFileSync(path.join(root, "web/ui/board/main.js"), "utf8");
    expect(board).toContain('from "./engine/board.js"');
    expect(board).not.toContain("installPageBrush(");
    expect(main).not.toContain('import { installPageBrush }');
    expect(main).not.toContain("installPageBrush(");
    expect(main).not.toContain('from "./lib/brush-core.js"');
  });
});
