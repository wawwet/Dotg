import type { Point } from "./types";

type Target = { bounds: Point & { width: number; height: number } };

// Test on the unchanged geometry. A proximity cue never enlarges a click target.
export function nearbyIndex(items: readonly Target[], point: Point, radius = 0) {
  let best = -1;
  let nearest = Infinity;
  for (let i = items.length - 1; i >= 0; i--) {
    const box = items[i].bounds;
    const x = Math.max(box.x - point.x, 0, point.x - box.x - box.width);
    const y = Math.max(box.y - point.y, 0, point.y - box.y - box.height);
    if (x === 0 && y === 0) return i;
    const distance = Math.hypot(x, y);
    if (distance <= radius && distance < nearest) { best = i; nearest = distance; }
  }
  return best;
}

// This easing is only applied to the cue opacity, never to an element's position.
export function nextCue(current: number, target: number, ms: number, reduced: boolean) {
  if (reduced || Math.abs(target - current) < .01) return target;
  return target + (current - target) * Math.exp(-Math.max(0, ms) / 44);
}
