import type { BoardEdge, BoardNode } from "./board.js";
import type { Point, Rect } from "./viewport.js";

export interface PlacedNode extends Rect { readonly id: string }
export interface PlacedEdge {
  readonly id: string;
  readonly points: readonly Point[];
}
export interface GraphLayout {
  readonly nodes: readonly PlacedNode[];
  readonly edges: readonly PlacedEdge[];
  readonly bounds: Rect;
}
interface ElkSection {
  startPoint?: Point;
  endPoint?: Point;
  bendPoints?: Point[];
}
interface ElkNode {
  id: string;
  x?: number;
  y?: number;
  width: number;
  height: number;
}
interface ElkEdge {
  id: string;
  sources: string[];
  targets: string[];
  sections?: ElkSection[];
}
interface ElkGraph {
  id: string;
  children: ElkNode[];
  edges: ElkEdge[];
  width?: number;
  height?: number;
  layoutOptions?: Record<string, string>;
}
export interface LayoutEngine {
  layout(graph: ElkGraph): Promise<ElkGraph>;
}

export const CARD_WIDTH = 300;
export const CARD_HEIGHT = 128;
const GAP_X = 96;
const GAP_Y = 64;

function sized(node: BoardNode): { width: number; height: number } {
  return {
    width: Math.max(120, Math.min(900, node.width ?? CARD_WIDTH)),
    height: Math.max(76, Math.min(650, node.height ?? CARD_HEIGHT)),
  };
}

function endpoint(node: PlacedNode, outgoing: boolean): Point {
  return {
    x: outgoing ? node.x + node.width : node.x,
    y: node.y + node.height / 2,
  };
}

function boundsOf(nodes: readonly PlacedNode[]): Rect {
  if (!nodes.length) return { x: 0, y: 0, width: 1, height: 1 };
  const x = Math.min(...nodes.map(n => n.x));
  const y = Math.min(...nodes.map(n => n.y));
  return {
    x, y,
    width: Math.max(1, Math.max(...nodes.map(n => n.x + n.width)) - x),
    height: Math.max(1, Math.max(...nodes.map(n => n.y + n.height)) - y),
  };
}

/** A small deterministic fallback when the vendored ELK engine is not loaded. */
function fallback(nodes: readonly BoardNode[], edges: readonly BoardEdge[]): GraphLayout {
  const columns = Math.max(1, Math.ceil(Math.sqrt(nodes.length)));
  const widths = Array.from({ length: columns }, () => 0);
  const heights: number[] = [];
  const placed = nodes.map((node, index) => {
    const col = index % columns, row = Math.floor(index / columns);
    const { width, height } = sized(node);
    widths[col] = Math.max(widths[col], width);
    heights[row] = Math.max(heights[row] ?? 0, height);
    return { id: node.id, x: 0, y: 0, width, height, col, row };
  });
  const colOffsets = widths.map((_, index) =>
    widths.slice(0, index).reduce((sum, width) => sum + width + GAP_X, 0));
  const rowOffsets = heights.map((_, index) =>
    heights.slice(0, index).reduce((sum, height) => sum + height + GAP_Y, 0));
  const positions: PlacedNode[] = placed.map(({ id, width, height, col, row }) => ({
    id, width, height, x: colOffsets[col], y: rowOffsets[row],
  }));
  return { nodes: positions, edges: connect(edges, positions), bounds: boundsOf(positions) };
}

function connect(edges: readonly BoardEdge[], nodes: readonly PlacedNode[]): PlacedEdge[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  return edges.flatMap(edge => {
    const start = byId.get(edge.source), finish = byId.get(edge.target);
    if (!start || !finish) return [];
    const rightward = start.x <= finish.x;
    return [{
      id: edge.id,
      points: [endpoint(start, rightward), endpoint(finish, !rightward)],
    }];
  });
}

/** ELK is only invoked when nodes or relationships change, never on pan/zoom. */
export async function layoutGraph(
  nodes: readonly BoardNode[],
  edges: readonly BoardEdge[],
  engine?: LayoutEngine,
): Promise<GraphLayout> {
  if (!nodes.length || !engine) return fallback(nodes, edges);
  const children: ElkNode[] = nodes.map(node => ({ id: node.id, ...sized(node) }));
  const ids = new Set(children.map(node => node.id));
  const safeEdges = edges.filter(edge => ids.has(edge.source) && ids.has(edge.target));
  const graph: ElkGraph = {
    id: "board",
    children,
    edges: safeEdges.map(edge => ({
      id: edge.id, sources: [edge.source], targets: [edge.target],
    })),
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.spacing.nodeNode": "56",
      "elk.layered.spacing.nodeNodeBetweenLayers": "96",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.padding": "[top=40,left=40,bottom=40,right=40]",
    },
  };
  try {
    const result = await engine.layout(graph);
    const placed = (result.children ?? []).map(node => ({
      id: node.id, x: node.x ?? 0, y: node.y ?? 0,
      width: node.width, height: node.height,
    }));
    if (placed.length !== nodes.length || placed.some(node =>
      ![node.x, node.y, node.width, node.height].every(Number.isFinite))) {
      return fallback(nodes, edges);
    }
    const paths = new Map((result.edges ?? []).map(edge => [edge.id, edge.sections?.[0]]));
    const defaults = new Map(connect(safeEdges, placed).map(edge => [edge.id, edge]));
    const routed = safeEdges.flatMap(edge => {
      const section = paths.get(edge.id);
      return section?.startPoint && section.endPoint
        ? [{ id: edge.id, points: [section.startPoint, ...(section.bendPoints ?? []), section.endPoint] }]
        : defaults.has(edge.id) ? [defaults.get(edge.id)!] : [];
    });
    return { nodes: placed, edges: routed, bounds: boundsOf(placed) };
  } catch {
    // The view remains usable even when the optional external layout engine fails.
    return fallback(nodes, edges);
  }
}
