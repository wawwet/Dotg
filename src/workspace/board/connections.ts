/**
 * Edge presentation ported from original Floorplan viewer.html (1123–1136, 1170–1188).
 * Paths, line-weight formula, flow overlay and endpoint ports are preserved.
 */
import type { BoardEdge } from "./board.js";
import type { PlacedEdge } from "./layout.js";
import type { Point } from "./viewport.js";
const NS = "http://www.w3.org/2000/svg";

export function roundedPath(pts: readonly Point[], r = 10): string {
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const d1 = Math.hypot(b.x - a.x, b.y - a.y), d2 = Math.hypot(c.x - b.x, c.y - b.y);
    const rr = Math.min(r, d1 / 2, d2 / 2);
    if (!rr) { d += `L${b.x},${b.y}`; continue; }
    const p1 = { x: b.x + ((a.x - b.x) * rr) / d1, y: b.y + ((a.y - b.y) * rr) / d1 };
    const p2 = { x: b.x + ((c.x - b.x) * rr) / d2, y: b.y + ((c.y - b.y) * rr) / d2 };
    d += `L${p1.x.toFixed(1)},${p1.y.toFixed(1)}Q${b.x},${b.y} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  const z = pts[pts.length - 1];
  return d + `L${z.x},${z.y}`;
}

/** Visual data categories from the supplied node theme; unknown kinds stay neutral. */
export function connectionTone(kind: string | undefined): "blue" | "yellow" | "green" | "neutral" {
  switch (kind) {
    case "image":
    case "input":
    case "moodboard":
      return "blue";
    case "text":
    case "prompt":
    case "line-splitter":
      return "yellow";
    case "video":
      return "green";
    default:
      return "neutral";
  }
}

export function connectionPath(placement: PlacedEdge): string {
  if (placement.curve !== "horizontal" || placement.points.length !== 2) {
    return roundedPath(placement.points, 14);
  }
  const [from, to] = placement.points;
  const dx = Math.abs(to.x - from.x) / 2;
  return `M${from.x},${from.y} C${from.x + dx},${from.y} ${to.x - dx},${to.y} ${to.x},${to.y}`;
}

export interface EdgeElements {
  readonly g: SVGGElement;
  readonly pg: SVGGElement;
  readonly d: string;
  readonly edge: BoardEdge;
}
function path(parent: SVGElement, cls: string, d: string): SVGPathElement {
  const el = document.createElementNS(NS, "path");
  el.setAttribute("class", cls);
  el.setAttribute("d", d);
  parent.appendChild(el);
  return el;
}
function circle(parent: SVGElement, center: Point, creative: boolean): void {
  const el = document.createElementNS(NS, "circle");
  el.setAttribute("class", "port");
  el.setAttribute("cx", String(center.x));
  el.setAttribute("cy", String(center.y));
  el.setAttribute("r", creative ? "6" : "3.4");
  parent.appendChild(el);
}

/** Both visual and port groups go into the matching original SVG layers. */
export function renderConnection(
  edge: BoardEdge, placement: PlacedEdge,
  traces: SVGGElement, ports: SVGGElement,
  creative = false, sourceKind?: string,
): EdgeElements {
  const kind = edge.kind ?? "import";
  const d = connectionPath(placement);
  const explicitTone = connectionTone(edge.kind);
  const tone = explicitTone === "neutral" ? connectionTone(sourceKind) : explicitTone;
  const g = document.createElementNS(NS, "g");
  g.setAttribute("class", `edge k-${kind}`);
  g.setAttribute("style", `color:var(--k-${kind}, var(--text-2))`);
  g.dataset.edgeId = edge.id;
  if (creative) g.dataset.boardTone = tone;
  traces.appendChild(g);

  const width = 1.3 + Math.min(4, Math.log2((edge.weight ?? 1) + 1)) * 0.5;
  path(g, "trace", d).setAttribute("stroke-width", creative ? "2.5" : width.toFixed(2));
  path(g, "flow", d);
  path(g, "hit", d);
  const pg = document.createElementNS(NS, "g");
  pg.setAttribute("class", `edge k-${kind}`);
  pg.setAttribute("style", `color:var(--k-${kind}, var(--text-2))`);
  if (creative) pg.dataset.boardTone = tone;
  ports.appendChild(pg);
  if (placement.points.length >= 2) {
    circle(pg, placement.points[0], creative);
    circle(pg, placement.points[placement.points.length - 1], creative);
  }
  return { g, pg, d, edge };
}

export function markConnectionSelected(elements: EdgeElements, highlighted: boolean): void {
  elements.g.classList.toggle("hl", highlighted);
  elements.pg.classList.toggle("hl", highlighted);
}

/** Redraw a moved node's connections in place without rebuilding the canvas. */
export function updateConnectionPlacement(elements: EdgeElements, placement: PlacedEdge): void {
  if (placement.points.length < 2) return;
  const d = connectionPath(placement);
  for (const trace of elements.g.querySelectorAll("path")) trace.setAttribute("d", d);
  const ports = elements.pg.querySelectorAll("circle.port");
  const first = placement.points[0], last = placement.points[placement.points.length - 1];
  if (ports[0]) {
    ports[0].setAttribute("cx", String(first.x));
    ports[0].setAttribute("cy", String(first.y));
  }
  if (ports[1]) {
    ports[1].setAttribute("cx", String(last.x));
    ports[1].setAttribute("cy", String(last.y));
  }
}
