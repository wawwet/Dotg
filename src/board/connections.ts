import type { BoardEdge } from "./board.js";
import type { PlacedEdge } from "./layout.js";

const NS = "http://www.w3.org/2000/svg";
const colors: Readonly<Record<string, string>> = {
  import: "#7aa7ff", http: "#7aa7ff", call: "#b49cff",
  rpc: "#8f9bff", event: "#f19ac7", queue: "#f0c36b",
  data: "#63d2b8", config: "#6b7280",
};

function rounded(points: ReadonlyArray<{ x: number; y: number }>): string {
  if (!points.length) return "";
  if (points.length === 2) {
    const [a, b] = points;
    const dx = (b.x - a.x) * 0.5;
    return `M${a.x} ${a.y} C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`;
  }
  let path = `M${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const before = Math.hypot(b.x - a.x, b.y - a.y);
    const after = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(10, before / 2, after / 2);
    const enterX = b.x + (a.x - b.x) * r / (before || 1);
    const enterY = b.y + (a.y - b.y) * r / (before || 1);
    const exitX = b.x + (c.x - b.x) * r / (after || 1);
    const exitY = b.y + (c.y - b.y) * r / (after || 1);
    path += ` L${enterX} ${enterY} Q${b.x} ${b.y} ${exitX} ${exitY}`;
  }
  const end = points[points.length - 1];
  return path + ` L${end.x} ${end.y}`;
}

export function renderConnection(edge: BoardEdge, placement: PlacedEdge): SVGGElement {
  const group = document.createElementNS(NS, "g");
  group.dataset.edgeId = edge.id;
  group.dataset.source = edge.source;
  group.dataset.target = edge.target;
  group.style.pointerEvents = "stroke";

  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", rounded(placement.points));
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", colors[edge.kind ?? ""] ?? "#6f6f6f");
  path.setAttribute("stroke-width", "1.7");
  path.setAttribute("opacity", "0.7");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");

  const hit = document.createElementNS(NS, "path");
  hit.setAttribute("d", path.getAttribute("d") ?? "");
  hit.setAttribute("fill", "none");
  hit.setAttribute("stroke", "transparent");
  hit.setAttribute("stroke-width", "14");
  group.append(path, hit);
  return group;
}

/** Highlight directly on the retained SVG group; no redraw on selection. */
export function markConnectionSelected(group: SVGGElement, selected: boolean): void {
  const path = group.firstElementChild;
  if (!path) return;
  path.setAttribute("opacity", selected ? "1" : "0.35");
  path.setAttribute("stroke-width", selected ? "2.5" : "1.7");
}
