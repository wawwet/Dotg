// @ts-nocheck
(() => {
'use strict';
const G = window.FLOORPLAN;
// who answers questions and takes "Fix with …" prompts: the CLI the map server runs, else the agent that built the map.
// A map made without an agent session (meta.agent "none", e.g. in CI) and opened without the server names none.
const AGENT_ID = window.FLOORPLAN_SERVER?.engine || window.FLOORPLAN_SERVER?.want || G?.meta.agent;
const AGENT = AGENT_ID === 'codex'
  ? { id: 'codex', name: 'Codex', app: 'Codex', cli: 'Codex', docs: 'https://developers.openai.com/codex',
      signIn: 'Open the Codex app (or run <code>codex login</code> in a terminal) to sign in, then ask again.' }
  : AGENT_ID === 'none'
  ? { id: 'none', name: 'AI', app: 'your AI coding agent', cli: 'the Claude Code CLI or Codex', docs: 'https://github.com/haydenschmitty/floorplan#install',
      signIn: 'Sign in to it in a terminal, then ask again.' }
  : { id: 'claude', name: 'Claude', app: 'Claude Code', cli: 'the Claude Code CLI', docs: 'https://docs.claude.com/en/docs/claude-code/overview',
      signIn: 'Run <code>claude</code> in a terminal once to sign in, then ask again.' };
const Cap = (t) => t[0].toUpperCase() + t.slice(1);
if (!G) { document.body.innerHTML = '<p style="padding:2rem">No data. Run build.mjs.</p>'; return; }
// a blueprint: planned from a PRD, so its files don't exist yet (no line counts, nothing to open in an editor)
const PLAN = !!G.meta.blueprint;
// an exported copy (serve.mjs --export, or the Export button): read-only, for people without Claude or Codex
const EXPORTED = G.meta.exported || null;
// set when an exported copy is embedded in a page that takes its "Ask about this" (see askHost)
const HOST_ASK = !!EXPORTED && window.parent !== window && new URLSearchParams(location.hash.slice(1)).get('ask') === 'host';
if (typeof ELK === 'undefined') { document.body.innerHTML = '<p style="padding:2rem">Could not load the ELK layout engine. Rebuild the map with build.mjs.</p>'; return; }

const NS = 'http://www.w3.org/2000/svg';
const $ = (s) => document.querySelector(s);
const svg = $('#svg'), vp = $('#viewport'), panel = $('#panel');
const elk = new ELK();
const KINDS = ['import', 'http', 'call', 'rpc', 'event', 'queue', 'data', 'config'];
// connection names: plain by default, developer terms when "Show technical detail" is on
const KIND_TECH = { contains: 'Contains', import: 'Imports', http: 'HTTP', call: 'Calls', rpc: 'RPC', event: 'Events', queue: 'Queues', data: 'Data', config: 'Config' };
const KIND_PLAIN = { contains: 'Contains', import: 'Uses', http: 'Web requests', call: 'Calls', rpc: 'Calls', event: 'Events', queue: 'Background jobs', data: 'Reads & writes data', config: 'Settings' };
const KIND_LABEL = new Proxy({}, { get: (_, k) => (technical() ? KIND_TECH : KIND_PLAIN)[k] || k });
let technicalFlag = false;
const technical = () => technicalFlag;
const METHODS = { GET: 1, POST: 1, PUT: 1, PATCH: 1, DELETE: 1, CALL: 1 };
/** Text for HTML, as shown to people (see revealHidden below). */
const h = (s) => esc(revealHidden(s));
/** An id or path for an attribute the page reads back (data-go, data-copy…): exactly as it is, only escaped. */
const hk = (s) => esc(s);
// Text from the code and its descriptions is shown as it really is: characters that are invisible, or that
// reorder the text around them (right-to-left overrides and the like, which can make "invoice[U+202E]txt.js" read as
// something else), are shown as a visible [U+202E] marker. Only what's displayed changes; ids and paths don't.
const INVISIBLE = /[\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]/g;
const revealHidden = (s) => String(s ?? '').replace(INVISIBLE, (c) => `[U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}]`);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// ---------- when the browser says no ----------
// A map embedded in a sandboxed frame, opened in a private window or under strict settings may get no storage,
// no clipboard and no new windows. These helpers behave the same either way, and say so plainly when they can't.
// Settings the browser won't save are kept in memory instead, so they still hold until the page is closed;
// store.persistent says whether they will last beyond that.
const store = (() => {
  const mem = new Map(); // JSON text, only for what the browser refused to save
  let persistent = (() => { try { localStorage.getItem('floorplan:panel'); return true; } catch { return false; } })();
  return {
    get(k, d) {
      if (mem.has(k)) { try { return JSON.parse(mem.get(k)) ?? d; } catch { return d; } }
      try { return JSON.parse(localStorage.getItem('floorplan:' + k) ?? localStorage.getItem('show-code:' + k)) ?? d; } catch { return d; }
    },
    set(k, v) {
      try { localStorage.setItem('floorplan:' + k, JSON.stringify(v)); mem.delete(k); } catch { persistent = false; mem.set(k, JSON.stringify(v)); }
    },
    get persistent() { return persistent; },
  };
})();
function selectText(el) { try { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } catch {} }
// the older way to copy, for browsers that refuse the clipboard API (an embedding page has to allow it) or lack it
function copyByCommand(text) {
  let ok = false;
  const ta = document.createElement('textarea'), was = document.activeElement;
  ta.value = text; ta.setAttribute('readonly', ''); ta.setAttribute('aria-hidden', 'true');
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none';
  try { document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy') === true; } catch {}
  ta.remove();
  try { if (was && was !== document.body) was.focus({ preventScroll: true }); } catch {}
  return ok;
}
/** Shows text the browser wouldn't copy, selected so it can be copied by hand: where it already is on screen (`shown`), or in a small window. */
function copyByHand(text, shown) {
  if (shown && shown.isConnected) { selectText(shown); toast('This browser blocked copying. The text is selected, ready to copy.'); return; }
  const m = showModal({ title: 'Copy it yourself', html: `<p>This browser didn’t let the map use the clipboard. The text is selected below, ready to copy.</p><pre>${h(text)}</pre>` });
  selectText(m.el.querySelector('pre'));
}
/** Copies text. Resolves true only when it really was copied; otherwise shows it to copy by hand (unless quiet) and resolves false. */
function copy(text, { select: shown = null, quiet = false } = {}) {
  text = String(text ?? '');
  let p = null;
  try { p = navigator.clipboard?.writeText(text) || null; } catch {}
  const done = p ? Promise.resolve(p).then(() => true, () => copyByCommand(text)) : Promise.resolve(copyByCommand(text));
  return done.then((ok) => { if (!ok && !quiet) copyByHand(text, shown); return ok; });
}
/** An address the browser wouldn't open in a new window, shown to copy and open by hand. */
function showAddress(url) {
  const m = showModal({ title: 'Open this address', html: `<p>This browser didn’t let the map open a new window. Copy the address and open it yourself:</p><pre>${h(url)}</pre>`,
    actions: [{ label: 'Copy address', primary: true, icon: 'copy', keepOpen: true, onClick: () => { copy(url, { select: pre }).then((ok) => { if (ok) toast('Copied'); }); } }] });
  const pre = m.el.querySelector('pre');
  selectText(pre);
}
/** Opens an address in a new window, with no way back to this page. True if it opened; if the browser blocked it, shows the address instead (unless quiet). */
function openWindow(url, { quiet = false } = {}) {
  url = String(url);
  let w = null;
  try { w = window.open('', '_blank'); } catch {}
  if (w) {
    try { w.opener = null; w.location.href = url; return true; } catch { try { w.close(); } catch {} }
  }
  if (!quiet) showAddress(url);
  return false;
}
// ---------- end: when the browser says no ----------
const fmt = (n) => n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
const dirname = (p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

// ---------- icons ----------
const P = {
  ui: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  service: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  worker: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  library: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  feature: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  config: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  test: '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/><path d="M7 15h10"/>',
  script: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  infra: '<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.5 3.5 0 0 0 7 18z"/>',
  external: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.5 5.7 3.5 9s-1 6.3-3.5 9c-2.5-2.7-3.5-5.7-3.5-9s1-6.3 3.5-9z"/>',
  misc: '<circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/>',
  dir: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M10 13l-2 2 2 2M14 13l2 2-2 2"/>',
  module: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  function: '<path d="M10 20c2 0 2.5-1.5 3-4l2-9c.5-2.5 1-4 3-4M8 10h8"/>',
  class: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M14.5 9.5a3.5 3.5 0 1 0 0 5"/>',
  route: '<path d="M4 12h12M12 6l6 6-6 6"/><path d="M20 5v14"/>',
  in: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/>',
  out: '<path d="M7 17 17 7M8 7h9v9"/>',
  open: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  drill: '<path d="M9 18l6-6-6-6"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="3"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  spark: '<path d="M12 3.5 13.8 9a2 2 0 0 0 1.2 1.2l5.5 1.8-5.5 1.8a2 2 0 0 0-1.2 1.2L12 20.5 10.2 15A2 2 0 0 0 9 13.8L3.5 12 9 10.2A2 2 0 0 0 10.2 9z"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  home: '<path d="m3 11 9-7 9 7"/><path d="M5 10v10h14V10"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24">${P[k] || P.file}</svg>`;
const iconI = (k) => `<svg class="i" viewBox="0 0 24 24">${P[k] || P.file}</svg>`;
const symIcon = (kind) => (['class', 'interface', 'protocol', 'actor', 'struct', 'type', 'enum', 'record', 'trait', 'object'].includes(kind) ? 'class' : 'function');

// ======================= model =======================
const nodes = new Map(G.nodes.map((n) => [n.id, n]));
const files = new Map(G.files.map((f) => [f.p, f]));
const routes = G.routes || [];
const parentOf = new Map();
const kids = new Map();
const addChild = (p, item) => { parentOf.set(item, p); if (!kids.has(p)) kids.set(p, []); kids.get(p).push(item); };
const dirs = new Map();

for (const n of G.nodes) addChild(n.parent ? 'n:' + n.parent : 'root', 'n:' + n.id);
const filesByNode = new Map();
for (const f of G.files) { if (!filesByNode.has(f.n)) filesByNode.set(f.n, []); filesByNode.get(f.n).push(f); }
const GROUP_AT = 24;
for (const [nid, list] of filesByNode) {
  const parent = 'n:' + nid;
  if (list.length <= GROUP_AT) { list.forEach((f) => addChild(parent, 'f:' + f.p)); continue; }
  const dirsOf = list.map((f) => dirname(f.p).split('/'));
  let common = dirsOf[0].slice();
  for (const d of dirsOf) { let i = 0; while (i < common.length && d[i] === common[i]) i++; common = common.slice(0, i); }
  const groups = new Map();
  list.forEach((f, i) => {
    const seg = dirsOf[i][common.length];
    const key = seg === undefined ? '' : [...common, seg].join('/');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  });
  for (const [key, fs] of groups) {
    if (!key || fs.length < 2) { fs.forEach((f) => addChild(parent, 'f:' + f.p)); continue; }
    const did = `d:${nid}|${key}`;
    dirs.set(did, { node: nid, path: key, files: fs });
    addChild(parent, did);
    fs.forEach((f) => addChild(did, 'f:' + f.p));
  }
}
// inside a file: its endpoints, then the exports that aren't route handlers
const routesByFile = new Map();
routes.forEach((r, i) => { if (!routesByFile.has(r.f)) routesByFile.set(r.f, []); routesByFile.get(r.f).push(i); });
for (const f of G.files) {
  const rs = routesByFile.get(f.p) || [];
  const handlers = new Set(rs.map((i) => routes[i].h));
  rs.forEach((i) => addChild('f:' + f.p, 'r:' + i));
  (f.s || []).forEach((s, i) => { if (!handlers.has(s[0])) addChild('f:' + f.p, `s:${f.p}#${i}`); });
}

const chainCache = new Map();
function chain(item) {
  if (chainCache.has(item)) return chainCache.get(item);
  const out = [item];
  let p = parentOf.get(item);
  while (p && p !== 'root') { out.push(p); p = parentOf.get(p); }
  if (item !== 'root') out.push('root');
  chainCache.set(item, out);
  return out;
}
// Recent work (G.recent): the cards Claude just changed, and how many changes sit inside each part
const recentTasks = G.recent?.tasks || [];
const recentBy = new Map();
for (const it of G.recent?.items || []) { if (!parentOf.has(it.id)) continue; if (!recentBy.has(it.id)) recentBy.set(it.id, []); recentBy.get(it.id).push(it); }
const recentIn = new Map();
for (const id of recentBy.keys()) for (const a of chain(id).slice(1)) if (a !== 'root') { if (!recentIn.has(a)) recentIn.set(a, []); recentIn.get(a).push(id); }
const recentOf = (item) => recentBy.get(item.startsWith('m:') ? 'f:' + item.slice(2) : item);
const recentLabel = (list) => (list.some((x) => x.change === 'new') ? 'New' : 'Changed');
let recentShown = !!store.get('recent-hl', true);
const setRecentShown = (on) => { recentShown = on; store.set('recent-hl', on); document.body.classList.toggle('no-recent', !on); };
document.body.classList.toggle('no-recent', !recentShown);
const symOf = (item) => { const m = /^s:(.*)#(\d+)$/.exec(item); const f = files.get(m[1]); return { f, s: f.s[+m[2]] }; };
function humanize(s) { s = s.replace(/[_\-.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim(); return s.charAt(0).toUpperCase() + s.slice(1); }

function info(item) {
  if (item === 'root') return { type: 'root', name: G.project.name, desc: G.project.summary || '', kind: 'root' };
  if (item === 'q:answer') return { type: 'answer', name: state.answer?.title || 'Answer', desc: state.answer?.question || '', kind: 'answer' };
  const t = item.slice(0, 2);
  if (t === 'n:') { const n = nodes.get(item.slice(2)); return { type: 'node', name: n.label, desc: n.summary, kind: n.kind, n }; }
  if (t === 'd:') { const d = dirs.get(item); return { type: 'dir', name: humanize(d.path.split('/').pop()), desc: `${plural(d.files.length, 'file')} in ${d.path}/`, kind: 'dir', d, path: d.path + '/' }; }
  if (t === 'f:') { const f = files.get(item.slice(2)); return { type: 'file', name: f.name, desc: f.d, kind: 'file', f, path: f.p }; }
  if (t === 'm:') { const f = files.get(item.slice(2)); return { type: 'module', name: f.name, desc: f.d, kind: 'module', f, path: f.p }; }
  if (t === 'r:') { const r = routes[+item.slice(2)]; return { type: 'route', name: r.name, desc: r.d, kind: 'route', r, f: files.get(r.f), path: `${r.m} ${r.p}` }; }
  if (t === 's:') { const { f, s } = symOf(item); return { type: 'symbol', name: s[0], desc: s[4] || '', kind: symIcon(s[1]), symKind: s[1], f, s, path: `${f.p}:${s[2]}` }; }
  return { type: 'unknown', name: item, desc: '', kind: 'misc' };
}
const connEntity = (id) => id.replace(/^x:(in|out):/, '');
const nameOf = (item) => info(item.startsWith('x:') ? connEntity(item) : item).name;
// in plain mode a file opens only when it has endpoints to show (its exports are developer detail)
const visibleKids = (item) => (kids.get(item) || []).filter((k) => technical() || !k.startsWith('s:'));
const drillable = (item) => /^(n:|d:|f:)/.test(item) && visibleKids(item).length > 0;
const methodVar = (m) => `var(--m-${m in METHODS ? m : 'ANY'})`;
const colorOf = (i) => i.type === 'route' ? methodVar(i.r.m) : `var(--n-${i.type === 'node' ? i.kind : i.type === 'symbol' ? 'symbol' : i.type})`;
const iconKey = (i) => i.type === 'node' ? i.kind : i.type === 'symbol' ? i.kind : i.type;

function statsOf(item) {
  const i = info(item);
  if (i.type === 'node') return i.n.stats;
  if (i.type === 'dir') return { files: i.d.files.length, loc: i.d.files.reduce((s, f) => s + f.loc, 0) };
  if (i.type === 'file' || i.type === 'module') return { files: 1, loc: i.f.loc };
  return null;
}
const nodePaths = (n) => n.paths?.length ? n.paths[0].replace(/\/\*\*$/, '') + (n.paths.length > 1 ? `  +${n.paths.length - 1}` : '') : n.hosts?.[0] || n.packages?.[0] || '';

// ======================= view projection =======================
const state = { container: 'root', selected: null, kinds: Object.fromEntries(KINDS.map((k) => [k, true])), t: { x: 0, y: 0, k: 1 }, layout: null, flow: null };

function project(item, ctx) {
  const ch = chain(item);
  for (const x of ch) { if (ctx.vis.has(x)) return { item: x }; if (x === ctx.container) return null; }
  if (ctx.cchain.has(item)) return null;
  const idx = ch.findIndex((x) => ctx.cchain.has(x));
  return { outside: ch[idx - 1] };
}
/** The visible export whose definition most closely precedes a line (the caller of an HTTP request). */
function enclosingSymbol(f, line) {
  let best = null;
  (f.s || []).forEach((s, i) => { if (s[2] <= line && (!best || s[2] > best.line)) best = { line: s[2], id: `s:${f.p}#${i}` }; });
  return best && parentOf.has(best.id) ? best.id : null;
}

/** An answer's ad-hoc board: just the cards Claude picked, and every connection among them. */
function buildAnswerView() {
  const visible = state.answer.items.map((x) => x.id);
  const vis = new Set(visible);
  const up = (x) => { for (const y of chain(x)) if (vis.has(y)) return y; return null; };
  // a file that isn't on the board but some of its endpoints/exports are: route to those instead
  const down = (x, names) => {
    if (!x.startsWith('f:')) return [];
    const inside = visible.filter((v) => v !== x && chain(v).includes(x));
    if (!names?.length) return inside;
    const f = files.get(x.slice(2));
    const byName = inside.filter((v) => v.startsWith('s:') && names.some((nm) => { const s = symOf(v).s; return nm === s[0] || (nm === 'default' && s[3]); }));
    return byName.length ? byName : inside;
  };
  const proj = (x, names) => { const u = up(x); return u ? [u] : down(x, names); };
  // one hidden hop: a screen that reaches a request through an API-client file that isn't on the board
  const importersOf = new Map();
  for (const l of G.links) if (l.k === 'import' && l.b.startsWith('f:')) { if (!importersOf.has(l.b)) importersOf.set(l.b, []); importersOf.get(l.b).push(l.a); }
  const viaHidden = (x) => [...new Set((importersOf.get(x) || []).map(up).filter(Boolean))];
  const agg = new Map();
  const add = (a, b, l, w) => {
    const key = `${a}>${b}>${l.k}`;
    let e = agg.get(key);
    if (!e) { e = { id: 'e' + agg.size, a, b, k: l.k, w: 0, links: [] }; agg.set(key, e); }
    e.w += w; if (!e.links.includes(l)) e.links.push(l);
  };
  for (const l of G.links) {
    if (!state.kinds[l.k]) continue;
    let srcs = proj(l.a), dsts = proj(l.b, l.names);
    if (!srcs.length && l.k === 'http' && l.a.startsWith('f:') && dsts.length) srcs = viaHidden(l.a);
    if (l.calls?.length) {
      const rs = [...new Set(l.calls.map(([ri]) => ri))].filter((ri) => ri != null && vis.has('r:' + ri)).map((ri) => 'r:' + ri);
      if (rs.length) dsts = rs;
      const f = l.a.startsWith('f:') ? files.get(l.a.slice(2)) : null;
      const syms = f ? [...new Set(l.calls.map(([, line]) => enclosingSymbol(f, line)).filter((s) => s && vis.has(s)))] : [];
      if (syms.length) srcs = syms;
    }
    for (const s of srcs) for (const d of dsts) if (s !== d && !chain(d).includes(s) && !chain(s).includes(d)) add(s, d, l, l.calls?.length ? l.calls.length : l.w);
  }
  // show containment (a file and its endpoint both on the board) as a faint line
  const containsLink = { k: 'contains', w: 1, a: '', b: '' };
  for (const v of visible) { const p = chain(v).slice(1).find((y) => vis.has(y)); if (p) add(p, v, containsLink, 1); }
  return { container: 'q:answer', visible, connectors: [], edges: [...agg.values()], hidden: 0 };
}
const answerNote = (item) => {
  if (state.container !== 'q:answer' || !state.answer) return null;
  const i = state.answer.items.findIndex((x) => x.id === item);
  return i < 0 || !state.answer.items[i].note ? null : { n: i + 1, text: state.answer.items[i].note };
};

/*__BOARD_MODULES__*/
// ======================= chrome: context, crumbs, legend =======================
function renderContext() {
  if (state.container === 'q:answer') {
    $('#context').innerHTML = `<div class="k"><span class="ico" style="--c:var(--on)">${icon(state.answer.icon || 'spark')}</span>${h(state.answer.kind || 'Answer')} · ${plural(state.answer.items.length, 'card')}</div><h1>${h(state.answer.title)}</h1><p>${h(state.answer.question)}</p>`;
    return;
  }
  const i = info(state.container);
  const kind = state.container === 'root' ? 'Overview' : i.type === 'node' ? i.kind.charAt(0).toUpperCase() + i.kind.slice(1) : i.type === 'dir' ? 'Folder' : i.type === 'file' ? 'File' : i.type;
  const badge = state.container === 'root' ? '' : `<span class="ico" style="--c:${colorOf(i)}">${icon(iconKey(i))}</span>`;
  $('#context').innerHTML = `<div class="k">${badge}${h(kind)}</div><h1>${h(i.name)}</h1>${i.desc ? `<p class="cd" id="ctx-desc">${h(i.desc)}</p>` : ''}${state.view?.hidden ? `<p class="cx" style="color:var(--text-3);font-size:12.5px;margin-top:8px">${state.view.hidden} more exports aren't imported by name anywhere; they're listed in the details panel.</p>` : ''}${i.desc ? '<button type="button" class="ctx-more" aria-controls="ctx-desc" hidden></button>' : ''}`;
  foldContext();
}
/** On a phone the description folds to one line; the More / Less toggle shows only when there's more to read, and the choice is remembered on this device. */
function foldContext() {
  const ctx = $('#context'), more = ctx.querySelector('.ctx-more'), desc = ctx.querySelector('.cd');
  if (!more || !desc) return;
  const open = store.get('contextOpen', false);
  ctx.classList.add('folded');
  const long = desc.scrollHeight > desc.clientHeight + 1 || !!ctx.querySelector('.cx');
  ctx.classList.toggle('folded', !open);
  more.hidden = !long;
  desc.inert = isPhone() && long && !open; // folded on a phone: links on the hidden lines can't be tabbed to; More opens it
  more.textContent = open ? 'Less' : 'More';
  more.setAttribute('aria-expanded', String(open));
  more.onclick = () => { store.set('contextOpen', !open); foldContext(); };
}
function renderCrumbs() {
  const c = $('#crumbs'); c.innerHTML = '';
  const path = chain(state.container).slice().reverse();
  path.forEach((item, idx) => {
    if (idx) { const s = document.createElement('span'); s.className = 'sep'; s.textContent = '/'; c.appendChild(s); }
    const b = document.createElement('button');
    b.textContent = revealHidden(item === 'root' ? 'Overview' : item === 'q:answer' ? `${state.answer.kind || 'Answer'}: ${state.answer.title}` : info(item).name);
    if (item === state.container) b.className = 'cur';
    b.onclick = () => go(item, { select: path[idx + 1] || null });
    c.appendChild(b);
  });
  $('#btn-up').hidden = state.container === 'root';
}
function renderLegend(view) {
  const total = {}; for (const l of G.links) total[l.k] = (total[l.k] || 0) + 1;
  const here = {}; for (const e of view.edges) here[e.k] = (here[e.k] || 0) + 1;
  const L = $('#legend'); L.innerHTML = '<div class="lh">Show connections</div>';
  const techRow = () => { const lab = document.createElement('label'); lab.className = 'tech' + (technical() ? '' : ' off'); lab.innerHTML = `<input type="checkbox" ${technical() ? 'checked' : ''}><span>Show technical detail</span><span class="tog" style="margin-left:auto"></span>`; lab.querySelector('input').onchange = (ev) => setTechnical(ev.target.checked); return lab; };
  let off = 0;
  for (const k of KINDS) {
    if (!total[k]) continue;
    if (!state.kinds[k]) off++;
    const lab = document.createElement('label');
    lab.className = state.kinds[k] ? '' : 'off';
    lab.innerHTML = `<input type="checkbox" ${state.kinds[k] ? 'checked' : ''}><span class="sw" style="background:var(--k-${k})"></span>${KIND_LABEL[k]}<span class="n">${here[k] || ''}</span><span class="tog"></span>`;
    lab.querySelector('input').onchange = (ev) => { state.kinds[k] = ev.target.checked; store.set('kinds', state.kinds); render({ keepTransform: true }); };
    L.appendChild(lab);
  }
  L.appendChild(techRow());
  if (recentBy.size) {
    const lab = document.createElement('label'); lab.className = 'tech' + (recentShown ? '' : ' off');
    lab.innerHTML = `<input type="checkbox" ${recentShown ? 'checked' : ''}><span>Highlight recent work</span><span class="tog" style="margin-left:auto"></span>`;
    lab.querySelector('input').onchange = (ev) => { setRecentShown(ev.target.checked); lab.classList.toggle('off', !ev.target.checked); };
    L.appendChild(lab);
  }
  const fb = $('#filters-btn');
  fb.querySelector('.badge')?.remove();
  if (off) fb.insertAdjacentHTML('beforeend', `<span class="badge">${off}</span>`);
  fb.classList.toggle('icon', !off);
}

// ======================= inspector =======================
// ---------- editor links ----------
// "Open in editor": a link in an editor's own scheme, from the map's server (--editor), else architecture.json's
// "editor", else VS Code. {path} is the file's full path, {line} its line and {column} 1. Both were checked when they
// were set (editorTemplate in page-safety.mjs); they're checked again here, against the same list of schemes, so text
// in the page can never make this a script, data or web link.
const EDITOR_SCHEMES = ['vscode', 'vscode-insiders', 'vscodium', 'cursor', 'windsurf', 'zed', 'idea', 'phpstorm', 'pycharm', 'webstorm', 'goland', 'rubymine', 'clion', 'rider', 'txmt', 'mvim', 'subl'];
const LINK_BREAKERS = ['"', "'", '<', '>', '`', String.fromCharCode(92)];
const editorLink = (t) => typeof t === 'string' && t.length <= 300 && t.includes('{path}')
  && EDITOR_SCHEMES.includes((/^([a-z][a-z0-9+.-]*):/i.exec(t)?.[1] || '').toLowerCase())
  && ![...t].some((c) => c.charCodeAt(0) <= 32 || c.charCodeAt(0) === 127 || LINK_BREAKERS.includes(c)) ? t : null;
const EDITOR = editorLink(window.FLOORPLAN_SERVER?.editor) || editorLink(G.meta.editor) || 'vscode://file/{path}:{line}';
// a path as part of a link: encodeURI, plus the characters that would start a query, a fragment or another parameter
const linkPath = (s) => encodeURI(s).replace(/[#?&=+]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const editorUrl = (p, line = 1) => {
  if (!G.meta.root || PLAN) return null;
  try {
    const full = linkPath(G.meta.root.replace(/[\\]/g, '/').replace(/[/]+$/, '') + '/' + p);
    const at = { path: full, line: String(Math.max(1, Math.floor(Number(line)) || 1)), column: '1' };
    return EDITOR.replace(/[{](path|line|column)[}]/g, (_, k) => at[k]);
  } catch { return null; } // a path encodeURI can't take (a lone surrogate) gets no link
};
// ---------- end: editor links ----------
const rowFor = (item, extra = '', dotColor) => {
  const i = info(item);
  return `<a class="row" data-go="${hk(item)}" title="${h(i.path || '')}"><span class="dot" style="background:${dotColor || colorOf(i)}"></span><span class="rt"><div class="rn">${h(i.name)}</div>${i.desc ? `<div class="rd">${h(i.desc)}</div>` : ''}</span>${extra ? `<span class="rc">${extra}</span>` : ''}</a>`;
};
const routeRow = (ri, extra = '') => {
  const r = routes[ri];
  return `<a class="row" data-go="r:${ri}"><span class="method" style="--m:${methodVar(r.m)};margin-top:1px">${h(r.m)}</span><span class="rt"><div class="rn">${h(r.name)}</div>${r.d ? `<div class="rd">${h(r.d)}</div>` : ''}<div class="rp">${h(r.p)}</div></span>${extra ? `<span class="rc">${extra}</span>` : ''}</a>`;
};
const listSec = (title, rows, count, max = 30) => rows.length ? `<div class="sec"><h3>${h(title)} <span class="c">${count ?? rows.length}</span></h3><div class="list">${rows.slice(0, max).join('')}${rows.length > max ? `<div class="more">+${rows.length - max} more</div>` : ''}</div></div>` : '';
const pathBox = (p) => `<div class="pp"><span>${h(p)}</span><button data-copy="${hk(p)}" title="Copy">${iconI('copy')}</button></div>`;
function header(i) {
  const kind = i.type === 'node' ? i.kind : i.type === 'symbol' ? i.symKind : i.type === 'route' ? 'Endpoint' : i.type === 'module' ? 'file' : i.type;
  return `<div class="ph"><span class="ico" style="--c:${colorOf(i)}">${icon(iconKey(i))}</span><span class="kindlabel">${h(kind)}</span></div>
    <h2 class="pt">${h(i.name)}</h2>${i.desc ? `<p class="pd">${h(i.desc)}</p>` : '<p class="pd empty">No description yet.</p>'}`;
}

function renderPanel() {
  const sel = state.selected;
  let html;
  if (sel && typeof sel === 'object' && sel.edge) html = edgePanel(state.edgeEls.get(sel.edge)?.e);
  else if (sel && sel.startsWith('x:')) html = itemPanel(connEntity(sel), true);
  else if (sel && sel.startsWith('m:')) html = itemPanel('f:' + sel.slice(2));
  else if (sel) html = itemPanel(sel);
  else html = state.container === 'root' ? overviewPanel() : state.container === 'q:answer' ? answerPanel() : itemPanel(state.container);
  // extensions add sections: 'overview' on the codebase panel, 'item' on a selected/opened item
  const where = sel && typeof sel === 'object' ? null : sel ? 'item' : state.container === 'root' ? 'overview' : state.container === 'q:answer' ? null : 'item';
  const target = sel && typeof sel === 'string' ? (sel.startsWith('x:') ? connEntity(sel) : sel.startsWith('m:') ? 'f:' + sel.slice(2) : sel) : state.container;
  const extOut = [];
  if (custom.panel) { html = custom.panel.html; extOut.push(...(custom.panel.bind ? [{ bind: custom.panel.bind, whole: true }] : [])); }
  else if (where) for (const fn of ext.sections[where]) {
    try {
      const r = fn(target);
      if (!r) continue;
      const o = typeof r === 'string' ? { html: r } : r;
      extOut.push(o);
      const block = `<div data-ext="${extOut.length - 1}">${o.html || ''}</div>`;
      // { top: true }: right after the panel's header section instead of at the end
      const second = o.top ? html.indexOf('<div class="sec"', 1) : -1;
      html = second > 0 ? html.slice(0, second) + block + html.slice(second) : html + block;
    } catch (e) { console.error('floorplan extension', e); }
  }
  panel.innerHTML = html || '';
  extOut.forEach((o, i) => { try { o.bind?.(o.whole ? panel : panel.querySelector(`[data-ext="${i}"]`)); } catch (e) { console.error('floorplan extension', e); } });
  panel.scrollTop = 0;
  panel.querySelectorAll('[data-go]').forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); reveal(a.dataset.go); }));
  panel.querySelectorAll('[data-open]').forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); open(a.dataset.open); }));
  panel.querySelectorAll('[data-flow]').forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); startFlow(a.dataset.flow); }));
  panel.querySelectorAll('[data-sel]').forEach((a) => a.addEventListener('click', (ev) => { ev.preventDefault(); select(a.dataset.sel); centerOn(a.dataset.sel); }));
  panel.querySelector('[data-goroot]')?.addEventListener('click', () => go('root'));
  panel.querySelectorAll('[data-copy]').forEach((a) => a.addEventListener('click', () => { copy(a.dataset.copy, { select: a.previousElementSibling }).then((ok) => { if (ok) a.textContent = '✓'; }); }));
  emit('panel', { selected: sel, container: state.container });
}

