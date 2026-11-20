/**
 * Adaptive presentation grid for the infinite board.
 *
 * The visual spacing stays readable when zooming out, instead of collapsing
 * to sub-pixel dots. Adjacent power-of-two world grids crossfade, so changing
 * detail level does not jump the grid or affect assets and their coordinates.
 * Both levels share the same world origin (0, 0).
 */
const BASE_WORLD_STEP = 32;
const MIN_SCREEN_STEP = 28;
const MAX_SCREEN_STEP = MIN_SCREEN_STEP * 2;
// Morphic-like restrained charcoal grid. Source does not expose exact dot pixels.
const DOT_OPACITY = 0.12;

/**
 * Draw only a bounded number of grid points per screen area at any zoom.
 * The coarser level's points are a subset of the finer level's points.
 */
export function gridLevels(zoom) {
  if (!Number.isFinite(zoom) || zoom <= 0) throw new Error("Board: invalid grid zoom");
  const exponent = Math.ceil(Math.log2(MIN_SCREEN_STEP / (BASE_WORLD_STEP * zoom)));
  const worldStep = BASE_WORLD_STEP * 2 ** exponent;
  const screenStep = worldStep * zoom; // always [28, 56) pixels
  const progress = Math.max(0, Math.min(1,
    (screenStep - MIN_SCREEN_STEP) / (MAX_SCREEN_STEP - MIN_SCREEN_STEP)));
  const blend = progress * progress * (3 - 2 * progress);
  return Object.freeze({
    worldStep,
    screenStep,
    fineStep: screenStep / 2,
    coarseOpacity: DOT_OPACITY * (1 - blend),
    fineOpacity: DOT_OPACITY * blend,
  });
}

/** CSS gradients are presentation only; no giant Canvas allocation or DOM tiles. */
export function gridStyle(view) {
  const levels = gridLevels(view.zoom);
  if (!Number.isFinite(view.offsetX) || !Number.isFinite(view.offsetY))
    throw new Error("Board: invalid grid offset");
  // Center each dot at the tile origin, not tile midpoint. This is essential:
  // both LOD levels must stay aligned when zooming / panning around the cursor.
  const dot = opacity => {
    const percent = Math.round(opacity * 10000) / 100;
    return `radial-gradient(circle at .75px .75px, color-mix(in srgb, var(--board-grid-dot, #a0a0a0) ${percent}%, transparent) 0 .6px, transparent 1.1px)`;
  };
  const position = `${view.offsetX}px ${view.offsetY}px`;
  return {
    backgroundImage: `${dot(levels.coarseOpacity)}, ${dot(levels.fineOpacity)}`,
    backgroundSize: `${levels.screenStep}px ${levels.screenStep}px, ${levels.fineStep}px ${levels.fineStep}px`,
    backgroundPosition: `${position}, ${position}`,
  };
}
