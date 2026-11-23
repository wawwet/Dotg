import { renderCard, markCardSelected } from "./cards.js";
import { renderConnection, markConnectionSelected } from "./connections.js";
import { attachBoardInteraction } from "./interaction.js";
import { layoutGraph, type GraphLayout, type LayoutEngine } from "./layout.js";
import { BoardNavigation } from "./navigation.js";
import { BoardViewport, point } from "./viewport.js";

export interface BoardNode {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly kind?: string;
  readonly parentId?: string;
  readonly width?: number;
  readonly height?: number;
  readonly childrenCount?: number;
}
export interface BoardEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly kind?: string;
  readonly label?: string;
}
export interface BoardGraph {
  readonly nodes: readonly BoardNode[];
  readonly edges: readonly BoardEdge[];
}
export interface BoardOptions {
  readonly layout?: LayoutEngine;
  readonly onSelect?: (node: BoardNode | null) => void;
  readonly onNavigate?: (containerId: string | null) => void;
}
export interface BoardHandle {
  setGraph(graph: BoardGraph): void;
  select(id: string | null): void;
  go(id: string | null): void;
  up(): void;
  fit(): void;
  dispose(): void;
}

const NS = "http://www.w3.org/2000/svg";

/** Minimal conversion for existing Floorplan data; never owns Synapse or source data. */
export function fromFloorplan(input: unknown): BoardGraph {
  if (!input || typeof input !== "object") return { nodes: [], edges: [] };
  const data = input as {
    nodes?: Array<{ id: string; label: string; summary?: string; kind?: string; parent?: string }>;
    files?: Array<{ p: string; n?: string; name?: string; d?: string }>;
    links?: Array<{ a: string; b: string; k?: string }>;
  };
  const nodes: BoardNode[] = (data.nodes ?? []).filter(node => !!node.id).map(node => ({
    id: "n:" + node.id, label: node.label, description: node.summary,
    kind: node.kind ?? "module", ...(node.parent ? { parentId: "n:" + node.parent } : {}),
  }));
  for (const file of data.files ?? []) {
    if (!file.p) continue;
    nodes.push({
      id: "f:" + file.p, label: file.name || file.p.split("/").pop() || file.p,
      description: file.d, kind: "file",
      ...(file.n ? { parentId: "n:" + file.n } : {}),
    });
  }
  const nodeIds = new Set(nodes.map(node => node.id));
  const edges: BoardEdge[] = (data.links ?? []).flatMap((link, index) =>
    nodeIds.has(link.a) && nodeIds.has(link.b)
      ? [{ id: "e:" + index, source: link.a, target: link.b, kind: link.k }] : []);
  return { nodes, edges };
}

function control(text: string, title: string, click: () => void): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  element.title = title;
  element.setAttribute("aria-label", title);
  element.style.cssText = [
    "width:36px", "height:36px", "border:1px solid rgba(255,255,255,.1)",
    "border-radius:12px", "background:rgba(28,28,28,.88)",
    "color:#eaeaea", "font-size:19px", "cursor:pointer",
  ].join(";");
  element.addEventListener("click", click);
  return element;
}

function group(): SVGGElement {
  return document.createElementNS(NS, "g");
}