function answerPanel() {
  const a = state.answer;
  return `<div class="sec"><div class="ph"><span class="ico" style="--c:var(--accent)">${icon('feature')}</span><span class="kind">${h(a.kind || 'Answer')}</span></div><h2 class="pt">${h(a.title)}</h2><p class="pd">${h(a.question)}</p>${a.kind && a.answer ? `<div class="pd md">${md(a.answer)}</div>` : ''}
      <div class="actions"><button class="btn soft" data-goroot>Back to map</button></div></div>
    ${listSec('On this board', a.items.map((x, i) => { const ii = info(x.id); return `<a class="row" data-sel="${hk(x.id)}"><span class="anote" style="margin:0;padding:0;background:none;border:0"><b>${i + 1}</b></span><span class="rt"><div class="rn">${h(ii.name)}</div>${x.note ? `<div class="rd">${h(x.note)}</div>` : ''}${ii.path ? `<div class="rp">${h(ii.path)}</div>` : ''}</span></a>`; }))}
    ${a.steps?.length >= 2 ? `<div class="sec"><h3>Walkthrough <span class="c">${a.steps.length}</span></h3><div class="list">${a.steps.map((s, i) => `<a class="row" data-sel="${hk(s.id)}"><span class="dot" style="background:var(--accent)"></span><span class="rt"><div class="rn">${i + 1}. ${h(info(s.id).name)}</div><div class="rd">${h(s.note)}</div></span></a>`).join('')}</div></div>` : ''}`;
}

