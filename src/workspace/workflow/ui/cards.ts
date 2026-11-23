/**
 * Workflow-owned Floorplan reference cards: original icons, sizes and CSS classes.
 * Port of source lines 742–775 and 997–1061. No invented card dimensions.
 */
import type { BoardNode, BoardPresentation } from "../../board/board.js";
import type { PlacedNode } from "../../board/layout.js";

export type CardType = "node" | "dir" | "file" | "module" | "route" | "symbol";
export const SIZES: Readonly<Record<CardType, readonly [number, number]>> = { node: [300, 128], dir: [272, 110], file: [284, 110], module: [284, 110], route: [300, 128], symbol: [260, 100] };
export const NOTE_H = 64;
export const FOOT_H = 30;   // the footer row: size on the left, recent-work pill on the right
export const TITLE2_H = 10; // a title that wraps onto a second line
export const GUTTER = 28; // room around each card for its shadow, selection ring and hover lift (matches --gutter)

const ICON_PATHS: Record<string, string> = {
  ui: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  service: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  worker: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  library: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  feature: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  config: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  test: '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/><path d="M7 15h10"/>',
  script: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  infra: '<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.5 3.5 0 0 0 7 18z"/>',
  external: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.5 5.7 3.5 9s-1 6.3-3.5 9c-2.5-2.7-3.5-5.7-3.5-9s1-6.3 3.5-9z"/>',
  misc: '<circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/>',
  dir: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M10 13l-2 2 2 2M14 13l2 2-2 2"/>',
  module: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  function: '<path d="M10 20c2 0 2.5-1.5 3-4l2-9c.5-2.5 1-4 3-4M8 10h8"/>',
  class: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M14.5 9.5a3.5 3.5 0 1 0 0 5"/>',
  route: '<path d="M4 12h12M12 6l6 6-6 6"/><path d="M20 5v14"/>',
  in: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  out: '<path d="M7 17 17 7M8 7h9v9"/>',
  open: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  drill: '<path d="M9 18l6-6-6-6"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="3"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  spark: '<path d="M12 3.5 13.8 9a2 2 0 0 0 1.2 1.2l5.5 1.8-5.5 1.8a2 2 0 0 0-1.2 1.2L12 20.5 10.2 15A2 2 0 0 0 9 13.8L3.5 12 9 10.2A2 2 0 0 0 10.2 9z"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  home: '<path d="m3 11 9-7 9 7"/><path d="M5 10v10h14V10"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
};

