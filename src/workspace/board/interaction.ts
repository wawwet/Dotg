/**
 * Transient board pointer interactions. The UI owns pointer capture and frame
 * input dispatch; this module only proposes pan/move/resize results.
 * No Meta writes during a drag and no renderer-specific behavior.
 */
import { panBy, point, type Point, type Rect, type Viewport } from "./viewport.js";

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


/**
 * The board's interaction state machine. Screens forward pointer coordinates
 * and render previews. Nothing here reads DOM, persists changes, or owns a
 * second graph. Thresholds are measured in CSS screen pixels.
 */
export const DRAG_THRESHOLD_PX = 4;
export const SNAP_RADIUS_PX = 8;
export const SNAP_RELEASE_PX = 12;

export interface Positioned {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export type BoardAction =
  | { readonly kind: "pan" }
  | { readonly kind: "marquee" }
  | { readonly kind: "move"; readonly placementId: string }
  | { readonly kind: "resize"; readonly placementId: string; readonly handle: ResizeHandle };
export interface Guide { readonly axis: "x" | "y"; readonly value: number; readonly kind: "element" | "grid" }
export interface SnapLock { readonly axis: "x" | "y"; readonly feature: "start" | "center" | "end";
  readonly value: number; readonly kind: "element" | "grid" }
export type SnapMode = "off" | "grid" | "elements" | "both";
export interface BoardGesture {
  readonly action: BoardAction;
  readonly phase: "pending" | "active";
  readonly start: Point;
  readonly view: Viewport;
  readonly origins: readonly Positioned[];
  readonly rects: readonly Positioned[];
  readonly snapMode: SnapMode;
  readonly gridSize: number;
  readonly lockX?: SnapLock;
  readonly lockY?: SnapLock;
  readonly guides: readonly Guide[];
}
export interface BoardPreview {
  readonly gesture: BoardGesture;
  readonly phase: "pending" | "active";
  readonly rects: readonly Positioned[];
  readonly viewport?: Viewport;
  readonly marquee?: Rect;
  readonly guides: readonly Guide[];
}

function featureValues(start: number, size: number): ReadonlyArray<{
  feature: "start" | "center" | "end"; value: number;
}> {
  return [{ feature: "start", value: start }, { feature: "center", value: start + size / 2 },
    { feature: "end", value: start + size }];
}
function targetValues(others: readonly Positioned[], axis: "x" | "y"): readonly number[] {
  const values: number[] = [];
  for (const item of others) {
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y) ||
        !Number.isFinite(item.width) || !Number.isFinite(item.height) ||
        item.width <= 0 || item.height <= 0) continue;
    const a = item[axis], extent = axis === "x" ? item.width : item.height;
    values.push(a, a + extent / 2, a + extent);
  }
  return values;
}

function snapAxis(
  axis: "x" | "y", start: number, size: number, zoom: number,
  others: readonly Positioned[], mode: SnapMode, gridSize: number, previous?: SnapLock,
): { offset: number; lock?: SnapLock } {
  const features = featureValues(start, size);
  const radius = SNAP_RADIUS_PX / zoom, release = SNAP_RELEASE_PX / zoom;
  if (previous) {
    const current = features.find(value => value.feature === previous.feature);
    if (current && Math.abs(current.value - previous.value) <= release)
      return { offset: previous.value - current.value, lock: previous };
  }
  let best: { distance: number; rank: number; offset: number; lock: SnapLock } | undefined;
  const considered: Array<{ value: number; kind: "element" | "grid"; rank: number }> = [];
  if (mode === "elements" || mode === "both") {
    for (const value of targetValues(others, axis))
      considered.push({ value, kind: "element", rank: 0 });
  }
  if (mode === "grid" || mode === "both") {
    if (!Number.isFinite(gridSize) || gridSize <= 0) throw new Error("Board: invalid snap grid");
    for (const feature of features)
      considered.push({ value: Math.round(feature.value / gridSize) * gridSize, kind: "grid", rank: 1 });
  }
  for (const feature of features) for (const target of considered) {
    const offset = target.value - feature.value, distance = Math.abs(offset);
    if (distance > radius) continue;
    const lock: SnapLock = { axis, feature: feature.feature,
      value: target.value, kind: target.kind };
    if (!best || distance < best.distance - 1e-9 ||
        (Math.abs(distance - best.distance) < 1e-9 && target.rank < best.rank))
      best = { distance, rank: target.rank, offset, lock };
  }
  return best ? { offset: best.offset, lock: best.lock } : { offset: 0 };
}

