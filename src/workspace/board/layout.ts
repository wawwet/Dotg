/**
 * ELK layout ported from Floorplan viewer.html lines 1090–1119.
 * The caller provides measured card dimensions; ELK spacing stays unchanged.
 * No invented fallback layout and no relayout during pan/zoom.
 */
import type { BoardEdge, BoardNode } from "./board.js";
import type { Bounds, Point, Rect } from "./viewport.js";

export interface PlacedNode extends Rect { readonly id: string }
export interface PlacedEdge { readonly id: string; readonly points: readonly Point[] }
export interface GraphLayout {
  readonly nodes: readonly PlacedNode[];
  readonly edges: readonly PlacedEdge[];
  readonly bounds: Bounds;
}

interface ElkSection {
  readonly startPoint: Point;
  readonly endPoint: Point;
  readonly bendPoints?: readonly Point[];
}
interface ElkChild {
  id: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
  layoutOptions?: Record<string, string>;
}
interface ElkLink {
  id: string;
  sources: string[];
  targets: string[];
  sections?: ElkSection[];
}
export interface ElkGraph {
  id: string;
  children: ElkChild[];
  edges: ElkLink[];
  width?: number;
  height?: number;
  layoutOptions?: Record<string, string>;
}
export interface LayoutEngine {
  layout(graph: ElkGraph): Promise<ElkGraph>;
}

export const ELK_OPTIONS: Readonly<Record<string, string>> = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.layered.spacing.nodeNodeBetweenLayers": "130",
  "elk.spacing.nodeNode": "32",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "8",
  "elk.spacing.edgeEdge": "8",
  "elk.layered.spacing.edgeNodeBetweenLayers": "24",
  "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.layered.thoroughness": "12",
  "elk.separateConnectedComponents": "true",
  "elk.spacing.componentComponent": "80",
  "elk.padding": "[top=40,left=40,bottom=40,right=40]",
};
export interface NodeSize {
  readonly width: number;
  readonly height: number;
  readonly layoutOptions?: Readonly<Record<string, string>>;
}
export type NodeMeasure = (node: BoardNode, degree: number) => NodeSize;

export function layoutInput(nodes: readonly BoardNode[], edges: readonly BoardEdge[], measure: NodeMeasure): ElkGraph {
  const deg = new Map<string, number>();
  const bump = (id: string): void => { deg.set(id, (deg.get(id) ?? 0) + 1); };
  for (const e of edges) { bump(e.source); bump(e.target); }
  const children: ElkChild[] = nodes.map(node => {
    const size = measure(node, deg.get(node.id) ?? 0);
    if (!size || !Number.isFinite(size.width) || !Number.isFinite(size.height) ||
        size.width <= 0 || size.height <= 0)
      throw new Error("Board: invalid measured card size for " + node.id);
    return {
      id: node.id, width: size.width, height: size.height,
      ...(size.layoutOptions ? { layoutOptions: { ...size.layoutOptions } } : {}),
    };
  });
  return {
    id: "g", children,
    edges: edges.map(e => ({ id: e.id, sources: [e.source], targets: [e.target] })),
    layoutOptions: { ...ELK_OPTIONS },
  };
}

export async function layoutGraph(
  nodes: readonly BoardNode[], edges: readonly BoardEdge[], engine: LayoutEngine, measure: NodeMeasure,
): Promise<GraphLayout> {
  const res = await engine.layout(layoutInput(nodes, edges, measure));
  const byId = new Map((res.children || []).map(item => [
    item.id, { id: item.id, x: item.x ?? 0, y: item.y ?? 0, width: item.width, height: item.height },
  ] as const));
  const placed: PlacedNode[] = nodes.map(n => {
    const child = byId.get(n.id);
    if (!child) throw new Error("ELK did not return layout for: " + n.id);
    return child;
  });
  const paths: PlacedEdge[] = (res.edges || []).flatMap(e => {
    const s = e.sections?.[0];
    return s ? [{ id: e.id, points: [s.startPoint, ...(s.bendPoints || []), s.endPoint] }] : [];
  });
  return {
    nodes: placed,
    edges: paths,
    bounds: { x: 0, y: 0, w: res.width ?? 0, h: res.height ?? 0 },
  };
}
