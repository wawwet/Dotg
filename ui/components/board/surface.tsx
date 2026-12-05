import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { CompositionPreview } from "../composition/preview";
import { isDoubleTap, movedForDrag, nextCue, nearbyIndex, type Tap } from "./motion";
import { positionOf, toWorld, type Board, type Camera, type Element, type Point } from "./types";

const itemWidth = 260;
const lineHeight = 21;
const maxLines = 7;
type Box = Point & { width: number; height: number };
type Hit = { element: Element; bounds: Box; lines: string[] };
type Gesture = { pointer: number; start: Point; initial: Point; id?: string; moving: boolean };

function visibleLines(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const char of text) {
    if (char === "\n" || ctx.measureText(line + char).width > width) {
      lines.push(line);
      line = char === "\n" ? "" : char;
      if (lines.length === maxLines) {
        lines[maxLines - 1] = lines[maxLines - 1].replace(/.{1,2}$/, "") + "…";
        return lines;
      }
    } else line += char;
  }
  return [...lines, line];
}

function rectFor(element: Element, position: Point, lines: number): Box {
  return { ...position, width: itemWidth, height: element.asset?.kind === "composition" ? 160 : element.asset?.kind === "image" ? 156 : Math.max(32, lines * lineHeight + 10) };
}

type Props = {
  board: Board;
  camera: Camera;
  selected: string | null;
  editingId?: string;
  locked: boolean;
  onSize: (size: Point) => void;
  onCamera: (camera: Camera) => void;
  onSelect: (id: string | null) => void;
  onEdit: (element: Element) => void;
  onInsertText: (point: Point) => void;
  onMove: (id: string, point: Point) => Promise<boolean>;
  children?: ReactNode;
};