/** One SVG renderer. All camera motion is a CSS transform; ELK only runs on graph changes. */
export function mountBoard(
  container: HTMLElement,
  initialGraph: BoardGraph,
  options: BoardOptions = {},
): BoardHandle {
  let graph = initialGraph;
  let disposed = false;
  let generation = 0;
  let selection: string | null = null;
  let currentLayout: GraphLayout | null = null;
  const navigation = new BoardNavigation(graph);
  const cards = new Map<string, SVGForeignObjectElement>();
  const connections = new Map<string, SVGGElement>();

  const host = document.createElement("div");
  host.className = "dotg-floorplan-board";
  host.style.cssText = "position:relative;width:100%;height:100%;min-height:220px;overflow:hidden;background:#0f0f0f;color:#eee;touch-action:none";

  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", "Interactive board");
  svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab";
  const world = group(), edgeLayer = group(), cardLayer = group();
  world.append(edgeLayer, cardLayer);
  svg.append(world);
  host.append(svg);

  const breadcrumb = document.createElement("nav");
  breadcrumb.setAttribute("aria-label", "Board navigation");
  breadcrumb.style.cssText = "position:absolute;top:16px;left:16px;z-index:2;display:flex;align-items:center;gap:5px;max-width:calc(100% - 32px);overflow:auto;font:12px Inter,system-ui,sans-serif";
  host.append(breadcrumb);

  const toolbar = document.createElement("div");
  toolbar.style.cssText = "position:absolute;bottom:18px;right:18px;z-index:2;display:flex;gap:7px";
  host.append(toolbar);

  const camera = new BoardViewport(svg, world);
  const viewSize = () => ({ width: host.clientWidth, height: host.clientHeight });
  const fit = (): void => {
    if (!currentLayout) return;
    const { width, height } = viewSize();
    camera.fit(currentLayout.bounds, width, height);
  };
  toolbar.append(
    control("−", "Zoom out", () => camera.zoom(0.8, point(host.clientWidth / 2, host.clientHeight / 2))),
    control("+", "Zoom in", () => camera.zoom(1.25, point(host.clientWidth / 2, host.clientHeight / 2))),
    control("⊡", "Fit board", fit),
  );

  function updateSelection(): void {
    for (const [id, card] of cards) markCardSelected(card, selection === id);
    for (const [id, element] of connections) {
      const edge = navigation.project().edges.find(item => item.id === id);
      markConnectionSelected(element, !selection ||
        edge?.source === selection || edge?.target === selection);
    }
    options.onSelect?.(graph.nodes.find(node => node.id === selection) ?? null);
  }

  function select(id: string | null): void {
    if (id && !cards.has(id)) return;
    selection = id;
    updateSelection();
  }

  function renderBreadcrumbs(): void {
    breadcrumb.replaceChildren();
    const root = control("⌂", "Board overview", () => go(null));
    root.style.width = "32px";
    breadcrumb.append(root);
    for (const node of navigation.breadcrumbs()) {
      const separator = document.createElement("span");
      separator.textContent = "/";
      separator.style.color = "#6e6e6e";
      const button = control(node.label, "Open " + node.label, () => go(node.id));
      button.style.cssText += ";width:auto;max-width:180px;padding:0 12px;font-size:12px;text-overflow:ellipsis;overflow:hidden;white-space:nowrap";
      breadcrumb.append(separator, button);
    }
  }

  async function render(autofit = true): Promise<void> {
    const token = ++generation;
    const view = navigation.project();
    const layout = await layoutGraph(view.nodes, view.edges, options.layout);
    if (disposed || token !== generation) return;
    currentLayout = layout;
    cards.clear();
    connections.clear();
    const byNode = new Map(view.nodes.map(node => [node.id, node]));
    const byEdge = new Map(view.edges.map(edge => [edge.id, edge]));
    const edgeFragment = document.createDocumentFragment();
    for (const placement of layout.edges) {
      const edge = byEdge.get(placement.id);
      if (!edge) continue;
      const element = renderConnection(edge, placement);
      edgeFragment.append(element);
      connections.set(edge.id, element);
    }
    edgeLayer.replaceChildren(edgeFragment);
    const cardFragment = document.createDocumentFragment();
    for (const placement of layout.nodes) {
      const node = byNode.get(placement.id);
      if (!node) continue;
      const element = renderCard(node, placement);
      cards.set(node.id, element);
      cardFragment.append(element);
    }
    cardLayer.replaceChildren(cardFragment);
    renderBreadcrumbs();
    if (autofit) fit();
    updateSelection();
  }

  function go(id: string | null): void {
    if (id && !graph.nodes.some(node => node.id === id)) return;
    const changed = navigation.go(id);
    if (!changed) return;
    selection = null;
    options.onNavigate?.(navigation.current);
    void render();
  }

  function open(id: string): void {
    if (graph.nodes.some(node => node.parentId === id)) go(id);
    else select(id);
  }

  const detach = attachBoardInteraction(svg, camera, { select, open });
  const resize = typeof ResizeObserver !== "undefined"
    ? new ResizeObserver(() => {
        // Resize preserves the camera while a user is already interacting.
        if (!currentLayout || !Number.isFinite(camera.state.zoom)) fit();
      })
    : null;
  resize?.observe(host);
  container.replaceChildren(host);
  void render();

  return {
    setGraph(next): void {
      graph = next;
      navigation.setGraph(next);
      selection = null;
      void render();
    },
    select,
    go,
    up(): void { const parent = navigation.current; if (navigation.up()) {
      selection = null;
      options.onNavigate?.(navigation.current);
      void render();
    } else if (parent) go(null);
    },
    fit,
    dispose(): void {
      disposed = true;
      generation++;
      detach();
      resize?.disconnect();
      camera.dispose();
      host.remove();
    },
  };
}
