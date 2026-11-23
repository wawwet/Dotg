import "./board.css";
/**
 * Floorplan board renderer: a TypeScript port of the original SVG stage,
 * view projection, render lifecycle and selection. The template viewer.html is
 * the reference; this code does not replace its styling or invent a new UI.
 */
import { renderCard, textW } from "./cards.js";
import { renderConnection, markConnectionSelected, type EdgeElements } from "./connections.js";
import { attachBoardInteraction } from "./interaction.js";
import { layoutGraph, type GraphLayout, type LayoutEngine } from "./layout.js";
import { BoardNavigation, readHash, setHash } from "./navigation.js";
import {
  BoardViewport, bringIntoView, freeArea as calculateFreeArea,
  type FreeArea,
} from "./viewport.js";

export interface BoardNode {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly type?: "node" | "dir" | "file" | "module" | "route" | "symbol" | "connector";
  readonly kind?: string;
  readonly parentId?: string;
  readonly fileCount?: number;
  readonly childrenCount?: number;
  readonly endpointCount?: number;
  readonly recent?: "new" | "changed";
  readonly recentInside?: number;
  readonly hasNote?: boolean;
  readonly note?: { readonly n: number; readonly text: string };
  readonly method?: string;
  readonly path?: string;
  readonly connectorSide?: "in" | "out";
  readonly connectorEntity?: string;
  readonly isDefault?: boolean;
  readonly symbols?: readonly { readonly id: string; readonly line: number }[];
}
export interface BoardEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly kind?: string;
  readonly weight?: number;
  readonly names?: readonly string[];
  readonly calls?: ReadonlyArray<readonly [number | null, number?]>;
}
export interface BoardGraph {
  readonly nodes: readonly BoardNode[];
  readonly edges: readonly BoardEdge[];
  readonly title?: string;
  readonly summary?: string;
}
export interface BoardOptions {
  readonly layout: LayoutEngine;
  readonly onSelect?: (node: BoardNode | null) => void;
  readonly onNavigate?: (containerId: string) => void;
}
export interface BoardHandle {
  setGraph(graph: BoardGraph): void;
  select(id: string | null): void;
  go(id: string): void;
  up(): void;
  fit(animate?: boolean): void;
  dispose(): void;
}
interface FileData {
  p: string;
  n: string;
  name: string;
  d?: string;
  loc?: number;
  note?: string;
  s?: Array<[string, string, number, boolean?, string?]>;
}
interface RouteData {
  f: string;
  m: string;
  p: string;
  name: string;
  d?: string;
  h?: string;
}
interface FloorplanData {
  project?: { name?: string; summary?: string };
  nodes?: Array<{ id: string; label: string; parent?: string; summary?: string;
    kind?: string; stats?: { files?: number } }>;
  files?: FileData[];
  routes?: RouteData[];
  links?: Array<{ a: string; b: string; k: string; w?: number;
    names?: string[]; calls?: Array<[number | null, number?]> }>;
  recent?: { items?: Array<{ id: string; change?: string }> };
}

