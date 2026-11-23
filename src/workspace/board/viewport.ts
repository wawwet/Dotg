/**
 * Viewport mathematics ported from Floorplan viewer.html (original lines 1333–1367
 * and 1404–1413). No dependency on src/workspace/board, no second camera owner.
 */
export interface Point { readonly x: number; readonly y: number }
export interface Rect extends Point { readonly width: number; readonly height: number }
export interface Transform { readonly x: number; readonly y: number; readonly k: number }
export interface FreeArea extends Point { readonly w: number; readonly h: number }
export interface Bounds extends Point { readonly w: number; readonly h: number }
export interface StageRect { readonly left: number; readonly top: number }
export interface PinchPosition extends Point { readonly d: number }
export interface PinchStart extends PinchPosition { readonly t: Transform }

export const MIN_ZOOM = 0.08;
export const MAX_ZOOM = 2.5;
export const INITIAL_TRANSFORM: Transform = { x: 0, y: 0, k: 1 };
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const point = (x: number, y: number): Point => ({ x, y });

/** Floorplan viewer.html zoomBy: keep the exact pixel under the zoom anchor. */
export function zoomTransform(t: Transform, f: number, cx: number, cy: number): Transform {
  const k = clamp(t.k * f, MIN_ZOOM, MAX_ZOOM);
  return { k, x: cx - (cx - t.x) * (k / t.k), y: cy - (cy - t.y) * (k / t.k) };
}

/** Floorplan viewer.html fit: bounds measured in graph coordinates. */
export function fitTransform(b: Bounds, a: FreeArea): Transform {
  const k = Math.min(a.w / (b.w + 40), a.h / (b.h + 20), 1.1);
  return { k, x: a.x + (a.w - b.w * k) / 2 - b.x * k,
    y: a.y + Math.max(0, (a.h - b.h * k) / 2) - b.y * k };
}

/** Floorplan wheel/trackpad pan, no zoom-dependent delta. */
export function panTransform(t: Transform, dx: number, dy: number): Transform {
  return { ...t, x: t.x + dx, y: t.y + dy };
}

/** Floorplan pinchNow: two fingers in client coordinates. */
export function pinchPosition(first: Point, second: Point): PinchPosition {
  return { d: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
    x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
}

/** Floorplan viewer.html 1409–1413: midpoint translation + scale. */
export function pinchTransform(start: PinchStart, now: PinchPosition, stage: StageRect): Transform {
  const t0 = start.t;
  const k = clamp(t0.k * now.d / start.d, MIN_ZOOM, MAX_ZOOM), f = k / t0.k;
  return {
    k,
    x: (now.x - stage.left) - ((start.x - stage.left) - t0.x) * f,
    y: (now.y - stage.top) - ((start.y - stage.top) - t0.y) * f,
  };
}

/** Floorplan viewer.html 1487–1496: preserve zoom and reveal the selected card. */
export function bringIntoView(t: Transform, box: Rect, a: FreeArea): Transform {
  const { k, x, y } = t;
  const screen = { l: box.x * k + x, t: box.y * k + y, w: box.width * k, h: box.height * k };
  let dx = 0, dy = 0;
  if (screen.l + screen.w > a.x + a.w) dx = a.x + a.w - (screen.l + screen.w);
  if (screen.l + dx < a.x) dx = a.x - screen.l;
  if (screen.t + screen.h > a.y + a.h) dy = a.y + a.h - (screen.t + screen.h);
  if (screen.t + dy < a.y) dy = a.y - screen.t;
  return dx || dy ? { k, x: x + dx, y: y + dy } : t;
}

export function centerOn(t: Transform, box: Rect, a: FreeArea): Transform {
  const k = Math.max(t.k, 0.75);
  return { k, x: a.x + a.w / 2 - (box.x + box.width / 2) * k,
    y: a.y + a.h / 2 - (box.y + box.height / 2) * k };
}

/** The original freeArea formula, including phone sheet and floating inspector. */
export function freeArea(
  stageWidth: number, stageHeight: number, headerHeight: number,
  contextHeight: number, panelWidth: number, panelHeight: number,
  askHeight: number, panelOpen: boolean, phone: boolean,
): FreeArea {
  const pw = panelOpen && !phone ? panelWidth + 32 : 0;
  const top = (headerHeight || 64) + 8 + Math.min(stageHeight * 0.45, contextHeight + 8);
  const bottom = panelOpen && phone ? panelHeight + 24 : askHeight + 36;
  return { x: 16, y: top,
    w: Math.max(200, stageWidth - pw - 32),
    h: Math.max(140, stageHeight - top - bottom) };
}

export class BoardViewport {
  private t: Transform = INITIAL_TRANSFORM;
  private transitionTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly surface: SVGSVGElement,
    private readonly layer: SVGGElement,
    private readonly onTransform?: (transform: Transform) => void,
  ) { this.apply(); }

  get state(): Transform { return this.t; }

  set(t: Transform, animate = false): void {
    this.t = t;
    if (animate) {
      this.layer.classList.add("anim");
      requestAnimationFrame(() => this.apply());
      if (this.transitionTimer) clearTimeout(this.transitionTimer);
      this.transitionTimer = setTimeout(() => { this.layer.classList.remove("anim"); this.transitionTimer = null; }, 520);
    } else this.apply();
  }

  zoom(factor: number, cx?: number, cy?: number): void {
    const r = this.surface.getBoundingClientRect();
    this.set(zoomTransform(this.t, factor, cx ?? r.width / 2, cy ?? r.height / 2));
  }

  pan(dx: number, dy: number): void {
    this.set(panTransform(this.t, dx, dy));
  }

  fit(bounds: Bounds, area: FreeArea, animate = false): void {
    this.set(fitTransform(bounds, area), animate);
  }

  private apply(): void {
    const { x, y, k } = this.t;
    this.layer.style.transform = `translate(${x}px,${y}px) scale(${k})`;
    this.surface.classList.toggle("lod-low", k < 0.42);
    this.surface.classList.toggle("lod-mid", k >= 0.42 && k < 0.65);
    this.onTransform?.(this.t);
  }

  dispose(): void {
    if (this.transitionTimer) clearTimeout(this.transitionTimer);
  }
}
