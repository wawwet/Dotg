import { beginPinch, movePinch, panBy, point, type PinchStart, type Point, type Viewport } from "../workspace/board/viewport.js";
import { BoardViewport } from "./viewport.js";

export interface BoardInteractionCallbacks {
  readonly select: (id: string | null) => void;
  readonly open: (id: string) => void;
}
interface DragStart {
  readonly pointerId: number;
  readonly at: Point;
  readonly initial: Viewport;
  moved: boolean;
}
const THRESHOLD_PX = 4;

function hitId(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const host = target.closest("[data-board-id]");
  return host instanceof SVGElement ? host.dataset.boardId ?? null : null;
}

export function attachBoardInteraction(
  svg: SVGSVGElement,
  camera: BoardViewport,
  callbacks: BoardInteractionCallbacks,
): () => void {
  const pointers = new Map<number, Point>();
  let drag: DragStart | null = null;
  let pinch: PinchStart | null = null;
  let swallowClick = false;

  const bounds = () => {
    const r = svg.getBoundingClientRect();
    return { left: r.left, top: r.top };
  };
  const pointer = (ev: PointerEvent) => point(ev.clientX, ev.clientY);

  const down = (ev: PointerEvent): void => {
    if (ev.button !== 0 && ev.pointerType !== "touch") return;
    const id = hitId(ev.target);
    if (ev.pointerType === "touch") {
      pointers.set(ev.pointerId, pointer(ev));
      if (pointers.size === 2) {
        const [first, second] = [...pointers.values()];
        pinch = beginPinch(camera.state, first, second, bounds());
        drag = null;
        return;
      }
    }
    if (!id) {
      drag = { pointerId: ev.pointerId, at: pointer(ev), initial: camera.state, moved: false };
    }
  };

  const move = (ev: PointerEvent): void => {
    if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, pointer(ev));
    if (pinch && pointers.size === 2) {
      const [first, second] = [...pointers.values()];
      camera.set(movePinch(pinch, first, second, bounds()));
      swallowClick = true;
      return;
    }
    if (!drag || drag.pointerId !== ev.pointerId) return;
    const deltaX = ev.clientX - drag.at.x, deltaY = ev.clientY - drag.at.y;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < THRESHOLD_PX) return;
    drag.moved = true;
    swallowClick = true;
    camera.set(panBy(drag.initial, deltaX, deltaY));
  };

  const up = (ev: PointerEvent): void => {
    pointers.delete(ev.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag?.pointerId === ev.pointerId) drag = null;
  };

  const click = (ev: MouseEvent): void => {
    if (swallowClick) { swallowClick = false; ev.preventDefault(); ev.stopPropagation(); return; }
    callbacks.select(hitId(ev.target));
  };

  const doubleClick = (ev: MouseEvent): void => {
    const id = hitId(ev.target);
    if (id) { ev.preventDefault(); callbacks.open(id); }
  };

  const wheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    const rect = svg.getBoundingClientRect();
    const isTrackpadPan = !ev.ctrlKey && ev.deltaMode === 0 &&
      (Math.abs(ev.deltaX) > 0 || Math.abs(ev.deltaY) < 40);
    if (isTrackpadPan) camera.pan(-ev.deltaX, -ev.deltaY);
    else camera.zoom(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0018)),
      point(ev.clientX - rect.left, ev.clientY - rect.top));
  };

  svg.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  svg.addEventListener("click", click, true);
  svg.addEventListener("dblclick", doubleClick);
  svg.addEventListener("wheel", wheel, { passive: false });
  return () => {
    svg.removeEventListener("pointerdown", down);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    svg.removeEventListener("click", click, true);
    svg.removeEventListener("dblclick", doubleClick);
    svg.removeEventListener("wheel", wheel);
  };
}
