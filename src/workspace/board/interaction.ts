/** Free Canvas gestures: select/drag nodes, pan blank space, pinch/zoom camera. */
import { BoardViewport, pinchPosition, pinchTransform,
  type Point, type PinchStart } from "./viewport.js";

export type DragPhase = "move" | "commit" | "cancel";
export interface BoardInteractionCallbacks {
  readonly select: (id: string | null) => void;
  readonly open: (id: string) => void;
  readonly canMove: (id: string) => boolean;
  readonly move: (id: string, delta: Point, phase: DragPhase) => void;
}
interface Drag {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly tx: number;
  readonly ty: number;
  readonly nodeId: string | null;
  moved: boolean;
}
export const DRAG_THRESHOLD_PX = 4;
export function worldDelta(dx: number, dy: number, k: number): Point {
  return { x: dx / k, y: dy / k };
}
function hitId(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const parent = target.closest("[data-board-id]");
  return parent instanceof SVGElement ? parent.dataset.boardId ?? null : null;
}
export function attachBoardInteraction(
  svg: SVGSVGElement, camera: BoardViewport, callbacks: BoardInteractionCallbacks,
): () => void {
  let drag: Drag | null = null;
  let pinch: (PinchStart & { moved: boolean }) | null = null;
  const fingers = new Map<number, Point>();
  let swallowClick = false;
  let clickTimer: ReturnType<typeof setTimeout> | null = null;
  const pinchNow = () => {
    const [a, b] = [...fingers.values()];
    return pinchPosition(a, b);
  };
  const suppressClick = (): void => {
    swallowClick = true;
    if (clickTimer) clearTimeout(clickTimer);
    clickTimer = setTimeout(() => { swallowClick = false; clickTimer = null; }, 350);
  };
  const cancelDrag = (): void => {
    if (drag?.moved && drag.nodeId) callbacks.move(drag.nodeId, { x: 0, y: 0 }, "cancel");
    drag = null;
    svg.classList.remove("panning");
  };
  const down = (ev: PointerEvent): void => {
    if (ev.button !== 0) return;
    if (ev.pointerType === "touch") {
      if (fingers.size >= 2) return;
      fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (fingers.size === 2) {
        cancelDrag();
        const start = pinchNow();
        pinch = { ...start, t: { ...camera.state }, moved: false };
        return;
      }
    }
    const hit = hitId(ev.target);
    const nodeId = hit && callbacks.canMove(hit) ? hit : null;
    if (nodeId) callbacks.select(nodeId);
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY,
      tx: camera.state.x, ty: camera.state.y, nodeId, moved: false };
  };
  const dragMove = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.id || pinch) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    if (drag.nodeId) {
      callbacks.move(drag.nodeId, worldDelta(dx, dy, camera.state.k), "move");
    } else {
      svg.classList.add("panning");
      camera.set({ ...camera.state, x: drag.tx + dx, y: drag.ty + dy });
    }
  };
  const fingerMove = (ev: PointerEvent): void => {
    if (!fingers.has(ev.pointerId)) return;
    fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (!pinch || fingers.size !== 2) return;
    pinch.moved = true;
    camera.set(pinchTransform(pinch, pinchNow(), svg.getBoundingClientRect()));
  };
  const end = (ev: PointerEvent): void => {
    if (drag && ev.pointerId === drag.id) {
      if (drag.moved) {
        suppressClick();
        if (drag.nodeId) callbacks.move(drag.nodeId,
          ev.type === "pointercancel" ? { x: 0, y: 0 }
            : worldDelta(ev.clientX - drag.x, ev.clientY - drag.y, camera.state.k),
          ev.type === "pointercancel" ? "cancel" : "commit");
      }
      drag = null;
      svg.classList.remove("panning");
    }
    if (fingers.delete(ev.pointerId)) {
      if (pinch?.moved) suppressClick();
      if (fingers.size < 2) pinch = null;
    }
  };
  const click = (ev: MouseEvent): void => {
    if (swallowClick) {
      swallowClick = false;
      ev.stopImmediatePropagation();
      ev.preventDefault();
      return;
    }
    callbacks.select(hitId(ev.target));
  };
  const dblclick = (ev: MouseEvent): void => {
    if (ev.button !== 0) return;
    const id = hitId(ev.target);
    if (id) { ev.stopPropagation(); callbacks.open(id); }
  };
  const wheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    const rect = svg.getBoundingClientRect();
    const trackpadPan = !ev.ctrlKey && ev.deltaMode === 0 &&
      (Math.abs(ev.deltaX) > 0 || Math.abs(ev.deltaY) < 40);
    if (trackpadPan) {
      const t = camera.state;
      camera.set({ ...t, x: t.x - ev.deltaX, y: t.y - ev.deltaY });
    } else {
      camera.zoom(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0018)),
        ev.clientX - rect.left, ev.clientY - rect.top);
    }
  };
  svg.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", dragMove);
  window.addEventListener("pointermove", fingerMove);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  svg.addEventListener("click", click);
  svg.addEventListener("dblclick", dblclick);
  svg.addEventListener("wheel", wheel, { passive: false });
  return () => {
    cancelDrag();
    if (clickTimer) clearTimeout(clickTimer);
    svg.removeEventListener("pointerdown", down);
    window.removeEventListener("pointermove", dragMove);
    window.removeEventListener("pointermove", fingerMove);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    svg.removeEventListener("click", click);
    svg.removeEventListener("dblclick", dblclick);
    svg.removeEventListener("wheel", wheel);
  };
}
