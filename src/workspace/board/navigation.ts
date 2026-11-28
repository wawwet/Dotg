/**
 * Floorplan viewer.html graph hierarchy + view projection (780–832, 879–995).
 * Synapse can supply the graph later; this class holds no independent data store.
 */
import type { BoardEdge, BoardGraph, BoardNode } from "./board.js";

export interface ProjectedGraph {
  readonly nodes: readonly BoardNode[];
  readonly edges: readonly BoardEdge[];
  readonly container: string;
  readonly hidden: number;
}

interface Projection { readonly item?: string; readonly outside?: string }
type Side = "in" | "out";
const CONNECTION_KINDS = ["import", "http", "call", "rpc", "event", "queue", "data", "config"];

/** Floorplan viewer.html 1433–1451: preserve tour/ask hash parameters. */
export function setHash(container: string, selected: string | null): void {
  if (typeof location === "undefined" || typeof history === "undefined" || container.startsWith("q:")) return;
  const p = new URLSearchParams();
  const kept = new URLSearchParams(location.hash.slice(1));
  for (const key of ["tour", "ask"]) if (kept.get(key) !== null) p.set(key, kept.get(key)!);
  if (container !== "root") p.set("v", container);
  if (selected && typeof selected === "string") p.set("s", selected);
  const hash = p.toString();
  try {
    if (location.hash.slice(1) !== hash)
      history.pushState(null, "", hash ? "#" + hash : location.pathname + location.search);
  } catch { /* browsers may restrict pushState for exported viewer files */ }
}

export function readHash(known: ReadonlySet<string>): { v: string; s: string | null } {
  if (typeof location === "undefined") return { v: "root", s: null };
  const p = new URLSearchParams(location.hash.slice(1));
  let v = p.get("v") || "root", s = p.get("s");
  if (v !== "root" && !known.has(v)) v = "root";
  if (s && !known.has(s) && !s.startsWith("x:") && !s.startsWith("m:")) s = null;
  return { v, s };
}

export class BoardNavigation {
  private graph: BoardGraph;
  private containerId = "root";
  private readonly kinds = new Map<string, boolean>(CONNECTION_KINDS.map(k => [k, true] as const));
  private technical = false;
  private parents = new Map<string, string>();
  private children = new Map<string, string[]>();
  private byId = new Map<string, BoardNode>();

  constructor(graph: BoardGraph, private floorplan = false) { this.graph = graph; this.index(); }

  get current(): string { return this.containerId; }

  private index(): void {
    this.byId = new Map(this.graph.nodes.map(n => [n.id, n]));
    this.parents.clear();
    this.children.clear();
    for (const n of this.graph.nodes) {
      const parent = n.parentId ?? "root";
      this.parents.set(n.id, parent);
      const list = this.children.get(parent) ?? [];
      list.push(n.id);
      this.children.set(parent, list);
    }
  }

  setGraph(graph: BoardGraph): void {
    this.graph = graph;
    this.index();
    if (this.containerId !== "root" && !this.byId.has(this.containerId)) this.containerId = "root";
  }

  /** View options may switch without replacing the canonical graph. */
  setFloorplan(on: boolean): void { this.floorplan = on; }
  setTechnical(on: boolean): void { this.technical = on; }
  setConnectionVisible(kind: string, on: boolean): void { this.kinds.set(kind, on); }

  go(id: string): boolean {
    if (id !== "root" && !this.byId.has(id)) return false;
    const changed = this.containerId !== id;
    this.containerId = id;
    return changed;
  }

  up(): boolean {
    if (this.containerId === "root") return false;
    return this.go(this.parents.get(this.containerId) ?? "root");
  }

  breadcrumbs(): readonly BoardNode[] {
    return this.chain(this.containerId).slice().reverse()
      .filter(id => id !== "root").flatMap(id => {
        const node = this.byId.get(id);
        return node ? [node] : [];
      });
  }

  private chain(item: string): string[] {
    const result = [item];
    const visited = new Set(result);
    let parent = this.parents.get(item);
    while (parent && parent !== "root" && !visited.has(parent)) {
      result.push(parent);
      visited.add(parent);
      parent = this.parents.get(parent);
    }
    if (item !== "root") result.push("root");
    return result;
  }

  private visibleKids(id: string): string[] {
    return (this.children.get(id) ?? []).filter(child =>
      !this.floorplan || this.technical || !child.startsWith("s:"));
  }