// Top-level parts, grouped under names people understand instead of bare colour dots.
const SYSTEM_GROUPS = [
  { label: 'Apps people use', hint: 'what users and staff open', kinds: ['ui'] },
  { label: 'Behind the scenes', hint: 'servers, background work, shared code', kinds: ['service', 'worker', 'library', 'feature', 'data', 'config'] },
  { label: 'Outside services', hint: 'other companies your app relies on', kinds: ['external'] },
  { label: 'Developer tools', hint: 'scripts, tests, deployment', kinds: ['script', 'test', 'infra'] },
];
function systemsSection(tops) {
  const placed = new Set();
  const parts = SYSTEM_GROUPS.map((g) => {
    const items = tops.filter((t) => g.kinds.includes(info(t).kind));
    items.forEach((t) => placed.add(t));
    return items.length ? `<div class="group-h">${h(g.label)}<span class="gd">${h(g.hint)}</span></div><div class="list">${items.map((t) => rowFor(t, info(t).kind === 'external' ? '' : technical() && !PLAN && statsOf(t)?.files ? fmt(statsOf(t).loc) + ' loc' : statsOf(t)?.files ? plural(statsOf(t).files, 'file') : '')).join('')}</div>` : '';
  });
  const rest = tops.filter((t) => !placed.has(t));
  if (rest.length) parts.push(`<div class="group-h">Other</div><div class="list">${rest.map((t) => rowFor(t)).join('')}</div>`);
  return `<div class="sec"><h3>Systems <span class="c">${tops.length}</span></h3>${parts.join('')}</div>`;
}

function overviewPanel() {
  const p = G.project;
  const tops = kids.get('root') || [];
  const undescribed = G.files.filter((f) => f.auto).length + routes.filter((r) => r.auto).length;
  return `<div class="sec"><div class="ph"><span class="ico" style="--c:var(--accent)">${icon('feature')}</span><span class="kind">${PLAN ? 'Blueprint' : 'Codebase'}</span></div><h2 class="pt">${h(p.name)}</h2>${p.summary ? `<p class="pd">${h(p.summary)}</p>` : ''}
      <div class="stats" style="margin-top:14px"><div><b>${fmt(G.meta.counts.files)}</b><span>${PLAN ? 'planned files' : 'files'}</span></div>${PLAN ? `<div><b>${fmt((G.screens || []).length)}</b><span>screens</span></div>` : `<div><b>${fmt(G.meta.counts.loc)}</b><span>lines</span></div>`}<div><b>${fmt(routes.length)}</b><span>endpoints</span></div></div>
      ${undescribed ? `<div class="callout">${undescribed} files and endpoints still use generated names. Run the skill again to describe them.</div>` : ''}</div>
    ${systemsSection(tops)}
    ${listSec('Guided flows', G.flows.map((f) => `<a class="row" data-flow="${hk(f.id)}"><span class="dot" style="background:var(--accent)"></span><span class="rt"><div class="rn">${h(f.title)}</div>${f.description ? `<div class="rd">${h(f.description)}</div>` : ''}</span><span class="rc">${f.steps.length} steps</span></a>`))}
    ${listSec('Repositories', G.meta.repos.map((r) => `<div class="row" style="cursor:default"><span class="dot" style="background:var(--text-4)"></span><span class="rt"><div class="rn">${h(r.name)}</div><div class="rp">${h(r.branch || '')} @ ${h((r.head || '').slice(0, 7))}</div></span></div>`))}
    ${p.entrypoints?.length ? listSec('Entrypoints', p.entrypoints.filter((e) => files.has(e)).map((e) => rowFor('f:' + e))) : ''}
    <div class="sec" style="color:var(--text-3);line-height:1.7;font-size:12px">Click a card to inspect it · double-click to open it<br><span class="kbd">/</span> search · <span class="kbd">⌫</span> up · <span class="kbd">F</span> fit · <span class="kbd">P</span> inspector</div>`;
}

