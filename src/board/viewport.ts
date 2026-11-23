// @ts-nocheck
// ======================= pan / zoom =======================
function applyTransform() {
  const { x, y, k } = state.t;
  vp.style.transform = `translate(${x}px,${y}px) scale(${k})`;
  svg.classList.toggle('lod-low', k < 0.42);
  svg.classList.toggle('lod-mid', k >= 0.42 && k < 0.65);
}
const stageRect = () => svg.getBoundingClientRect();
function setT(t, animate) {
  state.t = t;
  if (animate) { vp.classList.add('anim'); requestAnimationFrame(applyTransform); setTimeout(() => vp.classList.remove('anim'), 520); } else applyTransform();
}
/** The canvas area not covered by the header, context title, details panel and ask bar. */
function freeArea() {
  const r = stageRect();
  const open = !document.body.classList.contains('no-panel');
  const sheet = isPhone(); // on a phone the details panel is a sheet at the bottom, not a column at the side
  const panelW = open && !sheet ? $('#panel').offsetWidth + 32 : 0;
  // the whole heading is kept clear (a long description used to run over the boxes), but never more than 45% of the map
  const top = ($('header').offsetHeight || 64) + 8 + Math.min(r.height * 0.45, $('#context').offsetHeight + 8);
  const bottom = open && sheet ? $('#panel').offsetHeight + 24 : $('#ask').offsetHeight + 36;
  return { x: 16, y: top, w: Math.max(200, r.width - panelW - 32), h: Math.max(140, r.height - top - bottom) };
}
function fit(animate) {
  const b = state.bounds; if (!b) return;
  const a = freeArea();
  const k = Math.min(a.w / (b.w + 40), a.h / (b.h + 20), 1.1);
  setT({ k, x: a.x + (a.w - b.w * k) / 2 - b.x * k, y: a.y + Math.max(0, (a.h - b.h * k) / 2) - b.y * k }, animate);
}
function zoomBy(f, cx, cy) {
  const r = stageRect();
  cx ??= r.width / 2; cy ??= r.height / 2;
  const k = clamp(state.t.k * f, 0.08, 2.5);
  setT({ k, x: cx - (cx - state.t.x) * (k / state.t.k), y: cy - (cy - state.t.y) * (k / state.t.k) }, false);
}
// wheel/pinch zooms around the cursor; two-finger trackpad scroll pans
svg.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  const r = stageRect();
  const trackpadPan = !ev.ctrlKey && ev.deltaMode === 0 && (Math.abs(ev.deltaX) > 0 || Math.abs(ev.deltaY) < 40);
  if (trackpadPan) setT({ ...state.t, x: state.t.x - ev.deltaX, y: state.t.y - ev.deltaY }, false);
  else zoomBy(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0018)), ev.clientX - r.left, ev.clientY - r.top);
}, { passive: false });
let drag = null;
const fingers = new Map(); let pinch = null; // touch only: the fingers on the map, and the pinch they make
let swallowClick = false; // touch screens don't reliably send a click after a drag or pinch, so a flag (cleared at the next touch) stops the end of a gesture selecting a box
svg.addEventListener('click', (e) => { if (swallowClick) { swallowClick = false; e.stopPropagation(); } }, true);
svg.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return;
  if (ev.pointerType === 'touch') {
    if (fingers.size >= 2) return; // a third finger is ignored
    fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); swallowClick = false; vp.classList.remove('anim'); // a glide still running would keep moving the map under the finger
    if (fingers.size === 2) { if (drag?.moved) swallowClick = true; drag = null; svg.classList.remove('panning'); hideTip(); pinch = { ...pinchNow(), t: { ...state.t }, moved: false }; return; }
  }
  drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, tx: state.t.x, ty: state.t.y, moved: false };
});
window.addEventListener('pointermove', (ev) => {
  if (!drag || ev.pointerId !== drag.id) return; // only the finger that started the drag moves the map
  const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 4) return;
  drag.moved = true; svg.classList.add('panning'); hideTip();
  setT({ ...state.t, x: drag.tx + dx, y: drag.ty + dy }, false);
});
const endDrag = (ev) => {
  if (!drag || ev.pointerId !== drag.id) return;
  if (drag.moved) { if (ev.pointerType === 'touch') swallowClick = true; else svg.addEventListener('click', (e) => e.stopPropagation(), { capture: true, once: true }); }
  drag = null; svg.classList.remove('panning');
};
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag); // the browser took the touch over: end the drag instead of leaving it stuck
svg.addEventListener('click', () => select(null));
// two fingers: pinch zooms around the point between them, and moving both together pans (one finger still drags)
const pinchNow = () => { const [a, b] = [...fingers.values()]; return { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
window.addEventListener('pointermove', (ev) => {
  if (!fingers.has(ev.pointerId)) return;
  fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (!pinch || fingers.size !== 2) return;
  const now = pinchNow(), r = stageRect(), t0 = pinch.t;
  const k = clamp(t0.k * now.d / pinch.d, 0.08, 2.5), f = k / t0.k;
  pinch.moved = true;
  setT({ k, x: (now.x - r.left) - ((pinch.x - r.left) - t0.x) * f, y: (now.y - r.top) - ((pinch.y - r.top) - t0.y) * f }, false);
});
const liftFinger = (ev) => {
  if (!fingers.delete(ev.pointerId)) return;
  if (pinch?.moved) swallowClick = true; // lifting a finger after a pinch isn't a tap
  if (fingers.size < 2) pinch = null;
};
window.addEventListener('pointerup', liftFinger);
window.addEventListener('pointercancel', liftFinger);
// on a touch device the browser's address bar sliding in and out resizes the window by a few pixels, mid-gesture: that must not re-fit the map
let lastWidth = innerWidth;
window.addEventListener('resize', () => {
  const heightOnly = innerWidth === lastWidth; lastWidth = innerWidth;
  if (matchMedia('(pointer: coarse)').matches && (heightOnly || drag || pinch)) return;
  fit(false);
});
$('#z-in').onclick = () => zoomBy(1.25);
$('#z-out').onclick = () => zoomBy(0.8);
$('#z-fit').onclick = () => fit(true);
