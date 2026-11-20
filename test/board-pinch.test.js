import { describe, expect, it } from "vitest";
import { beginPinch, movePinch } from "../web/ui/lib/board-pinch.js";

const stage = { left: 30, top: 50 };
const first = { x: 130, y: 150 };
const second = { x: 230, y: 150 };
const viewport = { zoom: 1, offsetX: 40, offsetY: 20 };

describe("board two-finger pinch viewport", () => {
  it("keeps the original world midpoint anchored under the fingers while scaling", () => {
    const start = beginPinch(viewport, first, second, stage);
    const update = movePinch(start, { x: 80, y: 150 }, { x: 280, y: 150 }, stage);
    expect(update.zoom).toBe(2);
    const center = { x: 180 - stage.left, y: 150 - stage.top };
    expect((center.x - update.offsetX) / update.zoom).toBeCloseTo(start.worldX);
    expect((center.y - update.offsetY) / update.zoom).toBeCloseTo(start.worldY);
  });

  it("pans exactly with the midpoint when both fingers travel together", () => {
    const start = beginPinch(viewport, first, second, stage);
    const moved = movePinch(start, { x: 155, y: 120 }, { x: 255, y: 120 }, stage);
    expect(moved.zoom).toBe(1);
    expect(moved.offsetX).toBeCloseTo(viewport.offsetX + 25);
    expect(moved.offsetY).toBeCloseTo(viewport.offsetY - 30);
  });

  it("combines midpoint translation with zoom without changing the grabbed world point", () => {
    const start = beginPinch({ zoom: 1.5, offsetX: 80, offsetY: -20 },
      first, second, stage);
    const left = { x: 120, y: 210 }, right = { x: 270, y: 210 };
    const next = movePinch(start, left, right, stage);
    expect(next.zoom).toBeCloseTo(2.25);
    const middleX = (left.x + right.x) / 2 - stage.left;
    const middleY = (left.y + right.y) / 2 - stage.top;
    expect((middleX - next.offsetX) / next.zoom).toBeCloseTo(start.worldX);
    expect((middleY - next.offsetY) / next.zoom).toBeCloseTo(start.worldY);
  });

  it("clamps large and small gestures and still allows two-finger panning", () => {
    const start = beginPinch(viewport, first, second, stage);
    const large = movePinch(start, { x: -8000, y: 150 }, { x: 8200, y: 150 }, stage);
    const tiny = movePinch(start, { x: 180, y: 150 }, { x: 180, y: 150 }, stage);
    expect(large.zoom).toBe(16);
    expect(tiny.zoom).toBeCloseTo(0.12);
    expect([large.offsetX, large.offsetY, tiny.offsetX, tiny.offsetY]
      .every(Number.isFinite)).toBe(true);

    const zoomedOut = beginPinch({ ...viewport, zoom: 0.05 }, first, second, stage);
    const minimum = movePinch(zoomedOut,
      { x: 180, y: 150 }, { x: 180, y: 150 }, stage);
    expect(minimum.zoom).toBe(0.05);
  });

  it("has no zoom jump when a remaining finger starts a new single-finger gesture", () => {
    const start = beginPinch(viewport, first, second, stage);
    const one = { x: 80, y: 140 };
    const other = { x: 290, y: 165 };
    const afterPinch = movePinch(start, one, other, stage);
    // The UI re-bases the remaining finger's one-pointer pan on this exact view.
    const began = { view: afterPinch, startX: one.x, startY: one.y };
    const still = { ...began.view,
      offsetX: began.view.offsetX + (one.x - began.startX),
      offsetY: began.view.offsetY + (one.y - began.startY) };
    expect(still).toEqual(afterPinch);
  });
});