/** One shared geometry hit tester, ignoring invisible/zero-size rects. */
export function hitTest(
  items: readonly (Positioned & { readonly zIndex?: number })[], world: Point,
): string | undefined {
  valid(world);
  let hit: { id: string; zIndex: number; order: number } | undefined;
  items.forEach((item, order) => {
    if (![item.x, item.y, item.width, item.height].every(Number.isFinite) ||
        item.width <= 0 || item.height <= 0) return;
    if (world.x < item.x || world.x > item.x + item.width ||
        world.y < item.y || world.y > item.y + item.height) return;
    const zIndex = item.zIndex ?? 0;
    if (!hit || zIndex > hit.zIndex || (zIndex === hit.zIndex && order > hit.order))
      hit = { id: item.id, zIndex, order };
  });
  return hit?.id;
}

/** Selection area is in world coordinates, never screen coordinates. */
export function marqueeSelect(items: readonly Positioned[], area: Rect): readonly string[] {
  validRect(area);
  return Object.freeze(items.filter(item =>
    item.x < area.x + area.width && item.x + item.width > area.x &&
    item.y < area.y + area.height && item.y + item.height > area.y).map(item => item.id));
}

export function beginBoardGesture(
  action: BoardAction, start: Point, view: Viewport,
  selected: readonly Positioned[] = [], snapMode: SnapMode = "off", gridSize = 32,
): BoardGesture {
  valid(start);
  if (!Number.isFinite(view.zoom) || view.zoom <= 0) throw new Error("Board: invalid viewport");
  if (!Number.isFinite(gridSize) || gridSize <= 0) throw new Error("Board: invalid snap grid");
  const origins = action.kind === "pan" || action.kind === "marquee" ? [] : selected;
  if ((action.kind === "move" || action.kind === "resize") &&
      !origins.some(item => item.id === action.placementId))
    throw new Error("Board: missing gesture target");
  for (const item of origins) validRect(item);
  const copy = Object.freeze(origins.map(item => Object.freeze({ ...item })));
  return Object.freeze({ action, phase: "pending", start: point(start.x, start.y),
    view, origins: copy, rects: copy, snapMode, gridSize, guides: [] });
}

/**
 * A pointerdown is still a click until the displacement exceeds 4 CSS px.
 * All previews are recalculated from the initial snapshot: zero accumulated
 * pixel drift, and a pinch can cancel without ever writing to Meta.
 */