function connections(item) {
  const own = new Set(chain(item));
  const inside = (x) => chain(x).includes(item);
  const peerOf = (x) => { const ch = chain(x); const idx = ch.findIndex((y) => own.has(y)); return ch[idx - 1] || x; };
  const out = new Map(), inn = new Map();
  for (const l of G.links) {
    const ia = inside(l.a), ib = inside(l.b);
    if (ia === ib) continue;
    const peer = peerOf(ia ? l.b : l.a);
    const m = ia ? out : inn;
    const key = peer + '|' + l.k;
    const cur = m.get(key) || { peer, k: l.k, w: 0 };
    cur.w += l.w; m.set(key, cur);
  }
  const rows = (m) => [...m.values()].sort((a, b) => b.w - a.w).map((c) => rowFor(c.peer, `${KIND_LABEL[c.k]} · ${c.w}`, `var(--k-${c.k})`));
  return { out: rows(out), inn: rows(inn) };
}

function itemPanel(item, viaConnector) {
  const i = info(item);
  let html = `<div class="sec">${header(i)}`;
  const actions = [];
  if (drillable(item) && state.container !== item) actions.push(`<button class="btn soft" data-open="${hk(item)}">${iconI('drill')}Open</button>`);
  if (viaConnector || (parentOf.get(item) !== state.container && state.container !== item)) actions.push(`<button class="btn soft" data-go="${hk(item)}">Show on map</button>`);
  if (i.type === 'node' || i.type === 'dir') {
    const n = i.n, s = statsOf(item);
    if (n?.details) html += n.details.split(/\n\n+/).map((p) => `<p class="pd" style="margin-top:8px">${h(p)}</p>`).join('');
    if (n?.paths?.length || i.d) html += pathBox(i.d ? i.d.path + '/' : n.paths.join('  '));
    if (actions.length) html += `<div class="actions">${actions.join('')}</div>`;
    html += '</div>';
    if (s?.files) {
      const langs = Object.entries(n?.stats.langs || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
      const tot = langs.reduce((a, [, v]) => a + v, 0) || 1;
      const palette = ['#a78bfa', '#38bdf8', '#34d399', '#fbbf24', '#f472b6'];
      const nr = routes.filter((r) => chain('f:' + r.f).includes(item)).length;
      html += `<div class="sec"><div class="stats"><div><b>${fmt(s.files)}</b><span>${PLAN ? 'planned files' : 'files'}</span></div>${PLAN ? '' : `<div><b>${fmt(s.loc)}</b><span>lines</span></div>`}<div><b>${nr}</b><span>endpoints</span></div></div>
        ${langs.length && !PLAN ? `<div class="bar">${langs.map(([, v], k) => `<span style="flex:${v};background:${palette[k]}"></span>`).join('')}</div><div class="legend-row">${langs.map(([l, v], k) => `<span><span class="dot" style="background:${palette[k]}"></span>${h(l)} ${Math.round((v / tot) * 100)}%</span>`).join('')}</div>` : ''}</div>`;
    }
    if (n?.packages?.length || n?.hosts?.length || n?.tags?.length) html += `<div class="sec"><h3>Matched by</h3><div class="tags">${[...n.packages.map((p) => 'pkg ' + p), ...n.hosts.map((p) => 'host ' + p), ...n.tags.map((t) => '#' + t)].map((t) => `<span class="tag">${h(t)}</span>`).join('')}</div></div>`;
    html += listSec('Inside', (kids.get(item) || []).filter((k) => !k.startsWith('f:')).map((k) => rowFor(k)));
    const c = connections(item);
    html += listSec('Used by', c.inn) + listSec('Depends on', c.out);
    const fl = (i.d ? i.d.files : G.files.filter((f) => chain('f:' + f.p).includes(item))).slice().sort((a, b) => b.loc - a.loc);
    html += listSec(PLAN ? 'Planned files' : 'Files', fl.map((f) => rowFor('f:' + f.p, PLAN ? '' : fmt(f.loc))), fl.length, 25);
  } else if (i.type === 'file' || i.type === 'module') {
    const f = i.f, fid = 'f:' + f.p, url = editorUrl(f.p);
    if (f.note) html += `<div class="callout">${h(f.note)}</div>`;
    if (f.tooLarge) html += `<div class="callout">Too big for Floorplan to read, so what it uses, its endpoints and any secrets in it weren’t checked. Ask Claude or Codex to update the floorplan with a bigger file limit to include it.</div>`;
    html += pathBox(f.p);
    if (url) actions.push(`<a class="btn soft" href="${hk(url)}">${iconI('open')}Open in editor</a>`);
    if (actions.length) html += `<div class="actions">${actions.join('')}</div>`;
    const owner = nodes.get(f.n);
    html += `</div><div class="sec"><div class="stats">${PLAN ? `<div><b>${fmt(G.links.filter((l) => l.a === fid).length)}</b><span>uses</span></div>` : `<div><b>${fmt(f.loc)}</b><span>lines</span></div>`}<div><b>${(routesByFile.get(f.p) || []).length}</b><span>endpoints</span></div><div><b>${technical() ? (f.s || []).length : fmt(G.links.filter((l) => l.b === 'f:' + f.p).length)}</b><span>${technical() ? 'exports' : 'used by'}</span></div></div>
      ${owner ? `<div class="list" style="margin-top:12px">${rowFor('n:' + owner.id, 'module')}</div>` : ''}</div>`;
    html += listSec('Endpoints', (routesByFile.get(f.p) || []).map((ri) => routeRow(ri)), undefined, 60);
    const inL = G.links.filter((l) => l.b === fid), outL = G.links.filter((l) => l.a === fid);
    const rowL = (l, other) => rowFor(other, l.calls?.length ? plural(l.calls.length, 'call') : KIND_LABEL[l.k], `var(--k-${l.k})`);
    html += listSec('Used by', inL.map((l) => rowL(l, l.a)));
    html += listSec('Depends on', outL.map((l) => rowL(l, l.b)));
    const handlers = new Set((routesByFile.get(f.p) || []).map((ri) => routes[ri].h));
    if (technical()) html += listSec('Exports', (f.s || []).map((s, k) => [s, k]).filter(([s]) => !handlers.has(s[0])).map(([s, k]) => `<a class="row" ${parentOf.has(`s:${f.p}#${k}`) ? `data-go="s:${hk(f.p)}#${k}"` : ''}><span class="dot" style="background:var(--n-symbol)"></span><span class="rt"><div class="rn" style="font-family:var(--mono);font-size:12px">${h(s[0])}</div>${s[4] ? `<div class="rd">${h(s[4])}</div>` : ''}</span><span class="rc">${h(s[1])} · L${s[2]}</span></a>`), undefined, 60);
  } else if (i.type === 'route') {
    const r = i.r, url = editorUrl(r.f, r.l);
    html += pathBox(`${r.m} ${r.p}`);
    if (url) actions.push(`<a class="btn soft" href="${hk(url)}">${iconI('open')}Open handler</a>`);
    html += `<div class="actions">${actions.join('')}</div></div>`;
    html += `<div class="sec"><h3>Handled by</h3><div class="list">${rowFor('f:' + r.f, r.h ? h(r.h) + '()' : '')}</div></div>`;
    const ri = routes.indexOf(r);
    const callers = new Map();
    for (const l of G.links) { const n = (l.calls || []).filter(([x]) => x === ri).length; if (n) callers.set(l.a, (callers.get(l.a) || 0) + n); }
    html += callers.size ? listSec('Called from', [...callers.entries()].map(([a, n]) => rowFor(a, plural(n, 'call'), 'var(--k-http)')))
      : `<div class="sec"><h3>Called from</h3><p class="pd empty">No call sites matched in the scanned code. It may be called by an external system, or through a URL built at runtime.</p></div>`;
  } else if (i.type === 'symbol') {
    const url = editorUrl(i.f.p, i.s[2]);
    html += pathBox(`${i.f.p}:${i.s[2]}`);
    if (url) actions.push(`<a class="btn soft" href="${hk(url)}">${iconI('open')}Open in editor</a>`);
    html += `<div class="actions">${actions.join('')}</div></div>`;
    html += `<div class="sec"><h3>Defined in</h3><div class="list">${rowFor('f:' + i.f.p)}</div></div>`;
    const users = G.links.filter((l) => l.b === 'f:' + i.f.p && (l.names || []).some((nm) => nm === i.s[0] || (nm === 'default' && i.s[3])));
    html += listSec('Imported by', users.map((l) => rowFor(l.a)));
  } else html += '</div>';
  return html;
}

function edgePanel(e) {
  if (!e) return '';
  const eps = endpointsOf(e);
  const names = [...new Set(e.links.flatMap((l) => l.names || []))];
  const desc = e.links.map((l) => l.desc).filter(Boolean);
  const ep = (id) => id.startsWith('x:') ? connEntity(id) : id;
  const pairs = e.links.filter((l) => l.a.startsWith('f:') || l.b.startsWith('f:'));
  return `<div class="sec"><div class="ph"><span class="ico" style="--c:var(--k-${e.k})">${icon(e.k === 'http' ? 'route' : 'feature')}</span><span class="kind">${KIND_LABEL[e.k]} connection</span></div>
      <h2 class="pt">${h(nameOf(e.a))} → ${h(nameOf(e.b))}</h2>
      <p class="pd">${desc.length ? h(desc.join(' ')) : `${plural(e.w, 'connection')}${eps.length ? ` across ${plural(eps.length, 'endpoint')}` : ''}${e.k === 'http' && eps.length ? ', matched from call sites to route definitions' : ''}.`}</p>
      <div class="actions"><button class="btn soft" data-go="${hk(ep(e.a))}">Go to source</button><button class="btn soft" data-go="${hk(ep(e.b))}">Go to target</button></div></div>
    ${listSec('Endpoints', eps.map((x) => routeRow(x.i, plural(x.n, 'call'))), eps.length, 40)}
    ${names.length && technical() ? `<div class="sec"><h3>Imported names <span class="c">${names.length}</span></h3><div class="tags">${names.slice(0, 60).map((x) => `<span class="tag">${h(x)}</span>`).join('')}</div></div>` : ''}
    ${listSec('Files involved', pairs.map((l) => { const a = l.a.startsWith('f:') ? files.get(l.a.slice(2)) : null, b = l.b.startsWith('f:') ? files.get(l.b.slice(2)) : null;
      return `<a class="row" data-go="${hk(l.a)}"><span class="dot" style="background:var(--k-${l.k})"></span><span class="rt"><div class="rn">${h(a ? a.name : nameOf(l.a))} → ${h(b ? b.name : nameOf(l.b))}</div><div class="rp">${h(a ? a.p : '')}</div></span><span class="rc">${l.w}</span></a>`; }), pairs.length, 40)}`;
}

// ======================= search (command palette) =======================
const index = [
  ...G.nodes.map((n) => ({ id: 'n:' + n.id, name: n.label, desc: n.summary || '', path: n.id, kind: n.kind, w: 4 })),
  ...G.files.map((f) => ({ id: 'f:' + f.p, name: f.name, desc: f.d || '', path: f.p, kind: 'file', w: 3 })),
  ...routes.map((r, i) => ({ id: 'r:' + i, name: r.name, desc: r.d || '', path: `${r.m} ${r.p}`, kind: 'route', w: 3 })),
  ...G.files.flatMap((f) => (f.s || []).map((s, i) => ({ id: `s:${f.p}#${i}`, name: s[0], desc: s[4] || '', path: f.p, kind: symIcon(s[1]), w: 1 }))).filter((x) => parentOf.has(x.id)),
];
const pal = $('#palette'), sInput = $('#search'), sRes = $('#results');
let sActive = 0, sItems = [];
function openPalette() { pal.classList.add('open'); sInput.value = ''; runSearch(); setTimeout(() => sInput.focus(), 0); }
function closePalette() { pal.classList.remove('open'); }
function runSearch() {
  const terms = sInput.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let scored = [];
  if (!terms.length) scored = (kids.get('root') || []).map((id) => [1, index.find((x) => x.id === id)]).filter((x) => x[1]);
  else for (const it of index) {
    if (!technical() && (it.kind === 'function' || it.kind === 'class')) continue;
    const n = it.name.toLowerCase(), d = it.desc.toLowerCase(), p = it.path.toLowerCase();
    let s = 0;
    for (const t of terms) {
      const sc = n === t ? 30 : n.startsWith(t) ? 20 : n.includes(t) ? 12 : p.includes(t) ? 6 : d.includes(t) ? 4 : 0;
      if (!sc) { s = 0; break; }
      s += sc;
    }
    if (s) scored.push([s + it.w * 2 - n.length * 0.02, it]);
  }
  sItems = scored.sort((a, b) => b[0] - a[0]).slice(0, 40).map((x) => x[1]);
  sActive = 0;
  sRes.innerHTML = sItems.map((it, i) => {
    const ii = info(it.id);
    const ic = it.kind === 'route' ? `<span class="method" style="--m:${methodVar(ii.r.m)}">${h(ii.r.m)}</span>` : `<span class="ico" style="--c:${colorOf(ii)}">${icon(iconKey(ii))}</span>`;
    return `<div class="r${i === 0 ? ' active' : ''}" data-i="${i}">${ic}<span class="rt"><div class="rn">${h(it.name)}</div><div class="rd">${h(it.desc || it.path)}</div></span><span class="rk">${h(it.kind === 'route' ? ii.r.p : it.kind)}</span></div>`;
  }).join('') || '<div class="empty">No matches</div>';
  sRes.querySelectorAll('.r').forEach((r) => { r.addEventListener('mousedown', (ev) => { ev.preventDefault(); pick(+r.dataset.i); }); r.addEventListener('mousemove', () => setActive(+r.dataset.i)); });
}
function setActive(i) { sActive = i; sRes.querySelectorAll('.r').forEach((r, k) => r.classList.toggle('active', k === i)); sRes.children[i]?.scrollIntoView({ block: 'nearest' }); }
function pick(i) { const it = sItems[i]; if (!it) return; closePalette(); reveal(it.id); }
sInput.addEventListener('input', runSearch);
sInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); setActive(clamp(sActive + (ev.key === 'ArrowDown' ? 1 : -1), 0, sItems.length - 1)); }
  else if (ev.key === 'Enter') pick(sActive);
  else if (ev.key === 'Escape') closePalette();
});
pal.addEventListener('mousedown', (ev) => { if (ev.target === pal) closePalette(); });
$('#search-btn').onclick = openPalette;

