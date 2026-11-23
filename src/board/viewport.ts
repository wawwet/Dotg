import {
  MAX_ZOOM, MIN_ZOOM, panBy, point, viewport, zoomTo,
  type Point, type Rect, type Viewport,
} from "../workspace/board/viewport.js";

export type { Point, Rect, Viewport };
export { point, MIN_ZOOM, MAX_ZOOM };

/** A view-only camera. World data and its ownership stay in Dotg's existing graph. */
export class BoardViewport {
  private current: Viewport = viewport();
  private pending = false;
  private disposed = false;

  constructor(
    private readonly surface: SVGSVGElement,
    private readonly layer: SVGGElement,
  ) {
    this.draw();
  }

  get state(): Viewport { return this.current; }

  set(next: Viewport): void {
    if (this.disposed) return;
    this.current = viewport(next);
    this.schedule();
  }

  pan(dx: number, dy: number): void {
    this.set(panBy(this.current, dx, dy));
  }

  zoom(factor: number, anchor: Point): void {
    this.set(zoomTo(this.current, this.current.zoom * factor, anchor));
  }

  fit(bounds: Rect, stageWidth: number, stageHeight: number, padding = 48): void {
    if (bounds.width <= 0 || bounds.height <= 0 || stageWidth <= 0 || stageHeight <= 0) return;
    const availableWidth = Math.max(1, stageWidth - padding * 2);
    const availableHeight = Math.max(1, stageHeight - padding * 2);
    const zoom = Math.max(MIN_ZOOM, Math.min(2.5, availableWidth / bounds.width, availableHeight / bounds.height));
    this.set(viewport({
      zoom,
      offsetX: (stageWidth - bounds.width * zoom) / 2 - bounds.x * zoom,
      offsetY: (stageHeight - bounds.height * zoom) / 2 - bounds.y * zoom,
    }));
  }

  private schedule(): void {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      if (!this.disposed) this.draw();
    });
  }

  private draw(): void {
    const { offsetX, offsetY, zoom } = this.current;
    this.layer.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${zoom})`;
    this.layer.style.transformOrigin = "0 0";
    this.surface.classList.toggle("lod-low", zoom < 0.42);
    this.surface.classList.toggle("lod-mid", zoom >= 0.42 && zoom < 0.65);
  }

  dispose(): void { this.disposed = true; }
}
