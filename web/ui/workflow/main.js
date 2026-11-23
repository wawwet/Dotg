// Workflow-only visual reference. One Board renderer; Workflow owns the cards.
import { mountBoard } from "../board/engine/board.js";
import { workflowPresentation } from "./cards.js";

const host = document.querySelector("#board-app");
const empty = document.querySelector("#empty");
const workflowGraph = {
  title: "Workflow · visual preview",
  summary: "Reference styles only. This is not a live Synapse session or execution.",
  nodes: [
    { id: "input", label: "Input", kind: "input", type: "node",
      description: "Input · 0 inputs · 1 output" },
    { id: "agent", label: "Agent", kind: "agent", type: "node",
      description: "Agent · 1 input · 1 output" },
    { id: "approval", label: "Approval", kind: "approval", type: "node",
      description: "Approval · 1 input · 1 output" },
    { id: "output", label: "Output", kind: "output", type: "node",
      description: "Output · 1 input · 0 outputs" },
  ],
  edges: [
    { id: "input-agent", source: "input", target: "agent", kind: "data",
      names: ["text → prompt"] },
    { id: "agent-approval", source: "agent", target: "approval", kind: "data",
      names: ["result → review"] },
    { id: "approval-output", source: "approval", target: "output", kind: "data",
      names: ["approved → value"] },
  ],
};
function showError(message) {
  const loading = host?.querySelector("#loading");
  if (loading) loading.classList.remove("on");
  if (empty) {
    empty.hidden = false;
    empty.textContent = message;
  }
}

if (/AppleWebKit/.test(navigator.userAgent) &&
    !/Chrome|Chromium|Edg|OPR/.test(navigator.userAgent)) {
  host?.classList.add("wk");
}

if (!host || !empty) {
  throw new Error("Workflow page is missing its root elements");
} else if (typeof globalThis.ELK !== "function") {
  showError("The ELK layout engine could not be loaded.");
} else {
  try {
    const handle = mountBoard(host, workflowGraph, {
      layout: new globalThis.ELK(), presentation: workflowPresentation,
    });
    window.addEventListener("pagehide", () => handle.dispose(), { once: true });
  } catch (cause) {
    console.error("Workflow preview failed", cause);
    showError("Could not initialize Workflow preview. Check the browser console.");
  }
}
