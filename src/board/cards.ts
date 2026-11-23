import type { BoardNode } from "./board.js";
import type { PlacedNode } from "./layout.js";

const NS = "http://www.w3.org/2000/svg";
const palettes: Readonly<Record<string, string>> = {
  ui: "#7cc4ff", service: "#b49cff", worker: "#f0c36b",
  library: "#6fd7a8", data: "#63d2b8", external: "#e3a6f0",
  module: "#8fb4ff", file: "#a3a3a3", frame: "#c7b8ff",
};

function tag<K extends keyof HTMLElementTagNameMap>(name: K, className: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(name);
  element.className = className;
  return element;
}

/** Real HTML cards inside SVG foreignObjects; text always uses safe textContent. */
export function renderCard(node: BoardNode, placement: PlacedNode): SVGForeignObjectElement {
  const item = document.createElementNS(NS, "foreignObject");
  item.setAttribute("x", String(placement.x));
  item.setAttribute("y", String(placement.y));
  item.setAttribute("width", String(placement.width));
  item.setAttribute("height", String(placement.height));
  item.dataset.boardId = node.id;
  item.classList.add("board-card-host");

  const card = tag("div", "dotg-graph-card");
  card.dataset.kind = node.kind ?? "module";
  card.style.cssText = [
    "box-sizing:border-box", "width:100%", "height:100%", "overflow:hidden",
    "display:flex", "flex-direction:column", "padding:18px 20px",
    "border-radius:20px", "border:1px solid rgba(255,255,255,.09)",
    "background:#1b1b1b", "color:#eee", "box-shadow:0 12px 32px -20px rgba(0,0,0,.95)",
    "font-family:Inter,system-ui,sans-serif", "user-select:none",
    "cursor:pointer",
  ].join(";");

  const header = tag("div", "board-card-header");
  header.style.cssText = "display:flex;align-items:center;gap:10px;min-width:0";
  const color = palettes[node.kind ?? ""] ?? "#a3a3a3";
  const marker = tag("span", "board-card-mark");
  marker.style.cssText = `display:block;width:12px;height:12px;flex:none;border:2px solid ${color};border-radius:4px`;
  const label = tag("strong", "board-card-title");
  label.textContent = node.label;
  label.style.cssText = "font-size:15px;font-weight:600;white-space:normal;line-height:1.25;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical";
  header.append(marker, label);
  card.append(header);

  const summary = tag("div", "board-card-description");
  summary.textContent = node.description ?? "";
  summary.style.cssText = "margin-top:12px;font-size:12px;line-height:1.6;color:#a9a9a9;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical";
  card.append(summary);

  if (node.childrenCount && node.childrenCount > 0) {
    const footer = tag("div", "board-card-footer");
    footer.style.cssText = "margin-top:auto;padding-top:8px;font-size:11px;color:#858585";
    footer.textContent = `${node.childrenCount} inside`;
    card.append(footer);
  }

  item.append(card);
  return item;
}

/** Update a selection class only, without replacing cards or recomputing ELK. */
export function markCardSelected(element: SVGForeignObjectElement, selected: boolean): void {
  const card = element.firstElementChild as HTMLElement | null;
  if (!card) return;
  card.style.borderColor = selected ? "rgba(255,255,255,.88)" : "rgba(255,255,255,.09)";
  card.style.boxShadow = selected
    ? "0 0 0 2px rgba(255,255,255,.45),0 18px 36px -20px rgba(0,0,0,.95)"
    : "0 12px 32px -20px rgba(0,0,0,.95)";
}
