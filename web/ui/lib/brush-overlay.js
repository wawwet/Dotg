/**
 * Browser input adapter for the canonical Brush geometry in src/tools/drawing.
 * No parallel brush renderer: the owner supplies paintStrokes/surfaceStroke.
 * Mount onto the entire document or any DOM element (image, editor, Board).
 * By default strokes remain in this browser surface, not in the page's files.
 */

export function brushSurfacePoint(clientX, clientY, geometry) {
  const { left, top, scaleX, scaleY, offsetX, offsetY } = geometry;
  if (![clientX, clientY, left, top, scaleX, scaleY, offsetX, offsetY]
    .every(Number.isFinite) || scaleX <= 0 || scaleY <= 0)
    throw new Error("Brush: invalid surface geometry");
  return [(clientX - left) / scaleX + offsetX,
    (clientY - top) / scaleY + offsetY];
}

export function mountBrushSurface({
  target = document,
  paintStrokes,
  surfaceStroke,
  onStroke,
  onClear,
  color = "#ffffff",
  size = 4,
  opacity = 1,
} = {}) {
  if (typeof paintStrokes !== "function" || typeof surfaceStroke !== "function")
    throw new Error("Brush: a canonical brush implementation is required");
  if (target !== document && !(target instanceof Element))
    throw new Error("Brush: invalid surface target");
  const page = target === document || target === document.body || target === document.documentElement;
  const canvas = document.createElement("canvas");
  canvas.dataset.dotgBrushOverlay = "true";
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "fixed", left: "0", top: "0", width: "0", height: "0",
    background: "transparent", pointerEvents: "none", touchAction: "none",
    cursor: "crosshair", zIndex: "2147483645", userSelect: "none",
    boxSizing: "border-box",
  });
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Brush: Canvas2D unavailable");
  document.body.append(canvas);
  const strokes = [];
  let enabled = false;
  let pending = [];
  let pointerId = null;
  let disposed = false;
  let animation = 0;
  let bounds = null;
  const MAX_VISIBLE_STROKES = 1024;
  const MAX_POINTS = 128;

  function geometry() {
    if (page) return {
      left: 0, top: 0, width: window.innerWidth, height: window.innerHeight,
      scaleX: 1, scaleY: 1, offsetX: window.scrollX, offsetY: window.scrollY,
    };
    const rect = target.getBoundingClientRect();
    const width = target.clientWidth || rect.width || 1;
    const height = target.clientHeight || rect.height || 1;
    return {
      left: rect.left, top: rect.top,
      width: rect.width, height: rect.height,
      scaleX: rect.width / width, scaleY: rect.height / height,
      offsetX: target.scrollLeft || 0, offsetY: target.scrollTop || 0,
    };
  }

  function render() {
    if (disposed) return;
    bounds = geometry();
    const width = Math.max(1, bounds.width);
    const height = Math.max(1, bounds.height);
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
    const pixelsW = Math.round(width * dpr);
    const pixelsH = Math.round(height * dpr);
    canvas.style.left = bounds.left + "px";
    canvas.style.top = bounds.top + "px";
    canvas.style.width = bounds.width + "px";
    canvas.style.height = bounds.height + "px";
    if (canvas.width !== pixelsW || canvas.height !== pixelsH) {
      canvas.width = pixelsW;
      canvas.height = pixelsH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.scale(bounds.scaleX || 1, bounds.scaleY || 1);
    ctx.translate(-bounds.offsetX, -bounds.offsetY);
    paintStrokes(ctx, strokes);
    if (pending.length) {
      paintStrokes(ctx, [surfaceStroke({
        points: pending, color, size, opacity,
      })]);
    }
    ctx.restore();
  }

  function schedule() {
    if (disposed || animation) return;
    animation = window.requestAnimationFrame(() => {
      animation = 0;
      render();
    });
  }
  function commit() {
    if (!pending.length) return;
    if (strokes.length >= MAX_VISIBLE_STROKES) {
      pending = [];
      enabled = false;
      canvas.style.pointerEvents = "none";
      schedule();
      return;
    }
    const stroke = surfaceStroke({ points: pending, color, size, opacity });
    pending = [];
    strokes.push(stroke);
    try {
      const result = onStroke?.(stroke);
      if (result && typeof result.catch === "function")
        result.catch(error => console.warn("Brush stroke persistence failed", error));
    } catch (error) {
      console.warn("Brush stroke callback failed", error);
    }
    schedule();
  }
  function capture(event) {
    return brushSurfacePoint(event.clientX, event.clientY, geometry());
  }
  function point(event) {
    const next = capture(event);
    const last = pending[pending.length - 1];
    if (last && last[0] === next[0] && last[1] === next[1]) return;
    if (pending.length === MAX_POINTS) {
      const tail = pending[pending.length - 1];
      commit();
      pending = [tail];
    }
    pending.push(next);
    schedule();
  }
  function down(event) {
    if (!enabled || disposed || pointerId !== null || event.isPrimary === false ||
        (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    event.stopPropagation();
    pointerId = event.pointerId;
    pending = [];
    point(event);
    canvas.setPointerCapture?.(pointerId);
  }
  function move(event) {
    if (event.pointerId !== pointerId || !enabled) return;
    event.preventDefault();
    event.stopPropagation();
    point(event);
  }
  function up(event) {
    if (event.pointerId !== pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    point(event);
    pointerId = null;
    commit();
  }
  function cancel(event) {
    if (event.pointerId !== pointerId) return;
    pointerId = null;
    pending = [];
    schedule();
  }
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  canvas.addEventListener("lostpointercapture", cancel);
  window.addEventListener("resize", schedule);
  window.addEventListener("scroll", schedule, true);
  const observer = typeof ResizeObserver === "function"
    ? new ResizeObserver(schedule) : null;
  if (observer) observer.observe(page ? document.documentElement : target);
  render();

  return {
    enable() {
      if (disposed) return;
      enabled = true;
      canvas.style.pointerEvents = "auto";
      schedule();
    },
    disable() {
      if (disposed) return;
      enabled = false;
      pointerId = null;
      pending = [];
      canvas.style.pointerEvents = "none";
      schedule();
    },
    get enabled() { return enabled; },
    get strokes() { return Object.freeze([...strokes]); },
    setStyle(style) {
      if (style.color !== undefined) color = style.color;
      if (style.size !== undefined) size = style.size;
      if (style.opacity !== undefined) opacity = style.opacity;
      // Validate the next style now, not only after a pointer event.
      surfaceStroke({ points: [[0, 0]], color, size, opacity });
    },
    clear() {
      if (disposed) return;
      pointerId = null;
      pending = [];
      strokes.length = 0;
      onClear?.();
      schedule();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      window.cancelAnimationFrame(animation);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", cancel);
      canvas.removeEventListener("lostpointercapture", cancel);
      canvas.remove();
    },
  };
}

/** Minimal opt-in control for all pages in this Dotg web app.
 * Hosts may instead mount onto an individual element and provide their own UI.
 */
export function installPageBrush(brushFns) {
  const surface = mountBrushSurface({ target: document, ...brushFns });
  const controls = document.createElement("div");
  controls.setAttribute("data-dotg-brush-controls", "");
  controls.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483646;display:flex;gap:6px;align-items:center;";
  const toggle = document.createElement("button");
  const clear = document.createElement("button");
  for (const button of [toggle, clear]) {
    button.type = "button";
    button.style.cssText = "min-height:36px;padding:6px 12px;border-radius:18px;border:1px solid #666;background:#242424;color:white;font:12px system-ui;cursor:pointer;";
  }
  toggle.title = "Draw anywhere on this page (Alt+Shift+B). Escape exits.";
  clear.title = "Clear page brush strokes";
  clear.textContent = "Clear";
  controls.append(toggle, clear);
  document.body.append(controls);
  function sync() {
    toggle.textContent = surface.enabled ? "Done" : "Brush";
    toggle.setAttribute("aria-pressed", String(surface.enabled));
    clear.hidden = !surface.strokes.length;
    controls.style.opacity = surface.enabled ? "1" : "0.85";
  }
  const change = () => {
    if (surface.enabled) surface.disable();
    else surface.enable();
    sync();
  };
  const reset = () => { surface.clear(); sync(); };
  const key = event => {
    if (event.key === "Escape" && surface.enabled) {
      event.preventDefault();
      event.stopImmediatePropagation();
      surface.disable();
      sync();
    } else if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey &&
               event.code === "KeyB") {
      event.preventDefault();
      change();
    }
  };
  const route = () => {
    surface.disable();
    surface.clear();
    sync();
  };
  toggle.addEventListener("click", change);
  clear.addEventListener("click", reset);
  window.addEventListener("keydown", key, true);
  window.addEventListener("hashchange", route);
  // Keep the clear control responsive when a stroke is committed.
  const originalStroke = brushFns.onStroke;
  // The main host uses temporary page annotations; global UI does not claim
  // these are edits to the underlying files.
  const updateClear = () => sync();
  // Capture pointerup (after commit) without requiring a second drawing engine.
  surfaceCanvasPointerSync(controls, updateClear);
  sync();
  return {
    surface,
    destroy() {
      surface.destroy();
      controls.remove();
      toggle.removeEventListener("click", change);
      clear.removeEventListener("click", reset);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("hashchange", route);
    },
  };
}

/** UI-only: keep clear button state current on a completed pointer stroke. */
function surfaceCanvasPointerSync(controls, sync) {
  // Bubble-phase pointerup on the page sees completed brush strokes.
  const parent = controls.ownerDocument;
  parent.addEventListener("pointerup", sync);
  // Cleaned when controls disappear; the handler itself has no retained app data.
  const observer = new MutationObserver(() => {
    if (!controls.isConnected) {
      parent.removeEventListener("pointerup", sync);
      observer.disconnect();
    }
  });
  observer.observe(parent.body, { childList: true });
}
