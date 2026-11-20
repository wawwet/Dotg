import { describe, expect, it } from "vitest";
import {
  beginBoardGesture, advanceBoardGesture, cancelBoardGesture, marqueeSelect,
  select, hitTest, SNAP_RADIUS_PX, SNAP_RELEASE_PX, DRAG_THRESHOLD_PX,
} from "../src/workspace/board/interaction.js";
import {
  beginPinch, movePinch, viewport, screenToWorld,
} from "../src/workspace/board/viewport.js";

const camera = viewport({ zoom: 1, offsetX: 0, offsetY: 0 });
const a = { id: "p:a", x: 100, y: 100, width: 50, height: 40 };
const b = { id: "p:b", x: 200, y: 100, width: 100, height: 50 };

describe("board gesture lifecycle", () => {
  it("does not drag until 4 physical pixels and never accumulates deltas", () => {
    expect(DRAG_THRESHOLD_PX).toBe(4);
    const initial = beginBoardGesture({ kind: "move", placementId: a.id }, { x: 0, y: 0 },
      camera, [a]);
    const pending = advanceBoardGesture(initial, { x: 2, y: 2 });
    expect(pending.phase).toBe("pending");
    expect(pending.rects[0]).toEqual(a);
    const active = advanceBoardGesture(pending.gesture, { x: 10, y: -6 });
    expect(active.phase).toBe("active");
    expect(active.rects[0]).toMatchObject({ x: 110, y: 94 });
    const next = advanceBoardGesture(active.gesture, { x: 16, y: 2 });
    expect(next.rects[0]).toMatchObject({ x: 116, y: 102 });
    expect(a).toMatchObject({ x: 100, y: 100 });
    expect(cancelBoardGesture(next.gesture).rects).toEqual([a]);
  });

  it("moves all selected placements together using the same initial snapshot", () => {
    const gesture = beginBoardGesture({ kind: "move", placementId: a.id }, { x: 0, y: 0 },
      viewport({ zoom: 2 }), [a, b]);
    const result = advanceBoardGesture(gesture, { x: 20, y: -40 });
    expect(result.rects).toMatchObject([
      { id: a.id, x: 110, y: 80 }, { id: b.id, x: 210, y: 80 },
    ]);
  });

  it("has sticky smart snapping and a release margin to stop jitter", () => {
    expect(SNAP_RADIUS_PX).toBe(8);
    expect(SNAP_RELEASE_PX).toBe(12);
    const gesture = beginBoardGesture({ kind: "move", placementId: a.id }, { x: 0, y: 0 },
      camera, [a], "elements");
    const snapped = advanceBoardGesture(gesture, { x: 48, y: 0 }, [a, b]);
    expect(snapped.rects[0].x).toBe(150); // right edge meets b's left edge
    expect(snapped.guides).toEqual(expect.arrayContaining([
      { axis: "x", value: 200, kind: "element" },
    ]));
    const sticky = advanceBoardGesture(snapped.gesture, { x: 58, y: 0 }, [a, b]);
    expect(sticky.rects[0].x).toBe(150); // within 12 px release window
    const freed = advanceBoardGesture(sticky.gesture, { x: 65, y: 0 }, [a, b]);
    expect(freed.rects[0].x).toBe(165);
    expect(freed.guides.some(guide => guide.axis === "x")).toBe(false);
  });

  it("uses an independent world-grid snap step even if the grid is visually hidden", () => {
    const gesture = beginBoardGesture({ kind: "move", placementId: a.id }, { x: 0, y: 0 },
      camera, [a], "grid", 32);
    const snapped = advanceBoardGesture(gesture, { x: 21, y: 0 });
    // x = 128 because snap of left edge to 128 (no other elements)
    expect(snapped.rects[0].x).toBe(128);
    expect(snapped.guides).toEqual(expect.arrayContaining([
      { axis: "x", value: 128, kind: "grid" },
    ]));
  });

  it("supports an independent marquee selection in transformed world coordinates", () => {
    const camera = viewport({ zoom: 2, offsetX: 10, offsetY: 20 });
    const gesture = beginBoardGesture({ kind: "marquee" }, { x: 180, y: 190 }, camera);
    const result = advanceBoardGesture(gesture, { x: 330, y: 340 });
    expect(result.phase).toBe("active");
    expect(result.marquee).toMatchObject({ x: 85, y: 85, width: 75, height: 75 });
    expect(marqueeSelect([a, b], result.marquee!)).toEqual(["p:a"]);
    expect(select(["p:a"], "p:b", "add")).toEqual(["p:a", "p:b"]);
    expect(select(["p:a", "p:b"], "p:a", "toggle")).toEqual(["p:b"]);
  });

  it("resizes from explicit handles with a minimum positive size", () => {
    const gesture = beginBoardGesture({
      kind: "resize", placementId: a.id, handle: "nw",
    }, { x: 0, y: 0 }, camera, [a], "off");
    const result = advanceBoardGesture(gesture, { x: 140, y: 200 });
    expect(result.rects[0]).toMatchObject({ x: 149, y: 139, width: 1, height: 1 });
  });

  it("respects z-index hit tests and routes non-interactive space separately", () => {
    expect(hitTest([a, { ...b, x: 110, y: 100, zIndex: 4 }], { x: 120, y: 120 }))
      .toBe("p:b");
    expect(hitTest([a, b], { x: 20, y: 20 })).toBeUndefined();
  });

  it("previews panning and restores exact camera on cancellation", () => {
    const gesture = beginBoardGesture({ kind: "pan" }, { x: 0, y: 0 }, camera);
    const next = advanceBoardGesture(gesture, { x: 120, y: -55 });
    expect(next.viewport).toMatchObject({ offsetX: 120, offsetY: -55, zoom: 1 });
    expect(cancelBoardGesture(next.gesture).viewport).toEqual(camera);
  });
});

describe("viewport two-pointer geometry", () => {
  it("keeps world anchor stable during pan+zoom, with no zoom jump on handoff", () => {
    const view = viewport({ offsetX: 50, offsetY: -30, zoom: 2 });
    const bounds = { left: 100, top: 40 };
    const first = { x: 130, y: 90 }, second = { x: 230, y: 90 };
    const start = beginPinch(view, first, second, bounds);
    const nextFirst = { x: 110, y: 80 }, nextSecond = { x: 270, y: 120 };
    const next = movePinch(start, nextFirst, nextSecond, bounds);
    const anchor = { x: (nextFirst.x + nextSecond.x) / 2 - bounds.left,
      y: (nextFirst.y + nextSecond.y) / 2 - bounds.top };
    expect(screenToWorld(next, anchor).x).toBeCloseTo(start.world.x);
    expect(screenToWorld(next, anchor).y).toBeCloseTo(start.world.y);
  });
});