export function BoardSurface({ board, camera, onCamera, selected, editingId, locked, onSize, onSelect, onEdit, onInsertText, onMove, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const compositionPlane = useRef<HTMLDivElement>(null);
  const compositionSlots = useRef(new Map<string, HTMLDivElement>());
  const compositionItems = board.elements.filter(element => element.asset?.kind === "composition");
  const hits = useRef<Hit[]>([]);
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef<Tap | null>(null);
  const lastTouch = useRef(-Infinity);
  const [size, setSize] = useState({ x: 0, y: 0 });
  const drag = useRef<{ id: string; point: Point } | null>(null);
  const pan = useRef<Camera | null>(null);
  const hover = useRef<string | null>(null);
  const effects = useRef(new Map<string, number>());
  const measured = useRef<{ board: Board; font: string; items: Hit[] } | null>(null);
  const reduced = useRef(false);
  const paint = useRef<(now: number) => boolean>(() => false);
  const frame = useRef<number | null>(null);
  const previousFrame = useRef<number | null>(null);
  // Input stays in refs; there is at most one repaint per display frame.
  const invalidate = useCallback(function schedule() {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(now => {
      frame.current = null;
      if (paint.current(now)) schedule();
    });
  }, []);
  const [panning, setPanning] = useState(false);
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({});
  const sources = board.elements.flatMap(e => e.asset?.kind === "image" ? [e.asset.id] : []).sort().join("\n");
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    function resize() {
      if (!el) return;
      const point = { x: el.clientWidth, y: el.clientHeight };
      setSize(point);
      onSize(point);
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [onSize]);

  useEffect(() => {
    let live = true;
    setImages({});
    for (const id of new Set(sources.split("\n").filter(Boolean))) {
      const img = new Image();
      img.onload = () => { if (live) setImages(previous => ({ ...previous, [id]: img })); };
      img.src = "/amb/api/library/" + encodeURIComponent(id) + "/file";
    }
    return () => { live = false; };
  }, [sources]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      reduced.current = media.matches || /^(reduce|off)$/.test(document.documentElement.dataset.motion ?? "");
      invalidate();
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    media.addEventListener("change", sync);
    sync();
    let live = true;
    void document.fonts.ready.then(() => { if (live) { measured.current = null; invalidate(); } });
    return () => {
      live = false;
      observer.disconnect();
      media.removeEventListener("change", sync);
    };
  }, [invalidate]);

  useLayoutEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);

  useLayoutEffect(() => {
    // The parent takes ownership of a completed pan in the next commit.
    if (!gesture.current) pan.current = null;
  }, [camera]);

  useLayoutEffect(() => {
    paint.current = now => {
      const el = canvas.current;
      const ctx = el?.getContext("2d");
      if (!el || !ctx || !size.x || !size.y) return false;
      const view = pan.current ?? camera;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const w = Math.round(size.x * dpr);
      const h = Math.round(size.y * dpr);
      if (el.width !== w) el.width = w;
      if (el.height !== h) el.height = h;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);
      const style = getComputedStyle(el);
      const ink = style.color;
      const muted = style.getPropertyValue("--color-muted").trim() || ink;
      ctx.translate(view.x, view.y);
      ctx.scale(view.zoom, view.zoom);
      const font = `16px ${style.fontFamily}`;
      ctx.font = font;
      ctx.textBaseline = "top";
      if (measured.current?.board !== board || measured.current.font !== font) {
        const items = board.elements.map(element => {
          const label = element.asset?.mimeText ?? element.asset?.name ?? "Unavailable resource";
          const lines = visibleLines(ctx, label, itemWidth - 16);
          return { element, bounds: rectFor(element, positionOf(board, element.id), lines.length), lines };
        });
        measured.current = { board, font, items };
      }
      const activeDrag = drag.current;
      const plane = compositionPlane.current;
      if (plane) {
        plane.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.zoom})`;
        for (const [id, item] of compositionSlots.current) {
          const point = activeDrag?.id === id ? activeDrag.point : positionOf(board, id);
          item.style.transform = `translate(${point.x}px,${point.y}px)`;
        }
      }
      hits.current = measured.current.items;
      const dt = previousFrame.current === null ? 16 : Math.min(32, now - previousFrame.current);
      let animating = false;
      for (const { element, bounds: rest, lines } of hits.current) {
        if (element.id === editingId) { effects.current.delete(element.id); continue; }
        const bounds = activeDrag?.id === element.id ? { ...rest, ...activeDrag.point } : rest;
        const target = selected === element.id ? 1 : hover.current === element.id ? .36 : 0;
        const alpha = nextCue(effects.current.get(element.id) ?? 0, target, dt, reduced.current);
        if (alpha) effects.current.set(element.id, alpha);
        else effects.current.delete(element.id);
        if (alpha !== target) animating = true;
        if ((bounds.x + bounds.width) * view.zoom + view.x < 0 ||
            (bounds.y + bounds.height) * view.zoom + view.y < 0 ||
            bounds.x * view.zoom + view.x > size.x || bounds.y * view.zoom + view.y > size.y) continue;
        const img = element.asset?.kind === "image" ? images[element.asset.id] : undefined;
        if (img) {
          const ratio = Math.min(bounds.width / img.naturalWidth, bounds.height / img.naturalHeight);
          ctx.drawImage(img, bounds.x, bounds.y, img.naturalWidth * ratio, img.naturalHeight * ratio);
        } else if (element.asset?.kind !== "composition") {
          ctx.fillStyle = element.asset?.kind === "text" ? ink : muted;
          for (const [i, line] of lines.entries()) {
            ctx.direction = /^[\s\p{P}]*[\u0590-\u08ff]/u.test(line) ? "rtl" : "ltr";
            ctx.textAlign = ctx.direction === "rtl" ? "right" : "left";
            ctx.fillText(line, ctx.direction === "rtl" ? bounds.x + bounds.width - 8 : bounds.x + 8, bounds.y + 5 + i * lineHeight);
          }
        }
        if (alpha > 0) {
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = muted;
          ctx.lineWidth = 1 / view.zoom;
          ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
          ctx.globalAlpha = 1;
        }
      }
      previousFrame.current = animating ? now : null;
      return animating;
    };
    if (locked) hover.current = null;
    invalidate();
  }, [board, camera, editingId, images, invalidate, locked, selected, size]);

  const screenPoint = (event: PointerEvent<HTMLCanvasElement>) => ({ x: event.clientX, y: event.clientY });
  const local = (target: HTMLCanvasElement, p: Point) => {
    const r = target.getBoundingClientRect();
    return { x: p.x - r.left, y: p.y - r.top };
  };
  const pick = (p: Point, radius = 0): Hit | undefined =>
    hits.current[nearbyIndex(hits.current, toWorld(p, camera), radius / camera.zoom)];
  const setHover = (id: string | null) => {
    if (hover.current === id) return;
    hover.current = id;
    invalidate();
  };
  const nextPoint = (g: Gesture, p: Point) => ({
    x: g.initial.x + (p.x - g.start.x) / (g.id ? camera.zoom : 1),
    y: g.initial.y + (p.y - g.start.y) / (g.id ? camera.zoom : 1),
  });
  function openTextAt(p: Point) {
    if (locked) return;
    const hit = pick(p);
    if (hit?.element.asset?.kind === "text") onEdit(hit.element);
    else if (!hit) onInsertText(toWorld(p, camera));
  }
  function cancelGesture(pointer: number) {
    if (gesture.current?.pointer !== pointer) return;
    lastTap.current = null;
    gesture.current = null;
    drag.current = null;
    pan.current = null;
    setPanning(false);
    invalidate();
  }
  return <div className="board-surface">
    <canvas ref={canvas} tabIndex={0} aria-label="Board workspace. Drag empty space to pan; drag an element to move it."
      data-board-surface data-camera-x={camera.x} data-camera-y={camera.y} data-camera-zoom={camera.zoom}
      data-panning={panning || undefined}
      onPointerDown={e => {
        if (e.button !== 0 || gesture.current) return;
        const start = screenPoint(e);
        const hit = pick(local(e.currentTarget, start));
        if (hit && (locked || drag.current)) return;
        // Prevent touch compatibility mouse events from taking focus back from the editor.
        if (e.pointerType === "touch") e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        gesture.current = { pointer: e.pointerId, start, initial: hit?.bounds ?? camera, id: hit?.element.id, moving: false };
        setHover(null);
        onSelect(hit?.element.id ?? null);
      }}
      onPointerMove={e => {
        const g = gesture.current;
        const p = screenPoint(e);
        if (!g) {
          if (!locked && !e.buttons && e.pointerType !== "touch") {
            // Only the cue uses proximity; clicks still require a real hit.
            setHover(pick(local(e.currentTarget, p), 8)?.element.id ?? null);
          }
          return;
        }
        if (g.pointer !== e.pointerId) return;
        if (!g.moving) {
          if (!movedForDrag(g.start, p, e.pointerType === "touch")) return;
          g.moving = true;
          lastTap.current = null;
          if (!g.id) setPanning(true);
        }
        const point = nextPoint(g, p);
        if (g.id) drag.current = { id: g.id, point };
        else pan.current = { ...point, zoom: camera.zoom };
        invalidate();
      }}
      onPointerLeave={() => setHover(null)}
      onPointerUp={e => {
        const g = gesture.current;
        if (!g || g.pointer !== e.pointerId) return;
        gesture.current = null;
        setPanning(false);
        if (e.pointerType === "touch") lastTouch.current = e.timeStamp;
        if (!g.moving) {
          if (!locked && e.pointerType === "touch") {
            const point = local(e.currentTarget, screenPoint(e));
            const tap = { ...point, at: e.timeStamp, id: pick(point)?.element.id };
            if (isDoubleTap(lastTap.current, tap)) {
              lastTap.current = null;
              openTextAt(point);
            } else lastTap.current = tap;
          }
          return;
        }
        const point = nextPoint(g, screenPoint(e));
        if (g.id) {
          const finish = { id: g.id, point };
          drag.current = finish;
          void onMove(g.id, point).finally(() => {
            // Let the saved Board commit before replacing the drag preview.
            requestAnimationFrame(() => {
              if (drag.current === finish) { drag.current = null; invalidate(); }
            });
          });
        } else {
          pan.current = { ...point, zoom: camera.zoom };
          onCamera(pan.current);
        }
        invalidate();
      }}
      onPointerCancel={e => cancelGesture(e.pointerId)}
      onLostPointerCapture={e => cancelGesture(e.pointerId)}
      onDoubleClick={e => {
        // A touch pair is already handled in pointerup, even on browsers that synthesize dblclick.
        if (e.timeStamp - lastTouch.current < 450) return;
        openTextAt(local(e.currentTarget, { x: e.clientX, y: e.clientY }));
      }}
      onKeyDown={e => {
        const offsets: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        const offset = offsets[e.key];
        if (!offset || locked) return;
        e.preventDefault();
        const delta = e.shiftKey ? 32 : 8;
        if (selected) {
          const p = positionOf(board, selected);
          void onMove(selected, { x: p.x + delta * offset[0], y: p.y + delta * offset[1] });
        } else onCamera({ ...camera, x: camera.x - delta * offset[0], y: camera.y - delta * offset[1] });
      }} />
    {compositionItems.length > 0 && <div ref={compositionPlane} className="board-compositions">
      {compositionItems.map(element => <div key={element.id} className="board-composition-item" ref={node => {
        if (node) compositionSlots.current.set(element.id, node);
        else compositionSlots.current.delete(element.id);
      }}><CompositionPreview unitId={element.unitId} compact /></div>)}
    </div>}
    {children}
  </div>;
}
