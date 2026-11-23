// /board/ is a standalone, public visual preview of the seven src/workspace/board/*.ts
// modules. It does not create a second board engine or claim live session data.
import { mountBoard } from "./engine/board.js";
import { floorplanPresentation } from "./engine/cards.js";

const host = document.querySelector("#board-app");
const empty = document.querySelector("#empty");
const modules = [
  ["board", "Board", "SVG stage, graph input, render lifecycle"],
  ["viewport", "Viewport", "Pan, zoom, fit and touch calculations"],
  ["cards", "Cards", "HTML cards inside SVG foreignObject"],
  ["connections", "Connections", "Curved SVG paths and highlighting"],
  ["interaction", "Interaction", "Pointer, wheel and pinch handling"],
  ["layout", "Layout", "Original ELK layered arrangement"],
  ["navigation", "Navigation", "Hierarchy, breadcrumbs and links"],
];
const graph = {
  title: "Board engine",
  summary: "Interactive preview of the seven TypeScript files. This graph describes the code, not a live Synapse session.",
  nodes: modules.map(([id, name, description]) => ({
    id, label: name, description, type: "module",
  })),
  edges: modules.slice(1).map(([id], index) => ({
    id: `import-${index}`, source: "board", target: id, kind: "import", weight: 1,
  })),
};

function showError(message) {
  const loading = host?.querySelector("#loading");
  if (loading) loading.classList.remove("on");
  empty.hidden = false;
  empty.textContent = message;
}

if (/AppleWebKit/.test(navigator.userAgent) &&
    !/Chrome|Chromium|Edg|OPR/.test(navigator.userAgent)) {
  host?.classList.add("wk"); // viewer.html Safari foreignObject fallback.
}

if (!host || !empty) {
  throw new Error("Board page is missing its root elements");
} else if (typeof globalThis.ELK !== "function") {
  showError("The ELK layout engine could not be loaded.");
} else {
  try {
    const handle = mountBoard(host, graph, { layout: new globalThis.ELK(), presentation: floorplanPresentation });
    window.addEventListener("pagehide", () => handle.dispose(), { once: true });
  } catch (cause) {
    console.error("Board preview failed", cause);
    showError("Could not initialize Board. Check the browser console.");
  }
}