  project(): ProjectedGraph {
    const container = this.containerId;
    const isFile = this.floorplan && container.startsWith("f:");
    const visible = this.visibleKids(container);
    if (isFile) visible.unshift("m:" + container.slice(2));
    const ctx = { vis: new Set(visible), cchain: new Set(this.chain(container)) };
    const project = (item: string): Projection | null => {
      const ch = this.chain(item);
      for (const id of ch) {
        if (ctx.vis.has(id)) return { item: id };
        if (id === container) return null;
      }
      if (ctx.cchain.has(item)) return null;
      const idx = ch.findIndex(id => ctx.cchain.has(id));
      return idx > 0 ? { outside: ch[idx - 1] } : null;
    };

    const edges = new Map<string, BoardEdge>();
    const connectors = new Map<string, BoardNode>();
    const add = (a: string, b: string, link: BoardEdge, w = link.weight ?? 1): void => {
      if(link.metaLinkId){
        // Canonical links retain their identity even when represented through a
        // projected hierarchy connector. Never merge distinct port connections.
        edges.set(link.id,{...link,source:a,target:b,weight:w});
        return;
      }
      if (a === link.source && b === link.target && (!this.floorplan || link.kind==="workflow-flow")) {
        edges.set(link.id, link);
        return;
      }
      const key = `${a}>${b}>${link.kind ?? "import"}`;
      const previous = edges.get(key);
      if (previous) edges.set(key, { ...previous, weight: (previous.weight ?? 0) + w });
      else edges.set(key, {
        id: "e" + edges.size, source: a, target: b, kind: link.kind ?? "import",
        weight: w,
      });
    };
    const conn = (side: Side, entity: string): string => {
      const id = `x:${side}:${entity}`;
      if (!connectors.has(id)) {
        connectors.set(id, {
          id, type: "connector", connectorSide: side, connectorEntity: entity,
          label: this.byId.get(entity)?.label ?? entity,
        });
      }
      return id;
    };

    const fileNode = this.byId.get(container);
    for (const link of this.graph.edges) {
      if (this.kinds.get(link.kind ?? "import") === false) continue;
      if (isFile) {
        if (link.target === container && link.source !== container) {
          const pa = project(link.source);
          if (!pa?.outside) continue;
          const source = conn("in", pa.outside);
          if (link.calls?.length) {
            let matched = false;
            for (const [ri] of link.calls) {
              const route = "r:" + ri;
              if (ri != null && ctx.vis.has(route)) { add(source, route, link, 1); matched = true; }
            }
            if (!matched) add(source, "m:" + container.slice(2), link);
            continue;
          }
          const targets = new Set<string>();
          for (const name of link.names ?? []) {
            for (const id of visible) {
              const n = this.byId.get(id);
              if (n?.type === "symbol" && (n.label === name || name === "default" && n.isDefault))
                targets.add(id);
            }
          }
          if (!targets.size) targets.add("m:" + container.slice(2));
          for (const target of targets) add(source, target, link);
        } else if (link.source === container && link.target !== container) {
          const pb = project(link.target);
          if (!pb?.outside) continue;
          const dest = conn("out", pb.outside);
          if (link.calls?.length) {
            for (const [, line] of link.calls) {
              const symbols = (fileNode?.symbols ?? []).filter(n => n.line <= (line ?? 0));
              const last = symbols.sort((a, b) => b.line - a.line)[0];
              const id = last?.id && ctx.vis.has(last.id) ? last.id : "m:" + container.slice(2);
              add(id, dest, link, 1);
            }
            continue;
          }
          add("m:" + container.slice(2), dest, link);
        }
        continue;
      }
      const pa = project(link.source), pb = project(link.target);
      if (!pa || !pb) continue;
      if (pa.item && pb.item && pa.item !== pb.item) add(pa.item, pb.item, link);
      else if (pa.item && pb.outside) add(pa.item, conn("out", pb.outside), link);
      else if (pa.outside && pb.item) add(conn("in", pa.outside), pb.item, link);
    }

    let hidden = 0;
    if (isFile && visible.length > 22) {
      const used = new Set([...edges.values()].flatMap(e => [e.source, e.target]));
      const keep = visible.filter(id => id.startsWith("m:") || used.has(id));
      hidden = visible.length - keep.length;
      visible.length = 0;
      visible.push(...keep);
    }

    const nodes = visible.map(id => {
      if (id.startsWith("m:")) {
        return { ...fileNode!, id, type: "module" as const };
      }
      return this.byId.get(id);
    }).filter((node): node is BoardNode => !!node);
    return { container, nodes: [...nodes, ...connectors.values()], edges: [...edges.values()], hidden };
  }
}
