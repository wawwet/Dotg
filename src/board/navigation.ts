// @ts-nocheck
// ======================= navigation =======================
function setHash(container, sel) {
  if (container.startsWith('q:')) return; // answer views are transient
  const p = new URLSearchParams();
  // a page embedding the map can say tour=0 or ask=host; keep them while moving around
  const kept = new URLSearchParams(location.hash.slice(1));
  for (const key of ['tour', 'ask']) if (kept.get(key) !== null) p.set(key, kept.get(key));
  if (container !== 'root') p.set('v', container);
  if (sel && typeof sel === 'string') p.set('s', sel);
  const s = p.toString();
  try { if (location.hash.slice(1) !== s) history.pushState(null, '', s ? '#' + s : location.pathname + location.search); } catch {}
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  let v = p.get('v') || 'root', s = p.get('s');
  if (v !== 'root' && !parentOf.has(v)) v = 'root';
  if (s && !parentOf.has(s) && !s.startsWith('x:') && !s.startsWith('m:')) s = null;
  return { v, s };
}
window.addEventListener('popstate', () => { const { v, s } = readHash(); go(v, { select: s, push: false }); });

async function go(container, { select: sel = null, push = true, zoomFrom = null, after, force = false } = {}) {
  hideTip();
  custom.panel = null;
  const changed = container !== state.container;
  state.container = container; state.selected = sel;
  if (push) setHash(container, sel);
  if (!changed && state.layout && !force) { applySelection(); renderPanel(); if (after) after(); return; }
  const c = zoomFrom && state.layout?.children.find((x) => x.id === zoomFrom);
  if (c) {
    const r = stageRect();
    const k = Math.min(r.width / c.width, r.height / c.height) * 0.6;
    setT({ k, x: r.width / 2 - (c.x + c.width / 2) * k, y: r.height / 2 - (c.y + c.height / 2) * k }, true);
    vp.style.opacity = '0';
    await new Promise((ok) => setTimeout(ok, 260));
  }
  vp.classList.remove('anim'); vp.style.opacity = '0';
  await render({ after: () => { vp.classList.add('anim'); requestAnimationFrame(() => { vp.style.opacity = '1'; }); setTimeout(() => vp.classList.remove('anim'), 340); renderPanel(); if (after) after(); } });
}
function open(item) {
  if (item.startsWith('x:')) { reveal(connEntity(item)); return; }
  if (item.startsWith('m:')) return;
  if (state.container === 'q:answer' && !drillable(item)) { reveal(item); return; }
  if (!drillable(item)) { select(item); return; }
  closeSheet();
  go(item, { zoomFrom: item });
}
function up() { if (state.container === 'root') return; closeSheet(); const from = state.container; go(parentOf.get(from) || 'root', { select: from }); }
function reveal(item) {
  if (item === 'root') return go('root');
  const container = parentOf.get(item) || 'root';
  go(container, { select: item, after: () => { const g = state.chipEls.get(item); if (g) { g.classList.remove('flash'); void g.getBBox(); g.classList.add('flash'); centerOn(item); } } });
}
/** Moves the map just far enough that a box isn't hidden behind the top bar or the sheet; the zoom and everything else stay as they are. */
function bringIntoView(item) {
  const c = state.layout?.children.find((x) => x.id === item); if (!c) return;
  const a = freeArea(), { k, x, y } = state.t;
  const box = { l: c.x * k + x, t: c.y * k + y, w: c.width * k, h: c.height * k };
  let dx = 0, dy = 0;
  if (box.l + box.w > a.x + a.w) dx = a.x + a.w - (box.l + box.w);
  if (box.l + dx < a.x) dx = a.x - box.l;
  if (box.t + box.h > a.y + a.h) dy = a.y + a.h - (box.t + box.h);
  if (box.t + dy < a.y) dy = a.y - box.t;
  if (dx || dy) setT({ k, x: x + dx, y: y + dy }, true);
}
function centerOn(item) {
  const c = state.layout?.children.find((x) => x.id === item); if (!c) return;
  const a = freeArea();
  const k = Math.max(state.t.k, 0.75);
  setT({ k, x: a.x + a.w / 2 - (c.x + c.width / 2) * k, y: a.y + a.h / 2 - (c.y + c.height / 2) * k }, true);
}
