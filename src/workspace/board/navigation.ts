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


/**
 * Board chrome only: four reference tools on the Composer's translucent
 * material. No second canvas, selection engine, or workflow ownership.
 * Add/Agent/Presets are host-owned actions; no speculative menus are created.
 */
/** Asset creation is delegated to the host's Formation-backed writer. */
export type BoardAssetKind = "text" | "image" | "audio" | "video" | "3d-object" | "style" | "moodboard" | "number";

export interface BoardToolbarActions {
  readonly select: () => void;
  readonly add?: (kind: BoardAssetKind) => void;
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

  // Source order and SVGs follow the supplied eight-asset menu.
  const assetIcons = {
    text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 22h-1a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4h1"/><path d="M7 22h1a4 4 0 0 0 4-4v-1"/><path d="M7 2h1a4 4 0 0 1 4 4v1"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M10.4763 9.85043C10.4763 10.8104 9.69763 11.589 8.73768 11.589C7.77772 11.589 7 10.8104 7 9.85043C7 8.89049 7.77772 8.11182 8.73768 8.11182C9.69763 8.11182 10.4754 8.88955 10.4763 9.84856V9.85043Z" fill="currentColor"/><rect x="2.75" y="3.86182" width="18.5" height="16.5" rx="3.25" stroke="currentColor" stroke-width="1.5"/><path d="M15.758 13.1118C17.5271 13.1118 19.1544 14.6938 20 15.4766V19.1118H4C4 19.1118 5.29914 17.0464 6.6586 16.0349C8.01806 15.0235 9.56678 16.6015 11.2673 16.6015C12.9687 16.6015 13.9898 13.1118 15.758 13.1118Z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M22.263 7.17399C21.637 6.41199 20.506 6.30099 19.743 6.92499L18.5167 7.92894C18.2593 8.13966 18.1409 8.46318 18.1571 8.79542C18.1589 8.83351 18.16 8.872 18.16 8.91099V15.312C18.16 15.3533 18.1588 15.3941 18.1568 15.4344C18.14 15.7656 18.2584 16.0881 18.5146 16.2987L19.729 17.297C20.045 17.558 20.448 17.701 20.863 17.701C21.849 17.701 22.654 16.899 22.657 15.912L22.669 8.31399C22.67 7.89899 22.527 7.49299 22.263 7.17399Z" fill="currentColor"/><path fill-rule="evenodd" clip-rule="evenodd" d="M12.6444 5.11182H5.68203C3.08003 5.11182 1.33203 6.93982 1.33203 9.66182V15.0618C1.33203 17.7838 3.08003 19.6118 5.68203 19.6118H12.6434C15.2474 19.6118 16.9964 17.7838 16.9964 15.0618V9.66182C16.9964 6.93982 15.2474 5.11182 12.6444 5.11182Z" fill="currentColor"/><rect x="1" y="5.11182" width="16" height="15" rx="4" fill="currentColor"/></svg>',
    "3d-object": '<svg viewBox="0 0 20 22" fill="none" aria-hidden="true"><path d="M1.41872 17.2693L9.15255 21.7476C9.72424 22.0792 10.256 22.089 10.8474 21.7476L18.5813 17.2693C19.4977 16.7372 20 16.1948 20 14.739V6.78622C20 5.67189 19.5666 5.03911 18.7587 4.56699L11.7933 0.530823C10.5814 -0.182073 9.39888 -0.17179 8.20673 0.530823L1.24133 4.56742C0.433394 5.03911 0 5.67189 0 6.78665V14.739C0 16.1948 0.502333 16.7372 1.41872 17.2693ZM10 10.1104L2.49233 5.78243L8.90622 2.04658C9.6553 1.61516 10.3249 1.60531 11.0938 2.04658L17.5073 5.78243L10 10.1104ZM2.3452 15.8632C1.78318 15.5419 1.59612 15.2304 1.59612 14.6885V7.19793L9.17231 11.6064V19.8197L2.3452 15.8632ZM17.6552 15.8632L10.8277 19.8193V11.606L18.4039 7.19793V14.6893C18.4039 15.2313 18.2168 15.5427 17.6552 15.8641" fill="currentColor"/></svg>',
    style: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="7"/><circle cx="15" cy="15" r="7"/></svg>',
    moodboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="7"/><circle cx="15" cy="15" r="7"/></svg>',
    number: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21s-4-3-4-9 4-9 4-9"/><path d="M16 3s4 3 4 9-4 9-4 9"/><line x1="15" x2="9" y1="9" y2="15"/><line x1="9" x2="15" y1="9" y2="15"/></svg>',
  } as const;

