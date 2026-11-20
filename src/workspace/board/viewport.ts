/**
 * Infinite-board coordinate transforms.
 * Pure math: no DOM, canvas, renderer, storage, camera, or device globals.
 * Offset is measured in screen pixels; world coordinates are unrestricted.
 */
export interface Point { readonly x: number; readonly y: number }
export interface Size { readonly width: number; readonly height: number }
export interface Rect extends Point, Size {}
export interface Viewport {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly zoom: number;
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 16;

function finite(value: number, name: string): number {
  if (!Number.isFinite(value)) throw new Error("Board: invalid " + name);
  return value;
}

export function point(x: number, y: number): Point {
  return Object.freeze({ x: finite(x, "x"), y: finite(y, "y") });
}

export function viewport(input: Partial<Viewport> = {}): Viewport {
  const zoom = finite(input.zoom ?? 1, "zoom");
  if (zoom < MIN_ZOOM || zoom > MAX_ZOOM) throw new Error("Board: zoom out of bounds");
  return Object.freeze({
    offsetX: finite(input.offsetX ?? 0, "offsetX"),
    offsetY: finite(input.offsetY ?? 0, "offsetY"),
    zoom,
  });
}

export function worldToScreen(state: Viewport, world: Point): Point {
  return point(world.x * state.zoom + state.offsetX,
    world.y * state.zoom + state.offsetY);
}

export function screenToWorld(state: Viewport, screen: Point): Point {
  return point((screen.x - state.offsetX) / state.zoom,
    (screen.y - state.offsetY) / state.zoom);
}

/** Pan in CSS/screen pixels, independently of the board zoom. */
export function panBy(state: Viewport, dx: number, dy: number): Viewport {
  return viewport({
    ...state, offsetX: state.offsetX + finite(dx, "pan x"),
    offsetY: state.offsetY + finite(dy, "pan y"),
  });
}

/** Keep the same world point beneath the cursor/pinch anchor while zooming. */
export function zoomTo(state: Viewport, nextZoom: number, anchor: Point): Viewport {
  finite(nextZoom, "zoom");
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
  const world = screenToWorld(state, anchor);
  return viewport({
    zoom,
    offsetX: anchor.x - world.x * zoom,
    offsetY: anchor.y - world.y * zoom,
  });
}

/** Multiplicative zoom, suitable for a gesture or normalized wheel input. */
export function zoomBy(state: Viewport, factor: number, anchor: Point): Viewport {
  if (!Number.isFinite(factor) || factor <= 0) throw new Error("Board: invalid zoom factor");
  return zoomTo(state, state.zoom * factor, anchor);
}

export function visibleBounds(state: Viewport, size: Size, overscan = 0): Rect {
  const width = finite(size.width, "viewport width");
  const height = finite(size.height, "viewport height");
  const extra = finite(overscan, "overscan");
  if (width < 0 || height < 0 || extra < 0) throw new Error("Board: invalid viewport bounds");
  const start = screenToWorld(state, point(-extra, -extra));
  const end = screenToWorld(state, point(width + extra, height + extra));
  return Object.freeze({
    x: start.x, y: start.y, width: end.x - start.x, height: end.y - start.y,
  });
}

export function intersects(a: Rect, b: Rect): boolean {
  if (![a.x, a.y, a.width, a.height, b.x, b.y, b.width, b.height].every(Number.isFinite) ||
      a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
  return a.x < b.x + b.width && a.x + a.width > b.x &&
    a.y < b.y + b.height && a.y + a.height > b.y;
}


/** Pointer samples in client pixels. Bounds describe the board stage, not a frame. */
export interface StageBounds { readonly left: number; readonly top: number }
export interface PinchStart {
  readonly zoom: number;
  readonly initialDistance: number;
  readonly world: Point;
}
function pinchCenter(first: Point, second: Point, bounds: StageBounds): Point {
  return point((first.x + second.x) / 2 - bounds.left,
    (first.y + second.y) / 2 - bounds.top);
}
function pinchDistance(first: Point, second: Point): number {
  return Math.hypot(first.x - second.x, first.y - second.y);
}
/** Anchor the world point under both fingers on pointer-down. */
export function beginPinch(
  current: Viewport, first: Point, second: Point, bounds: StageBounds,
): PinchStart {
  return Object.freeze({
    zoom: current.zoom,
    initialDistance: Math.max(12, pinchDistance(first, second)),
    world: screenToWorld(current, pinchCenter(first, second, bounds)),
  });
}
/** Scale and translate together, retaining the world point at the midpoint. */
export function movePinch(
  start: PinchStart, first: Point, second: Point, bounds: StageBounds,
): Viewport {
  const center = pinchCenter(first, second, bounds);
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM,
    start.zoom * Math.max(12, pinchDistance(first, second)) / start.initialDistance));
  return viewport({
    zoom,
    offsetX: center.x - start.world.x * zoom,
    offsetY: center.y - start.world.y * zoom,
  });
}