export function advanceBoardGesture(
  gesture: BoardGesture, current: Point, others: readonly Positioned[] = [],
): BoardPreview {
  valid(current);
  const dx = current.x - gesture.start.x, dy = current.y - gesture.start.y;
  const active = gesture.phase === "active" || Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;
  if (!active) return { gesture, phase: "pending", rects: gesture.origins, guides: [] };
  const phase = "active";
  const action = gesture.action;
  let viewport: Viewport | undefined, marquee: Rect | undefined;
  let rects: readonly Positioned[] = gesture.origins;
  let lockX: SnapLock | undefined, lockY: SnapLock | undefined;
  let guides: readonly Guide[] = [];
  const z = gesture.view.zoom;
  if (action.kind === "pan") viewport = panBy(gesture.view, dx, dy);
  else if (action.kind === "marquee") {
    const first = { x: (gesture.start.x - gesture.view.offsetX) / z,
      y: (gesture.start.y - gesture.view.offsetY) / z };
    const last = { x: (current.x - gesture.view.offsetX) / z,
      y: (current.y - gesture.view.offsetY) / z };
    marquee = { x: Math.min(first.x, last.x), y: Math.min(first.y, last.y),
      width: Math.abs(last.x - first.x), height: Math.abs(last.y - first.y) };
  } else if (action.kind === "move") {
    const anchor = gesture.origins.find(item => item.id === action.placementId)!;
    const moved = { x: anchor.x + dx / z, y: anchor.y + dy / z };
    const excluded = new Set(gesture.origins.map(item => item.id));
    const remaining = others.filter(item => !excluded.has(item.id));
    const sx = snapAxis("x", moved.x, anchor.width, z, remaining,
      gesture.snapMode, gesture.gridSize, gesture.lockX);
    const sy = snapAxis("y", moved.y, anchor.height, z, remaining,
      gesture.snapMode, gesture.gridSize, gesture.lockY);
    lockX = sx.lock; lockY = sy.lock;
    const offsetX = dx / z + sx.offset, offsetY = dy / z + sy.offset;
    rects = gesture.origins.map(item => ({ ...item,
      x: item.x + offsetX, y: item.y + offsetY }));
    guides = [lockX, lockY].filter((lock): lock is SnapLock => !!lock)
      .map(lock => ({ axis: lock.axis, value: lock.value, kind: lock.kind }));
  } else {
    const anchor = gesture.origins.find(item => item.id === action.placementId)!;
    const resized = updateInteraction({
      kind: "resize", start: gesture.start, view: gesture.view, placementId: anchor.id,
      rect: anchor, handle: action.handle,
    }, current, 1);
    if (resized.kind === "placement") {
      const raw = resized.rect;
      const remaining = others.filter(item => item.id !== anchor.id);
      const isWest = action.handle.includes("w"), isNorth = action.handle.includes("n");
      const hasX = isWest || action.handle.includes("e");
      const hasY = isNorth || action.handle.includes("s");
      const sx = hasX ? snapAxis("x", isWest ? raw.x : raw.x + raw.width, 0, z,
        remaining, gesture.snapMode, gesture.gridSize, gesture.lockX) : { offset: 0 };
      const sy = hasY ? snapAxis("y", isNorth ? raw.y : raw.y + raw.height, 0, z,
        remaining, gesture.snapMode, gesture.gridSize, gesture.lockY) : { offset: 0 };
      lockX = "lock" in sx ? sx.lock : undefined;
      lockY = "lock" in sy ? sy.lock : undefined;
      const x = isWest ? Math.min(anchor.x + anchor.width - 1, raw.x + sx.offset) : raw.x;
      const y = isNorth ? Math.min(anchor.y + anchor.height - 1, raw.y + sy.offset) : raw.y;
      const right = action.handle.includes("e")
        ? Math.max(x + 1, raw.x + raw.width + sx.offset) : anchor.x + anchor.width;
      const bottom = action.handle.includes("s")
        ? Math.max(y + 1, raw.y + raw.height + sy.offset) : anchor.y + anchor.height;
      rects = [{ ...anchor, x, y, width: right - x, height: bottom - y }];
      guides = [lockX, lockY].filter((lock): lock is SnapLock => !!lock)
        .map(lock => ({ axis: lock.axis, value: lock.value, kind: lock.kind }));
    }
  }
  const next: BoardGesture = Object.freeze({
    ...gesture, phase, rects, lockX, lockY, guides,
  });
  return { gesture: next, phase, rects, viewport, marquee, guides };
}

export function cancelBoardGesture(gesture: BoardGesture): {
  readonly viewport: Viewport; readonly rects: readonly Positioned[];
} {
  return { viewport: gesture.view, rects: gesture.origins };
      }
