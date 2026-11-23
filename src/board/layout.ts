// @ts-nocheck
// ======================= layout =======================
const measure = document.createElement('canvas').getContext('2d');
const textW = (s, px = 12, w = 500) => { measure.font = `${w} ${px}px Inter, system-ui, sans-serif`; return measure.measureText(s).width; };

async function layout(view) {
  const deg = new Map();
  const bump = (id) => deg.set(id, (deg.get(id) || 0) + 1);
  for (const e of view.edges) { bump(e.a); bump(e.b); }
  const children = [];
  for (const item of view.visible) {
    const [w, hh] = SIZES[info(item).type] || SIZES.file;
    const ext = item.startsWith('n:') && nodes.get(item.slice(2)).kind === 'external';
    children.push({ id: item, width: w, height: Math.max(hh + cardExtraH(item) + (answerNote(item) ? NOTE_H : 0), (deg.get(item) || 0) * 7 + 28), ...(ext ? { layoutOptions: { 'elk.layered.layering.layerConstraint': 'LAST' } } : {}) });
  }
  for (const c of view.connectors) {
    children.push({ id: c.id, width: clamp(textW(info(c.entity).name, 13) + 84, 150, 320), height: Math.max(42, (deg.get(c.id) || 0) * 7 + 14),
      layoutOptions: { 'elk.layered.layering.layerConstraint': c.side === 'in' ? 'FIRST_SEPARATE' : 'LAST_SEPARATE' } });
  }
  return elk.layout({
    id: 'g', children,
    edges: view.edges.map((e) => ({ id: e.id, sources: [e.a], targets: [e.b] })),
    layoutOptions: {
      'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', 'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.spacing.nodeNodeBetweenLayers': '130', 'elk.spacing.nodeNode': '32',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '8', 'elk.spacing.edgeEdge': '8', 'elk.layered.spacing.edgeNodeBetweenLayers': '24',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX', 'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.thoroughness': '12', 'elk.separateConnectedComponents': 'true', 'elk.spacing.componentComponent': '80',
      'elk.padding': '[top=40,left=40,bottom=40,right=40]',
    },
  });
}