// ======================= flows =======================
const fm = $('#flowmenu');
fm.addEventListener('click', (ev) => ev.stopPropagation());
function renderFlowMenu() {
  fm.innerHTML = G.flows.map((f) => f.custom && !EXPORTED
    ? `<div class="r custom" data-flow="${hk(f.id)}"><div class="rt"><b>${h(f.title)}<span class="yours">yours</span></b><span>${f.steps.length} steps${f.description ? ' · ' + h(f.description) : ''}</span></div><button class="del" data-del="${hk(f.id)}" title="Delete flow">${iconI('x')}</button></div>`
    : `<div class="r" data-flow="${hk(f.id)}"><b>${h(f.title)}</b><span>${f.steps.length} steps${f.description ? ' · ' + h(f.description) : ''}</span></div>`).join('')
    + (EXPORTED ? (G.flows.length ? '' : '<div class="r" style="cursor:default"><span>No flows in this copy.</span></div>') : (G.flows.length ? '<div class="mi-sep"></div>' : '')
    + `<div class="r new" data-new>${iconI('spark')}<b>Request a new flow…</b></div>`);
  fm.querySelectorAll('[data-flow]').forEach((r) => r.onclick = () => { fm.classList.remove('open'); startFlow(r.dataset.flow); });
  fm.querySelectorAll('[data-del]').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); deleteCustomFlow(b.dataset.del); });
  const nf = fm.querySelector('[data-new]'); if (nf) nf.onclick = showFlowForm;
}
function showFlowForm() {
  fm.innerHTML = `<form class="ff"><label>Describe what to trace, and ${AGENT.name} builds a step-by-step flow through the map.</label>
    <textarea placeholder="e.g. How does an order end up charged through Stripe?" spellcheck="false"></textarea>
    ${askState.engine ? '' : `<div class="note">Needs ${AGENT.cli} (run node floorplan/serve.mjs)${AGENT.id === 'claude' ? ' or the Claude app' : ''}.</div>`}
    <div class="ffa"><button type="button" class="btn" data-cancel>Cancel</button><button type="submit" class="btn primary" ${askState.engine ? '' : 'disabled'}>Build flow</button></div></form>`;
  const form = fm.querySelector('form'), ta = form.querySelector('textarea');
  setTimeout(() => ta.focus(), 30);
  ta.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); form.requestSubmit(); } if (ev.key === 'Escape') { ev.stopPropagation(); renderFlowMenu(); } });
  form.querySelector('[data-cancel]').onclick = renderFlowMenu;
  form.onsubmit = (ev) => { ev.preventDefault(); const p = ta.value.trim(); if (!p) return; fm.classList.remove('open'); renderFlowMenu(); requestFlow(p); };
}

