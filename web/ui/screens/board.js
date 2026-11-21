// Browser presentation only. Real placements, revisions and asset permissions
// are handled by src/workspace/board and the existing Library/Meta/Synapse.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon, Menu } from "../components/ui.js";
import { ReferenceSidebarTrigger } from "./sidebar.js";
import { api } from "../lib/api.js";
import { libraryFileUrl } from "../lib/library.js";
import { CodrawPreview } from "../components/codraw-preview.js";
import { ThreeTestScene } from "../components/three-test-scene.js";
import { paintStrokes, readStrokes } from "../lib/brush-core.js";
import { beginPinch, movePinch, zoomBy, zoomTo, panBy, screenToWorld as boardScreenToWorld, worldToScreen } from "../lib/board-viewport.js";
import { beginBoardGesture, advanceBoardGesture, cancelBoardGesture, marqueeSelect, select } from "../lib/board-interaction.js";
import { gridStyle, gridLevels } from "../lib/board-grid.js";
import { frontendOnly } from "../lib/runtime.js";

const number = (value) => Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
const screenToWorld = (view, x, y) => boardScreenToWorld(view, { x, y });

function assetKind(item) {
  if (!item) return "Asset";
  if (item.kind === "frame") {
    if (item.properties?.contentKind === "2d") return "2D Frame";
    const renderer = item.properties?.renderer;
    return typeof renderer === "string" ? renderer + " frame" : "Frame";
  }
  if (item.kind === "scene" && item.properties?.engine === "three" &&
      item.properties?.fixture === "codraw-test-v1") return "Three.js test";
  return item.kind || "Asset";
}

/** Presentation only: the canonical Brush owner validates and paints strokes. */
function FrameCanvas({ asset }) {
  const canvas = useRef(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const width = asset.properties?.width;
    const height = asset.properties?.height;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
        width < 1 || height < 1 || width > 16384 || height > 16384) return;
    const ctx = element.getContext("2d");
    if (!ctx) return;
    element.width = width;
    element.height = height;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    try { paintStrokes(ctx, readStrokes(asset.properties)); }
    catch { /* Invalid assets do not execute or paint unvalidated data. */ }
  }, [asset, asset.revision]);
  return h("canvas", { ref: canvas, class: "board-2d-frame",
    role: "img", "aria-label": asset.name + " drawing surface" });
}

function AssetContent({ item, asset, botId, conversationId }) {
  if (!asset) return h("div", { class: "board-content-placeholder" },
    h(Icon, { name: "file", size: "xl" }), h("span", null, "Asset unavailable"));
  if ((asset.storage === "meta" || asset.storage === "preview") && asset.kind === "frame" && !asset.properties?.contentKind)
    return h("div", { class: "board-empty-frame", "aria-label": "Unassigned Frame" });
  if ((asset.storage === "meta" || asset.storage === "preview") && asset.kind === "frame" && asset.properties?.contentKind === "2d")
    return h(FrameCanvas, { asset });
  if ((asset.storage === "meta" || asset.storage === "preview") &&
      asset.kind === "scene" && asset.properties?.engine === "three" &&
      asset.properties?.fixture === "codraw-test-v1")
    return h(ThreeTestScene, {});
  if (asset.storage === "meta" && asset.kind === "scene" && asset.properties?.engine === "codraw")
    return h(CodrawPreview, { item, botId, conversationId });
  if (asset.storage === "file" && asset.kind === "image")
    return h("img", { class: "board-real-image", src: libraryFileUrl(asset.id),
      alt: asset.name, draggable: false, loading: "lazy" });
  if (asset.storage === "file" && asset.kind === "video")
    return h("video", { class: "board-real-video", src: libraryFileUrl(asset.id),
      controls: true, playsInline: true, preload: "metadata" });
  if (asset.storage === "file" && asset.kind === "audio")
    return h("div", { class: "board-content-placeholder" },
      h("audio", { src: libraryFileUrl(asset.id), controls: true, preload: "metadata" }));
  return h("div", { class: "board-content-placeholder" },
    h(Icon, { name: "file", size: "xl" }),
    h("span", { class: "board-content-kind" }, assetKind(asset)),
    h("small", null, asset.storage === "meta"
      ? "Runtime preview requires a connected frame host" : "Stored in Library"));
}

function BoardNode({ item, asset, selected, onSelect, onDrag, onResize, botId, conversationId }) {
  return h("div", {
    key: item.id, class: "board-node" + (selected ? " is-selected" : ""),
    "data-placement-id": item.id,
    style: { left: item.x + "px", top: item.y + "px",
      width: item.width + "px", height: item.height + "px", zIndex: item.zIndex },
    onClick: (event) => { event.stopPropagation(); onSelect(item.id, event); },
    // The whole frame is draggable, not only its header; embedded interactive
    // content (canvas, media, links, controls) keeps its own pointer behavior.
    onPointerDown: (event) => {
      if (event.target.closest?.("canvas, video, audio, iframe, object, embed, input, textarea, select, button, a, [contenteditable]")) return;
      onDrag(event, item);
    },
  },
    h("div", { class: "board-node-header" },
      h("span", { class: "board-node-symbol" }, h(Icon, { name: "file", size: "sm" })),
      h("span", { class: "board-node-name", title: asset?.name || item.resourceUnitId },
        asset?.name || "Unavailable asset"),
      h("span", { class: "board-node-type" }, assetKind(asset))),
    h("div", { class: "board-node-content" }, h(AssetContent, { item, asset, botId, conversationId })),
    selected && h("div", {
      class: "board-resize-handle", title: "Drag to resize frame",
      onPointerDown: (event) => onResize(event, item),
    })
  );
}