  const assets: ReadonlyArray<{ kind: BoardAssetKind; label: string }> = [
    { kind: "text", label: "Text" },
    { kind: "image", label: "Image" },
    { kind: "audio", label: "Audio" },
    { kind: "video", label: "Video" },
    { kind: "3d-object", label: "3D Object" },
    { kind: "style", label: "Style" },
    { kind: "moodboard", label: "Moodboard" },
    { kind: "number", label: "Number" },
  ];

  const menu = document.createElement("div");
  menu.id = "board-asset-menu";
  menu.className = "board-asset-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Assets");
  menu.tabIndex = -1;
  menu.hidden = true;
  const heading = document.createElement("div");
  heading.className = "board-asset-heading";
  heading.textContent = "Assets";
  menu.append(heading);
  const assetButtons: HTMLButtonElement[] = [];
  for (const asset of assets) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "board-asset-option";
    option.setAttribute("role", "menuitem");
    option.dataset.asset = asset.kind;
    option.innerHTML = assetIcons[asset.kind];
    const text = document.createElement("span");
    text.textContent = asset.label;
    option.append(text);
    option.title = actions.add ? asset.label : asset.label + " (requires Formation host)";
    option.addEventListener("click", () => {
      closeAssets();
      actions.add?.(asset.kind);
    });
    assetButtons.push(option);
    menu.append(option);
  }

  let addTrigger: HTMLButtonElement | null = null;
  const closeAssets = (restoreFocus = false): void => {
    if (menu.hidden) return;
    menu.hidden = true;
    addTrigger?.setAttribute("aria-expanded", "false");
    if (restoreFocus) addTrigger?.focus();
  };
  const openAssets = (): void => {
    const button = addTrigger;
    if (!button) return;
    if (!menu.hidden) { closeAssets(); return; }
    menu.hidden = false;
    button.setAttribute("aria-expanded", "true");
    const stageRect = stage.getBoundingClientRect();
    const toolbarRect = toolbar.getBoundingClientRect();
    // Align the menu's edges with the four-button toolbar, not just the Plus
    // button. A short viewport scrolls the existing list instead of clipping.
    const availableHeight = Math.max(48, toolbarRect.top - stageRect.top - 16);
    menu.style.maxHeight = Math.min(340, availableHeight) + "px";
    menu.style.width = Math.min(toolbarRect.width, Math.max(0, stageRect.width - 16)) + "px";
    menu.style.left = Math.max(8, Math.min(
      toolbarRect.left - stageRect.left + (toolbarRect.width - menu.offsetWidth) / 2,
      stageRect.width - menu.offsetWidth - 8,
    )) + "px";
    menu.style.top = Math.max(8, toolbarRect.top - stageRect.top - menu.offsetHeight - 8) + "px";
    assetButtons[0]?.focus();
  };
  const onOutside = (ev: PointerEvent): void => {
    if (!menu.hidden && !menu.contains(ev.target as Node) &&
        !addTrigger?.contains(ev.target as Node)) closeAssets();
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (menu.hidden) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      closeAssets(true);
    } else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      ev.stopPropagation();
      const index = assetButtons.indexOf(document.activeElement as HTMLButtonElement);
      const next = ev.key === "ArrowDown" ? (index + 1) % assetButtons.length :
        (index - 1 + assetButtons.length) % assetButtons.length;
      assetButtons[next]?.focus();
    }
  };
  document.addEventListener("pointerdown", onOutside, true);
  document.addEventListener("keydown", onKey, true);

  const items = [
    { key: "add", label: "New Node", run: openAssets },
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
    if (item.key === "add") {
      addTrigger = button;
      button.setAttribute("aria-haspopup", "menu");
      button.setAttribute("aria-controls", menu.id);
      button.setAttribute("aria-expanded", "false");
    }
    if (item.run) button.addEventListener("click", item.run);
    else button.disabled = true;
    toolbar.append(button);
  }

  stage.append(toolbar, menu);
  return () => {
    document.removeEventListener("pointerdown", onOutside, true);
    document.removeEventListener("keydown", onKey, true);
    menu.remove();
    toolbar.remove();
  };
}