// Custom flows persist next to the map when served (custom-flows.json, folded in by build.mjs),
// otherwise in this browser. Steps are saved with stable refs so they survive rebuilds.
const FLOWS_KEY = `flows:${G.project.name}`;
const stableRef = (id) => id.startsWith('r:') ? `route:${routes[+id.slice(2)].m} ${routes[+id.slice(2)].p}` : id.startsWith('s:') ? `sym:${symOf(id).f.p}#${symOf(id).s[0]}` : id;
function liveRef(ref) {
  if (ref.startsWith('route:')) { const i = routes.findIndex((r) => `${r.m} ${r.p}` === ref.slice(6)); return i < 0 ? null : 'r:' + i; }
  if (ref.startsWith('sym:')) { const p = ref.slice(4, ref.lastIndexOf('#')), nm = ref.slice(ref.lastIndexOf('#') + 1); const i = files.get(p)?.s?.findIndex((s) => s[0] === nm) ?? -1; return i < 0 ? null : `s:${p}#${i}`; }
  return Q.exists(ref) ? ref : null;
}
const toStored = (fl) => ({ id: fl.id, title: fl.title, description: fl.description, steps: fl.steps.map((s) => ({ ref: stableRef(s.ref), note: s.note })) });
function addFlow(stored) {
  if (G.flows.some((x) => x.id === stored.id)) return null;
  const steps = (stored.steps || []).map((s) => ({ ref: liveRef(s.ref), note: s.note || '' })).filter((s) => s.ref);
  if (steps.length < 2) return null;
  const fl = { id: stored.id, title: stored.title || 'Flow', description: stored.description || '', steps, custom: true };
  G.flows.push(fl);
  return fl;
}
const serverApi = (method, body) => fetch('/api/flows', { method, headers: { 'content-type': 'application/json', 'x-floorplan-token': window.FLOORPLAN_SERVER.token }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.json());
async function saveCustomFlow(fl) {
  if (window.FLOORPLAN_SERVER) { try { await serverApi('POST', { flow: toStored(fl) }); return; } catch {} }
  store.set(FLOWS_KEY, [...store.get(FLOWS_KEY, []).filter((x) => x.id !== fl.id), toStored(fl)]);
}
async function deleteCustomFlow(id) {
  G.flows = G.flows.filter((x) => x.id !== id);
  if (state.flow?.f.id === id) stopFlow();
  if (window.FLOORPLAN_SERVER) { try { await serverApi('DELETE', { id }); } catch {} }
  store.set(FLOWS_KEY, store.get(FLOWS_KEY, []).filter((x) => x.id !== id));
  renderFlowMenu();
}
async function loadCustomFlows() {
  for (const s of store.get(FLOWS_KEY, [])) addFlow(s);
  if (window.FLOORPLAN_SERVER) { try { for (const s of (await serverApi('GET')).flows || []) addFlow(s); } catch {} }
  renderFlowMenu();
}

// Served by serve.mjs: reload in place when the map is rebuilt (the view lives in the URL hash). If the
// server restarts, this tab's token is stale and the stream closes for good, so wait for it to come back.
(function liveReload() {
  const S = window.FLOORPLAN_SERVER;
  if (!S || typeof EventSource === 'undefined') return;
  const reload = () => { toast('Map updated'); setTimeout(() => location.reload(), 500); };
  const es = new EventSource('/api/events?token=' + encodeURIComponent(S.token));
  es.addEventListener('reload', reload);
  es.onerror = () => {
    if (es.readyState !== EventSource.CLOSED) return; // a dropped connection retries on its own
    // every second at first (a restart takes about that long), then every 5s, for up to 30 minutes
    const t0 = Date.now();
    const check = () => fetch('/', { cache: 'no-store' }).then((r) => (r.ok ? reload() : next()), next);
    const next = () => { const age = Date.now() - t0; if (age < 30 * 60000) setTimeout(check, age < 30000 ? 1000 : 5000); };
    check();
  };
})();

async function requestFlow(prompt) {
  if (!askState.engine) { setWarning(window.FLOORPLAN_SERVER ? 'cli_missing' : 'no_engine'); return; }
  if (askState.busy) cancelAsk();
  setBusy(true);
  askState.ctl = new AbortController();
  const label = `New flow: ${prompt}`;
  const lines = ['Thinking…'];
  const progress = (t) => { lines.push(t); showProgress(label, lines.slice(-6)); };
  showProgress(label, lines);
  try {
    const raw = askState.engine === 'cli' ? await askViaCli(prompt, progress, 'flow') : await askViaApp(prompt, progress, 'flow');
    const steps = (raw.steps || []).map((s) => ({ ref: String(s.id || ''), note: String(s.note || '') })).filter((s) => Q.exists(s.ref));
    if (steps.length < 2) throw { code: 'flow_empty', message: `${AGENT.name} couldn't find enough connected steps for that. Try naming where it starts or ends.` };
    const fl = { id: 'custom-' + Date.now().toString(36), title: String(raw.title || prompt).slice(0, 80), description: String(raw.description || ''), steps, custom: true };
    G.flows.push(fl);
    await saveCustomFlow(fl);
    renderFlowMenu();
    sheetShell(label, `<p>Added <strong>${h(fl.title)}</strong> to Flows, ${plural(fl.steps.length, 'step')}.${fl.description ? ' ' + h(fl.description) : ''}</p>
      <div class="sheet-actions"><button class="btn soft" data-play="${hk(fl.id)}">${iconI('right')}Play again</button></div>`);
    sheet.querySelector('[data-play]').onclick = () => startFlow(fl.id);
    startFlow(fl.id);
  } catch (e) {
    if (e?.name === 'AbortError') showFailure(label, 'cancelled');
    else showFailure(label, e?.code || 'upstream_error', e?.message || String(e));
  } finally { setBusy(false); }
}
const legendEl = $('#legend');
$('#flows-btn').onclick = (ev) => { ev.stopPropagation(); legendEl.classList.remove('open'); fm.classList.toggle('open'); };
$('#filters-btn').onclick = (ev) => { ev.stopPropagation(); fm.classList.remove('open'); legendEl.classList.toggle('open'); };
legendEl.addEventListener('click', (ev) => ev.stopPropagation());
window.addEventListener('click', () => { fm.classList.remove('open'); legendEl.classList.remove('open'); });
function startFlow(id) { const f = G.flows.find((x) => x.id === id); if (!f) return; state.flow = { f, i: 0 }; flowStep(); }
function stopFlow() { state.flow = null; document.body.classList.remove('in-flow'); $('#flowbar').hidden = true; vp.querySelectorAll('.flowfx').forEach((x) => x.remove()); select(null); }
function lcaContainer(a, b) {
  const cb = new Set(chain(b));
  for (const x of chain(a)) if (cb.has(x)) return (x === a || x === b) ? (parentOf.get(x) || 'root') : x;
  return 'root';
}
function flowStep() {
  document.body.classList.add('in-flow'); // answer walkthroughs and the tour play flows too
  const { f, i } = state.flow;
  const a = f.steps[i].ref, b = f.steps[i + 1]?.ref;
  const container = b ? lcaContainer(a, b) : parentOf.get(a) || 'root';
  const bar = $('#flowbar'); bar.hidden = false;
  bar.innerHTML = `<div class="ft"><div class="fk">${h(f.title)} · step ${i + 1} of ${f.steps.length}</div><b>${h(info(a).name)}</b>${b ? ` <span>→</span> <b>${h(info(b).name)}</b>` : ''}<br><span>${h(f.steps[i].note)}</span><div class="dots">${f.steps.map((_, k) => `<i class="${k <= i ? 'on' : ''}"></i>`).join('')}</div></div>
    <button class="btn icon" id="fl-prev" ${i === 0 ? 'disabled' : ''}>${iconI('left')}</button><button class="btn icon" id="fl-next">${iconI(i >= f.steps.length - 1 ? 'x' : 'right')}</button><button class="btn icon" id="fl-x" title="Exit">${iconI('x')}</button>`;
  $('#fl-prev').onclick = () => { state.flow.i--; flowStep(); };
  $('#fl-next').onclick = () => { if (state.flow.i >= f.steps.length - 1) stopFlow(); else { state.flow.i++; flowStep(); } };
  $('#fl-x').onclick = stopFlow;
  // an answer's walkthrough plays on the answer board itself
  if (state.flow.inPlace) { if (state.container === 'q:answer') highlightFlow(a, b); else go('q:answer', { after: () => highlightFlow(a, b) }); }
  else go(container, { after: () => highlightFlow(a, b) });
}
function highlightFlow(a, b) {
  vp.querySelectorAll('.flowfx').forEach((x) => x.remove());
  const ctx = { container: state.container, vis: new Set(state.view.visible), cchain: new Set(chain(state.container)) };
  const pa = project(a, ctx)?.item, pb = b ? project(b, ctx)?.item : null;
  svg.classList.add('dim');
  for (const g of state.chipEls.values()) g.classList.remove('hl', 'sel');
  for (const x of state.edgeEls.values()) { x.g.classList.remove('hl'); x.pg.classList.remove('hl'); }
  if (pa) state.chipEls.get(pa)?.classList.add('hl', 'sel');
  if (pb) state.chipEls.get(pb)?.classList.add('hl');
  if (!pa || !pb) return;
  let path = null;
  for (const x of state.edgeEls.values()) if ((x.e.a === pa && x.e.b === pb) || (x.e.a === pb && x.e.b === pa)) { x.g.classList.add('hl'); x.pg.classList.add('hl'); path = { d: x.d, reverse: x.e.a === pb }; break; }
  if (!path) {
    const A = state.layout.children.find((c) => c.id === pa), B = state.layout.children.find((c) => c.id === pb);
    const x1 = A.x + A.width, y1 = A.y + A.height / 2, x2 = B.x, y2 = B.y + B.height / 2, mx = (x1 + x2) / 2;
    path = { d: roundedPath([{ x: x1, y: y1 }, { x: mx, y: y1 }, { x: mx, y: y2 }, { x: x2, y: y2 }]), reverse: false };
    el('path', { class: 'flowlink flowfx', d: path.d }, state.fxLayer);
  }
  const dot = el('circle', { class: 'pulse flowfx', r: 4.5 }, state.fxLayer);
  const anim = el('animateMotion', { dur: '1.5s', repeatCount: 'indefinite', path: path.d, keyPoints: path.reverse ? '1;0' : '0;1', keyTimes: '0;1', calcMode: 'linear' }, dot);
  anim.beginElement?.();
}

// ======================= ask (Claude Code CLI or Codex via serve.mjs, or the Claude app) =======================
const Q = createGraphQuery(G);
const askState = { engine: null, sample: null, busy: false, ctl: null, session: null, turns: [], last: null };
const askInput = $('#ask-input'), askSend = $('#ask-send'), sheet = $('#ask-sheet'), warn = $('#ask-warn');
const DOCS = 'https://docs.claude.com/en/docs/claude-code/overview'; // the Claude app's tip: install the CLI
const WARNINGS = {
  no_engine: `Asking needs <b>${AGENT.cli}</b>. From the codebase root run <code>node floorplan/serve.mjs</code>${AGENT.id === 'claude' ? ', or open this map in the Claude app' : ''}.`,
  cli_missing: `Requires <b>${AGENT.cli}</b> installed to work. <a href="${AGENT.docs}" target="_blank" rel="noopener">Install it</a>, then restart <code>serve.mjs</code>.`,
  not_logged_in: `${Cap(AGENT.cli)} isn't signed in. ${AGENT.signIn}`,
  app_unavailable: `Claude isn't available for this map in this view.`,
  not_granted: `Claude access was declined for this map. Reload the page to be asked again.`,
  cli_tip: `Install the <b>Claude Code CLI</b> for a better experience: it can read your source code, not just this map. <a href="${DOCS}" target="_blank" rel="noopener">Install it</a>, then run <code>node floorplan/serve.mjs</code> in the codebase.`,
};
function setWarning(code) {
  warn.hidden = !code;
  warn.classList.toggle('info', code === 'cli_tip');
  if (!code) return;
  warn.innerHTML = `<svg class="i" viewBox="0 0 24 24"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg><span>${WARNINGS[code] || h(code)}</span>${code === 'no_engine' ? '<button type="button" data-copycmd>Copy command</button>' : code === 'cli_tip' ? '<button type="button" data-dismiss>Got it</button>' : ''}`;
  warn.querySelector('[data-dismiss]')?.addEventListener('click', () => setWarning(null));
  warn.querySelector('[data-copycmd]')?.addEventListener('click', (e) => { const b = e.currentTarget; copy('node floorplan/serve.mjs', { select: warn.querySelector('code') }).then((ok) => { if (ok) b.textContent = 'Copied'; }); });
}
function setEngine(engine, label, warning) {
  askState.engine = engine;
  const tag = $('#ask-engine');
  tag.className = 'engine ' + (engine ? 'ok' : 'warn');
  tag.innerHTML = `<i></i>${h(engine ? label : 'Unavailable')}${engine === 'app' ? `<button type="button" class="einfo" title="Install the Claude Code CLI for a better experience" aria-label="About the Claude Code CLI"><svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg></button>` : ''}`;
  tag.querySelector('.einfo')?.addEventListener('click', () => setWarning(warn.hidden || !warn.classList.contains('info') ? 'cli_tip' : null));
  tag.title = engine === 'cli' ? `Answers come from ${AGENT.cli} on this computer, which can read the source` : engine === 'app' ? 'Answers come from Claude in the Claude app, using the map (not the source files)' : '';
  askInput.disabled = !engine;
  askSend.disabled = !engine;
  askInput.placeholder = engine ? `Ask anything about ${G.project.name}…` : 'Asking is unavailable';
  if (typeof renderChips === 'function' && askState.context) renderChips();
  setWarning(warning || null);
  addModeSwitch();
}
async function detectEngine() {
  const S = window.FLOORPLAN_SERVER;
  if (S) { S.cli ? setEngine('cli', AGENT.app + (S.model ? ' · ' + S.model : '')) : setEngine(null, null, 'cli_missing'); return; }
  if (window.claude?.use) {
    setEngine(null, null); $('#ask-engine').innerHTML = '<i></i>connecting…';
    let sample = null;
    try { sample = await window.claude.use('sample'); } catch {}
    const lim = sample ? await sample.limits().catch(() => null) : null;
    if (sample && lim?.tools) { askState.sample = sample; setEngine('app', 'Claude'); return; }
    setEngine(null, null, 'app_unavailable');
    return;
  }
  setEngine(null, null, 'no_engine');
}

// tiny markdown: paragraphs, lists, **bold**, `code`, [[id]] references
function refChip(id) {
  const b = Q.brief(id);
  if (!b) return h(id);
  const ii = info(id);
  return `<span class="ref" data-ref="${hk(id)}" style="--c:${colorOf(ii)}"><i></i>${h(b.name)}</span>`;
}
function md(src) {
  const inline = (s) => h(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\[\[([^\]]+)\]\]/g, (_, id) => refChip(id.replace(/&#39;|&quot;/g, '').trim()));
  const out = [];
  let list = null;
  for (const raw of String(src || '').split('\n')) {
    const line = raw.trim();
    const li = /^([-*]|\d+\.)\s+(.*)$/.exec(line);
    if (li) { const tag = /\d/.test(li[1]) ? 'ol' : 'ul'; if (list !== tag) { if (list) out.push(`</${list}>`); out.push(`<${tag}>`); list = tag; } out.push(`<li>${inline(li[2])}</li>`); continue; }
    if (list) { out.push(`</${list}>`); list = null; }
    if (line) out.push(`<p>${inline(line.replace(/^#+\s*/, ''))}</p>`);
  }
  if (list) out.push(`</${list}>`);
  return out.join('');
}

function sheetShell(question, body) {
  sheet.hidden = false;
  sheet.innerHTML = `<div class="sh"><span class="q" title="${h(question)}">${h(question)}</span>
    ${askState.last && state.container !== 'q:answer' ? '<button class="btn soft" data-act="board">Show answer board</button>' : ''}
    ${state.container === 'q:answer' ? '<button class="btn soft" data-act="map">Back to map</button>' : ''}
    <button class="btn icon" data-act="close" title="Close">${iconI('x')}</button></div><div class="sb">${body}</div>`;
  sheet.querySelector('[data-act="close"]').onclick = () => { if (askState.busy) cancelAsk(); sheet.hidden = true; if (state.container === 'q:answer') go('root'); else fit(true); };
  sheet.querySelector('[data-act="map"]')?.addEventListener('click', () => go('root'));
  sheet.querySelector('[data-act="board"]')?.addEventListener('click', () => go('q:answer'));
  sheet.querySelectorAll('[data-ref]').forEach((r) => r.onclick = () => {
    const id = r.dataset.ref;
    if (state.container === 'q:answer' && state.view.visible.includes(id)) { select(id); centerOn(id); } else reveal(id);
  });
  sheet.querySelectorAll('[data-follow]').forEach((b) => b.onclick = () => { askInput.value = b.dataset.follow; submitAsk(); });
  sheet.querySelector('[data-act="steps"]')?.addEventListener('click', () => {
    const a = askState.last;
    state.flow = { f: { title: a.title, steps: a.steps.map((s) => ({ ref: s.id, note: s.note })) }, i: 0, inPlace: true };
    flowStep();
  });
}
function showProgress(question, lines) {
  sheetShell(question, `<div class="progress">${lines.map((l, i) => `<div>${i === lines.length - 1 ? '<span class="spin"></span>' : '<span style="width:12px;display:inline-block;text-align:center">✓</span>'}${h(l)}</div>`).join('')}</div>`);
}
function renderAnswer(a) {
  const steps = a.steps?.length >= 2;
  sheetShell(a.question, `${md(a.answer)}
    <div class="sheet-actions">${steps ? `<button class="btn soft" data-act="steps">${iconI('right')}Walk through ${a.steps.length} steps</button>` : ''}</div>
    ${a.followups?.length ? `<div class="followups">${a.followups.slice(0, 3).map((f) => `<button data-follow="${hk(f)}">${h(f)}</button>`).join('')}</div>` : ''}`);
}
function showAnswer(raw, question) {
  const clean = (arr) => (Array.isArray(arr) ? arr : []).map((x) => typeof x === 'string' ? { id: x, note: '' } : x).filter((x) => x && Q.exists(String(x.id))).map((x) => ({ id: String(x.id), note: String(x.note || '') }));
  const items = clean(raw.items);
  const steps = clean(raw.steps);
  for (const s of steps) if (!items.some((x) => x.id === s.id)) items.push({ id: s.id, note: s.note });
  const a = { title: String(raw.title || 'Answer'), answer: String(raw.answer || ''), items: items.slice(0, 18), steps, followups: (raw.followups || []).map(String), question };
  askState.last = a;
  if (a.items.length) { state.answer = a; go('q:answer', { force: true, after: () => renderAnswer(a) }); }
  else renderAnswer(a);
}
function showFailure(question, code, message, partial) {
  if (code === 'not_logged_in' || code === 'not_granted') setWarning(code);
  if (code === 'not_granted' || code === 'sampling_disabled') setEngine(null, null, code === 'not_granted' ? 'not_granted' : 'app_unavailable');
  if (code === 'cancelled') { sheet.hidden = true; return; }
  const copy = { rate_limited: `${AGENT.name} is busy or you have hit a usage limit. Try again in a bit.`, not_logged_in: `${Cap(AGENT.cli)} needs you to sign in first.`, cli_missing: `${Cap(AGENT.cli)} not found.`, invalid_json: `${AGENT.name}'s answer couldn't be read as a map view. Try rephrasing.`, session_expired: `Your ${AGENT.name} session expired. Sign in again.` }[code];
  sheetShell(question, `<p class="err">${h(copy || message || 'Something went wrong.')}</p>${partial ? md(partial) : ''}${code === 'cli_error' && message ? `<p style="font-family:var(--mono);font-size:11px;color:var(--text-3)">${h(message.slice(0, 400))}</p>` : ''}`);
}
function setBusy(b) {
  askState.busy = b;
  askSend.classList.toggle('stop', b);
  askSend.innerHTML = b ? `<svg class="i" viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>` : `<svg class="i" viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`;
  askSend.title = b ? 'Stop' : 'Ask';
}
function cancelAsk() {
  askState.ctl?.abort();
  if (askState.engine === 'cli') fetch('/api/cancel', { method: 'POST', headers: { 'x-floorplan-token': window.FLOORPLAN_SERVER.token } }).catch(() => {});
}

// ---------- changing a blueprint from the map (served by serve.mjs) ----------
// The Ask bar gets an Ask / Change switch. A change goes to the agent, the server checks and saves the
// updated plan and redraws the map, every open tab reloads, and the new and changed cards are highlighted
// as recent work. What changed is kept across that reload in sessionStorage, with an Undo.
const CHANGE_KEY = 'floorplan-change';
// a server whose engine can't be held to the plan's format says change: false
const canChange = () => PLAN && askState.engine === 'cli' && window.FLOORPLAN_SERVER?.change !== false;
function setAskMode(m) {
  askState.mode = canChange() && m === 'change' ? 'change' : 'ask';
  $('#ask-mode')?.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.m === askState.mode); b.setAttribute('aria-pressed', String(b.dataset.m === askState.mode)); });
  if (askState.engine) askInput.placeholder = askState.mode === 'change' ? 'Ask for a change, e.g. “also plan out refunds”…' : `Ask anything about ${G.project.name}…`;
  askSend.title = askState.busy ? 'Stop' : askState.mode === 'change' ? 'Make this change' : 'Ask';
}
function addModeSwitch() {
  if (!canChange() || $('#ask-mode')) return;
  const sw = document.createElement('span');
  sw.id = 'ask-mode';
  sw.innerHTML = '<button type="button" data-m="ask" title="Ask a question about the plan">Ask</button><button type="button" data-m="change" title="Ask for a change, addition or removal, and the map is redrawn">Change</button>';
  sw.querySelectorAll('button').forEach((b) => b.onclick = () => { setAskMode(b.dataset.m); askInput.focus(); });
  $('#ask-form').prepend(sw);
  setAskMode('ask');
}
const stash = { get: () => { try { return JSON.parse(sessionStorage.getItem(CHANGE_KEY) || 'null'); } catch { return null; } }, set: (v) => { try { v ? sessionStorage.setItem(CHANGE_KEY, JSON.stringify(v)) : sessionStorage.removeItem(CHANGE_KEY); } catch {} } };
async function requestChange(question) {
  setBusy(true);
  askState.ctl = new AbortController();
  const lines = ['Reading the plan…'];
  const progress = (t) => { lines.push(t); showProgress(question, lines.slice(-6)); };
  showProgress(question, lines);
  try {
    const r = await askViaCli(question, progress, 'change');
    stash.set({ question, title: r.title, summary: r.summary, followups: r.followups || [], undo: r.undo, at: Date.now() });
    progress('Redrawing the map');
    setTimeout(() => location.reload(), 4000); // in case the reload notice doesn't arrive
  } catch (e) {
    if (e?.name === 'AbortError') showFailure(question, 'cancelled');
    else if (e?.code === 'change_invalid' || e?.code === 'busy') sheetShell(question, `<p class="err">${h(String(e.message).split('\n')[0])}</p>${md(String(e.message).split('\n').slice(1).join('\n'))}`);
    else showFailure(question, e?.code || 'upstream_error', e?.message || String(e));
  } finally { setBusy(false); }
}
/** After the reload a change causes: what changed, with Undo and the changed cards on one board. */
function showChangeResult() {
  const c = stash.get();
  stash.set(null);
  if (!c) return;
  if (c.undone) { toast('Change undone'); return; }
  if (Date.now() - c.at > 120000) return;
  const items = (G.recent?.items || []).filter((x) => parentOf.has(x.id)).map((x) => ({ id: x.id, note: x.note }));
  closeSheet(); // a card in the link opens the details sheet on a phone, and it would sit on top of this summary
  sheetShell(c.question, `<p><strong>${h(c.title || 'Plan updated')}</strong></p>${md(c.summary)}
    <div class="sheet-actions">${items.length ? `<button class="btn soft" data-cr="show">${iconI('search')}Show ${plural(items.length, 'change')}</button>` : ''}<button class="btn soft" data-cr="undo">${iconI('left')}Undo</button></div>
    ${c.followups?.length ? `<div class="followups">${c.followups.slice(0, 3).map((f) => `<button data-cf="${hk(f)}">${h(f)}</button>`).join('')}</div>` : ''}`);
  sheet.querySelector('[data-cr="show"]')?.addEventListener('click', () => showBoard({ title: c.title || 'What changed', question: c.question, items }));
  sheet.querySelector('[data-cr="undo"]').addEventListener('click', async (ev) => {
    ev.currentTarget.disabled = true;
    const r = await fetch('/api/plan/undo', { method: 'POST', headers: { 'x-floorplan-token': window.FLOORPLAN_SERVER.token } }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Could not reach the map server.' }));
    if (!r.ok) { toast(r.error || 'Couldn’t undo'); ev.currentTarget.disabled = false; return; }
    stash.set({ undone: true, at: Date.now() });
    setTimeout(() => location.reload(), 4000);
  });
  sheet.querySelectorAll('[data-cf]').forEach((b) => b.onclick = () => { setAskMode('change'); askInput.value = b.dataset.cf; submitAsk(); });
}

async function askViaCli(question, progress, mode = 'ask') {
  const res = await fetch('/api/ask', {
    method: 'POST', signal: askState.ctl.signal,
    headers: { 'content-type': 'application/json', 'x-floorplan-token': window.FLOORPLAN_SERVER.token },
    body: JSON.stringify({ question, mode, session: mode === 'ask' ? askState.session : undefined }),
  });
  if (!res.ok || !res.body) throw { code: 'cli_error', message: `Server returned ${res.status}` };
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '', answer = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.*)$/m.exec(block)?.[1], data = JSON.parse(/^data: (.*)$/m.exec(block)?.[1] || 'null');
      if (ev === 'progress') progress(data.text);
      else if (ev === 'answer') { answer = data; if (mode === 'ask') askState.session = data.session || askState.session; }
      else if (ev === 'failure') throw data;
    }
  }
  if (!answer) throw { code: 'cli_error', message: 'The CLI ended without an answer.' };
  return answer;
}

