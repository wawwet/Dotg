/**
 * Pointer lifecycle ported from Floorplan viewer.html (1368–1430).
 * Exact 4px drag threshold, same wheel curve, two-finger anchor and click guard.
 */
import {
  BoardViewport, pinchPosition, pinchTransform, panTransform, type Point,
  type PinchStart, type Transform,
} from "./viewport.js";

export interface BoardInteractionCallbacks {
  readonly select: (id: string | null) => void;
  readonly open: (id: string) => void;
  readonly fit: () => void;
}

interface Drag {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly tx: number;
  readonly ty: number;
  moved: boolean;
}
const DRAG_THRESHOLD_PX = 4;
function hitId(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const parent = target.closest("[data-board-id]");
  return parent instanceof SVGElement ? parent.dataset.boardId ?? null : null;
}

/** Floorplan's event handlers live on one SVG stage and the window. */
export function attachBoardInteraction(
  svg: SVGSVGElement,
  camera: BoardViewport,
  callbacks: BoardInteractionCallbacks,
): () => void {
  let drag: Drag | null = null;
  let pinch: (PinchStart & { moved: boolean }) | null = null;
  const fingers = new Map<number, Point>();
  let swallowClick = false;
  let lastWidth = window.innerWidth;

  const now = (): ReturnType<typeof pinchPosition> => {
    const [a, b] = [...fingers.values()];
    return pinchPosition(a, b);
  };
  const down = (ev: PointerEvent): void => {
    if (ev.button !== 0) return;
    if (ev.pointerType === "touch") {
      if (fingers.size >= 2) return;
      fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      swallowClick = false;
      if (fingers.size === 2) {
        if (drag?.moved) swallowClick = true;
        drag = null;
        svg.classList.remove("panning");
        const start = now();
        pinch = { ...start, t: { ...camera.state }, moved: false };
        return;
      }
    }
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY,
      tx: camera.state.x, ty: camera.state.y, moved: false };
  };

  const dragMove = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    svg.classList.add("panning");
    camera.set({ ...camera.state, x: drag.tx + dx, y: drag.ty + dy });
  };

  const fingerMove = (ev: PointerEvent): void => {
    if (!fingers.has(ev.pointerId)) return;
    fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (!pinch || fingers.size !== 2) return;
    const t = pinchTransform(pinch, now(), svg.getBoundingClientRect());
    pinch.moved = true;
    camera.set(t);
  };

  const endDrag = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.id) return;
    if (drag.moved) {
      if (ev.pointerType === "touch") swallowClick = true;
      else svg.addEventListener("click", e => e.stopPropagation(), { capture: true, once: true });
    }
    drag = null;
    svg.classList.remove("panning");
  };

  const liftFinger = (ev: PointerEvent): void => {
    if (!fingers.delete(ev.pointerId)) return;
    if (pinch?.moved) swallowClick = true;
    if (fingers.size < 2) pinch = null;
  };

  const click = (ev: MouseEvent): void => {
    if (swallowClick) { swallowClick = false; ev.stopPropagation(); return; }
    callbacks.select(hitId(ev.target));
  };

  const doubleClick = (ev: MouseEvent): void => {
    if (ev.button !== 0) return;
    const id = hitId(ev.target);
    if (id) { ev.stopPropagation(); callbacks.open(id); }
  };

  const wheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    const r = svg.getBoundingClientRect();
    const trackpadPan = !ev.ctrlKey && ev.deltaMode === 0 &&
      (Math.abs(ev.deltaX) > 0 || Math.abs(ev.deltaY) < 40);
    if (trackpadPan) {
      const t = camera.state;
      camera.set({ ...t, x: t.x - ev.deltaX, y: t.y - ev.deltaY });
    } else {
      camera.zoom(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0018)),
        ev.clientX - r.left, ev.clientY - r.top);
    }
  };

  const resize = (): void => {
    const heightOnly = window.innerWidth === lastWidth;
    lastWidth = window.innerWidth;
    if (matchMedia("(pointer: coarse)").matches && (heightOnly || drag || pinch)) return;
    callbacks.fit();
  };

  svg.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", dragMove);
  window.addEventListener("pointermove", fingerMove);
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  window.addEventListener("pointerup", liftFinger);
  window.addEventListener("pointercancel", liftFinger);
  svg.addEventListener("click", click);
  svg.addEventListener("dblclick", doubleClick);
  svg.addEventListener("wheel", wheel, { passive: false });
  window.addEventListener("resize", resize);

  return () => {
    svg.removeEventListener("pointerdown", down);
    window.removeEventListener("pointermove", dragMove);
    window.removeEventListener("pointermove", fingerMove);
    window.removeEventListener("pointerup", endDrag);
    window.removeEventListener("pointercancel", endDrag);
    window.removeEventListener("pointerup", liftFinger);
    window.removeEventListener("pointercancel", liftFinger);
    svg.removeEventListener("click", click);
    svg.removeEventListener("dblclick", doubleClick);
    svg.removeEventListener("wheel", wheel);
    window.removeEventListener("resize", resize);
  };
}
