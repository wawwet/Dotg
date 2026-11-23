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

  constructor(graph: BoardGraph, private readonly floorplan = false) { this.graph = graph; this.index(); }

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
      if (!this.floorplan && a === link.source && b === link.target) {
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


/**
 * Board chrome only: four reference tools on the Composer's translucent
 * material. No second canvas, selection engine, or workflow ownership.
 * Add/Agent/Presets are host-owned actions; no speculative menus are created.
 */
export interface BoardToolbarActions {
  readonly select: () => void;
  readonly add?: () => void;
  readonly agent?: () => void;
  readonly presets?: () => void;
}

export function mountBoardToolbar(stage: HTMLElement, actions: BoardToolbarActions): () => void {
  const toolbar = document.createElement("nav");
  toolbar.id = "board-toolbar";
  toolbar.setAttribute("role", "toolbar");
  toolbar.setAttribute("aria-label", "Board tools");

  const icons = {
    add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
    select: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z"/></svg>',
    agent: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><defs><pattern id="dotg-board-agent-points" x="0" y="0" width="1.5" height="1.5" patternUnits="userSpaceOnUse"><circle cx=".75" cy=".75" r=".55" fill="currentColor"/></pattern></defs><path fill="url(#dotg-board-agent-points)" d="M8.34057 1.26646C10.1061 1.14218 11.6638 2.37142 11.8911 4.06824C12.1069 5.68015 11.0037 7.23915 9.34608 7.60419C8.93062 7.69566 8.46886 7.67023 8.02919 7.72601C6.95925 7.86191 6.04308 8.30843 5.2807 9.06558L5.27279 9.06966L5.26385 9.0689L5.2568 9.06354L5.25394 9.05533C5.25366 9.04931 5.25521 9.04398 5.25861 9.03933C5.26343 9.03249 5.26583 9.02497 5.26583 9.01677C5.25535 7.76661 5.2521 6.253 5.25606 4.47593C5.25946 2.79675 6.58613 1.38951 8.34057 1.26646Z M8.5264 15.3045C6.27918 15.2869 4.66832 13.0758 5.44996 11.0041C5.88114 9.86055 6.9457 9.0267 8.20737 8.89545C8.59097 8.85566 9.05188 8.86591 9.42189 8.79701C11.322 8.44386 12.7897 6.99068 13.0867 5.14047C13.1525 4.7299 13.1181 4.24058 13.215 3.805C13.6636 1.78908 15.9736 0.657869 17.9137 1.56924C18.9252 2.04502 19.6032 2.94326 19.771 4.01623C19.8055 4.23634 19.8167 4.50896 19.8045 4.83408C19.5845 10.6755 14.5956 15.3529 8.5264 15.3045Z M11.3567 16.2337C11.3465 16.229 11.3396 16.2222 11.3359 16.2132C11.3352 16.2114 11.3349 16.2094 11.335 16.2075C11.3351 16.2056 11.3356 16.2037 11.3366 16.202C11.3375 16.2003 11.3388 16.1988 11.3403 16.1976C11.3419 16.1964 11.3437 16.1956 11.3457 16.1951C13.6512 15.6674 15.6487 14.6058 17.338 13.0102C17.3683 12.9815 17.3959 12.9837 17.4208 13.0168C17.6918 13.3736 17.9748 13.7571 18.2016 14.1234C19.1336 15.6279 19.6617 17.2574 19.7857 19.0121C19.8106 19.3659 19.8184 19.6392 19.8091 19.832C19.7254 21.537 18.2985 22.9126 16.4998 22.9229C14.9072 22.9315 13.5071 21.845 13.2046 20.325C13.1333 19.9653 13.1525 19.4669 13.0946 19.0867C12.9071 17.9169 12.3355 16.9702 11.3797 16.2464C11.3754 16.2428 11.3678 16.2386 11.3567 16.2337Z M7.98752 22.874C6.63495 22.6386 5.5466 21.5882 5.30446 20.2814C5.27132 20.1026 5.25476 19.8301 5.25476 19.464C5.25447 18.0227 5.25419 16.5813 5.25391 15.1397C5.25391 15.1255 5.25929 15.1232 5.27005 15.1327C6.15449 15.919 7.08397 16.3993 8.29806 16.4793C8.29919 16.4795 8.40794 16.4831 8.62431 16.4899C10.205 16.5404 11.544 17.5764 11.8528 19.0813C12.3099 21.3064 10.2955 23.2756 7.98752 22.874Z"/></svg>',
    presets: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/></svg>',
  } as const;

  const items = [
    { key: "add", label: "New Node", run: actions.add },
    { key: "select", label: "Select Mode", run: actions.select },
    { key: "agent", label: "Agent", run: actions.agent },
    { key: "presets", label: "Presets", run: actions.presets },
  ] as const;

  for (const item of items) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "board-tool";
    button.dataset.tool = item.key;
    button.setAttribute("aria-label", item.label);
    button.title = item.run ? item.label : item.label + " (not connected)";
    button.innerHTML = icons[item.key]; // Trusted static SVG reference, never user input.
    if (item.key === "select") {
      button.classList.add("is-active");
      button.setAttribute("aria-pressed", "true");
    }
    if (item.run) button.addEventListener("click", item.run);
    else button.disabled = true;
    toolbar.append(button);
  }

  stage.append(toolbar);
  return () => toolbar.remove();
}