async function askViaApp(question, progress, mode = 'ask') {
  const clip = (v) => { const s = JSON.stringify(v); return s.length > 24000 ? s.slice(0, 24000) + '…(truncated)' : s; };
  const tools = [
    { name: 'find_items', description: 'Search the map by words. Returns up to 15 items {id, type, name, description, path}. kind optionally limits results to module, file, endpoint or symbol.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' }, kind: { type: 'string', enum: ['module', 'file', 'endpoint', 'symbol'] } }, required: ['query'] },
      execute: ({ query, kind }) => { progress(`Searching the map for "${query}"`); return clip(Q.find(String(query), kind ? String(kind) : undefined)); } },
    { name: 'get_item', description: "Details of one map item by id: its description, parent module, children/files, endpoints, exports, and what it depends on and is used by (with ids).",
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      execute: ({ id }) => { const b = Q.brief(String(id)); progress(`Looking at ${b ? b.name : id}`); return clip(Q.show(String(id))); } },
    { name: 'dependency_path', description: 'Shortest chain of imports/HTTP calls from anything inside one item to anything inside another. Returns hops with ids.',
      inputSchema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] },
      execute: ({ from, to }) => { progress('Tracing a dependency path'); return clip(Q.path(String(from), String(to))); } },
  ];
  const flow = mode === 'flow';
  const rules = `${flow ? floorplanFlowInstructions(G, 'app') : floorplanAskInstructions(G, 'app')}\nThe JSON must match this schema:\n${JSON.stringify(flow ? FLOORPLAN_FLOW_SCHEMA : FLOORPLAN_ANSWER_SCHEMA)}\n\nMap overview:\n${clip(Q.overview())}`;
  const turns = [{ role: 'user', content: rules }, ...(flow ? [] : askState.turns.slice(-6)), { role: 'user', content: question }];
  const answer = await askState.sample.json(turns, { tools, signal: askState.ctl.signal });
  if (flow) return answer || {};
  askState.turns.push({ role: 'user', content: question }, { role: 'assistant', content: JSON.stringify({ title: answer?.title, answer: answer?.answer }) });
  return answer || {};
}

askState.context = [];
/** Pin a map item to the next question ("Ask about this"). */
function addAskContext(id) {
  if (!Q.exists(id)) return;
  askState.context = [...askState.context.filter((x) => x !== id), id].slice(-3);
  renderChips();
  askInput.focus();
}
function renderChips() {
  const box = $('#ask-chips');
  box.innerHTML = askState.context.map((id) => { const i = info(id); return `<span class="chip" title="${h(i.path || '')}"><span class="ico" style="--c:${colorOf(i)}">${icon(iconKey(i))}</span><span>${h(i.name)}</span><button type="button" data-rm="${hk(id)}" aria-label="Remove">${iconI('x')}</button></span>`; }).join('');
  box.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { askState.context = askState.context.filter((x) => x !== b.dataset.rm); renderChips(); askInput.focus(); });
  askInput.placeholder = !askState.engine ? 'Asking is unavailable' : askState.mode === 'change' ? (askState.context.length ? 'What should change here?' : 'Ask for a change, e.g. “also plan out refunds”…') : askState.context.length ? 'Ask about this…' : `Ask anything about ${G.project.name}…`;
  askSend.disabled = !askState.engine;
}
askInput.addEventListener('keydown', (ev) => { if (ev.key === 'Backspace' && !askInput.value && askState.context.length) { askState.context.pop(); renderChips(); } });

async function submitAsk() {
  if (askState.busy) { cancelAsk(); return; }
  const ctxIds = askState.context.slice();
  let question = askInput.value.trim();
  if (!question && ctxIds.length) question = ctxIds.length === 1 ? `What is ${info(ctxIds[0]).name} and how does it fit in?` : `How do ${ctxIds.map((id) => info(id).name).join(' and ')} relate?`;
  if (!question || !askState.engine) return;
  askInput.value = '';
  askState.context = []; renderChips();
  if (askState.mode === 'change') return requestChange(ctxIds.length ? `${question}\n\nThis is about: ${ctxIds.map((id) => `${id} (${info(id).name})`).join(', ')}.` : question);
  const shown = question;
  // what Claude sees: the question plus the pinned items, by id, so it starts from them
  if (ctxIds.length) question += `\n\nFocus on these map items: ${ctxIds.map((id) => `${id} (${info(id).name})`).join(', ')}.`;
  setBusy(true);
  askState.ctl = new AbortController();
  const lines = ['Thinking…'];
  const progress = (t) => { lines.push(t); showProgress(shown, lines.slice(-6)); };
  showProgress(shown, lines);
  try {
    const raw = askState.engine === 'cli' ? await askViaCli(question, progress) : await askViaApp(question, progress);
    showAnswer(raw, shown);
  } catch (e) {
    if (e?.name === 'AbortError') showFailure(shown, 'cancelled');
    else showFailure(shown, e?.code || 'upstream_error', e?.message || String(e), e?.text && e.code !== 'invalid_json' ? e.text : '');
  } finally { setBusy(false); }
}
$('#ask-form').addEventListener('submit', (ev) => { ev.preventDefault(); submitAsk(); });
askSend.addEventListener('click', (ev) => { if (askState.busy) { ev.preventDefault(); cancelAsk(); } });
if (!EXPORTED) detectEngine();
renderFlowMenu();
if (!EXPORTED) loadCustomFlows();