// ======================= render =======================
function roundedPath(pts, r = 10) {
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const d1 = Math.hypot(b.x - a.x, b.y - a.y), d2 = Math.hypot(c.x - b.x, c.y - b.y);
    const rr = Math.min(r, d1 / 2, d2 / 2);
    if (!rr) { d += `L${b.x},${b.y}`; continue; }
    const p1 = { x: b.x + ((a.x - b.x) * rr) / d1, y: b.y + ((a.y - b.y) * rr) / d1 };
    const p2 = { x: b.x + ((c.x - b.x) * rr) / d2, y: b.y + ((c.y - b.y) * rr) / d2 };
    d += `L${p1.x.toFixed(1)},${p1.y.toFixed(1)}Q${b.x},${b.y} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  const z = pts[pts.length - 1];
  return d + `L${z.x},${z.y}`;
}

let renderToken = 0;
async function render(opts = {}) {
  const token = ++renderToken;
  const view = buildView(state.container);
  const loading = setTimeout(() => $('#loading').classList.add('on'), 160);
  let res;
  try { res = await layout(view); }
  catch (e) { console.error(e); clearTimeout(loading); $('#loading').classList.remove('on'); $('#empty').hidden = false; $('#empty').textContent = 'Layout failed: ' + e.message; return; }
  clearTimeout(loading);
  $('#loading').classList.remove('on');
  if (token !== renderToken) return;
  state.view = view; state.layout = res;
  queueMicrotask(() => emit('render', { container: state.container, view }));
  draw(view, res);
  renderContext(); renderCrumbs(); renderLegend(view);
  $('#empty').hidden = view.visible.length > 0;
  $('#empty').textContent = view.visible.length ? '' : 'Nothing inside.';
  if (opts.keepTransform) applyTransform(); else fit(false);
  applySelection();
  if (opts.after) opts.after();
}

function draw(view, res) {
  vp.innerHTML = '';
  state.bounds = { x: 0, y: 0, w: res.width, h: res.height };
  const edgeById = new Map(view.edges.map((e) => [e.id, e]));
  // layers, bottom to top: traces, flow effects (walkthrough line + pulse), cards, port dots
  const gCols = el('g', { class: 'cols' }, vp);
  const gEdges = el('g', { class: 'edges' }, vp), gFx = el('g', {}, vp), gNodes = el('g', {}, vp), gPorts = el('g', { class: 'edges' }, vp);
  state.fxLayer = gFx;
  drawColumns(gCols, view, res);
  state.edgeEls = new Map(); state.chipEls = new Map();
  for (const re of res.edges || []) {
    const e = edgeById.get(re.id), s = re.sections?.[0];
    if (!s) continue;
    const pts = [s.startPoint, ...(s.bendPoints || []), s.endPoint];
    const d = roundedPath(pts, 14);
    const g = el('g', { class: `edge k-${e.k}`, style: `color:var(--k-${e.k})` }, gEdges);
    const width = 1.3 + Math.min(4, Math.log2(e.w + 1)) * 0.5;
    el('path', { class: 'trace', d, 'stroke-width': width.toFixed(2) }, g);
    el('path', { class: 'flow', d }, g);
    el('path', { class: 'hit', d }, g);
    const pg = el('g', { class: `edge k-${e.k}`, style: `color:var(--k-${e.k})` }, gPorts);
    el('circle', { class: 'port', cx: s.startPoint.x, cy: s.startPoint.y, r: 3.4 }, pg);
    el('circle', { class: 'port', cx: s.endPoint.x, cy: s.endPoint.y, r: 3.4 }, pg);
    g.addEventListener('mouseenter', (ev) => showTip(ev, edgeTip(e)));
    g.addEventListener('mousemove', moveTip);
    g.addEventListener('mouseleave', hideTip);
    g.addEventListener('click', (ev) => { ev.stopPropagation(); select({ edge: e.id }); });
    g.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); hideTip(); openMenu(ev, edgeMenu(e)); });
    state.edgeEls.set(e.id, { g, pg, d, e });
  }
  // cards rise in left-to-right, a few ms apart
  const order = res.children.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const delay = new Map(order.map((c, i) => [c.id, Math.min(i * 18, 360)]));
  for (const c of res.children) {
    const g = el('g', { class: 'node', transform: `translate(${c.x},${c.y})` }, gNodes);
    const fo = el('foreignObject', { x: -GUTTER, y: -GUTTER, width: c.width + GUTTER * 2, height: c.height + GUTTER * 2 }, g);
    fo.innerHTML = `<div class="fo-pad">${c.id.startsWith('x:') ? connectorHTML(view.connectors.find((x) => x.id === c.id)) : cardHTML(c.id)}</div>`;
    fo.querySelector('.card')?.style.setProperty('--d', `${delay.get(c.id)}ms`);
    g.addEventListener('click', (ev) => { ev.stopPropagation(); select(c.id); });
    g.addEventListener('dblclick', (ev) => { ev.stopPropagation(); if (ev.button !== 0) return; hideTip(); open(c.id); });
    g.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); hideTip(); openMenu(ev, itemMenu(c.id)); });
    g.addEventListener('mouseenter', (ev) => tipSoon(ev, () => cardTip(c.id)));
    g.addEventListener('mousemove', moveTip);
    g.addEventListener('mouseleave', hideTip);
    state.chipEls.set(c.id, g);
  }
}

/** Brackets over the three columns of a view that has outside connections: what uses this part (left),
 *  what's inside it (middle), and what it uses (right). Drawn in map space so they pan and zoom with it. */
function drawColumns(g, view, res) {
  if (!view.connectors?.length || state.container === 'root' || state.container === 'q:answer') return;
  const span = (cs) => cs.length ? [Math.min(...cs.map((c) => c.x)), Math.max(...cs.map((c) => c.x + c.width))] : null;
  const ins = res.children.filter((c) => c.id.startsWith('x:in:'));
  const outs = res.children.filter((c) => c.id.startsWith('x:out:'));
  const mid = res.children.filter((c) => !c.id.startsWith('x:'));
  const y = Math.min(...res.children.map((c) => c.y)) - 26;
  const cols = [[span(ins), 'Used by'], [span(mid), `Inside ${info(state.container).name}`], [span(outs), 'Uses']];
  for (const [s, label] of cols) {
    if (!s) continue;
    const [x0, x1] = s, cx = (x0 + x1) / 2;
    const half = Math.min(textW(label, 13, 500) / 2 + 10, (x1 - x0) / 2 - 12);
    // ⌐—— label ——¬ : end ticks curl down toward the cards, with a gap in the line for the label
    el('path', { d: `M${x0},${y + 9} v-5 q0,-4 4,-4 H${cx - half} M${cx + half},${y} H${x1 - 4} q4,0 4,4 v5` }, g);
    el('text', { x: cx, y }, g).textContent = revealHidden(label);
  }
}

// ======================= tooltips =======================
const tip = $('#tooltip');
let tipTimer = null, lastPointer = null;
// a tap also sends mouseenter, so remember whether the last pointer was a finger: hover tooltips are for a mouse
let touching = false;
['pointerdown', 'pointermove'].forEach((t) => window.addEventListener(t, (ev) => { touching = ev.pointerType === 'touch'; }, { capture: true, passive: true }));
function showTip(ev, html) { clearTimeout(tipTimer); if (!html || touching || drag?.moved || !$('#ctxmenu').hidden) return; tip.innerHTML = html; tip.hidden = false; moveTip(ev); }
/** Cards explain themselves after a short hover, so passing over them doesn't flicker tooltips. */
function tipSoon(ev, make) { clearTimeout(tipTimer); lastPointer = ev; tipTimer = setTimeout(() => showTip(lastPointer, make()), 420); }
function moveTip(ev) {
  lastPointer = ev;
  if (tip.hidden) return;
  const r = $('#stage').getBoundingClientRect();
  let x = ev.clientX - r.left + 18, y = ev.clientY - r.top + 18;
  if (x + tip.offsetWidth + 12 > r.width) x = ev.clientX - r.left - tip.offsetWidth - 14;
  if (y + tip.offsetHeight + 12 > r.height) y = ev.clientY - r.top - tip.offsetHeight - 14;
  tip.style.left = Math.max(8, x) + 'px'; tip.style.top = Math.max(8, y) + 'px'; // flipped on a narrow screen, it still stays on it
}
function hideTip() { clearTimeout(tipTimer); tip.hidden = true; }
function endpointsOf(e) {
  const m = new Map();
  for (const l of e.links) for (const [ri] of l.calls || []) if (ri != null) m.set(ri, (m.get(ri) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([ri, n]) => ({ r: routes[ri], i: ri, n }));
}
function edgeTip(e) {
  if (e.k === 'contains') return `<div class="tt">${h(nameOf(e.a))} contains ${h(nameOf(e.b))}</div>`;
  const eps = endpointsOf(e);
  const names = [...new Set(e.links.flatMap((l) => l.names || []))];
  const labels = [...new Set(e.links.flatMap((l) => l.labels || []))].filter((x) => !/^[A-Z]+ \//.test(x));
  const desc = e.links.map((l) => l.desc).find(Boolean);
  const meta = eps.length ? eps.slice(0, 4).map((x) => `${x.r.m} ${x.r.p}`).join('\n') + (eps.length > 4 ? `\n+${eps.length - 4} more` : '')
    : names.length ? 'uses ' + names.slice(0, 8).join(', ') + (names.length > 8 ? '…' : '') : labels.slice(0, 4).join('\n');
  return `<div class="tt">${h(nameOf(e.a))} → ${h(nameOf(e.b))}</div><div class="td">${h(KIND_LABEL[e.k])} · ${plural(e.w, 'connection')}${eps.length ? ` · ${plural(eps.length, 'endpoint')}` : ''}</div>${desc ? `<div class="td">${h(desc)}</div>` : ''}${meta ? `<div class="tp">${h(meta)}</div>` : ''}<div class="th"><span><span class="kbd">click</span> details</span><span><span class="kbd">right-click</span> more</span></div>`;
}

// ======================= right-click menus =======================
const ctxEl = $('#ctxmenu');
function openMenu(ev, items) {
  const acts = [];
  ctxEl.innerHTML = items.filter(Boolean).map((it) => {
    if (it === '-') return '<div class="mi-sep"></div>';
    if (it.title) return `<div class="mi-title">${h(it.title)}</div>`;
    acts.push(it.run);
    return `<button class="mi" data-k="${acts.length - 1}">${iconI(it.icon || 'right')}<span>${h(it.label)}</span>${it.hint ? `<span class="hint">${h(it.hint)}</span>` : ''}</button>`;
  }).join('').replace(/^(<div class="mi-sep"><\/div>)+|(<div class="mi-sep"><\/div>)+$/g, '');
  ctxEl.querySelectorAll('.mi').forEach((b) => b.onclick = (e) => { e.stopPropagation(); closeMenu(); acts[+b.dataset.k](); });
  ctxEl.hidden = false;
  const w = ctxEl.offsetWidth, hgt = ctxEl.offsetHeight;
  const x = Math.min(ev.clientX, innerWidth - w - 8), y = Math.min(ev.clientY, innerHeight - hgt - 8);
  ctxEl.style.left = x + 'px'; ctxEl.style.top = y + 'px';
  ctxEl.style.transformOrigin = `${ev.clientX - x}px ${ev.clientY - y}px`;
}
function closeMenu() { ctxEl.hidden = true; }
function itemMenu(id) {
  const real = id.startsWith('x:') ? connEntity(id) : id.startsWith('m:') ? 'f:' + id.slice(2) : id;
  const i = info(real);
  const path = i.type === 'route' ? `${i.r.m} ${i.r.p}` : i.type === 'node' ? (i.n.paths || []).join(' ') : i.path;
  const fileForEditor = i.type === 'file' ? [i.f.p, 1] : i.type === 'route' ? [i.r.f, i.r.l] : i.type === 'symbol' ? [i.f.p, i.s[2]] : null;
  const url = fileForEditor && editorUrl(...fileForEditor);
  return [
    { title: i.name },
    id.startsWith('x:') ? { label: `Go to ${i.name}`, icon: 'right', hint: '2×click', run: () => reveal(real) }
      : drillable(real) && state.container !== real ? { label: 'Open', icon: 'drill', hint: '2×click', run: () => open(real) } : null,
    state.container === 'q:answer' && !id.startsWith('x:') ? { label: 'Show on the map', icon: 'external', run: () => reveal(real) } : null,
    EXPORTED ? (HOST_ASK ? { label: 'Ask about this', icon: 'spark', run: () => askHost([real]) } : null) : { label: 'Ask about this', icon: 'spark', run: () => addAskContext(real) },
    { label: 'Show details', icon: 'panel', run: () => { setPanel(true); if (id.startsWith('x:')) reveal(real); else select(id); } },
    '-',
    path ? { label: i.type === 'route' ? 'Copy endpoint' : 'Copy path', icon: 'copy', run: () => copy(path) } : null,
    { label: 'Copy name', icon: 'copy', run: () => copy(i.name) },
    url ? { label: 'Open in editor', icon: 'open', run: () => { location.href = url; } } : null,
  ];
}
function edgeMenu(e) {
  const ep = (x) => x.startsWith('x:') ? connEntity(x) : x.startsWith('m:') ? 'f:' + x.slice(2) : x;
  return [
    { title: `${nameOf(e.a)} → ${nameOf(e.b)}` },
    EXPORTED ? (HOST_ASK ? { label: 'Ask about this connection', icon: 'spark', run: () => askHost([ep(e.a), ep(e.b)]) } : null) : { label: 'Ask about this connection', icon: 'spark', run: () => { addAskContext(ep(e.a)); addAskContext(ep(e.b)); } },
    { label: 'Show details', icon: 'panel', run: () => { setPanel(true); select({ edge: e.id }); } },
    '-',
    { label: `Go to ${nameOf(e.a)}`, icon: 'left', run: () => reveal(ep(e.a)) },
    { label: `Go to ${nameOf(e.b)}`, icon: 'right', run: () => reveal(ep(e.b)) },
  ];
}
function canvasMenu() {
  return [
    { label: 'Fit to screen', icon: 'fit', hint: 'F', run: () => fit(true) },
    state.container !== 'root' ? { label: 'Up one level', icon: 'left', hint: '⌫', run: up } : null,
    state.container !== 'root' ? { label: 'Back to overview', icon: 'home', run: () => go('root') } : null,
    '-',
    { label: 'Search', icon: 'search', hint: '/', run: openPalette },
    EXPORTED ? (HOST_ASK ? { label: 'Ask about this view', icon: 'spark', run: () => askHost(state.container !== 'root' && state.container !== 'q:answer' ? [state.container] : []) } : null) : { label: 'Ask about this view', icon: 'spark', run: () => { if (state.container !== 'root' && state.container !== 'q:answer') addAskContext(state.container); askInput.focus(); } },
  ];
}
// An exported copy shown inside another page has no Ask bar of its own, but the page around it may have one. That
// page opts in by opening the map with `ask=host` in the address's hash; then "Ask about this" sends the chosen
// items (ids and names only) to it as a `floorplan:ask` message. Without the flag, an exported copy sends nothing.
function askHost(ids) {
  const items = ids.filter((id) => Q.exists(id)).map((id) => ({ id, name: info(id).name }));
  window.parent.postMessage({ type: 'floorplan:ask', items }, '*');
  toast(items.length ? `Asking about ${items.map((x) => x.name).join(' and ')}` : 'Ask about this view');
}
svg.addEventListener('contextmenu', (ev) => { ev.preventDefault(); hideTip(); openMenu(ev, canvasMenu()); });
window.addEventListener('pointerdown', (ev) => { if (!ctxEl.hidden && !ctxEl.contains(ev.target)) closeMenu(); }, true);
window.addEventListener('blur', closeMenu);
