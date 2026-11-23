import type { BoardEdge, BoardGraph, BoardNode } from "./board.js";

export interface ProjectedGraph {
  readonly nodes: readonly BoardNode[];
  readonly edges: readonly BoardEdge[];
  readonly container: string | null;
}

/** Navigation is view state only; the source graph remains externally owned. */
export class BoardNavigation {
  private containerId: string | null = null;
  private graph: BoardGraph;

  constructor(graph: BoardGraph) { this.graph = graph; }

  get current(): string | null { return this.containerId; }

  setGraph(graph: BoardGraph): void {
    this.graph = graph;
    if (this.containerId && !graph.nodes.some(node => node.id === this.containerId))
      this.containerId = null;
  }

  go(id: string | null): boolean {
    if (id !== null && !this.graph.nodes.some(node => node.id === id)) return false;
    const changed = this.containerId !== id;
    this.containerId = id;
    return changed;
  }

  up(): boolean {
    if (!this.containerId) return false;
    const node = this.graph.nodes.find(item => item.id === this.containerId);
    return this.go(node?.parentId ?? null);
  }

  breadcrumbs(): readonly BoardNode[] {
    const byId = new Map(this.graph.nodes.map(node => [node.id, node]));
    const visited = new Set<string>();
    const path: BoardNode[] = [];
    let id = this.containerId;
    while (id && !visited.has(id)) {
      visited.add(id);
      const node = byId.get(id);
      if (!node) break;
      path.unshift(node);
      id = node.parentId ?? null;
    }
    return path;
  }

  project(): ProjectedGraph {
    const byId = new Map(this.graph.nodes.map(node => [node.id, node]));
    const count = new Map<string, number>();
    for (const node of this.graph.nodes) if (node.parentId)
      count.set(node.parentId, (count.get(node.parentId) ?? 0) + 1);
    const nodes = this.graph.nodes.filter(node =>
      (node.parentId ?? null) === this.containerId
    ).map(node => ({ ...node, childrenCount: count.get(node.id) ?? 0 }));
    const visible = new Set(nodes.map(node => node.id));

    const representative = (id: string): string | null => {
      const visited = new Set<string>();
      let current: string | undefined = id;
      while (current && !visited.has(current)) {
        if (visible.has(current)) return current;
        if (current === this.containerId) return null;
        visited.add(current);
        current = byId.get(current)?.parentId;
      }
      return null;
    };

    const merged = new Map<string, BoardEdge>();
    for (const edge of this.graph.edges) {
      const source = representative(edge.source), target = representative(edge.target);
      if (!source || !target || source === target) continue;
      const key = source + "\0" + target + "\0" + (edge.kind ?? "");
      if (!merged.has(key)) merged.set(key, {
        ...edge, id: key, source, target,
      });
    }
    return { nodes, edges: [...merged.values()], container: this.containerId };
  }
}
