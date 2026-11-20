/**
 * Transient board pointer interactions. The UI owns pointer capture and frame
 * input dispatch; this module only proposes pan/move/resize results.
 * No Meta writes during a drag and no renderer-specific behavior.
 */
import { panBy, type Point, type Rect, type Viewport } from "./viewport.js";

export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
export type Hit =
  | { readonly kind: "background" }
  | { readonly kind: "frame-content" }
  | { readonly kind: "move"; readonly placementId: string; readonly rect: Rect }
  | { readonly kind: "resize"; readonly placementId: string; readonly rect: Rect; readonly handle: ResizeHandle };

export type Gesture =
  | { readonly kind: "pan"; readonly start: Point; readonly view: Viewport }
  | { readonly kind: "move" | "resize"; readonly start: Point; readonly view: Viewport;
      readonly placementId: string; readonly rect: Rect; readonly handle?: ResizeHandle };

export type Preview =
  | { readonly kind: "pan"; readonly viewport: Viewport }
  | { readonly kind: "placement"; readonly placementId: string; readonly rect: Rect };

const handles = new Set<ResizeHandle>(["n", "s", "e", "w", "ne", "nw", "se", "sw"]);

function valid(point: Point): void {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y))
    throw new Error("Board: invalid pointer");
}

function validRect(rect: Rect): void {
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ||
      rect.width <= 0 || rect.height <= 0) throw new Error("Board: invalid geometry");
}

/**
 * Explicitly handing frame content to its runtime prevents dragging the board
 * when the user moves a 3D camera or edits an inner canvas.
 */
export function beginInteraction(hit: Hit, start: Point, view: Viewport): Gesture | undefined {
  valid(start);
  if (hit.kind === "frame-content") return;
  if (hit.kind === "background") return Object.freeze({ kind: "pan", start, view });
  if (!hit.placementId || typeof hit.placementId !== "string") throw new Error("Board: missing placement");
  validRect(hit.rect);
  if (hit.kind === "resize" && !handles.has(hit.handle)) throw new Error("Board: invalid resize handle");
  return Object.freeze({
    kind: hit.kind, start, view, placementId: hit.placementId, rect: Object.freeze({ ...hit.rect }),
    ...(hit.kind === "resize" ? { handle: hit.handle } : {}),
  });
}

/** Preview from original geometry: repeated pointermoves cannot accumulate drift. */
export function updateInteraction(gesture: Gesture, current: Point, minSize = 1): Preview {
  valid(current);
  if (!Number.isFinite(minSize) || minSize <= 0) throw new Error("Board: invalid minimum size");
  const dx = current.x - gesture.start.x;
  const dy = current.y - gesture.start.y;
  if (gesture.kind === "pan")
    return { kind: "pan", viewport: panBy(gesture.view, dx, dy) };

  const wx = dx / gesture.view.zoom;
  const wy = dy / gesture.view.zoom;
  const original = gesture.rect;
  if (gesture.kind === "move") {
    return { kind: "placement", placementId: gesture.placementId,
      rect: Object.freeze({ ...original, x: original.x + wx, y: original.y + wy }) };
  }

  const h = gesture.handle!;
  const right = original.x + original.width;
  const bottom = original.y + original.height;
  let left = original.x;
  let top = original.y;
  let newRight = right;
  let newBottom = bottom;
  if (h.includes("w")) left = Math.min(right - minSize, left + wx);
  if (h.includes("e")) newRight = Math.max(left + minSize, right + wx);
  if (h.includes("n")) top = Math.min(bottom - minSize, top + wy);
  if (h.includes("s")) newBottom = Math.max(top + minSize, bottom + wy);
  return {
    kind: "placement", placementId: gesture.placementId,
    rect: Object.freeze({ x: left, y: top, width: newRight - left, height: newBottom - top }),
  };
}

/** The host commits the final placement rect once, on pointerup. */
export function finishInteraction(gesture: Gesture, current: Point, minSize = 1): Preview {
  return updateInteraction(gesture, current, minSize);
}

/** Selection stays ephemeral UI state; no duplicate selection store in Meta. */
export function select(
  current: readonly string[], targetId?: string,
  mode: "replace" | "toggle" | "add" = "replace",
): readonly string[] {
  if (!targetId) return mode === "replace" ? Object.freeze([]) : Object.freeze([...current]);
  if (mode === "replace") return Object.freeze([targetId]);
  const result = new Set(current);
  if (mode === "toggle" && result.has(targetId)) result.delete(targetId);
  else result.add(targetId);
  return Object.freeze([...result]);
}
