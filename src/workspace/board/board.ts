import "./board.css";
/**
 * Floorplan board renderer: a TypeScript port of the original SVG stage,
 * view projection, render lifecycle and selection. The template viewer.html is
 * the reference; this code does not replace its styling or invent a new UI.
 */
import { renderConnection, updateConnectionPlacement, markConnectionSelected, roundedPath, type EdgeElements } from "./connections.js";
import { attachBoardInteraction, type DragPhase } from "./interaction.js";
import {
  applyPositions, layoutGraph, routeEdge, resizedNode,
  type ConnectionRouter, type GraphLayout, type PlacedNode, type NodeMeasure,
} from "./layout.js";
import { BoardNavigation, readHash, setHash } from "./navigation.js";
import { mountDock, type BoardAssetKind } from "../ui/dock.js";
import {
  BoardViewport, freeArea as calculateFreeArea, bringIntoView,
  type FreeArea, type Point,
} from "./viewport.js";

export interface BoardNode {
  readonly id: string;
  readonly label: string;
  /** Position in unscaled canvas coordinates. */
  readonly x?: number;
  readonly y?: number;
  /** Optional explicit size, shared by cards, images, frames and other node renderers. */
  readonly width?: number;
  readonly height?: number;
  readonly description?: string;
  /** Presentation-only references/content; file bytes and identity stay in Library. */
  readonly asset?: {
    readonly src?: string;
    readonly sources?: readonly string[];
    readonly text?: string;
    readonly value?: number;
    readonly color?: string;
    readonly fileName?: string;
    readonly sourceUnitId?: string;
    readonly sourceUnitIds?: readonly string[];
  };
  readonly type?: "node" | "dir" | "file" | "module" | "route" | "symbol" | "connector" | "image" | "frame" | "shape";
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
  readonly metaLinkId?:string;
  readonly sourceHandle?:string;
  readonly targetHandle?:string;
  readonly order?:string;
}
export interface BoardGraph {
  readonly nodes: readonly BoardNode[];
  readonly edges: readonly BoardEdge[];
  readonly title?: string;
  readonly summary?: string;
}
export interface BoardPresentation {
  /** All card-specific size, markup and icon choices belong to the caller. */
  readonly measure: NodeMeasure;
  readonly render: (node: BoardNode, placement: PlacedNode, delayMs: number) => SVGGElement;
  readonly textWidth: (label: string, px: number, weight: number) => number;
  readonly iconMarkup: (kind: string) => string;
  /** Opt in only for Floorplan file/route/symbol navigation compatibility. */
  readonly floorplan?: boolean;
}
export interface BoardOptions {
  readonly presentation?: BoardPresentation;
  /** Optional asynchronous view-only geometry; free placement remains the default. */
  readonly arrange?: (nodes:readonly BoardNode[],edges:readonly BoardEdge[],measure:NodeMeasure)=>Promise<GraphLayout>;
  readonly readOnlyGeometry?: boolean;
  /** Allow placement edits without enabling card resizing or semantic writes. */
  readonly allowMove?: boolean;
  /** Optional visual routing for typed sockets, shared by layout and drag. */
  readonly routeConnection?: ConnectionRouter;
  readonly toolbar?: boolean;
  readonly onEdgeSelect?: (edge:BoardEdge)=>void;
  readonly onAsk?: (id:string)=>void;
  readonly onSearch?: ()=>void;
  /** Host persists only committed positions, via its existing Formation layer. */
  readonly onMove?: (node: BoardNode, position: Point) => void;
  /** Called once on drop, with the committed world-space dimensions. */
  readonly onResize?: (node: BoardNode, size: { width: number; height: number }) => void;
  readonly onSelect?: (node: BoardNode | null) => void;
  readonly onNavigate?: (containerId: string) => void;
  /** Host receives the selected asset kind and creates it through Formation. */
  readonly onAdd?: (kind: BoardAssetKind, position: Point) => void;
  readonly canAdd?: (kind: BoardAssetKind) => boolean;
  /** The existing agent and preset surfaces belong to the host. */
  readonly onAgent?: () => void;
  readonly onPresets?: () => void;
}
export interface BoardHandle {
  setGraph(graph: BoardGraph): void;
  /** Switch only visual presentation: no new graph, resource or execution owner. */
  setPresentation(presentation: BoardPresentation): void;
  select(id: string | null): void;
  reveal(id:string):void;
  setTechnical(on:boolean):void;
  setConnectionVisible(kind:string,on:boolean):void;
  go(id: string): void;
  up(): void;
  fit(animate?: boolean): void;
  focusSelection():void;
  showFlowStep(from:string,to?:string):void;
  clearFlow():void;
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
    names?: string[]; calls?: Array<[number | null, number?]>; metaLinkId?:string; sourceHandle?:string; targetHandle?:string; order?:string }>;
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
    id: link.metaLinkId?"meta:"+link.metaLinkId:"l:" + i, source: link.a, target: link.b,
    ...(link.metaLinkId?{metaLinkId:link.metaLinkId,sourceHandle:link.sourceHandle,targetHandle:link.targetHandle,order:link.order}:{}),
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
  container: HTMLElement, initialGraph: BoardGraph, options: BoardOptions = {},
): BoardHandle {
  const boardHadClass = container.classList.contains("dotg-board");
  container.classList.add("dotg-board");
  const svg = required<SVGSVGElement>(container, "#svg");
  const vp = required<SVGGElement>(svg, "#viewport");
  const context = required<HTMLElement>(container, "#context");
  const crumbs = required<HTMLElement>(container, "#crumbs");
  const empty = required<HTMLElement>(container, "#empty");
  const loading = required<HTMLElement>(container, "#loading");
  const zoomIn = required<HTMLButtonElement>(container, "#z-in");
  const zoomOut = required<HTMLButtonElement>(container, "#z-out");
  const zoomFit = required<HTMLButtonElement>(container, "#z-fit");
  const upButton = required<HTMLButtonElement>(container, "#btn-up");
  const stage = required<HTMLElement>(container, "#stage");
  const tooltip = required<HTMLElement>(container, "#tooltip");
  const ctxMenu = required<HTMLElement>(container, "#ctxmenu");
  const panel = document.querySelector<HTMLElement>("#panel");
  const ask = document.querySelector<HTMLElement>("#ask");
  const header = container.querySelector<HTMLElement>("header");

  let graph = initialGraph;
  // View-local coordinates only. Neither resources nor Synapse links are changed.
  const manualPositions = new Map<string, Point>();
  const routeConnection: ConnectionRouter = (edge, positions) =>
    options.routeConnection?.(edge, positions) ?? routeEdge(edge, positions);
  let presentation = options.presentation;
  const navigation = new BoardNavigation(graph, presentation?.floorplan === true);
  const initialHash = readHash(new Set(graph.nodes.map(node => node.id)));
  navigation.go(initialHash.v);
  // An exact concentric quarter-arc follows the selection's lower-right
  // rounded corner. Both share one center; only a 3px screen-space gap
  // separates them at any zoom level.
  const cornerBrace = (radius: number, k: number): string => {
    const center = (1 - radius) * k;
    const edge = k + 3;
    const outerRadius = radius * k + 3;
    return `M${center - 6},${edge} H${center} A${outerRadius},${outerRadius} 0 0 0 ${edge},${center} V${center - 6}`;
  };
  let activeGrip: SVGGElement | null = null;
  let activeGripCorner: SVGPathElement | null = null;
  let activeGripHit: SVGPathElement | null = null;
  let activeGripRadius = 0;
  const camera = new BoardViewport(svg, vp, transform => {
    activeGrip?.setAttribute("transform", `scale(${1 / transform.k})`);
    const path = cornerBrace(activeGripRadius, transform.k);
    activeGripCorner?.setAttribute("d", path);
    activeGripHit?.setAttribute("d", path);
  });
  let layout: GraphLayout | null = null;
  let selection: string | null = initialHash.s;
  let disposed = false;
  let renderGeneration = 0;
  const cards = new Map<string, SVGGElement>();
  const contentLayers = new Map<string, SVGGElement>();
  const naturalSizes = new Map<string, { width: number; height: number }>();
  const connections = new Map<string, EdgeElements>();
  let selectionLayer: SVGGElement | null = null;
  let effectsLayer:SVGGElement|null=null;
  let flowPair:{from:string;to?:string}|undefined;

  // viewer.html 1228–1246: mouse-only tooltips, 420ms card delay,
  // clamped placement and no injected HTML.
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  let pointerIsTouch = false;
  let contextExpanded = false;
  const onPointer = (ev: PointerEvent): void => { pointerIsTouch = ev.pointerType === "touch"; };
  container.addEventListener("pointerdown", onPointer, { capture: true, passive: true });
  container.addEventListener("pointermove", onPointer, { capture: true, passive: true });

  function hideTip(): void {
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = null;
    tooltip.hidden = true;
  }


  // Original Floorplan viewer.html 1263–1320: scoped board context menu.
  // The preview includes only board navigation and copy actions, never
  // the source project's Ask/Inspector/Editor commands.
  type MenuOption =
    | { readonly title: string }
    | { readonly separator: true }
    | { readonly label: string; readonly icon: string; readonly hint?: string; readonly run: () => void };

  function closeMenu(): void { ctxMenu.hidden = true; }

  function openMenu(ev: MouseEvent, menuOptions: readonly MenuOption[]): void {
    ev.preventDefault();
    ev.stopPropagation();
    hideTip();
    ctxMenu.replaceChildren();
    for (const option of menuOptions) {
      if ("separator" in option) {
        const hr = document.createElement("div");
        hr.className = "mi-sep";
        ctxMenu.append(hr);
      } else if ("title" in option) {
        const title = document.createElement("div");
        title.className = "mi-title";
        title.textContent = option.title;
        ctxMenu.append(title);
      } else {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "mi";
        // Icon markup comes only from the original static SVG icon table.
        button.innerHTML = presentation?.iconMarkup(option.icon) ?? "";
        const label = document.createElement("span");
        label.textContent = option.label;
        button.append(label);
        if (option.hint) {
          const hint = document.createElement("span");
          hint.className = "hint";
          hint.textContent = option.hint;
          button.append(hint);
        }
        button.onclick = () => { closeMenu(); option.run(); };
        ctxMenu.append(button);
      }
    }
    ctxMenu.hidden = false;
    const w = ctxMenu.offsetWidth, h = ctxMenu.offsetHeight;
    const x = Math.min(ev.clientX, innerWidth - w - 8);
    const y = Math.min(ev.clientY, innerHeight - h - 8);
    ctxMenu.style.left = Math.max(8, x) + "px";
    ctxMenu.style.top = Math.max(8, y) + "px";
    ctxMenu.style.transformOrigin = (ev.clientX - x) + "px " + (ev.clientY - y) + "px";
  }

  function copy(value: string): void {
    void navigator.clipboard?.writeText(value).catch(() => {});
  }

  function canvasMenu(ev: MouseEvent): void {
    const items: MenuOption[] = [{ label: "Fit to screen", icon: "fit", hint: "F", run: () => fit(true) }];
    if (navigation.current !== "root") {
      items.push({ label: "Up one level", icon: "left", hint: "⌫", run: up });
      items.push({ label: "Back to overview", icon: "home", run: () => go("root") });
    }
    if(options.onAsk)items.push({label:"Ask about this view",icon:"feature",run:()=>options.onAsk?.(navigation.current)});
    if(options.onSearch)items.push({label:"Search",icon:"search",run:options.onSearch});
    openMenu(ev, items);
  }

  function cardMenu(ev: MouseEvent, node: BoardNode): void {
    const items: MenuOption[] = [{ title: node.label }];
    if (graph.nodes.some(item => item.parentId === node.id)) {
      items.push({ label: "Open", icon: "drill", hint: "2×click", run: () => open(node.id) });
    }
    if (node.path) items.push({ label: "Copy path", icon: "copy", run: () => copy(node.path!) });
    items.push({ label: "Copy name", icon: "copy", run: () => copy(node.label) });
    if(options.onAsk)items.push({label:"Ask about this",icon:"feature",run:()=>options.onAsk?.(node.id)});
    items.push({label:"Show details",icon:"feature",run:()=>select(node.id)});
    openMenu(ev, items);
  }

  function edgeMenu(ev: MouseEvent, edge: BoardEdge, source: string, target: string): void {
    openMenu(ev, [
      { title: source + " → " + target },
      { label: "Go to " + source, icon: "left", run: () => select(edge.source) },
      { label: "Go to " + target, icon: "right", run: () => select(edge.target) },
    ]);
  }

  const onOutsideMenu = (ev: PointerEvent): void => {
    if (!ctxMenu.hidden && !ctxMenu.contains(ev.target as Node)) closeMenu();
  };
  const onWindowBlur = (): void => closeMenu();

  function moveTip(ev: MouseEvent): void {
    if (tooltip.hidden) return;
    const r = stage.getBoundingClientRect();
    let x = ev.clientX - r.left + 18, y = ev.clientY - r.top + 18;
    if (x + tooltip.offsetWidth + 12 > r.width) x = ev.clientX - r.left - tooltip.offsetWidth - 14;
    if (y + tooltip.offsetHeight + 12 > r.height) y = ev.clientY - r.top - tooltip.offsetHeight - 14;
    tooltip.style.left = Math.max(8, x) + "px";
    tooltip.style.top = Math.max(8, y) + "px";
  }

  function showTip(ev: MouseEvent, title: string, desc?: string, path?: string): void {
    if (disposed || pointerIsTouch || svg.classList.contains("panning")) return;
    if (hoverTimer) clearTimeout(hoverTimer);
    hoverTimer = null;
    const heading = document.createElement("div");
    heading.className = "tt";
    heading.textContent = title;
    const children: HTMLElement[] = [heading];
    if (desc) {
      const description = document.createElement("div");
      description.className = "td";
      description.textContent = desc;
      children.push(description);
    }
    if (path) {
      const details = document.createElement("div");
      details.className = "tp";
      details.textContent = path;
      children.push(details);
    }
    tooltip.replaceChildren(...children);
    tooltip.hidden = false;
    moveTip(ev);
  }

  function hover(g: SVGElement, title: string, desc?: string, path?: string, delayed = true): void {
    g.addEventListener("mouseenter", ev => {
      hideTip();
      if (pointerIsTouch) return;
      if (delayed) hoverTimer = setTimeout(() => showTip(ev, title, desc, path), 420);
      else showTip(ev, title, desc, path);
    });
    g.addEventListener("mousemove", moveTip);
    g.addEventListener("mouseleave", hideTip);
  }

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

  function focusSelection():void{
    const node=layout?.nodes.find(n=>n.id===selection);
    if(node)camera.set(bringIntoView(camera.state,node,area()),true);
  }
  function flowChain(id:string):string[]{
    const chain:string[]=[];const seen=new Set<string>();
    while(id!=="root"&&!seen.has(id)){seen.add(id);chain.push(id);id=graph.nodes.find(n=>n.id===id)?.parentId??"root";}
    return [...chain,"root"];
  }
  function flowCard(id:string){return flowChain(id).find(x=>cards.has(x)||cards.has("m:"+x.slice(2)))??[...cards.keys()].find(x=>x==="x:in:"+id||x==="x:out:"+id);}
  function highlightFlow():void{
    effectsLayer?.replaceChildren();
    if(!flowPair||!effectsLayer||!layout)return;
    const visible=(id:string)=>{const key=flowCard(id);return key&&(!cards.has(key)&&cards.has("m:"+key.slice(2))?"m:"+key.slice(2):key);};
    const a=visible(flowPair.from),b=flowPair.to?visible(flowPair.to):undefined;
    svg.classList.toggle("dim",!!a);
    for(const [id,g] of cards){const card=g.querySelector(".node");card?.classList.toggle("hl",id===a||id===b);card?.classList.toggle("sel",id===a);}
    for(const e of connections.values())markConnectionSelected(e,false);
    if(!a||!b||a===b)return;
    const link=[...connections.values()].find(e=>(e.edge.source===a&&e.edge.target===b)||(e.edge.source===b&&e.edge.target===a));
    let d=link?.d;const reverse=link?.edge.source===b;
    const ns="http://www.w3.org/2000/svg";
    if(link)markConnectionSelected(link,true);
    if(!d){
      const A=layout.nodes.find(n=>n.id===a),B=layout.nodes.find(n=>n.id===b);if(!A||!B)return;
      const x1=A.x+A.width,y1=A.y+A.height/2,x2=B.x,y2=B.y+B.height/2,mx=(x1+x2)/2;
      d=roundedPath([{x:x1,y:y1},{x:mx,y:y1},{x:mx,y:y2},{x:x2,y:y2}]);
      const trace=document.createElementNS(ns,"path");trace.setAttribute("class","flowlink flowfx");trace.setAttribute("d",d);effectsLayer.append(trace);
    }
    if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    const dot=document.createElementNS(ns,"circle");dot.setAttribute("class","pulse flowfx");dot.setAttribute("r","4.5");
    const anim=document.createElementNS(ns,"animateMotion");for(const [k,v] of Object.entries({dur:"1.5s",repeatCount:"indefinite",path:d,keyPoints:reverse?"1;0":"0;1",keyTimes:"0;1",calcMode:"linear"}))anim.setAttribute(k,v);
    dot.append(anim);effectsLayer.append(dot);
  }
  function showFlowStep(from:string,to?:string):void{
    if(!options.readOnlyGeometry||!graph.nodes.some(n=>n.id===from))return;
    const a=flowChain(from),b=to?flowChain(to):[];
    if(from.startsWith("s:")||to?.startsWith("s:"))navigation.setTechnical(true);
    const common=a.find(id=>b.includes(id))??a[1]??"root";
    const target=common===from||common===to?(flowChain(common)[1]??"root"):common;
    flowPair={from,to};selection=null;
    if(navigation.go(target))options.onNavigate?.(navigation.current);
    setHash(navigation.current,null);render();
  }
  function clearFlow():void{if(!flowPair)return;flowPair=undefined;effectsLayer?.replaceChildren();updateSelection();}
  function showSelectionFrame(placement?: PlacedNode): void {
    if (!selectionLayer) return;
    activeGrip = null;
    activeGripCorner = null;
    activeGripHit = null;
    selectionLayer.replaceChildren();
    if(options.readOnlyGeometry) return;
    const node = placement ?? layout?.nodes.find(item => item.id === selection);
    if (!node || !selection || !cards.has(selection)) return;
    const ns = "http://www.w3.org/2000/svg";
    const frame = document.createElementNS(ns, "g");
    frame.setAttribute("class", "board-selection");
    frame.setAttribute("transform", `translate(${node.x},${node.y})`);
    const outline = document.createElementNS(ns, "rect");
    outline.setAttribute("class", "board-selection-outline");
    outline.setAttribute("x", "-1");
    outline.setAttribute("y", "-1");
    outline.setAttribute("width", String(node.width + 2));
    outline.setAttribute("height", String(node.height + 2));
    const radius = Math.min(20, node.width / 8, node.height / 8);
    outline.setAttribute("rx", String(radius));
    frame.append(outline);
    // Match the outline radius exactly and hug the same corner. The brace
    // remains a resize target, not a second selection frame or an extra tool.
    const anchor = document.createElementNS(ns, "g");
    anchor.setAttribute("transform", `translate(${node.width},${node.height})`);
    const grip = document.createElementNS(ns, "g");
    grip.setAttribute("class", "board-resize");
    grip.dataset.boardResize = selection;
    grip.setAttribute("transform", `scale(${1 / camera.state.k})`);
    const corner = document.createElementNS(ns, "path");
    corner.setAttribute("class", "board-resize-corner");
    corner.setAttribute("d", cornerBrace(radius, camera.state.k));
    const hit = document.createElementNS(ns, "path");
    hit.setAttribute("class", "board-resize-hit");
    hit.setAttribute("d", cornerBrace(radius, camera.state.k));
    grip.append(corner, hit);
    anchor.append(grip);
    frame.append(anchor);
    activeGrip = grip;
    activeGripCorner = corner;
    activeGripHit = hit;
    activeGripRadius = radius;
    selectionLayer.append(frame);
  }

  function updateSelection(): void {
    svg.classList.remove("dim");
    for (const g of cards.values()) {g.classList.remove("sel", "hl", "board-selected");g.querySelector(".node")?.classList.remove("sel","hl");}
    for (const e of connections.values()) markConnectionSelected(e, false);
    showSelectionFrame();
    if (!selection) { options.onSelect?.(null); return; }
    const card = cards.get(selection);
    const edge = connections.get(selection);
    if (!card && !edge) { options.onSelect?.(null); return; }
    // A card uses the single universal frame, not Floorplan's legacy halo.
    if (card) {
      card.classList.add("board-selected");
      if(options.readOnlyGeometry) card.querySelector(".node")?.classList.add("sel","hl");
      for (const e of connections.values()) {
        if (e.edge.source === selection || e.edge.target === selection)
          markConnectionSelected(e, true);
      }
    } else if (edge) {
      markConnectionSelected(edge, true);
      if(options.onEdgeSelect){options.onEdgeSelect(edge.edge);return;}
    }
    const selectedId=selection.replace(/^x:(in|out):/,"").replace(/^m:/,"f:");
    options.onSelect?.(graph.nodes.find(n => n.id === selectedId) ?? null);
  }

  function select(id: string | null): void {
    if (id !== null && !cards.has(id) && !connections.has(id)) return;
    hideTip();
    closeMenu();
    flowPair=undefined;effectsLayer?.replaceChildren();
    selection = id;
    setHash(navigation.current, id && graph.nodes.some(node => node.id === id) ? id : null);
    updateSelection();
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
      p.id = "ctx-desc";
      p.textContent = detail;
      context.append(p);
      const more = document.createElement("button");
      more.type = "button";
      more.className = "ctx-more";
      more.setAttribute("aria-controls", "ctx-desc");
      more.onclick = () => { contextExpanded = !contextExpanded; foldContext(); };
      context.append(more);
      foldContext();
    }
  }

  // Original viewer.html 1541–1554: mobile/short-viewport description folding.
  function foldContext(): void {
    const p = context.querySelector<HTMLElement>(".cd");
    const more = context.querySelector<HTMLButtonElement>(".ctx-more");
    if (!p || !more) return;
    const compact = window.matchMedia("(max-width: 700px), (min-width: 701px) and (max-height: 760px)").matches;
    context.classList.toggle("folded", compact && !contextExpanded);
    const hasMore = compact && p.scrollHeight > p.clientHeight + 1;
    more.hidden = !hasMore && !contextExpanded;
    more.textContent = contextExpanded ? "Less" : "More";
    more.setAttribute("aria-expanded", String(contextExpanded));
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
    hideTip();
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
        const half = Math.min((presentation?.textWidth(label, 13, 500) ?? 0) / 2 + 10, (x1 - x0) / 2 - 12);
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
    effectsLayer=make(); // transient walkthrough effects only
    const cardLayer = make();
    const portLayer = make("edges");
    selectionLayer = make("board-selection-layer");
    cards.clear();
    contentLayers.clear();
    naturalSizes.clear();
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
      const origin = byNode.get(edge.source)?.label ?? edge.source;
      const target = byNode.get(edge.target)?.label ?? edge.target;
      const weight = edge.weight ?? 1;
      hover(elements.g, origin + " → " + target,
        (edge.kind ?? "import") + " · " + weight + (weight === 1 ? " connection" : " connections"),
        edge.names?.join(", "), false);
      elements.g.addEventListener("contextmenu", ev => edgeMenu(ev, edge, origin, target));
      connections.set(edge.id, elements);
    }
    const order = positioned.nodes.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    const delay = new Map(order.map((child, i) => [child.id, Math.min(i * 18, 360)]));
    // Native card dimensions are independent of the element's resizable bounds.
    // Board wraps whatever SVG group the feature provides, including images/frames.
    const degree = new Map<string, number>();
    for (const edge of view.edges) {
      degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
      degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
    }
    for (const child of positioned.nodes) {
      const node = byNode.get(child.id);
      if (!node) continue;
      if (!presentation) throw new Error("Board: presentation required for elements");
      const intrinsic = presentation.measure(node, degree.get(node.id) ?? 0);
      const original = presentation.render(node, {
        ...child, x: 0, y: 0, width: intrinsic.width, height: intrinsic.height,
      }, delay.get(child.id) ?? 0);
      const element = document.createElementNS(ns, "g");
      element.setAttribute("class", "board-element");
      element.dataset.boardId = node.id;
      element.setAttribute("transform", `translate(${child.x},${child.y})`);
      const content = document.createElementNS(ns, "g");
      content.setAttribute("class", "board-element-content");
      content.setAttribute("transform",
        `scale(${child.width / intrinsic.width},${child.height / intrinsic.height})`);
      content.append(original);
      element.append(content);
      cardLayer.append(element);
      hover(element, node.label, node.description || node.kind || node.type, node.path);
      element.addEventListener("contextmenu", ev => cardMenu(ev, node));
      cards.set(node.id, element);
      contentLayers.set(node.id, content);
      naturalSizes.set(node.id, intrinsic);
    }
  }

  function render(): void {
    if (disposed) return;
    const generation=++renderGeneration;
    const view = navigation.project();
    loading.classList.remove("on");
    if (!view.nodes.length) {
      hideTip();
      vp.replaceChildren();
      cards.clear();
      contentLayers.clear();
      naturalSizes.clear();
      connections.clear();
      selectionLayer = null;
      activeGrip = null;
      activeGripCorner = null;
      activeGripHit = null;
      layout = null;
      empty.hidden = true;
      context.replaceChildren();
      context.style.display = "none";
      crumbs.replaceChildren();
      upButton.hidden = true;
      svg.classList.remove("dim");
      return;
    }
    if (!presentation) {
      empty.hidden = false;
      empty.textContent = "Board: no card presentation supplied.";
      return;
    }
    try {
      const commit=(next:GraphLayout)=>{
        if(disposed||generation!==renderGeneration)return;
        const placed = options.arrange && manualPositions.size
          ? applyPositions(next, view.edges, manualPositions, routeConnection) : next;
        layout = placed;
        draw(view, placed);
        context.style.removeProperty("display");
        renderContext();
        renderCrumbs();
        empty.hidden = true;
        loading.classList.remove("on");
        updateSelection();
        if (options.arrange && !manualPositions.size) fit(false);
        highlightFlow();
      };
      if(options.arrange){loading.classList.add("on");void options.arrange(view.nodes,view.edges,presentation.measure).then(commit).catch(error=>{
        if(disposed||generation!==renderGeneration)return;
        loading.classList.remove("on");empty.hidden=false;empty.textContent="Geometry failed: "+String(error);
      });}else commit(layoutGraph(view.nodes,view.edges,presentation.measure));
    } catch (error) {
      empty.hidden = false;
      empty.textContent = "Geometry failed: " + (error instanceof Error ? error.message : String(error));
    }
  }

  /** Move or resize just this element; neither action adjusts neighbors. */
  function updateElementGeometry(id: string, next: PlacedNode): void {
    const element = cards.get(id), content = contentLayers.get(id);
    const intrinsic = naturalSizes.get(id);
    if (!element || !content || !intrinsic || !layout) return;
    element.setAttribute("transform", `translate(${next.x},${next.y})`);
    content.setAttribute("transform",
      `scale(${next.width / intrinsic.width},${next.height / intrinsic.height})`);
    if (selection === id) showSelectionFrame(next);
    const positions = new Map(layout.nodes.map(node => [node.id, node] as const));
    positions.set(id, next);
    for (const edge of connections.values()) {
      if (edge.edge.source !== id && edge.edge.target !== id) continue;
      const route = routeConnection(edge.edge, positions);
      if (route) updateConnectionPlacement(edge, route);
    }
  }

  function commitGeometry(id: string, next: PlacedNode, operation: "move" | "resize"): void {
    if (options.arrange && operation === "move" && layout) {
      const point = { x: next.x, y: next.y };
      manualPositions.set(id, point);
      layout = applyPositions(layout, navigation.project().edges, new Map([[id, point]]), routeConnection);
      const node = graph.nodes.find(item => item.id === id);
      if (node) options.onMove?.(node, point);
      return;
    }
    graph = { ...graph, nodes: graph.nodes.map(node => node.id === id
      ? { ...node, x: next.x, y: next.y, width: next.width, height: next.height }
      : node) };
    navigation.setGraph(graph);
    const view = navigation.project();
    layout = layoutGraph(view.nodes, view.edges, presentation!.measure);
    const committed = graph.nodes.find(node => node.id === id);
    if (!committed) return;
    if (operation === "move") options.onMove?.(committed, { x: next.x, y: next.y });
    else options.onResize?.(committed, { width: next.width, height: next.height });
  }

  function moveNode(id: string, delta: Point, phase: DragPhase): void {
    if (!layout || !cards.has(id)) return;
    const original = layout.nodes.find(node => node.id === id);
    if (!original) return;
    const next = phase === "cancel"
      ? original : { ...original, x: original.x + delta.x, y: original.y + delta.y };
    updateElementGeometry(id, next);
    if (phase === "commit" && (next.x !== original.x || next.y !== original.y))
      commitGeometry(id, next, "move");
  }

  function resizeNode(id: string, delta: Point, phase: DragPhase): void {
    if (options.readOnlyGeometry || !layout || !cards.has(id) || selection !== id) return;
    const original = layout.nodes.find(node => node.id === id);
    if (!original) return;
    // A single bottom-right grip keeps the opposite corner anchored.
    const next = phase === "cancel" ? original : resizedNode(original, delta);
    updateElementGeometry(id, next);
    if (phase === "commit" &&
        (next.width !== original.width || next.height !== original.height))
      commitGeometry(id, next, "resize");
  }

  function go(id: string): void {
    hideTip();
    closeMenu();
    const changed = navigation.go(id);
    if (!changed) return;
    flowPair=undefined;effectsLayer?.replaceChildren();
    selection = null;
    options.onNavigate?.(navigation.current);
    setHash(navigation.current, null);
    render();
  }

  function reveal(id:string):void {
    const node=graph.nodes.find(n=>n.id===id);if(!node)return;
    if(id.startsWith("s:"))navigation.setTechnical(true);
    navigation.go(node.parentId??"root");selection=id;
    options.onNavigate?.(navigation.current);setHash(navigation.current,id);render();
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
    if (graph.nodes.some(n => n.parentId === id)) {
      go(id);
      return;
    }
    select(id);
  }

  function up(): void {
    const from = navigation.current;
    if (navigation.up()) {
      selection = from;
      options.onNavigate?.(navigation.current);
      setHash(navigation.current, from);
      render();
    }
  }

  const popState = (): void => {
    const current = readHash(new Set(graph.nodes.map(node => node.id)));
    navigation.go(current.v);
    selection = current.s;
    render();
  };
  window.addEventListener("popstate", popState);
  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.defaultPrevented || (ev.target instanceof HTMLElement &&
        ev.target.closest("input, textarea, select, [contenteditable]"))) return;
    if (ev.key === "Backspace") { ev.preventDefault(); up(); }
    else if (ev.key === "Escape") { hideTip(); if (!ctxMenu.hidden) closeMenu(); else if (selection) select(null); else up(); }
    else if (ev.key === "f" || ev.key === "F") fit(true);
    else if (ev.key === "Enter" && selection && cards.has(selection)) open(selection);
    else if (ev.key === "=" || ev.key === "+") camera.zoom(1.2);
    else if (ev.key === "-") camera.zoom(0.83);
  };
  svg.addEventListener("contextmenu", canvasMenu);
  window.addEventListener("pointerdown", onOutsideMenu, true);
  window.addEventListener("blur", onWindowBlur);
  window.addEventListener("keydown", onKeyDown);
  svg.addEventListener("pointerdown", hideTip);
  const removeToolbar = options.toolbar === false ? () => {} : mountDock(stage, {
    select: () => select(null),
    canAdd: options.canAdd,
    add: options.onAdd ? kind => {
      const rect = svg.getBoundingClientRect();
      const view = camera.state;
      // New elements appear in the visible world, even after pan or zoom.
      options.onAdd?.(kind, {
        x: (rect.width / 2 - view.x) / view.k,
        y: (rect.height / 2 - view.y) / view.k,
      });
    } : undefined,
    agent: options.onAgent,
    presets: options.onPresets,
  });
  const detach = attachBoardInteraction(svg, camera, {
    select, open,
    isSelected: id => selection === id,
    canMove: id => (!options.readOnlyGeometry || options.allowMove === true) &&
      graph.nodes.some(n => n.id === id) && cards.has(id),
    move: moveNode,
    resize: resizeNode,
  });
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
  render();

  return {
    setGraph(next): void { graph = next; navigation.setGraph(next);
      if (selection && !next.nodes.some(n => n.id === selection)) selection = null;
      render(); },
    setPresentation(next): void {
      presentation = next;
      navigation.setFloorplan(next.floorplan === true);
      render();
    },
    select, go, up, fit, reveal, focusSelection, showFlowStep, clearFlow,
    setTechnical(on){navigation.setTechnical(on);render();},
    setConnectionVisible(kind,on){navigation.setConnectionVisible(kind,on);render();},
    dispose(): void {
      if (disposed) return;
      disposed = true;
      detach();
      removeToolbar();
      hideTip();
      closeMenu();
      svg.removeEventListener("contextmenu", canvasMenu);
      window.removeEventListener("pointerdown", onOutsideMenu, true);
      window.removeEventListener("blur", onWindowBlur);
      container.removeEventListener("pointerdown", onPointer, true);
      container.removeEventListener("pointermove", onPointer, true);
      svg.removeEventListener("pointerdown", hideTip);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", popState);
      zoomIn.removeEventListener("click", buttons.plus);
      zoomOut.removeEventListener("click", buttons.minus);
      zoomFit.removeEventListener("click", buttons.fit);
      upButton.removeEventListener("click", buttons.up);
      camera.dispose();
      vp.replaceChildren();
      selectionLayer = null;
      activeGrip = null;
      activeGripCorner = null;
      activeGripHit = null;
      contentLayers.clear();
      naturalSizes.clear();
      if (!boardHadClass) container.classList.remove("dotg-board");
    },
  };
}

/** Shared source projection alias for feature surfaces. */
export const projectBoardGraph=fromFloorplan;
