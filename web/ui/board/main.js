// /board/ is a standalone, public visual preview of the seven src/workspace/board/*.ts
// modules. It does not create a second board engine or claim live session data.
import { mountBoard } from "./engine/board.js";

const host = document.querySelector("#board-app");
const empty = document.querySelector("#empty");
// Board is a reusable canvas. Workflow content is an opt-in visual layer.
const workflowPreview = new URLSearchParams(location.search).get("preview") === "workflow";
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
const graph = workflowPreview ? workflowGraph : {
  title: "Board", nodes: [], edges: [],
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
    // Workflow's stylesheet and renderer are absent from the generic Board.
    void (async () => {
      let presentation;
      if (workflowPreview) {
        await new Promise((resolve, reject) => {
          const link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = "/amb/static/board/workflow-cards.css";
          link.onload = resolve;
          link.onerror = () => reject(new Error("Workflow card stylesheet unavailable"));
          document.head.append(link);
        });
        ({ workflowPresentation: presentation } = await import("./engine/workflow-cards.js"));
      }
      const handle = mountBoard(host, graph, {
        layout: new globalThis.ELK(),
        ...(presentation ? { presentation } : {}),
      });
      window.addEventListener("pagehide", () => handle.dispose(), { once: true });
    })().catch(cause => {
      console.error("Board initialization failed", cause);
      showError("Could not initialize Board. Check the browser console.");
    });
  } catch (cause) {
    console.error("Board preview failed", cause);
    showError("Could not initialize Board. Check the browser console.");
  }
}
