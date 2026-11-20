/**
 * Browser-only two-pointer viewport math. Coordinates are client pixels,
 * converted into the existing board stage's local space. No asset, graph,
 * storage or renderer logic lives here.
 */
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 16;

const midpoint = (a, b, bounds) => ({
  x: (a.x + b.x) / 2 - bounds.left,
  y: (a.y + b.y) / 2 - bounds.top,
});
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Capture one world point beneath the initial midpoint. It must remain under
 * the moving midpoint throughout a pinch, even during two-finger panning.
 */
export function beginPinch(view, first, second, bounds) {
  const center = midpoint(first, second, bounds);
  return {
    initialZoom: view.zoom,
    initialDistance: Math.max(12, distance(first, second)),
    worldX: (center.x - view.offsetX) / view.zoom,
    worldY: (center.y - view.offsetY) / view.zoom,
  };
}

/** Zoom is clamped but midpoint translation is retained at the zoom limits. */
export function movePinch(gesture, first, second, bounds) {
  const center = midpoint(first, second, bounds);
  const desiredZoom = gesture.initialZoom * Math.max(12, distance(first, second)) /
    gesture.initialDistance;
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, desiredZoom));
  return {
    zoom,
    offsetX: center.x - gesture.worldX * zoom,
    offsetY: center.y - gesture.worldY * zoom,
  };
}