// ======================= boot =======================
$('#proj-name').textContent = revealHidden(G.project.name);
if (EXPORTED) {
  document.body.classList.add('exported');
  const at = new Date(EXPORTED.at);
  const tag = document.createElement('span');
  tag.className = 'xtag';
  tag.textContent = isNaN(at) ? 'Exported copy' : `Exported ${at.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  tag.title = 'A copy of this map to look around in. Asking questions needs Floorplan with Claude Code or Codex, in the codebase itself.';
  $('#proj-name').after(tag);
  // whoever receives a copy can find where it came from
  const made = document.createElement('a');
  made.id = 'madewith'; made.className = 'glass';
  made.href = 'https://github.com/haydenschmitty/floorplan'; made.target = '_blank'; made.rel = 'noopener';
  const logo = $('.brand .mark').cloneNode();
  logo.alt = '';
  const name = document.createElement('b'); name.textContent = 'Floorplan';
  const free = document.createElement('span'); free.className = 'x'; free.textContent = '· free and open source';
  made.append('Made with', logo, name, free);
  $('#stage').appendChild(made);
}
document.title = revealHidden(`${G.project.name} map`);
// Links that open a new window. Where the browser keeps storage they work as they always have. Where it doesn't
// (usually a sandboxed frame, which tends to block new windows too) they go through openWindow, which can tell
// when a window was blocked and shows the address instead of nothing happening. Ctrl-, ⌘-, Shift- and
// middle-clicks are always left to the browser.
document.addEventListener('click', (ev) => {
  if (store.persistent) return;
  const a = ev.target?.closest?.('a[target="_blank"][href]');
  if (!a || ev.defaultPrevented || ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
  ev.preventDefault();
  openWindow(a.href);
});
$('#btn-up').onclick = up;
// drag the panel's left edge to resize it; the width sticks between visits
const setPanelWidth = (w) => { document.documentElement.style.setProperty('--panel-w', `${clamp(Math.round(w), 300, Math.min(720, innerWidth - 360))}px`); };
setPanelWidth(store.get('panelWidth', 360));
$('#panel-resize').addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  const handle = ev.currentTarget;
  handle.setPointerCapture(ev.pointerId);
  document.body.classList.add('resizing');
  const move = (e) => setPanelWidth(innerWidth - e.clientX - 16);
  const end = () => {
    document.body.classList.remove('resizing');
    handle.removeEventListener('pointermove', move);
    store.set('panelWidth', $('#panel').offsetWidth);
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', end, { once: true });
  handle.addEventListener('pointercancel', end, { once: true });
});
$('#panel-resize').addEventListener('dblclick', () => { setPanelWidth(360); store.set('panelWidth', 360); });
// phones: the details open as a sheet and start closed; the choice isn't saved, so it can't close the side panel on a desktop that shares this storage
const phoneQuery = matchMedia('(max-width: 700px)');
const isPhone = () => phoneQuery.matches;
const closeSheet = () => { if (isPhone() && !document.body.classList.contains('no-panel')) setPanel(false); }; // going into or out of a box clears the sheet away so the map shows
svg.addEventListener('click', closeSheet); // tapping empty space puts the sheet away too
// on a phone the warning about connecting an AI tool shows only while someone is using the ask bar: a tap or focus on it shows it, leaving hides it.
// The input may be switched off when nothing is connected, so a tap anywhere on the bar counts. When it appears it is read out once.
const askBox = $('#ask'), askLive = $('#ask-live');
const askOn = (on) => {
  if (askBox.classList.contains('asking') === on) return;
  askBox.classList.toggle('asking', on);
  askLive.textContent = '';
  if (on && isPhone() && !warn.hidden) setTimeout(() => { askLive.textContent = warn.querySelector('span')?.textContent || ''; }, 50);
};
['pointerdown', 'touchstart', 'focusin'].forEach((t) => askBox.addEventListener(t, () => askOn(true), { passive: true }));
window.addEventListener('pointerdown', (ev) => { if (!askBox.contains(ev.target)) askOn(false); }, true);
askBox.addEventListener('focusout', (ev) => { if (!askBox.contains(ev.relatedTarget)) askOn(false); });
window.addEventListener('resize', foldContext); // whether there is more to read depends on the width
// with nothing connected the input is switched off, so on a phone the bar itself takes keyboard focus to show the note
const askForm = $('#ask-form');
const askTab = () => { const on = isPhone() && askInput.disabled && !warn.hidden; if (on) { askForm.tabIndex = 0; askForm.setAttribute('aria-label', 'Ask bar: show why asking is unavailable'); } else { askForm.removeAttribute('tabindex'); askForm.removeAttribute('aria-label'); } };
new MutationObserver(askTab).observe(warn, { attributes: true, attributeFilter: ['hidden'] });
new MutationObserver(askTab).observe(askInput, { attributes: true, attributeFilter: ['disabled'] });
phoneQuery.addEventListener('change', askTab); askTab();
// the sheet is a labelled, non-modal dialog on a phone; keyboard users get focus moved into it and back out when it closes
let keyboardUser = false, sheetReturn = null;
window.addEventListener('keydown', () => { keyboardUser = true; }, true);
window.addEventListener('pointerdown', () => { keyboardUser = false; }, true);
const sheetRole = () => { if (isPhone()) { panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Details'); panel.tabIndex = -1; } else { panel.removeAttribute('role'); panel.removeAttribute('aria-label'); panel.removeAttribute('tabindex'); } };
phoneQuery.addEventListener('change', sheetRole); sheetRole();
const setPanel = (on) => {
  const was = !document.body.classList.contains('no-panel'); document.body.classList.toggle('no-panel', !on); $('#btn-panel').setAttribute('aria-expanded', String(on));
  if (!isPhone()) store.set('panel', on);
  if (was !== on && !isPhone()) fit(true);
  if (was !== on && isPhone()) {
    if (on && keyboardUser) { sheetReturn = document.activeElement; panel.focus({ preventScroll: true }); }
    else if (!on && sheetReturn) { if (panel.contains(document.activeElement) || document.activeElement === document.body) sheetReturn.focus?.({ preventScroll: true }); sheetReturn = null; }
  }
};
document.body.classList.toggle('no-panel', isPhone() || !store.get('panel', true));
$('#btn-panel').setAttribute('aria-expanded', String(!document.body.classList.contains('no-panel')));
// the top bar can be one or two rows tall: everything under it follows its real height
const headerEl = document.querySelector('header');
const syncHeader = () => document.documentElement.style.setProperty('--hh', headerEl.offsetHeight + 'px');
new ResizeObserver(syncHeader).observe(headerEl); syncHeader(); window.addEventListener('resize', syncHeader);
// on a phone the zoom buttons move into the top row, beside the search icon, and back to the map on a wider screen
const zoomEl = $('#zoom'), zoomHome = zoomEl.parentNode, zoomNext = zoomEl.nextSibling;
const placeZoom = () => { if (isPhone()) headerEl.insertBefore(zoomEl, headerEl.querySelector('.hc')); else zoomHome.insertBefore(zoomEl, zoomNext); syncHeader(); };
phoneQuery.addEventListener('change', placeZoom); placeZoom();
$('#btn-panel').onclick = () => setPanel(document.body.classList.contains('no-panel'));
Object.assign(state.kinds, store.get('kinds', {}));
window.addEventListener('keydown', (ev) => {
  if (pal.classList.contains('open') || ev.target.tagName === 'INPUT') return;
  if (ev.key === '/' || (ev.key === 'k' && (ev.metaKey || ev.ctrlKey))) { ev.preventDefault(); openPalette(); }
  else if (ev.key === 'Backspace') { ev.preventDefault(); up(); }
  else if (ev.key === 'Escape') {
    if (!ctxEl.hidden || fm.classList.contains('open') || legendEl.classList.contains('open')) { closeMenu(); fm.classList.remove('open'); legendEl.classList.remove('open'); }
    else if (isPhone() && !document.body.classList.contains('no-panel')) closeSheet(); // on a phone the first Escape puts the details sheet away
    else if (state.flow) stopFlow(); else if (state.selected) select(null); else up();
  }
  else if (ev.key === 'f' || ev.key === 'F') fit(true);
  else if (ev.key === 'p' || ev.key === 'P') $('#btn-panel').click();
  else if (ev.key === 'Enter' && typeof state.selected === 'string') open(state.selected);
  else if (state.flow && ev.key === 'ArrowRight') $('#fl-next')?.click();
  else if (state.flow && ev.key === 'ArrowLeft') $('#fl-prev')?.click();
  else if (ev.key === '=' || ev.key === '+') zoomBy(1.2);
  else if (ev.key === '-') zoomBy(0.83);
});
// ======================= extension API =======================
// Features in assets/ui/*.js are inlined after this script and talk to the viewer only through
// window.Floorplan. Keep this surface small and stable.
function setTechnical(on) {
  technicalFlag = !!on; store.set('technical', technicalFlag);
  chainCache.clear();
  render({ keepTransform: true, after: renderPanel });
  emit('technical', technicalFlag);
}
function showModal({ title = '', html = '', actions = [] } = {}) {
  const m = $('#modal'), box = m.querySelector('.box');
  box.innerHTML = `<h2>${h(title)}</h2><div class="mb">${html}</div><div class="ma">${actions.map((a, i) => `<button class="btn ${a.primary ? 'primary' : 'soft'}" data-mi="${i}">${a.icon ? iconI(a.icon) : ''}${h(a.label)}</button>`).join('')}<button class="btn" data-close>Close</button></div>`;
  const close = () => m.classList.remove('open');
  box.querySelectorAll('[data-mi]').forEach((b) => b.onclick = () => { const a = actions[+b.dataset.mi]; if (a.onClick?.(close) !== false && !a.keepOpen) close(); });
  box.querySelector('[data-close]').onclick = close;
  m.onmousedown = (ev) => { if (ev.target === m) close(); };
  m.classList.add('open');
  return { close, el: box };
}
let toastTimer = null;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2200); }
function showBoard({ title, question = '', answer = '', items = [], steps = [], kind = '', icon: ic = '' }) {
  const clean = (arr) => (arr || []).map((x) => typeof x === 'string' ? { id: x, note: '' } : x).filter((x) => x && Q.exists(String(x.id))).map((x) => ({ id: String(x.id), note: String(x.note || '') }));
  const a = { title: title || 'Board', question, answer, items: clean(items).slice(0, 24), steps: clean(steps), followups: [], ...(kind ? { kind } : {}), ...(ic ? { icon: ic } : {}) };
  if (!a.items.length) { toast('Nothing on the map matches that.'); return; }
  state.answer = a; askState.last = a;
  go('q:answer', { force: true });
}
function playFlow({ title = 'Tour', description = '', steps = [], inPlace = false }) {
  const st = steps.map((s) => ({ ref: s.ref || s.id, note: s.note || '', title: s.title || '' })).filter((s) => Q.exists(s.ref) || s.ref === 'root');
  if (!st.length) return;
  state.flow = { f: { id: 'tmp-' + Date.now(), title, description, steps: st }, i: 0, inPlace };
  flowStep();
}
const ext = { sections: { overview: [], item: [] }, listeners: {} };
const custom = { panel: null };
function emit(event, data) { for (const fn of ext.listeners[event] || []) { try { fn(data); } catch (e) { console.error('floorplan extension', e); } } }
window.Floorplan = Object.freeze({
  version: 1,
  graph: G, query: Q, state, agent: AGENT, exported: EXPORTED,
  // model helpers
  info, chain, children: (id) => visibleKids(id), parentOf: (id) => parentOf.get(id), exists: (id) => Q.exists(id),
  files, nodes, routes, colorOf, iconKey,
  // html helpers
  h, hk, revealHidden, icon, iconI, fmt, plural, md,
  // navigation
  go, reveal, select, open, up, fit, render: (o) => render({ keepTransform: true, ...o }), refreshPanel: () => renderPanel(),
  showBoard, playFlow, startFlow, stopFlow: () => { if (state.flow) stopFlow(); },
  freeArea: () => freeArea(),
  closeMenus: () => { closeMenu(); fm.classList.remove('open'); legendEl.classList.remove('open'); },
  // asking
  addAskContext, ask: (text) => { closeSheet(); askInput.value = text; submitAsk(); }, askEngine: () => askState.engine,
  // a blueprint's Change mode: whether it's available here, and putting a request in the Ask bar to finish and send
  canChange: () => canChange(),
  draftChange(text) {
    if (!canChange()) return false;
    closeSheet(); // on a phone the open details sheet hides the ask bar, so the request would be typed where nobody can see it
    setAskMode('change');
    askInput.value = text;
    askInput.focus();
    askInput.setSelectionRange(text.length, text.length);
    return true;
  },
  // chrome
  addHeaderButton({ id, label = '', icon: ic, svg, title = '', onClick }) {
    const b = document.createElement('button');
    b.className = 'btn' + (label ? '' : ' icon'); if (id) b.id = id; b.title = title || label; if (label) b.setAttribute('aria-label', label);
    b.innerHTML = `${svg ? `<svg class="i" viewBox="0 0 24 24">${svg}</svg>` : ic ? iconI(ic) : ''}${label ? `<span class="bl">${h(label)}</span>` : ''}`;
    b.onclick = (ev) => { ev.stopPropagation(); onClick?.(ev, b); };
    $('#hdr-ext').appendChild(b);
    syncHeader(); // a new button can make the bar a row taller
    return b;
  },
  addPanelSection(where, fn) { (ext.sections[where] ||= []).push(fn); },
  showPanel(html, bind) { custom.panel = { html, bind }; setPanel(true); renderPanel(); },
  closePanel() { custom.panel = null; renderPanel(); },
  modal: showModal, toast, copy: (text, o) => copy(text, o), openWindow: (url, o) => openWindow(url, o), showAddress: (url) => showAddress(url),
  icons: P,
  technical, setTechnical,
  store,
  on(event, fn) { (ext.listeners[event] ||= []).push(fn); },
});
technicalFlag = !!store.get('technical', false);

const init = readHash();
state.container = init.v; state.selected = init.s;
if (init.s && isPhone()) { document.body.classList.remove('no-panel'); $('#btn-panel').setAttribute('aria-expanded', 'true'); } // a shared link to a box opens its details
const fontsReady = document.fonts?.ready ? Promise.race([document.fonts.ready, new Promise((ok) => setTimeout(ok, 1500))]) : Promise.resolve();
fontsReady.then(() => render({ after: () => { renderPanel(); emit('ready', {}); if (PLAN && window.FLOORPLAN_SERVER) showChangeResult(); } }));
})();