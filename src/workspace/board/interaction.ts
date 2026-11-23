/** One pointer lifecycle for selection, moving and bottom-right resizing. */
import {
  BoardViewport, pinchPosition, pinchTransform,
  type Point, type PinchStart,
} from "./viewport.js";

export type DragPhase = "move" | "commit" | "cancel";
export type DragMode = "pan" | "select" | "move" | "resize";
export interface BoardInteractionCallbacks {
  readonly select: (id: string | null) => void;
  readonly isSelected: (id: string) => boolean;
  readonly open: (id: string) => void;
  readonly canMove: (id: string) => boolean;
  readonly move: (id: string, delta: Point, phase: DragPhase) => void;
  readonly resize: (id: string, delta: Point, phase: DragPhase) => void;
}
interface Drag {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly tx: number;
  readonly ty: number;
  readonly nodeId: string | null;
  readonly mode: DragMode;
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
function resizeHitId(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const handle = target.closest("[data-board-resize]");
  return handle instanceof SVGElement ? handle.dataset.boardResize ?? null : null;
}
function editable(target: EventTarget | null): boolean {
  return target instanceof Element &&
    !!target.closest("input,textarea,select,button,a,video,audio,[data-board-control],[contenteditable='true']");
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
  const notify = (d: Drag, delta: Point, phase: DragPhase): void => {
    if (!d.nodeId) return;
    if (d.mode === "move") callbacks.move(d.nodeId, delta, phase);
    else if (d.mode === "resize") callbacks.resize(d.nodeId, delta, phase);
  };
  const cancelDrag = (): void => {
    if (drag?.moved) notify(drag, { x: 0, y: 0 }, "cancel");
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
    // Text areas, editable cards and their buttons remain interactive.
    if (editable(ev.target)) return;
    const handleId = resizeHitId(ev.target);
    const id = hitId(ev.target);
    const nodeId = id && callbacks.canMove(id) ? id : null;
    const mode: DragMode = handleId && callbacks.canMove(handleId) &&
        callbacks.isSelected(handleId) ? "resize"
      : nodeId && callbacks.isSelected(nodeId) ? "move"
      : nodeId ? "select" : "pan";
    const activeId = mode === "resize" ? handleId : nodeId;
    if (activeId && mode !== "resize") callbacks.select(activeId);
    drag = {
      id: ev.pointerId, x: ev.clientX, y: ev.clientY,
      tx: camera.state.x, ty: camera.state.y, nodeId: activeId,
      mode, moved: false,
    };
  };
  const dragMove = (ev: PointerEvent): void => {
    if (!drag || ev.pointerId !== drag.id || pinch) return;
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    if (drag.mode === "move" || drag.mode === "resize") {
      notify(drag, worldDelta(dx, dy, camera.state.k), "move");
    } else if (drag.mode === "pan") {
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
        notify(drag, ev.type === "pointercancel"
          ? { x: 0, y: 0 }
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
    if (resizeHitId(ev.target)) return;
    callbacks.select(hitId(ev.target));
  };
  const dblclick = (ev: MouseEvent): void => {
    if (ev.button !== 0 || resizeHitId(ev.target)) return;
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
  const keyEscape = (ev: KeyboardEvent): void => {
    if (ev.key === "Escape" && drag) {
      ev.preventDefault();
      ev.stopPropagation();
      cancelDrag();
      suppressClick();
    }
  };
  svg.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", dragMove);
  window.addEventListener("pointermove", fingerMove);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  window.addEventListener("keydown", keyEscape, true);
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
    window.removeEventListener("keydown", keyEscape, true);
    svg.removeEventListener("click", click);
    svg.removeEventListener("dblclick", dblclick);
    svg.removeEventListener("wheel", wheel);
  };
}
