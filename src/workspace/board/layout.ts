/** Free Board placement. Preserve supplied x/y; never run auto-layout. */
import type { BoardNode, BoardEdge } from "./board.js";
import type { Bounds, Point, Rect } from "./viewport.js";

export interface PlacedNode extends Rect { readonly id: string }
export interface PlacedEdge { readonly id: string; readonly points: readonly Point[]; readonly curve?: "horizontal" }
export interface GraphLayout {
  readonly nodes: readonly PlacedNode[];
  readonly edges: readonly PlacedEdge[];
  readonly bounds: Bounds;
}
export interface NodeSize { readonly width: number; readonly height: number }
export type NodeMeasure = (node: BoardNode, degree: number) => NodeSize;

/** Direct corner routing is only for links; node positions never change. */
export function routeEdge(edge: BoardEdge, byId: ReadonlyMap<string, PlacedNode>, creative = false): PlacedEdge | null {
  const a = byId.get(edge.source), b = byId.get(edge.target);
  if (!a || !b) return null;
  if (a.id === b.id) {
    const x = a.x + a.width, y = a.y + a.height / 2;
    return { id: edge.id, points: [
      { x, y }, { x: x + 40, y }, { x: x + 40, y: a.y - 28 },
      { x: a.x + a.width / 2, y: a.y - 28 }, { x: a.x + a.width / 2, y: a.y },
    ] };
  }
  if (creative) {
    return {
      id: edge.id,
      curve: "horizontal",
      points: [
        { x: a.x + a.width, y: a.y + a.height / 2 },
        { x: b.x, y: b.y + b.height / 2 },
      ],
    };
  }
  const dx = (b.x + b.width / 2) - (a.x + a.width / 2);
  const dy = (b.y + b.height / 2) - (a.y + a.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    const from = { x: dx >= 0 ? a.x + a.width : a.x, y: a.y + a.height / 2 };
    const to = { x: dx >= 0 ? b.x : b.x + b.width, y: b.y + b.height / 2 };
    const mx = (from.x + to.x) / 2;
    return { id: edge.id, points: [from, { x: mx, y: from.y }, { x: mx, y: to.y }, to] };
  }
  const from = { x: a.x + a.width / 2, y: dy >= 0 ? a.y + a.height : a.y };
  const to = { x: b.x + b.width / 2, y: dy >= 0 ? b.y : b.y + b.height };
  const my = (from.y + to.y) / 2;
  return { id: edge.id, points: [from, { x: from.x, y: my }, { x: to.x, y: my }, to] };
}

/** A single bottom-right handle changes size, preserving the top-left anchor. */
export function resizedNode(box: PlacedNode, delta: Point): PlacedNode {
  return {
    ...box,
    width: Math.max(Math.min(64, box.width), box.width + delta.x),
    height: Math.max(Math.min(48, box.height), box.height + delta.y),
  };
}

/** Placement reads explicit world coordinates. Missing values default to origin (not an arrangement). */
export function layoutGraph(
  nodes: readonly BoardNode[], edges: readonly BoardEdge[], measure: NodeMeasure, creative = false,
): GraphLayout {
  const degree = new Map<string, number>();
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  const placed: PlacedNode[] = nodes.map(n => {
    const intrinsic = measure(n, degree.get(n.id) ?? 0);
    const x = n.x ?? 0, y = n.y ?? 0;
    const width = n.width ?? intrinsic.width, height = n.height ?? intrinsic.height;
    if (![x, y, width, height, intrinsic.width, intrinsic.height].every(Number.isFinite)
        || width <= 0 || height <= 0 || intrinsic.width <= 0 || intrinsic.height <= 0)
      throw new Error("Board: invalid position/size for " + n.id);
    return { id: n.id, x, y, width, height };
  });
  const byId = new Map(placed.map(n => [n.id, n] as const));
  const routed = edges.flatMap(e => {
    const item = routeEdge(e, byId, creative);
    return item ? [item] : [];
  });
  if (!placed.length) return { nodes: placed, edges: routed,
    bounds: { x: 0, y: 0, w: 0, h: 0 } };
  const x = Math.min(...placed.map(n => n.x)), y = Math.min(...placed.map(n => n.y));
  const right = Math.max(...placed.map(n => n.x + n.width));
  const bottom = Math.max(...placed.map(n => n.y + n.height));
  return { nodes: placed, edges: routed,
    bounds: { x, y, w: right - x, h: bottom - y } };
}