const GROUP_AT = 24; // original viewer.html 792
const dirname = (p: string): string => p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
function humanize(s: string): string {
  s = s.replace(/[_\-.]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * The source graph's node/file/route/symbol structure, including Floorplan's
 * 24-file directory grouping rule (viewer.html 789–822).
 */
export function fromFloorplan(input: unknown): BoardGraph {
  if (!input || typeof input !== "object") return { nodes: [], edges: [] };
  const g = input as FloorplanData;
  const rawNodes = g.nodes ?? [], files = g.files ?? [], routes = g.routes ?? [];
  const nodes: BoardNode[] = rawNodes.map(n => ({
    id: "n:" + n.id, label: n.label, type: "node", kind: n.kind,
    description: n.summary, fileCount: n.stats?.files ?? 0,
    parentId: n.parent ? "n:" + n.parent : "root",
  }));
  const filesByNode = new Map<string, FileData[]>();
  for (const f of files) {
    const list = filesByNode.get(f.n) ?? [];
    list.push(f);
    filesByNode.set(f.n, list);
  }
  const parents = new Map<string, string>();
  for (const [nid, list] of filesByNode) {
    const parent = "n:" + nid;
    if (list.length <= GROUP_AT) {
      for (const f of list) parents.set(f.p, parent);
      continue;
    }
    const dirs = list.map(f => dirname(f.p).split("/"));
    let common = dirs[0].slice();
    for (const dir of dirs) {
      let i = 0;
      while (i < common.length && dir[i] === common[i]) i++;
      common = common.slice(0, i);
    }
    const groups = new Map<string, FileData[]>();
    list.forEach((f, i) => {
      const seg = dirs[i][common.length];
      const key = seg === undefined ? "" : [...common, seg].join("/");
      const group = groups.get(key) ?? [];
      group.push(f);
      groups.set(key, group);
    });
    for (const [key, grouped] of groups) {
      if (!key || grouped.length < 2) {
        for (const f of grouped) parents.set(f.p, parent);
        continue;
      }
      const id = `d:${nid}|${key}`;
      nodes.push({
        id, type: "dir", label: humanize(key.split("/").pop() ?? ""),
        description: `${plural(grouped.length, "file")} in ${key}/`,
        parentId: parent, path: key + "/", fileCount: grouped.length,
      });
      for (const f of grouped) parents.set(f.p, id);
    }
  }
  const routeIndices = new Map<string, number[]>();
  routes.forEach((route, i) => {
    const list = routeIndices.get(route.f) ?? [];
    list.push(i);
    routeIndices.set(route.f, list);
  });
  for (const file of files) {
    const id = "f:" + file.p;
    const routeList = routeIndices.get(file.p) ?? [];
    const handlers = new Set(routeList.map(i => routes[i].h));
    const symbolRefs = (file.s ?? []).map((s, i) => ({
      id: `s:${file.p}#${i}`, line: s[2],
    }));
    nodes.push({
      id, type: "file", label: file.name, description: file.d,
      parentId: parents.get(file.p) ?? "n:" + file.n,
      endpointCount: routeList.length, hasNote: !!file.note,
      path: file.p, symbols: symbolRefs,
    });
    for (const i of routeList) {
      const route = routes[i];
      nodes.push({
        id: "r:" + i, type: "route", label: route.name, description: route.d,
        method: route.m, path: route.p, parentId: id,
      });
    }
    (file.s ?? []).forEach((s, i) => {
      if (handlers.has(s[0])) return;
      nodes.push({
        id: `s:${file.p}#${i}`, type: "symbol", label: s[0],
        kind: s[1], description: s[4] ?? "", path: `${file.p}:${s[2]}`,
        isDefault: !!s[3], parentId: id,
      });
    });
  }
  // viewer.html 837–840: recent ring on changed cards and a soft ring on ancestors.
  const byId = new Map(nodes.map(node => [node.id, node]));
  const modules = new Map<string, number>();
  for (const node of nodes) if (node.type === "node" && node.parentId)
    modules.set(node.parentId, (modules.get(node.parentId) ?? 0) + 1);
  const recent = new Map<string, "new" | "changed">();
  const inside = new Map<string, number>();
  for (const item of g.recent?.items ?? []) {
    if (!byId.has(item.id)) continue;
    recent.set(item.id, item.change === "new" ? "new" : "changed");
    let parent = byId.get(item.id)?.parentId;
    const seen = new Set<string>();
    while (parent && parent !== "root" && !seen.has(parent)) {
      seen.add(parent);
      inside.set(parent, (inside.get(parent) ?? 0) + 1);
      parent = byId.get(parent)?.parentId;
    }
  }
  const decorated = nodes.map(node => ({
    ...node,
    ...(node.type === "node" ? { childrenCount: modules.get(node.id) ?? 0 } : {}),
    ...(recent.has(node.id) ? { recent: recent.get(node.id)! } : {}),
    ...(inside.has(node.id) ? { recentInside: inside.get(node.id)! } : {}),
  }));
  const edges: BoardEdge[] = (g.links ?? []).map((link, i) => ({
    id: "l:" + i, source: link.a, target: link.b,
    kind: link.k, weight: link.w ?? 1,
    ...(link.names ? { names: link.names } : {}),
    ...(link.calls ? { calls: link.calls } : {}),
  }));
  return { nodes: decorated, edges, title: g.project?.name, summary: g.project?.summary };
}

function required<T extends Element>(root: ParentNode, selector: string): T {
  const result = root.querySelector<T>(selector);
  if (!result) throw new Error("Floorplan board requires the original viewer.html element: " + selector);
  return result;
}

/** Render into the EXISTING viewer.html stage and reuse its CSS/classes/controls. */
export function mountBoard(
  container: HTMLElement, initialGraph: BoardGraph, options: BoardOptions,
): BoardHandle {
  const boardHadClass = container.classList.contains("dotg-board");
  container.classList.add("dotg-board");
  const svg = required<SVGSVGElement>(container, "#svg");
  const vp = required<SVGGElement>(svg, "#viewport");
  const context = required<HTMLElement>(container, "#context");
  const crumbs = required<HTMLElement>(document, "#crumbs");
  const empty = required<HTMLElement>(container, "#empty");
  const loading = required<HTMLElement>(container, "#loading");
  const zoomIn = required<HTMLButtonElement>(container, "#z-in");
  const zoomOut = required<HTMLButtonElement>(container, "#z-out");
  const zoomFit = required<HTMLButtonElement>(container, "#z-fit");
  const upButton = required<HTMLButtonElement>(document, "#btn-up");
  const panel = document.querySelector<HTMLElement>("#panel");
  const ask = document.querySelector<HTMLElement>("#ask");
  const header = document.querySelector<HTMLElement>("header");

  let graph = initialGraph;
  const navigation = new BoardNavigation(graph);
  const initialHash = readHash(new Set(graph.nodes.map(node => node.id)));
  navigation.go(initialHash.v);
  const camera = new BoardViewport(svg, vp);
  let layout: GraphLayout | null = null;
  let selection: string | null = initialHash.s;
  let renderToken = 0, disposed = false;
  const cards = new Map<string, SVGGElement>();
  const connections = new Map<string, EdgeElements>();

  const area = (): FreeArea => {
    const r = svg.getBoundingClientRect();
    const phone = window.matchMedia("(max-width: 700px)").matches;
    return calculateFreeArea(
      r.width, r.height, header?.offsetHeight ?? 64,
      context.offsetHeight, panel?.offsetWidth ?? 0,
      panel?.offsetHeight ?? 0, ask?.offsetHeight ?? 0,
      !document.body.classList.contains("no-panel"), phone,
    );
  };

  function fit(animate = false): void {
    if (layout) camera.fit(layout.bounds, area(), animate);
  }

  function updateSelection(): void {
    svg.classList.remove("dim");
    for (const g of cards.values()) g.classList.remove("sel", "hl");
    for (const e of connections.values()) markConnectionSelected(e, false);
    if (!selection) { options.onSelect?.(null); return; }
    const card = cards.get(selection);
    const edge = connections.get(selection);
    if (!card && !edge) return;
    svg.classList.add("dim");
    if (card) {
      card.classList.add("sel", "hl");
      for (const e of connections.values()) {
        if (e.edge.source === selection || e.edge.target === selection) {
          markConnectionSelected(e, true);
          cards.get(e.edge.source === selection ? e.edge.target : e.edge.source)?.classList.add("hl");
        }
      }
    } else if (edge) {
      markConnectionSelected(edge, true);
      cards.get(edge.edge.source)?.classList.add("hl");
      cards.get(edge.edge.target)?.classList.add("hl");
    }
    options.onSelect?.(graph.nodes.find(n => n.id === selection) ?? null);
  }

  function select(id: string | null): void {
    if (id !== null && !cards.has(id) && !connections.has(id)) return;
    selection = id;
    setHash(navigation.current, id && graph.nodes.some(node => node.id === id) ? id : null);
    updateSelection();
    if (id && cards.has(id) && phone() && document.body.classList.contains("no-panel")) {
      document.body.classList.remove("no-panel");
      const child = layout?.nodes.find(n => n.id === id);
      if (child) camera.set(bringIntoView(camera.state, child, area()), true);
    }
  }

  function phone(): boolean {
    return window.matchMedia("(max-width: 700px)").matches;
  }

  function renderContext(): void {
    const node = graph.nodes.find(n => n.id === navigation.current);
    const title = node?.label ?? graph.title ?? "Overview";
    const detail = node?.description ?? graph.summary ?? "";
    context.replaceChildren();
    const kind = document.createElement("div");
    kind.className = "k";
    kind.textContent = navigation.current === "root" ? "Overview" : node?.kind ?? node?.type ?? "";
    const h1 = document.createElement("h1");
    h1.textContent = title;
    context.append(kind, h1);
    if (detail) {
      const p = document.createElement("p");
      p.className = "cd";
      p.textContent = detail;
      context.append(p);
    }
  }

  function renderCrumbs(): void {
    crumbs.replaceChildren();
    const path = [
      { id: "root", label: "Overview" },
      ...navigation.breadcrumbs().map(n => ({ id: n.id, label: n.label })),
    ];
    path.forEach((part, idx) => {
      if (idx) {
        const sep = document.createElement("span");
        sep.className = "sep";
        sep.textContent = "/";
        crumbs.append(sep);
      }
      const button = document.createElement("button");
      button.textContent = part.label;
      if (part.id === navigation.current) button.className = "cur";
      button.onclick = () => go(part.id);
      crumbs.append(button);
    });
    upButton.hidden = navigation.current === "root";
  }

  function draw(view: ReturnType<BoardNavigation["project"]>, positioned: GraphLayout): void {
    vp.replaceChildren();
    const ns = "http://www.w3.org/2000/svg";
    const make = (className = ""): SVGGElement => {
      const g = document.createElementNS(ns, "g");
      if (className) g.setAttribute("class", className);
      vp.appendChild(g);
      return g;
    };
    const gCols = make("cols");
    // viewer.html drawColumns (1209–1225): the three original "Used by / Inside / Uses" brackets.
    if (navigation.current !== "root" && view.nodes.some(n => n.type === "connector")
        && positioned.nodes.length) {
      const span = (items: typeof positioned.nodes): readonly [number, number] | null =>
        items.length ? [
          Math.min(...items.map(n => n.x)),
          Math.max(...items.map(n => n.x + n.width)),
        ] : null;
      const ins = positioned.nodes.filter(n => n.id.startsWith("x:in:"));
      const outs = positioned.nodes.filter(n => n.id.startsWith("x:out:"));
      const middle = positioned.nodes.filter(n => !n.id.startsWith("x:"));
      const y = Math.min(...positioned.nodes.map(n => n.y)) - 26;
      const current = graph.nodes.find(n => n.id === navigation.current);
      const columns: Array<readonly [readonly [number, number] | null, string]> = [
        [span(ins), "Used by"],
        [span(middle), "Inside " + (current?.label ?? graph.title ?? "")],
        [span(outs), "Uses"],
      ];
      for (const [range, label] of columns) {
        if (!range) continue;
        const [x0, x1] = range, cx = (x0 + x1) / 2;
        const half = Math.min(textW(label, 13, 500) / 2 + 10, (x1 - x0) / 2 - 12);
        const path = document.createElementNS(ns, "path");
        path.setAttribute("d", `M${x0},${y + 9} v-5 q0,-4 4,-4 H${cx - half} M${cx + half},${y} H${x1 - 4} q4,0 4,4 v5`);
        gCols.append(path);
        const caption = document.createElementNS(ns, "text");
        caption.setAttribute("x", String(cx));
        caption.setAttribute("y", String(y));
        caption.textContent = label;
        gCols.append(caption);
      }
    }
    const edgeLayer = make("edges");
    make(); // upstream flow-effects layer
    const cardLayer = make();
    const portLayer = make("edges");
    cards.clear();
    connections.clear();

    const byNode = new Map(view.nodes.map(node => [node.id, node]));
    const byEdge = new Map(view.edges.map(edge => [edge.id, edge]));
    for (const path of positioned.edges) {
      const edge = byEdge.get(path.id);
      if (!edge) continue;
      const elements = renderConnection(edge, path, edgeLayer, portLayer);
      elements.g.addEventListener("click", ev => {
        ev.stopPropagation();
        select(edge.id);
      });
      connections.set(edge.id, elements);
    }
    const order = positioned.nodes.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    const delay = new Map(order.map((child, i) => [child.id, Math.min(i * 18, 360)]));
    for (const child of positioned.nodes) {
      const node = byNode.get(child.id);
      if (!node) continue;
      const g = renderCard(node, child, delay.get(child.id));
      cardLayer.appendChild(g);
      cards.set(node.id, g);
    }
  }

  async function render(keepTransform = false): Promise<void> {
    const token = ++renderToken;
    const view = navigation.project();
    const loadingTimer = setTimeout(() => loading.classList.add("on"), 160);
    let result: GraphLayout;
    try { result = await layoutGraph(view.nodes, view.edges, options.layout); }
    catch (e) {
      clearTimeout(loadingTimer);
      loading.classList.remove("on");
      empty.hidden = false;
      empty.textContent = "Layout failed: " + (e instanceof Error ? e.message : String(e));
      return;
    }
    clearTimeout(loadingTimer);
    loading.classList.remove("on");
    if (disposed || token !== renderToken) return;
    layout = result;
    draw(view, result);
    renderContext();
    renderCrumbs();
    empty.hidden = view.nodes.length > 0;
    empty.textContent = view.nodes.length ? "" : "Nothing inside.";
    if (!keepTransform) fit(false);
    updateSelection();
  }

  function go(id: string): void {
    const changed = navigation.go(id);
    if (!changed) return;
    selection = null;
    options.onNavigate?.(navigation.current);
    setHash(navigation.current, null);
    void render();
  }

  function open(id: string): void {
    if (id.startsWith("x:")) {
      const target = id.replace(/^x:(in|out):/, "");
      const node = graph.nodes.find(n => n.id === target);
      if (node) {
        go(node.parentId ?? "root");
        select(node.id);
      }
      return;
    }
    if (id.startsWith("n:") || id.startsWith("d:") || id.startsWith("f:")) {
      if (graph.nodes.some(n => n.parentId === id)) {
        go(id);
        return;
      }
    }
    select(id);
  }

  function up(): void {
    const from = navigation.current;
    if (navigation.up()) {
      selection = from;
      options.onNavigate?.(navigation.current);
      setHash(navigation.current, from);
      void render();
    }
  }

  const popState = (): void => {
    const current = readHash(new Set(graph.nodes.map(node => node.id)));
    navigation.go(current.v);
    selection = current.s;
    void render();
  };
  window.addEventListener("popstate", popState);
  const detach = attachBoardInteraction(svg, camera, { select, open, fit: () => fit(false) });
  const buttons = {
    plus: () => camera.zoom(1.25),
    minus: () => camera.zoom(0.8),
    fit: () => fit(true),
    up,
  };
  zoomIn.addEventListener("click", buttons.plus);
  zoomOut.addEventListener("click", buttons.minus);
  zoomFit.addEventListener("click", buttons.fit);
  upButton.addEventListener("click", buttons.up);
  void render();

  return {
    setGraph(next): void { graph = next; navigation.setGraph(next); selection = null; void render(); },
    select, go, up, fit,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      renderToken++;
      detach();
      window.removeEventListener("popstate", popState);
      zoomIn.removeEventListener("click", buttons.plus);
      zoomOut.removeEventListener("click", buttons.minus);
      zoomFit.removeEventListener("click", buttons.fit);
      upButton.removeEventListener("click", buttons.up);
      camera.dispose();
      vp.replaceChildren();
      if (!boardHadClass) container.classList.remove("dotg-board");
    },
  };
}
