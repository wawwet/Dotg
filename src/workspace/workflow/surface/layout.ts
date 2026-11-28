/** Original layered layout contract; presentation only. */
import type { BoardNode, BoardEdge } from '../../board/board.js';
import type { GraphLayout, NodeMeasure, PlacedNode, PlacedEdge } from '../../board/layout.js';
import type { Point } from '../../board/viewport.js';
interface ElkNode {
  id: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  layoutOptions?: Record<string, string>
}
interface ElkSection {
  startPoint: Point;
  endPoint: Point;
  bendPoints?: Point[]
}
interface ElkEdge {
  id: string;
  sources: string[];
  targets: string[];
  sections?: ElkSection[]
}
interface ElkGraph {
  id: string;
  children: ElkNode[];
  edges: ElkEdge[];
  layoutOptions: Record<string, string>
}
export interface ElkEngine {
  layout(graph: ElkGraph): Promise<ElkGraph>
}
export const layoutOptions = Object.freeze({
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.layered.spacing.nodeNodeBetweenLayers': '130',
  'elk.spacing.nodeNode': '32',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '8',
  'elk.spacing.edgeEdge': '8',
  'elk.layered.spacing.edgeNodeBetweenLayers': '24',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.thoroughness': '12',
  'elk.separateConnectedComponents': 'true',
  'elk.spacing.componentComponent': '80',
  'elk.padding': '[top=40,left=40,bottom=40,right=40]',
});
export function layoutRequest(nodes: readonly BoardNode[], edges: readonly BoardEdge[], measure: NodeMeasure): ElkGraph {
  const degree = new Map<string, number>();
  for (const e of edges)
    for (const id of [e.source, e.target])
      degree.set(id, (degree.get(id) ?? 0) + 1);
  return {
    id: 'g',
    children: nodes.map(node => {
      const size = measure(node, degree.get(node.id) ?? 0);
      const constraint = node.type === 'connector' ? (node.connectorSide === 'in' ? 'FIRST_SEPARATE' : 'LAST_SEPARATE') : node.kind === 'external' ? 'LAST' : undefined;
      return {
        id: node.id,
        ...size,
        ...(constraint ? { layoutOptions: { 'elk.layered.layering.layerConstraint': constraint } } : {})
      };
    }),
    edges: edges.map(e => ({
      id: e.id,
      sources: [e.source],
      targets: [e.target]
    })),
    layoutOptions: { ...layoutOptions }
  };
}
export type PortAnchor = (id: string, port: string, direction: 'input' | 'output',
  position: PlacedNode) => (Point & { type: string }) | undefined;

/** Identical socket geometry for initial layout and manual placement. */
export function routeWorkflowPort(
  edge: BoardEdge,
  positions: ReadonlyMap<string, PlacedNode>,
  anchor: PortAnchor
): PlacedEdge | null {
  if (!edge.sourceHandle || !edge.targetHandle) return null;
  const source = positions.get(edge.source);
  const target = positions.get(edge.target);
  const from = source && anchor(edge.source, edge.sourceHandle, 'output', source);
  const to = target && anchor(edge.target, edge.targetHandle, 'input', target);
  if (!from || !to) return null;
  return { id: edge.id, points: [from, to], curve: 'cubic', portType: from.type };
}

/** Untyped relationships use the same curve, without inventing named ports.
 * Self-links retain the existing loop fallback rather than crossing their own card.
 */
export function routeWorkflowConnection(
  edge: BoardEdge,
  positions: ReadonlyMap<string, PlacedNode>,
  anchor?: PortAnchor
): PlacedEdge | null {
  const typed = anchor && routeWorkflowPort(edge, positions, anchor);
  if (typed) return typed;
  const source = positions.get(edge.source);
  const target = positions.get(edge.target);
  if (!source || !target || source.id === target.id) return null;
  return {
    id: edge.id,
    points: [
      { x: source.x + source.width, y: source.y + source.height / 2 },
      { x: target.x, y: target.y + target.height / 2 }
    ],
    curve: 'cubic'
  };
}

export async function arrangeWorkflow(engine: ElkEngine, nodes: readonly BoardNode[],
  edges: readonly BoardEdge[], measure: NodeMeasure, anchor?: PortAnchor): Promise<GraphLayout> {
  const result = await engine.layout(layoutRequest(nodes, edges, measure));
  const placed: PlacedNode[] = result.children.map(n => {
    if (n.x === undefined || n.y === undefined || n.width === undefined || n.height === undefined || ![n.x, n.y, n.width, n.height].every(Number.isFinite) || n.width <= 0 || n.height <= 0)
      throw Error('Invalid layout geometry');
    return {
      id: n.id,
      x: n.x,
      y: n.y,
      width: n.width,
      height: n.height
    };
  });
  if (placed.length !== nodes.length || new Set(placed.map(n => n.id)).size !== nodes.length || placed.some(n => !nodes.some(v => v.id === n.id)))
    throw Error('Invalid layout membership');
  const x = placed.length ? Math.min(...placed.map(n => n.x)) : 0,
    y = placed.length ? Math.min(...placed.map(n => n.y)) : 0;
  const positions = new Map(placed.map(node => [node.id, node]));
  const originals = new Map(edges.map(edge => [edge.id, edge]));
  return {
    nodes: placed,
    edges: result.edges.flatMap<PlacedEdge>(e => {
      const original = originals.get(e.id);
      const route = original && routeWorkflowConnection(original, positions, anchor);
      if (route) return [route];
      const section = e.sections?.[0];
      return section ? [{
        id: e.id,
        points: [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]
      }] : [];
    }),
    bounds: {
      x,
      y,
      w: placed.length ? Math.max(...placed.map(n => n.x + n.width)) - x : 0,
      h: placed.length ? Math.max(...placed.map(n => n.y + n.height)) - y : 0
    }
  };
}
