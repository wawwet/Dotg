// Free Board: real user-owned media, no demo assets and no parallel engine.
import { mountBoard } from "./engine/board.js";
import { ASSET_DIMENSIONS, nativeAssetPresentation } from "./assets.js";
import { libraryFileUrl, MAX_LIBRARY_UPLOAD_BYTES, uploadLibraryFileTransport } from "../lib/library-transport.js";
import { frontendOnly } from "../lib/runtime.js";

const host = document.querySelector("#board-app");
const empty = document.querySelector("#empty");
const graph = { title: "Board", nodes: [], edges: [] };
let currentGraph = graph;
let handle;
const temporaryUrls = new Set();
let nextBotId;
let warnedTemporary = false;

function showError(message) {
  const loading = host?.querySelector("#loading");
  if (loading) loading.classList.remove("on");
  if (empty) {
    empty.hidden = false;
    empty.textContent = message;
  }
}
function updateNode(id, patch, render = true) {
  currentGraph = {
    ...currentGraph,
    nodes: currentGraph.nodes.map(node => node.id === id ? {
      ...node,
      ...patch,
      ...(patch.asset ? { asset: { ...node.asset, ...patch.asset } } : {}),
    } : node),
  };
  if (render) handle?.setGraph(currentGraph);
}
function addNode(kind, asset, position) {
  const [width, height] = ASSET_DIMENSIONS[kind];
  const node = {
    id: crypto.randomUUID(),
    type: kind === "image" ? "image" : kind === "video" ? "frame" : "shape",
    kind,
    label: kind === "3d-object" ? "3D Object" : kind.charAt(0).toUpperCase() + kind.slice(1),
    x: position.x - width / 2,
    y: position.y - height / 2,
    width, height, asset,
  };
  currentGraph = { ...currentGraph, nodes: [...currentGraph.nodes, node] };
  handle.setGraph(currentGraph);
  handle.select(node.id);
  return node.id;
}

const mediaKinds = {
  image: { accept: "image/*", test: file =>
    file.type.startsWith("image/") || (!file.type && /\.(png|jpe?g|webp|gif|bmp|avif|heic)$/i.test(file.name)) },
  video: { accept: "video/*", test: file =>
    file.type.startsWith("video/") || (!file.type && /\.(mp4|webm|mov|m4v)$/i.test(file.name)) },
  audio: { accept: "audio/*", test: file =>
    file.type.startsWith("audio/") || (!file.type && /\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(file.name)) },
  moodboard: { accept: "image/*", test: file =>
    file.type.startsWith("image/") || (!file.type && /\.(png|jpe?g|webp|gif|bmp|avif|heic)$/i.test(file.name)) },
  "3d-object": {
    accept: ".glb,.gltf,model/gltf-binary,model/gltf+json",
    test: file => /\.(glb|gltf)$/i.test(file.name),
  },
};

/** Use the existing Library owner; never guess a bot when several exist. */
async function botForUploads() {
  if (nextBotId !== undefined) return nextBotId;
  if (frontendOnly) return (nextBotId = "");
  const queryBot = new URLSearchParams(window.location.search).get("bot");
  if (queryBot) return (nextBotId = queryBot);
  try {
    const response = await fetch("/amb/api/bots");
    if (!response.ok) throw new Error("Could not read owning bots.");
    const result = await response.json();
    nextBotId = result.bots?.length === 1 ? result.bots[0].id : "";
  } catch {
    nextBotId = "";
  }
  return nextBotId;
}
function localUrl(file) {
  const url = URL.createObjectURL(file);
  temporaryUrls.add(url);
  return url;
}
function release(url) {
  if (temporaryUrls.delete(url)) URL.revokeObjectURL(url);
}
function markTemporary() {
  if (warnedTemporary) return;
  warnedTemporary = true;
  // No pretend saving. A bare Cloudflare Pages route has no Node/Library backend.
  window.alert("Files appear on this board now, but this board placement is temporary. Connect the Dotg backend and an owning bot for Library uploads.");
}
async function saveFiles(kind, id, files, previewUrls) {
  const botId = await botForUploads();
  if (!botId) { markTemporary(); return; }
  try {
    const saved = [];
    for (const file of files) {
      const item = await uploadLibraryFileTransport(botId, file, navigator.language);
      if (!item?.id) throw new Error("Library did not return a file reference.");
      saved.push(item);
    }
    if (!currentGraph.nodes.some(node => node.id === id)) return;
    const urls = saved.map(item => libraryFileUrl(item.id));
    if (kind === "moodboard") {
      updateNode(id, { asset: {
        sources: urls,
        sourceUnitIds: saved.map(item => item.unitId || item.id),
      } });
    } else {
      updateNode(id, { asset: {
        src: urls[0],
        sourceUnitId: saved[0].unitId || saved[0].id,
      } });
    }
    for (const url of previewUrls) release(url);
  } catch (error) {
    // Local bytes still play in this open board; never describe them as saved.
    window.alert("Library upload failed. This is only a temporary preview: " +
      (error instanceof Error ? error.message : String(error)));
  }
}
function nativePicker(accept, multiple = false) {
  return new Promise(resolve => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.hidden = true;
    document.body.append(input);
    let resolved = false;
    const done = files => {
      if (resolved) return;
      resolved = true;
      window.removeEventListener("focus", onFocus);
      input.remove();
      resolve(files);
    };
    // Cancel is emitted by modern browsers; older browsers restore focus.
    const onFocus = () => setTimeout(() => { if (!input.files?.length) done([]); }, 400);
    input.addEventListener("change", () => done(Array.from(input.files || [])), { once: true });
    input.addEventListener("cancel", () => done([]), { once: true });
    window.addEventListener("focus", onFocus, { once: true });
    input.click();
  });
}
async function addAsset(kind, position) {
  if (!(kind in mediaKinds)) {
    const asset = kind === "text" ? { text: "" }
      : kind === "number" ? { value: 0 }
      : kind === "style" ? { color: "#ffffff" } : {};
    addNode(kind, asset, position);
    return;
  }
  const spec = mediaKinds[kind];
  const chosen = await nativePicker(spec.accept, kind === "moodboard");
  if (!chosen.length) return;
  const files = chosen.slice(0, kind === "moodboard" ? 16 : 1);
  if (files.some(file => !spec.test(file) || file.size > MAX_LIBRARY_UPLOAD_BYTES)) {
    window.alert("Choose a supported file under 200 MiB.");
    return;
  }
  const sources = files.map(localUrl);
  const asset = kind === "moodboard"
    ? { sources }
    : { src: sources[0], fileName: files[0].name };
  const id = addNode(kind, asset, position);
  void saveFiles(kind, id, files, sources);
}

if (!host || !empty) {
  throw new Error("Board page is missing its root elements");
} else {
  try {
    handle = mountBoard(host, graph, {
      presentation: nativeAssetPresentation((id, asset) => updateNode(id, { asset })),
      onAdd: (kind, position) => { void addAsset(kind, position); },
      onMove: (node, position) => updateNode(node.id, position, false),
      onResize: (node, size) => updateNode(node.id, size, false),
    });
    window.addEventListener("pagehide", () => {
      handle.dispose();
      for (const url of temporaryUrls) URL.revokeObjectURL(url);
      temporaryUrls.clear();
    }, { once: true });
  } catch (cause) {
    console.error("Board initialization failed", cause);
    showError("Could not initialize Board. Check the browser console.");
  }
}