function safe(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
// Same "i" icon form used by the original Floorplan context menu.
export const iconI = (kind: string): string =>
  `<svg class="i" viewBox="0 0 24 24">${ICON_PATHS[kind] || ICON_PATHS.file}</svg>`;
const icon = (kind: string): string =>
  `<svg viewBox="0 0 24 24">${ICON_PATHS[kind] || ICON_PATHS.file}</svg>`;
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

let measure: CanvasRenderingContext2D | null | undefined;
export function textW(s: string, px = 12, weight = 500): number {
  if (typeof document === "undefined") return 0; // Server-side type/unit tests only; viewer always measures with Canvas2D.
  if (measure === undefined) measure = document.createElement("canvas").getContext("2d");
  if (!measure) return 0;
  measure.font = `${weight} ${px}px Inter, system-ui, sans-serif`;
  return measure.measureText(s).width;
}

/** Matches original .foot row, including optional recent-work pill. */
export function cardFoot(node: BoardNode): string {
  let size = "";
  if (node.type === "node" && node.kind !== "external") {
    size = node.childrenCount ? plural(node.childrenCount, "module")
      : plural(node.fileCount ?? 0, "file");
  } else if (node.type === "dir") size = plural(node.fileCount ?? 0, "file");
  else if (node.type === "module") size = "this file";
  else if (node.type === "file" && node.endpointCount) size = plural(node.endpointCount, "endpoint");
  const pill = node.recent === "new" ? '<span class="rw">New</span>'
    : node.recent === "changed" ? '<span class="rw">Changed</span>'
    : node.recentInside ? `<span class="rw soft">${node.recentInside} changed</span>` : "";
  return size || pill
    ? `<div class="foot">${size ? `<span class="meta">${safe(size)}</span>` : "<span></span>"}${pill}</div>`
    : "";
}

export function cardExtraH(node: BoardNode): number {
  const type = node.type ?? "node";
  const [w] = type === "connector" ? SIZES.file :
    type in SIZES ? SIZES[type as CardType] : SIZES.node;
  const room = w - 36 - (node.type === "route" ? 0 : 40);
  return (cardFoot(node) ? FOOT_H : 0) +
    (textW(node.label, 15, 600) > room ? TITLE2_H : 0);
}

function dsc(text: string | undefined, lines = 2): string {
  return text
    ? `<div class="desc" style="--lines:${lines}">${safe(text)}</div>`
    : '<div class="desc empty">No description yet</div>';
}

export function cardHTML(node: BoardNode): string {
  const type = node.type ?? "node";
  let head = "", title = "", desc = "", cls: string = type;
  const label = safe(node.label);
  if (type === "connector") {
    const color = `var(--n-${safe(node.kind ?? "misc")})`;
    const side = node.connectorSide === "in" ? "in" : "out";
    return `<div class="card connector" style="--c:${color}"><span class="ico">${icon(node.kind ?? "misc")}</span><span class="lbl">${label}</span><span class="dir-ico">${icon(side)}</span></div>`;
  }
  const nodeIcon = icon(type === "node" ? (node.kind ?? "misc") : type);
  if (type === "node") {
    if (node.kind === "external") cls += " external";
    head = `<span class="ico">${nodeIcon}</span><div class="title">${label}</div>`;
    desc = dsc(node.description, 3);
  } else if (type === "dir" || type === "file" || type === "module") {
    if (node.hasNote) cls += " has-note";
    head = `<span class="ico">${nodeIcon}</span><div class="title">${label}</div>`;
    desc = dsc(node.description, 2);
  } else if (type === "route") {
    const method = node.method ?? "GET";
    head = `<span class="method" style="--m:var(--m-${safe(method)})">${safe(method)}</span><span class="rpath">${safe(node.path ?? "")}</span>`;
    title = `<div class="title">${label}</div>`;
    desc = dsc(node.description, 2);
  } else if (type === "symbol") {
    head = `<span class="ico">${nodeIcon}</span><div class="title mono">${label}</div>`;
    desc = node.description ? dsc(node.description) : "";
  }
  const note = node.note
    ? `<div class="anote"><b>${node.note.n}</b><span>${safe(node.note.text)}</span></div>` : "";
  if (node.recent) cls += " recent";
  else if (node.recentInside) cls += " recent-in";
  const color = type === "route" ? "var(--n-route)"
    : type === "node" ? `var(--n-${safe(node.kind ?? "misc")})` : `var(--n-${type})`;
  return `<div class="card ${cls}" style="--c:${color}"><div class="head">${head}</div>${title}${desc}${note}${cardFoot(node)}</div>`;
}

/** Original <g class=node> + foreignObject with 28px gutter and staggered animation. */
export function renderCard(node: BoardNode, placement: PlacedNode, delayMs = 0): SVGGElement {
  const ns = "http://www.w3.org/2000/svg";
  const g = document.createElementNS(ns, "g");
  g.setAttribute("class", "node");
  g.setAttribute("transform", `translate(${placement.x},${placement.y})`);
  g.dataset.boardId = node.id;
  const fo = document.createElementNS(ns, "foreignObject");
  fo.setAttribute("x", String(-GUTTER));
  fo.setAttribute("y", String(-GUTTER));
  fo.setAttribute("width", String(placement.width + GUTTER * 2));
  fo.setAttribute("height", String(placement.height + GUTTER * 2));
  fo.innerHTML = `<div class="fo-pad">${cardHTML(node)}</div>`;
  (fo.querySelector(".card") as HTMLElement | null)?.style.setProperty("--d", `${delayMs}ms`);
  g.append(fo);
  return g;
}

export function markCardSelected(g: SVGGElement, selected: boolean, highlighted = false): void {
  g.classList.toggle("sel", selected);
  g.classList.toggle("hl", selected || highlighted);
}

/** The preserved Floorplan card preset. Board depends on an injected adapter, never on this file. */
export const floorplanPresentation: BoardPresentation = Object.freeze({
  floorplan: true,
  measure(node: BoardNode, degree: number) {
    const clamp = (v: number, min: number, max: number): number =>
      Math.max(min, Math.min(max, v));
    if (node.type === "connector") {
      const side = node.connectorSide === "in" ? "in" : "out";
      return {
        width: clamp(textW(node.label, 13) + 84, 150, 320),
        height: Math.max(42, degree * 7 + 14),
        layoutOptions: {
          "elk.layered.layering.layerConstraint":
            side === "in" ? "FIRST_SEPARATE" : "LAST_SEPARATE",
        },
      };
    }
    const type = node.type ?? "node";
    const [width, baseHeight] = type in SIZES ? SIZES[type as CardType] : SIZES.file;
    const external = node.type === "node" && node.kind === "external";
    return {
      width,
      height: Math.max(baseHeight + cardExtraH(node) + (node.note ? NOTE_H : 0),
        degree * 7 + 28),
      ...(external ? { layoutOptions: {
        "elk.layered.layering.layerConstraint": "LAST",
      } } : {}),
    };
  },
  render: renderCard,
  textWidth: textW,
  iconMarkup: iconI,
});

/** These are existing Floorplan icon and --n-* palette names, not new styles. */
const referenceKinds: Readonly<Record<string, string>> = Object.freeze({
  agent: "worker",
  task: "worker",
  skill: "feature",
  model: "service",
  approval: "config",
  decision: "config",
  condition: "config",
  input: "data",
  output: "library",
  library: "library",
  resource: "library",
  codraw: "ui",
  drawing: "ui",
  script: "script",
  tool: "script",
  transform: "feature",
  feature: "feature",
  service: "service",
  worker: "worker",
  data: "data",
  config: "config",
  external: "external",
});

export function workflowCardNode(node: BoardNode): BoardNode {
  // Only the visual card kind changes. The canonical Unit/Facet step kind
  // remains in WorkflowDefinition, never stored as a Floorplan visual kind.
  const iconKind = referenceKinds[node.kind ?? ""] ?? "misc";
  return Object.freeze({ ...node, type: "node", kind: iconKind });
}

export const workflowPresentation: BoardPresentation = Object.freeze({
  floorplan: false,
  measure: (node: BoardNode, degree: number) =>
    floorplanPresentation.measure(workflowCardNode(node), degree),
  render: (node: BoardNode, placement: PlacedNode, delayMs: number) =>
    floorplanPresentation.render(workflowCardNode(node), placement, delayMs),
  textWidth: floorplanPresentation.textWidth,
  iconMarkup: floorplanPresentation.iconMarkup,
});