export function BoardScreen({
  bots = [], initialBotId = "", initialConversationId = "",
  siteMenuOpen = false, onToggleSiteMenu,
}) {
  // Cloudflare Pages without DOTG_ORIGIN_URL has no bots or server.
  // Use the existing Board presentation state for an explicit, unsaved preview.
  const botId = frontendOnly ? "local-preview" :
    (bots.find(b => b.id === initialBotId)?.id || bots[0]?.id || "");
  const conversationQuery = initialConversationId ? "&conversation=" + encodeURIComponent(initialConversationId) : "";
  const [scope, setScope] = useState(null);
  const [placements, setPlacements] = useState([]);
  const [assets, setAssets] = useState([]);
  const [selected, setSelected] = useState([]);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [marquee, setMarquee] = useState(null);
  const [guides, setGuides] = useState([]);
  const selection = selected[0] || "";
  const setSelection = (id) => setSelected(id ? [id] : []);
  const [showAssets, setShowAssets] = useState(true);
  // Reference header menus use the original Dotg Menu/Popover component.
  const [openMenu, setOpenMenu] = useState("");
  const [toolMode, setToolMode] = useState("select");
  const fileMenuAnchor = useRef(null);
  const toolMenuAnchor = useRef(null);
  const addMenuAnchor = useRef(null);
  // Held Space temporarily turns any empty-drag into panning (reference model).
  const spaceHeld = useRef(false);
  // Keep the current default grid display; toolbar switches are hidden in canvas mode.
  const [showGrid, setShowGrid] = useState(true);
  const [assetQuery, setAssetQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [view, setView] = useState({ offsetX: 150, offsetY: 100, zoom: 1 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const stage = useRef(null);
  const pointer = useRef(null);
  const activeTouches = useRef(new Map());
  const pinch = useRef(null);
  const viewLive = useRef(view);
  const itemsLive = useRef(placements);
  const scopeLive = useRef(scope);
  const busyLive = useRef(busy);
  const renderFrame = useRef(0);
  const queuedPointer = useRef(null);

  const changeView = (next) => {
    viewLive.current = next;
    setView(next);
  };
  const changeItems = (next) => {
    itemsLive.current = next;
    setPlacements(next);
  };

  useEffect(() => { scopeLive.current = scope; }, [scope]);
  useEffect(() => { busyLive.current = busy; }, [busy]);

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const measure = () => {
      const r = node.getBoundingClientRect();
      setSize(old => old.width === r.width && old.height === r.height
        ? old : { width: r.width, height: r.height });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, []);

  useEffect(() => {
    changeItems([]);
    pointer.current = null;
    activeTouches.current.clear();
    if (renderFrame.current) cancelAnimationFrame(renderFrame.current);
    renderFrame.current = 0;
    queuedPointer.current = null;
    setMarquee(null);
    setGuides([]);
    pinch.current = null;
    scopeLive.current = null;
    setScope(null);
    setAssets([]);
    setHasMore(false);
    setNextOffset(0);
    setSelection("");
    setError("");
    if (frontendOnly || !botId) return;
    let valid = true;
    setLoading(true);
    const qs = encodeURIComponent(botId);
    Promise.all([
      api("/board?bot=" + qs + conversationQuery + "&limit=199"),
      api("/library?bot=" + qs + "&limit=100"),
    ]).then(([board, library]) => {
      if (!valid) return;
      scopeLive.current = board;
      setScope(board);
      changeItems(board.placements || []);
      setHasMore(!!board.hasMore);
      setNextOffset(199);
      const known = new Map((library.items || []).map(asset => [asset.unitId, asset]));
      for (const asset of board.assets || []) known.set(asset.unitId, asset);
      setAssets([...known.values()]);
    }).catch(e => { if (valid) setError(e.message); })
      .finally(() => { if (valid) setLoading(false); });
    return () => { valid = false; };
  }, [botId, initialConversationId]);

  const refresh = async () => {
    if (!botId || frontendOnly) return;
    const data = await api("/board?bot=" + encodeURIComponent(botId) + conversationQuery + "&limit=199");
    scopeLive.current = data;
    setScope(data);
    changeItems(data.placements || []);
    setHasMore(!!data.hasMore);
    setNextOffset(199);
    if (data.assets?.length) setAssets(old => {
      const known = new Map(old.map(asset => [asset.unitId, asset]));
      for (const asset of data.assets) known.set(asset.unitId, asset);
      return [...known.values()];
    });
  };

  const loadMore = async () => {
    if (!botId || frontendOnly || loading || busy || !hasMore) return;
    setLoading(true);
    try {
      const data = await api("/board?bot=" + encodeURIComponent(botId) +
        conversationQuery + "&limit=199&offset=" + nextOffset);
      const seen = new Set(itemsLive.current.map(item => item.id));
      changeItems([...itemsLive.current, ...(data.placements || []).filter(item => !seen.has(item.id))]);
      const known = new Map(assets.map(item => [item.unitId, item]));
      for (const asset of data.assets || []) known.set(asset.unitId, asset);
      setAssets([...known.values()]);
      setHasMore(!!data.hasMore);
      setNextOffset(nextOffset + 199);
      setError("");
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  // There is no Load more button in canvas-only mode. Preserve visibility
  // of all owner-backed placements by following the existing paginated API.
  // Stop on errors rather than automatically retrying a failing endpoint.
  useEffect(() => {
    if (frontendOnly || !botId || !hasMore || loading || busy || error) return;
    void loadMore();
  }, [botId, initialConversationId, hasMore, loading, busy, error, nextOffset]);

  const zoom = (factor, clientX, clientY) => {
    const el = stage.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    changeView(zoomBy(viewLive.current, factor, { x, y }));
  };
  const zoomButton = (factor) => {
    const rect = stage.current?.getBoundingClientRect();
    if (rect) zoom(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
  };
  const zoomToPercent = (percent) => {
    const bounds = stage.current?.getBoundingClientRect();
    if (!bounds) return;
    changeView(zoomTo(viewLive.current, percent / 100,
      { x: bounds.width / 2, y: bounds.height / 2 }));
  };
  // Shift+1 / zoom control: fit every placement on screen, like the reference.
  const zoomToFit = () => {
    const bounds = stage.current?.getBoundingClientRect();
    const items = itemsLive.current;
    if (!bounds || !items.length) return;
    const pad = 64;
    const minX = Math.min(...items.map(item => item.x));
    const minY = Math.min(...items.map(item => item.y));
    const maxX = Math.max(...items.map(item => item.x + item.width));
    const maxY = Math.max(...items.map(item => item.y + item.height));
    const w = Math.max(1, maxX - minX), hgt = Math.max(1, maxY - minY);
    const nextZoom = Math.min(16, Math.max(0.05,
      Math.min((bounds.width - pad * 2) / w, (bounds.height - pad * 2) / hgt)));
    changeView({ zoom: nextZoom,
      offsetX: bounds.width / 2 - (minX + w / 2) * nextZoom,
      offsetY: bounds.height / 2 - (minY + hgt / 2) * nextZoom });
  };
  // Reference canvas model: scrolling pans the board, Shift scrolls sideways,
  // and Ctrl/Cmd + scroll (or a trackpad pinch) zooms at the cursor.
  const onWheel = (event) => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      zoom(Math.exp(-event.deltaY * 0.001), event.clientX, event.clientY);
      return;
    }
    const dx = event.shiftKey ? event.deltaY : event.deltaX;
    const dy = event.shiftKey ? 0 : event.deltaY;
    changeView(panBy(viewLive.current, -dx, -dy));
  };

  const stagePoint = (sample) => {
    const bounds = stage.current?.getBoundingClientRect();
    return { x: sample.clientX - (bounds?.left || 0),
      y: sample.clientY - (bounds?.top || 0) };
  };

  const cancelPreview = (entry) => {
    if (!entry) return;
    const restored = cancelBoardGesture(entry.gesture);
    if (entry.gesture.action.kind === "pan") changeView(restored.viewport);
    if (restored.rects.length) {
      const original = new Map(restored.rects.map(item => [item.id, item]));
      changeItems(itemsLive.current.map(item => original.has(item.id)
        ? { ...item, ...original.get(item.id) } : item));
    }
    setGuides([]);
    setMarquee(null);
  };

  // The stage captures every touch pointer, including touches on Frame nodes.
  // Two fingers take precedence; a pending or active one-pointer edit is canceled
  // without committing any partial geometry to Meta.
  const beginTrackedPinch = () => {
    const entries = [...activeTouches.current.entries()].slice(0, 2);
    if (entries.length < 2 || !stage.current) return;
    pinch.current = { ids: entries.map(([id]) => id),
      gesture: beginPinch(viewLive.current, entries[0][1], entries[1][1],
        stage.current.getBoundingClientRect()) };
  };
  const onTouchDownCapture = (event) => {
    if (event.pointerType !== "touch") return;
    activeTouches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (activeTouches.current.size === 1) {
      const id = event.target.closest?.("[data-placement-id]")?.getAttribute("data-placement-id");
      if (id && !selected.includes(id)) setSelection(id);
    }
    try { stage.current?.setPointerCapture?.(event.pointerId); }
    catch { /* capture is best effort */ }
    if (activeTouches.current.size === 2) {
      if (renderFrame.current) cancelAnimationFrame(renderFrame.current);
      renderFrame.current = 0;
      queuedPointer.current = null;
      if (pointer.current?.gesture.action.kind === "pan") {
        // Preserve the current one-finger pan when switching to two fingers.
        setGuides([]);
        setMarquee(null);
      } else cancelPreview(pointer.current);
      pointer.current = null;
      beginTrackedPinch();
    }
  };
  const finishTrackedTouch = (event, canceled = false) => {
    if (event.pointerType !== "touch" || !activeTouches.current.has(event.pointerId))
      return false;
    if (!canceled) activeTouches.current.set(event.pointerId,
      { x: event.clientX, y: event.clientY });
    const wasPinching = !!pinch.current;
    if (wasPinching && !canceled && stage.current) {
      const [firstId, secondId] = pinch.current.ids;
      const first = activeTouches.current.get(firstId);
      const second = activeTouches.current.get(secondId);
      if (first && second && (firstId === event.pointerId || secondId === event.pointerId))
        changeView(movePinch(pinch.current.gesture, first, second,
          stage.current.getBoundingClientRect()));
    }
    activeTouches.current.delete(event.pointerId);
    if (stage.current?.hasPointerCapture?.(event.pointerId))
      stage.current.releasePointerCapture(event.pointerId);
    if (!wasPinching) return false;

    pinch.current = null;
    const remaining = [...activeTouches.current.entries()];
    if (remaining.length >= 2) beginTrackedPinch();
    else if (remaining.length === 1) {
      // Rebase one-finger pan on the exact view reached by the pinch.
      const [pointerId, position] = remaining[0];
      pointer.current = { pointerId,
        gesture: beginBoardGesture({ kind: "pan" },
          stagePoint({ clientX: position.x, clientY: position.y }), viewLive.current) };
    } else pointer.current = null;
    return true;
  };

  const start = (event, kind, item) => {
    if (pinch.current || busyLive.current ||
        (event.pointerType === "touch" && activeTouches.current.size >= 2) ||
        (event.pointerType === "mouse" && event.button !== 0 && event.button !== 1)) return;
    if ((event.shiftKey || event.ctrlKey || event.metaKey) && kind === "move") return; // modifier-click selects
    event.stopPropagation();
    event.preventDefault();
    const action = kind === "move" || kind === "resize"
      ? { kind, placementId: item.id, ...(kind === "resize" ? { handle: "se" } : {}) }
      : { kind };
    const ids = !item ? [] :
      kind === "move" && selected.includes(item.id) ? selected : [item.id];
    if (item && !selected.includes(item.id)) setSelected([item.id]);
    const originals = kind === "move"
      ? itemsLive.current.filter(placed => ids.includes(placed.id))
      : item ? [item] : [];
    pointer.current = {
      pointerId: event.pointerId,
      gesture: beginBoardGesture(action, stagePoint(event), viewLive.current,
        originals, snapEnabled ? "both" : "off",
        gridLevels(viewLive.current.zoom).worldStep),
      additive: !!event.shiftKey,
    };
    try { stage.current?.setPointerCapture?.(event.pointerId); }
    catch { /* mouse capture may be unavailable */ }
  };
  const onStageDown = (event) => {
    if (pinch.current || (event.pointerType === "touch" && activeTouches.current.size >= 2)) return;
    if (event.target.closest?.(".board-node, .board-stage-controls")) return;
    if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 1) return;
    // Dotg canvas model: dragging empty space pans the board, and Shift+drag
    // draws a marquee selection. The Hand tool, Space or the middle button
    // always pan; one finger on touch keeps panning.
    const pans = toolMode === "pan" || event.button === 1 ||
      spaceHeld.current || event.pointerType === "touch" || !event.shiftKey;
    start(event, pans ? "pan" : "marquee");
  };

  const preview = (entry, sample) => {
    const result = advanceBoardGesture(entry.gesture, stagePoint(sample), itemsLive.current);
    entry.gesture = result.gesture;
    if (result.phase !== "active") return result;
    if (result.viewport) changeView(result.viewport);
    if (result.marquee) setMarquee(result.marquee);
    if (result.rects.length) {
      const updated = new Map(result.rects.map(item => [item.id, item]));
      changeItems(itemsLive.current.map(item => updated.has(item.id)
        ? { ...item, ...updated.get(item.id) } : item));
    }
    setGuides(result.guides);
    return result;
  };

  const onPointerMove = (event) => {
    if (event.pointerType === "touch" && activeTouches.current.has(event.pointerId)) {
      activeTouches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch.current) {
        const [firstId, secondId] = pinch.current.ids;
        const first = activeTouches.current.get(firstId);
        const second = activeTouches.current.get(secondId);
        if (first && second && stage.current)
          changeView(movePinch(pinch.current.gesture, first, second,
            stage.current.getBoundingClientRect()));
        return;
      }
    }
    const entry = pointer.current;
    if (!entry || entry.pointerId !== event.pointerId) return;
    queuedPointer.current = { pointerId: event.pointerId,
      clientX: event.clientX, clientY: event.clientY };
    if (!renderFrame.current) renderFrame.current = requestAnimationFrame(() => {
      renderFrame.current = 0;
      const sample = queuedPointer.current;
      queuedPointer.current = null;
      if (sample && pointer.current?.pointerId === sample.pointerId)
        preview(pointer.current, sample);
    });
  };

  const onPointerUp = async (event) => {
    if (finishTrackedTouch(event)) return;
    const entry = pointer.current;
    if (!entry || entry.pointerId !== event.pointerId) return;
    if (renderFrame.current) cancelAnimationFrame(renderFrame.current);
    renderFrame.current = 0;
    queuedPointer.current = null;
    const result = preview(entry, event);
    pointer.current = null;
    if (stage.current?.hasPointerCapture?.(event.pointerId))
      stage.current.releasePointerCapture(event.pointerId);
    setGuides([]);
    setMarquee(null);
    if (result.phase === "pending") {
      if (entry.gesture.action.kind === "pan") setSelected([]);
      return;
    }
    if (entry.gesture.action.kind === "marquee") {
      const hits = result.marquee ? marqueeSelect(itemsLive.current, result.marquee) : [];
      setSelected(old => entry.additive
        ? [...new Set([...old, ...hits])] : [...hits]);
      return;
    }
    if (!result.rects.length) return; // pan has nothing to save
    const original = new Map(entry.gesture.origins.map(item => [item.id, item]));
    const edits = result.rects.flatMap(rect => {
      const initial = original.get(rect.id);
      const item = itemsLive.current.find(value => value.id === rect.id);
      if (!initial || !item ||
          (initial.x === rect.x && initial.y === rect.y &&
           initial.width === rect.width && initial.height === rect.height)) return [];
      return [{ id: rect.id, patch: { x: rect.x, y: rect.y,
        width: rect.width, height: rect.height }, expectedRevision: item.revision }];
    });
    if (!edits.length) return;
    if (frontendOnly) {
      // Commit the already-previewed geometry only in this component's state.
      // Draft IDs never enter Library, Meta, Session or a backend endpoint.
      const changed = new Set(edits.map(edit => edit.id));
      changeItems(itemsLive.current.map(item => changed.has(item.id)
        ? { ...item, revision: item.revision + 1 } : item));
      return;
    }
    if (!scopeLive.current?.conversationId) return;
    busyLive.current = true;
    setBusy(true);
    try {
      const { placements: committed } = await api("/board/placements", {
        method: "PATCH", body: { botId, conversationId: scopeLive.current.conversationId, edits },
      });
      const applied = new Map(committed.map(item => [item.id, item]));
      changeItems(itemsLive.current.map(item => applied.has(item.id) ? applied.get(item.id) : item));
      setError("");
    } catch (error) {
      setError(error.message);
      await refresh().catch(() => cancelPreview(entry));
    } finally {
      busyLive.current = false;
      setBusy(false);
    }
  };

  const onPointerCancel = (event) => {
    if (finishTrackedTouch(event, true)) return;
    const entry = pointer.current;
    if (!entry || entry.pointerId !== event.pointerId) return;
    pointer.current = null;
    if (renderFrame.current) cancelAnimationFrame(renderFrame.current);
    renderFrame.current = 0;
    queuedPointer.current = null;
    cancelPreview(entry);
  };

  const addFrame = async () => {
    if (!botId || busyLive.current) return;
    busyLive.current = true; setBusy(true); setError("");
    try {
      const center = screenToWorld(viewLive.current,
        size.width ? size.width / 2 : 360, size.height ? size.height / 2 : 280);
      const count = itemsLive.current.length;
      const rect = { x: number(center.x - 240 + (count % 5) * 18),
        y: number(center.y - 152 + (count % 5) * 18),
        width: 480, height: 304,
        zIndex: Math.max(-1, ...itemsLive.current.map(x => x.zIndex)) + 1 };
      if (frontendOnly) {
        // A real browser Canvas2D preview, explicitly not a saved Library asset.
        // Reuse the same Board placement/selection/gesture UI as the backend.
        const nonce = crypto.randomUUID();
        const unitId = "preview-unit-" + nonce;
        const asset = {
          id: "preview-asset-" + nonce, unitId, name: "Frame " + (count + 1),
          kind: "frame", storage: "preview", revision: 0,
          properties: {},
        };
        const placement = {
          id: "preview-placement-" + crypto.randomUUID(),
          resourceUnitId: unitId, revision: 0, ...rect,
        };
        setAssets(old => [...old, asset]);
        changeItems([...itemsLive.current, placement]);
        setSelection(placement.id);
        return;
      }
      // The first Frame may initialize this bot's default chat + Board.
      // Send a conversation ID only when it is an existing Board or the
      // caller explicitly selected a conversation; avoid a false 404.
      const conversationId = initialConversationId ||
        (scopeLive.current?.board ? scopeLive.current.conversationId : "");
      const { asset, placement } = await api("/board/frames", {
        method: "POST", body: { botId, ...(conversationId ? { conversationId } : {}),
          name: "Frame " + (count + 1), rect },
      });
      setAssets(old => [...old.filter(item => item.unitId !== asset.unitId), asset]);
      await refresh();
      setSelection(placement.id);
    } catch (e) { setError(e.message); }
    finally { busyLive.current = false; setBusy(false); }
  };

  const addThreeTestScene = async () => {
    if (!botId || busyLive.current) return;
    busyLive.current = true; setBusy(true); setError("");
    try {
      const center = screenToWorld(viewLive.current,
        size.width ? size.width / 2 : 360, size.height ? size.height / 2 : 280);
      const count = itemsLive.current.length;
      const rect = {
        x: number(center.x - 260 + (count % 5) * 18),
        y: number(center.y - 175 + (count % 5) * 18),
        width: 520, height: 350,
        zIndex: Math.max(-1, ...itemsLive.current.map(x => x.zIndex)) + 1,
      };
      if (frontendOnly) {
        const nonce = crypto.randomUUID();
        const unitId = "preview-unit-" + nonce;
        const asset = {
          id: "preview-asset-" + nonce, unitId,
          name: "Three.js Test Scene", kind: "scene", storage: "preview",
          revision: 0,
          properties: { engine: "three", fixture: "codraw-test-v1" },
        };
        const placement = {
          id: "preview-placement-" + crypto.randomUUID(), resourceUnitId: unitId,
          revision: 0, ...rect,
        };
        setAssets(old => [...old, asset]);
        changeItems([...itemsLive.current, placement]);
        setSelection(placement.id);
        return;
      }
      const conversationId = initialConversationId ||
        (scopeLive.current?.board ? scopeLive.current.conversationId : "");
      const { asset, placement } = await api("/board/test-scene", {
        method: "POST", body: {
          botId, ...(conversationId ? { conversationId } : {}), rect,
        },
      });
      setAssets(old => [...old.filter(item => item.unitId !== asset.unitId), asset]);
      await refresh();
      setSelection(placement.id);
    } catch (error) { setError(error.message); }
    finally { busyLive.current = false; setBusy(false); }
  };

  const addAsset = async (asset) => {
    if (!botId || busyLive.current) return;
    busyLive.current = true; setBusy(true); setError("");
    try {
      if (frontendOnly) {
        if (asset.storage !== "preview") return;
        const center = screenToWorld(viewLive.current,
          size.width ? size.width / 2 : 360, size.height ? size.height / 2 : 280);
        const count = itemsLive.current.length;
        const placement = {
          id: "preview-placement-" + crypto.randomUUID(),
          resourceUnitId: asset.unitId, revision: 0,
          x: number(center.x - 150 + (count % 5) * 18),
          y: number(center.y - 105 + (count % 5) * 18),
          width: 300, height: 210,
          zIndex: Math.max(-1, ...itemsLive.current.map(x => x.zIndex)) + 1,
        };
        changeItems([...itemsLive.current, placement]);
        setSelection(placement.id);
        return;
      }
      let current = scopeLive.current;
      if (!current?.board) {
        const opened = await api("/board", {
          method: "POST", body: { botId, ...(current?.conversationId &&
            current.conversationId !== botId + ":web:console"
            ? { conversationId: current.conversationId } : {}) },
        });
        current = opened;
        scopeLive.current = opened;
        setScope(opened);
      }
      const center = screenToWorld(viewLive.current,
        size.width ? size.width / 2 : 360, size.height ? size.height / 2 : 280);
      const count = itemsLive.current.length;
      const rect = { x: number(center.x - 150 + (count % 5) * 18),
        y: number(center.y - 105 + (count % 5) * 18),
        width: 300, height: 210, zIndex: Math.max(-1, ...itemsLive.current.map(x => x.zIndex)) + 1 };
      const { placement } = await api("/board/placements", {
        method: "POST", body: { botId, conversationId: current.conversationId,
          assetId: asset.id, rect },
      });
      changeItems([...itemsLive.current, placement]);
      setSelection(placement.id);
    } catch (e) { setError(e.message); }
    finally { busyLive.current = false; setBusy(false); }
  };
  const removeSelected = async () => {
    const items = itemsLive.current.filter(item => selected.includes(item.id));
    if (!items.length || busyLive.current || (!frontendOnly && !scopeLive.current?.board)) return;
    if (frontendOnly) {
      const gone = new Set(items.map(item => item.id));
      changeItems(itemsLive.current.filter(item => !gone.has(item.id)));
      setSelected([]);
      return;
    }
    busyLive.current = true;
    setBusy(true);
    try {
      await api("/board/placements", {
        method: "DELETE", body: { botId, conversationId: scopeLive.current.conversationId,
          removals: items.map(item => ({ id: item.id, expectedRevision: item.revision })) },
      });
      const gone = new Set(items.map(item => item.id));
      changeItems(itemsLive.current.filter(item => !gone.has(item.id)));
      setSelected([]);
      setError("");
    } catch (error) {
      setError(error.message);
      await refresh().catch(() => {});
    } finally {
      busyLive.current = false;
      setBusy(false);
    }
  };

  const nudgeSelected = async (dx, dy) => {
    const items = itemsLive.current.filter(item => selected.includes(item.id));
    if (!items.length || busyLive.current || (!frontendOnly && !scopeLive.current?.board)) return;
    const deltaX = dx / viewLive.current.zoom, deltaY = dy / viewLive.current.zoom;
    if (frontendOnly) {
      const ids = new Set(items.map(item => item.id));
      changeItems(itemsLive.current.map(item => ids.has(item.id)
        ? { ...item, x: number(item.x + deltaX), y: number(item.y + deltaY),
          revision: item.revision + 1 } : item));
      return;
    }
    busyLive.current = true;
    setBusy(true);
    try {
      const { placements: updated } = await api("/board/placements", {
        method: "PATCH", body: { botId,
          conversationId: scopeLive.current.conversationId,
          edits: items.map(item => ({ id: item.id, expectedRevision: item.revision,
            patch: { x: item.x + deltaX, y: item.y + deltaY } })) },
      });
      const changed = new Map(updated.map(item => [item.id, item]));
      changeItems(itemsLive.current.map(item => changed.get(item.id) || item));
      setError("");
    } catch (error) {
      setError(error.message);
      await refresh().catch(() => {});
    } finally {
      busyLive.current = false;
      setBusy(false);
    }
  };

  useEffect(() => {
    const key = (event) => {
      if (event.target?.closest?.("input, textarea, select, [contenteditable]")) return;
      if (event.code === "Space" && !event.repeat) {
        spaceHeld.current = true;
        event.preventDefault();
        return;
      }
      // Reference canvas shortcuts: V selects, H pans, Shift+1 zooms to fit.
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        if (event.key === "v" || event.key === "V") { setToolMode("select"); return; }
        if (event.key === "h" || event.key === "H") { setToolMode("pan"); return; }
      }
      if (event.shiftKey && event.code === "Digit1") {
        event.preventDefault();
        zoomToFit();
        return;
      }
      if (event.key === "Escape") {
        if (pointer.current) {
          if (renderFrame.current) cancelAnimationFrame(renderFrame.current);
          renderFrame.current = 0;
          queuedPointer.current = null;
          cancelPreview(pointer.current);
          pointer.current = null;
        }
        setSelected([]);
        setGuides([]);
        setMarquee(null);
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selected.length) {
        event.preventDefault();
        void removeSelected();
      }
      const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0],
        ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const axis = arrows[event.key];
      if (axis && selected.length && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        void nudgeSelected(axis[0] * step, axis[1] * step);
      }
    };
    const keyUp = (event) => {
      if (event.code === "Space") spaceHeld.current = false;
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", keyUp);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", keyUp);
    };
  }, [selected, botId]);

  const shownAssets = assets.filter(item =>
    item.name.toLocaleLowerCase().includes(assetQuery.trim().toLocaleLowerCase()) ||
    item.kind.toLowerCase().includes(assetQuery.trim().toLowerCase()));
  const assetByUnit = new Map(assets.map(item => [item.unitId, item]));
  const visible = size.width && size.height
    ? placements.filter(item => {
      const a = screenToWorld(view, -200, -200);
      const b = screenToWorld(view, size.width + 200, size.height + 200);
      return item.x < b.x && item.x + item.width > a.x &&
        item.y < b.y && item.y + item.height > a.y;
    }) : placements;
  const currentBot = bots.find(b => b.id === botId);
  const grid = showGrid ? gridStyle(view) : undefined;
  const onNodeSelect = (id, event) => {
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      setSelected(current => [...select(current, id, "toggle")]);
    } else if (!selected.includes(id)) setSelection(id);
  };

  const currentFile = placements.find(item => item.id === selection);
  const currentFileAsset = currentFile && assetByUnit.get(currentFile.resourceUnitId);
  const fileName = currentFileAsset?.name || "Untitled file";
  const menuAnchors = {
    file: fileMenuAnchor, tool: toolMenuAnchor, add: addMenuAnchor,
  };
  const toggleMenu = (name) => setOpenMenu(value => value === name ? "" : name);
  // The main menu is the already-mounted Dotg Sidebar in main.js.
  // Do not build an independent navigation list inside Board.
  const menuItems = openMenu === "file" ? [
    { label: "Untitled file", cur: !selection, onSelect: () => setSelection("") },
    ...placements.slice(0, 25).map(item => ({
      label: assetByUnit.get(item.resourceUnitId)?.name || "Unavailable asset",
      cur: item.id === selection,
      onSelect: () => setSelection(item.id),
    })),
  ] : openMenu === "tool" ? [
    { label: "Select", cur: toolMode === "select", kbd: "V", onSelect: () => setToolMode("select") },
    { label: "Pan", cur: toolMode === "pan", kbd: "H", onSelect: () => setToolMode("pan") },
    { sep: true },
    { label: "Grid", cur: showGrid, onSelect: () => setShowGrid(value => !value) },
    { label: "Snapping", cur: snapEnabled, onSelect: () => setSnapEnabled(value => !value) },
    { sep: true },
    { label: "Zoom to fit", kbd: "Shift+1", onSelect: zoomToFit },
    { label: "Zoom to 100%", onSelect: () => zoomToPercent(100) },
  ] : openMenu === "add" ? [
    { label: "Frame", icon: "plus", disabled: busy || !botId, onSelect: addFrame },
    { label: "Three.js Test", disabled: busy || !botId, onSelect: addThreeTestScene },
    ...(assets.length ? [
      { sep: true }, { group: "Library" },
      ...assets.slice(0, 15).map(asset => ({
        label: asset.name, disabled: busy || (frontendOnly && asset.storage !== "preview"),
        onSelect: () => addAsset(asset),
      })),
    ] : []),
  ] : [];

  return h("section", { class: "board-page", "aria-label": "Board workspace" },
    h("header", { class: "board-chrome", "aria-label": "Board toolbar" },
      h("div", { class: "board-chrome-start" },
        h(ReferenceSidebarTrigger, {
          collapsed: !siteMenuOpen,
          onClick: () => { setOpenMenu(""); onToggleSiteMenu?.(); },
        }),
        h("span", { class: "board-chrome-divider", "aria-hidden": "true" }),
        h("button", {
          type: "button", ref: fileMenuAnchor, class: "board-chrome-button board-file-menu",
          "aria-haspopup": "menu", "aria-expanded": openMenu === "file",
          "aria-label": "Current file", title: fileName,
          onClick: () => toggleMenu("file"),
        },
          h("span", { class: "board-file-name" }, fileName),
          h(Icon, { name: "chevDown", size: "xs" }))),
      h("div", { class: "board-chrome-end" },
        h("span", { class: "board-chrome-divider", "aria-hidden": "true" }),
        h("button", {
          type: "button", ref: toolMenuAnchor, class: "board-chrome-button board-tool-menu",
          "aria-label": "Selection tools", "aria-haspopup": "menu",
          "aria-expanded": openMenu === "tool",
          onClick: () => toggleMenu("tool"),
        },
          h("svg", { width: 16, height: 16, viewBox: "0 0 16 16",
            fill: "none", "aria-hidden": "true" },
            h("path", { d: "M4.25643 13.966C4.01691 14.1904 3.625 14.0206 3.625 13.6924V2.35865C3.625 2.02756 4.02275 1.85892 4.26073 2.08912L12.7498 10.301C12.9941 10.5373 12.8233 10.9505 12.4835 10.9455L8.07644 10.8797C7.70922 10.8742 7.35755 11.0249 7.1084 11.2932L4.25643 13.966Z",
              stroke: "currentColor", "stroke-width": 1.25 })),
          h(Icon, { name: "chevDown", size: "xs" })),
        h("button", {
          type: "button", ref: addMenuAnchor, class: "board-chrome-button board-add-menu",
          "aria-label": "Add to Board", "aria-haspopup": "menu",
          "aria-expanded": openMenu === "add",
          onClick: () => toggleMenu("add"),
        },
          h(Icon, { name: "plus", size: "md" }),
          h(Icon, { name: "chevDown", size: "xs" })))),
    openMenu && h(Menu, {
      anchor: menuAnchors[openMenu].current, align: openMenu === "file" ? "left" : "right",
      label: openMenu === "file" ? "Current file" :
        openMenu === "tool" ? "Selection tools" : "Add to Board",
      onClose: () => setOpenMenu(""), width: 210,
      items: menuItems,
    }),
    // The same fullscreen canvas stays underneath the fixed header.
    h("div", { class: "board-layout" },
      h("div", { class: "board-stage-column" },
        h("div", {
          ref: stage, class: "board-stage" +
            (showGrid ? " has-grid" : "") + (pointer.current?.kind === "pan" ? " is-panning" : ""),
          role: "region", "aria-label": "Infinite board",
          style: grid,
          onPointerDownCapture: onTouchDownCapture,
          onPointerDown: onStageDown, onPointerMove,
          onPointerUp, onPointerCancel, onWheel,
        },
          guides.map((guide, index) => h("div", {
            key: index, class: "board-snap-guide " + (guide.axis === "x" ? "is-x" : "is-y"),
            style: guide.axis === "x"
              ? { left: worldToScreen(view, { x: guide.value, y: 0 }).x + "px" }
              : { top: worldToScreen(view, { x: 0, y: guide.value }).y + "px" },
          })),
          h("div", { class: "board-world", style: {
            transform: "translate(" + view.offsetX + "px, " + view.offsetY + "px) scale(" + view.zoom + ")",
            "--board-selection-width": (2 / view.zoom) + "px",
            "--board-selection-inset": (-3 / view.zoom) + "px",
          } },
            marquee && h("div", { class: "board-marquee",
              style: { left: marquee.x + "px", top: marquee.y + "px",
                width: marquee.width + "px", height: marquee.height + "px" } }),
            visible.map(item => h(BoardNode, { key: item.id, item,
              botId, conversationId: scope?.conversationId,
              asset: assetByUnit.get(item.resourceUnitId),
              selected: selected.includes(item.id),
              onSelect: onNodeSelect,
              onDrag: (event, source) => start(event, "move", source),
              onResize: (event, source) => start(event, "resize", source) }))),
          loading && h("div", { class: "board-stage-status", role: "status" },
            "Loading workspace…"),
          error && h("div", { class: "board-error board-error-overlay", role: "alert" }, error))
      )
    )
  );
    }
