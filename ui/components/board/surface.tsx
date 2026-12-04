import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { positionOf, toWorld, type Board, type Camera, type Element, type Point } from "./types";

const itemWidth = 260;
const lineHeight = 21;
const maxLines = 7;
type Box = Point & { width: number; height: number };
type Hit = { element: Element; bounds: Box };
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
  return { ...position, width: itemWidth, height: element.asset?.kind === "image" ? 156 : Math.max(32, lines * lineHeight + 10) };
}

type Props = {
  board: Board;
  camera: Camera;
  selected: string | null;
  locked: boolean;
  onSize: (size: Point) => void;
  onCamera: (camera: Camera) => void;
  onSelect: (id: string | null) => void;
  onEdit: (element: Element) => void;
  onMove: (id: string, point: Point) => Promise<boolean>;
  children?: ReactNode;
};

export function BoardSurface({ board, camera, onCamera, selected, locked, onSize, onSelect, onEdit, onMove, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hits = useRef<Hit[]>([]);
  const gesture = useRef<Gesture | null>(null);
  const [size, setSize] = useState({ x: 0, y: 0 });
  const [drag, setDrag] = useState<{ id: string; point: Point } | null>(null);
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

  useLayoutEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx || !size.x || !size.y) return;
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
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.font = `15px ${style.fontFamily}`;
    ctx.textBaseline = "top";
    const all = board.elements.map(element => {
      const point = drag?.id === element.id ? drag.point : positionOf(board, element.id);
      const label = element.asset?.mimeText ?? element.asset?.name ?? "Unavailable resource";
      const lines = visibleLines(ctx, label, itemWidth - 16);
      return { element, bounds: rectFor(element, point, lines.length), lines };
    });
    hits.current = all;
    for (const { element, bounds, lines } of all) {
      if ((bounds.x + bounds.width) * camera.zoom + camera.x < 0 ||
          (bounds.y + bounds.height) * camera.zoom + camera.y < 0 ||
          bounds.x * camera.zoom + camera.x > size.x || bounds.y * camera.zoom + camera.y > size.y) continue;
      const img = element.asset?.kind === "image" ? images[element.asset.id] : undefined;
      if (img) {
        const ratio = Math.min(bounds.width / img.naturalWidth, bounds.height / img.naturalHeight);
        ctx.drawImage(img, bounds.x, bounds.y, img.naturalWidth * ratio, img.naturalHeight * ratio);
      } else {
        ctx.fillStyle = element.asset?.kind === "text" ? ink : muted;
        for (const [i, line] of lines.entries()) {
          ctx.direction = /^[\s\p{P}]*[\u0590-\u08ff]/u.test(line) ? "rtl" : "ltr";
          ctx.textAlign = ctx.direction === "rtl" ? "right" : "left";
          ctx.fillText(line, ctx.direction === "rtl" ? bounds.x + bounds.width - 8 : bounds.x + 8, bounds.y + 5 + i * lineHeight);
        }
      }
      if (selected === element.id) {
        ctx.strokeStyle = muted;
        ctx.lineWidth = 1 / camera.zoom;
        ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
      }
    }
  }, [board, camera, drag, images, selected, size]);

  const local = (event: PointerEvent<HTMLCanvasElement>) => {
    const r = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  };
  const pick = (p: Point): Hit | undefined => {
    const a = toWorld(p, camera);
    for (let i = hits.current.length - 1; i >= 0; i--) {
      const hit = hits.current[i];
      const b = hit.bounds;
      if (a.x >= b.x && a.y >= b.y && a.x <= b.x + b.width && a.y <= b.y + b.height) return hit;
    }
  };
  const nextPoint = (g: Gesture, p: Point) => ({
    x: g.initial.x + (p.x - g.start.x) / (g.id ? camera.zoom : 1),
    y: g.initial.y + (p.y - g.start.y) / (g.id ? camera.zoom : 1),
  });
  return <div className="board-surface">
    <canvas ref={canvas} tabIndex={0} aria-label="Board workspace. Drag empty space to pan; drag an element to move it."
      data-board-surface data-camera-x={camera.x} data-camera-y={camera.y} data-camera-zoom={camera.zoom}
      data-panning={panning || undefined}
      onPointerDown={e => {
        if (e.button !== 0 || gesture.current) return;
        const start = local(e);
        const hit = pick(start);
        if (hit && locked) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        gesture.current = { pointer: e.pointerId, start, initial: hit?.bounds ?? camera, id: hit?.element.id, moving: false };
        onSelect(hit?.element.id ?? null);
      }}
      onPointerMove={e => {
        const g = gesture.current;
        if (!g || g.pointer !== e.pointerId) return;
        const p = local(e);
        if (!g.moving && Math.hypot(p.x - g.start.x, p.y - g.start.y) < 4) return;
        g.moving = true;
        const point = nextPoint(g, p);
        if (g.id) setDrag({ id: g.id, point });
        else { setPanning(true); onCamera({ ...point, zoom: camera.zoom }); }
      }}
      onPointerUp={e => {
        const g = gesture.current;
        if (!g || g.pointer !== e.pointerId) return;
        gesture.current = null;
        setPanning(false);
        if (g.moving && g.id) {
          const point = nextPoint(g, local(e));
          setDrag({ id: g.id, point });
          void onMove(g.id, point).finally(() => setDrag(null));
        }
      }}
      onPointerCancel={() => { gesture.current = null; setDrag(null); setPanning(false); }}
      onDoubleClick={e => {
        const rect = e.currentTarget.getBoundingClientRect();
        const hit = pick({ x: e.clientX - rect.left, y: e.clientY - rect.top });
        if (hit?.element.asset?.kind === "text" && !locked) onEdit(hit.element);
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
    {children}
  </div>;
}
