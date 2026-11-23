// Generic empty Board surface. Workflow is not mounted or imported here.
import { mountBoard } from "./engine/board.js";

const host = document.querySelector("#board-app");
const empty = document.querySelector("#empty");
const graph = { title: "Board", nodes: [], edges: [] };

function showError(message) {
  const loading = host?.querySelector("#loading");
  if (loading) loading.classList.remove("on");
  if (empty) {
    empty.hidden = false;
    empty.textContent = message;
  }
}

if (!host || !empty) {
  throw new Error("Board page is missing its root elements");
} else if (typeof globalThis.ELK !== "function") {
  showError("The ELK layout engine could not be loaded.");
} else {
  try {
    const handle = mountBoard(host, graph, { layout: new globalThis.ELK() });
    window.addEventListener("pagehide", () => handle.dispose(), { once: true });
  } catch (cause) {
    console.error("Board initialization failed", cause);
    showError("Could not initialize Board. Check the browser console.");
  }
}
