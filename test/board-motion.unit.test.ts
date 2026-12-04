import { describe, expect, it } from "vitest";
import { isDoubleTap, movedForDrag, nearbyIndex, nextCue } from "../ui/components/board/motion";

describe("Board motion cues", () => {
  const items = [{ bounds: { x: 0, y: 0, width: 24, height: 20 } },
    { bounds: { x: 16, y: 5, width: 24, height: 20 } }];

  it("chooses the front element on a precise hit and the nearest edge only for a cue", () => {
    expect(nearbyIndex(items, { x: 20, y: 10 })).toBe(1);
    expect(nearbyIndex(items, { x: 26, y: 2 })).toBe(-1);
    expect(nearbyIndex(items, { x: 26, y: 2 }, 8)).toBe(0);
    expect(nearbyIndex(items, { x: 50, y: 10 }, 8)).toBe(-1);
  });

  it("recognizes two nearby touch taps on the same target, not taps across items", () => {
    const first = { x: 80, y: 90, at: 100 };
    expect(isDoubleTap(first, { x: 96, y: 95, at: 320 })).toBe(true);
    expect(isDoubleTap(first, { x: 125, y: 95, at: 320 })).toBe(false);
    expect(isDoubleTap(first, { x: 96, y: 95, at: 500 })).toBe(false);
    expect(isDoubleTap(first, { x: 96, y: 95, at: 320, id: "existing" })).toBe(false);
    expect(isDoubleTap(null, { x: 96, y: 95, at: 320 })).toBe(false);
  });

  it("allows small finger drift without turning a tap into a pan", () => {
    const at = { x: 80, y: 90 };
    expect(movedForDrag(at, { x: 86, y: 94 }, true)).toBe(false);
    expect(movedForDrag(at, { x: 86, y: 94 }, false)).toBe(true);
    expect(movedForDrag(at, { x: 90, y: 90 }, true)).toBe(true);
  });

  it("settles cleanly and immediately respects reduced motion", () => {
    const one = nextCue(0, 1, 16, false);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(1);
    expect(nextCue(0, 1, 16, true)).toBe(1);
    expect(nextCue(.008, 0, 16, false)).toBe(0);
    expect(nextCue(.36, 0, 16, false)).toBeLessThan(.36);
  });
});
