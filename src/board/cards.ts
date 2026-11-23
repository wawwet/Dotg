// @ts-nocheck
// ======================= cards =======================
// Cards carry only what you read at a glance: icon, name, description, one count. Paths, kinds and
// sizes live in the hover tooltip and the details panel.
// [width, min height]
const SIZES = { node: [300, 128], dir: [272, 110], file: [284, 110], module: [284, 110], route: [300, 128], symbol: [260, 100] };
const NOTE_H = 64;
const FOOT_H = 30;   // the footer row: size on the left, recent-work pill on the right
const TITLE2_H = 10; // a title that wraps onto a second line
const GUTTER = 28; // room around each card for its shadow, selection ring and hover lift (matches --gutter)
/** Footer pieces: the card's size (modules / files / endpoints) and its recent-work pill. Empty when neither applies. */
function cardFoot(item) {
  const i = info(item);
  let size = '';
  if (i.type === 'node' && i.n.kind !== 'external') { const sub = (kids.get(item) || []).filter((k) => k.startsWith('n:')).length; size = sub ? plural(sub, 'module') : plural(statsOf(item).files, 'file'); }
  else if (i.type === 'dir') size = plural(statsOf(item).files, 'file');
  else if (i.type === 'module') size = 'this file';
  else if (i.type === 'file') { const nr = (routesByFile.get(i.f.p) || []).length; size = nr ? plural(nr, 'endpoint') : ''; }
  const rec = recentOf(item), inside = recentIn.get(item.startsWith('m:') ? 'f:' + item.slice(2) : item);
  const pill = rec ? `<span class="rw">${recentLabel(rec)}</span>` : inside ? `<span class="rw soft">${inside.length} changed</span>` : '';
  return size || pill ? `<div class="foot">${size ? `<span class="meta">${size}</span>` : '<span></span>'}${pill}</div>` : '';
}
/** Extra height a card needs beyond its base size: a footer, and a title long enough to wrap. */
function cardExtraH(item) {
  const i = info(item);
  const [w] = SIZES[i.type] || SIZES.file;
  const name = i.type === 'route' ? i.r.name : i.type === 'symbol' ? i.s[0] : i.name;
  const room = w - 36 - (i.type === 'route' ? 0 : 40); // padding, and the icon beside the title
  return (cardFoot(item) ? FOOT_H : 0) + (textW(name, 15, 600) > room ? TITLE2_H : 0);
}
function cardHTML(item) {
  const i = info(item);
  let head = '', title = '', desc = '', cls = i.type;
  const dsc = (t, lines = 2) => t ? `<div class="desc" style="--lines:${lines}">${h(t)}</div>` : `<div class="desc empty">No description yet</div>`;
  if (i.type === 'node') {
    const n = i.n;
    if (n.kind === 'external') cls += ' external';
    head = `<span class="ico">${icon(n.kind)}</span><div class="title">${h(n.label)}</div>`;
    desc = dsc(n.summary, 3);
  } else if (i.type === 'dir') {
    head = `<span class="ico">${icon('dir')}</span><div class="title">${h(i.name)}</div>`;
    desc = dsc(i.d.files.slice().sort((a, b) => b.loc - a.loc).slice(0, 4).map((f) => f.name).join(', ') + (i.d.files.length > 4 ? ', …' : ''), 2);
  } else if (i.type === 'file' || i.type === 'module') {
    const f = i.f;
    if (f.note) cls += ' has-note';
    head = `<span class="ico">${icon(i.type)}</span><div class="title">${h(f.name)}</div>`;
    desc = dsc(f.d, 2);
  } else if (i.type === 'route') {
    const r = i.r;
    head = `<span class="method" style="--m:${methodVar(r.m)}">${h(r.m)}</span><span class="rpath">${h(r.p)}</span>`;
    title = `<div class="title">${h(r.name)}</div>`;
    desc = dsc(r.d, 2);
  } else if (i.type === 'symbol') {
    head = `<span class="ico">${icon(i.kind)}</span><div class="title mono">${h(i.s[0])}</div>`;
    desc = i.desc ? dsc(i.desc, 2) : '';
  }
  const note = answerNote(item);
  const noteHTML = note ? `<div class="anote"><b>${note.n}</b><span>${h(note.text)}</span></div>` : '';
  if (recentOf(item)) cls += ' recent';
  else if (recentIn.get(item.startsWith('m:') ? 'f:' + item.slice(2) : item)) cls += ' recent-in';
  return `<div class="card ${cls}" style="--c:${colorOf(i)}"><div class="head">${head}</div>${title}${desc}${noteHTML}${cardFoot(item)}</div>`;
}
function connectorHTML(c) {
  const i = info(c.entity);
  return `<div class="card connector" style="--c:${colorOf(i)}"><span class="ico">${icon(iconKey(i))}</span><span class="lbl">${h(i.name)}</span><span class="dir-ico">${icon(c.side === 'in' ? 'in' : 'out')}</span></div>`;
}
/** Hover tooltip for a card: what it is, where it lives, and what you can do with it. */
function cardTip(id) {
  if (id.startsWith('x:')) {
    const i = info(connEntity(id));
    return `<div class="tt">${id.startsWith('x:in') ? 'From' : 'To'} ${h(i.name)}</div>${i.desc ? `<div class="td">${h(i.desc)}</div>` : ''}<div class="th"><span><span class="kbd">2×click</span> go there</span><span><span class="kbd">right-click</span> more</span></div>`;
  }
  const i = info(id);
  const st = statsOf(id);
  const kind = i.type === 'node' ? i.kind : i.type === 'route' ? 'endpoint' : i.type === 'symbol' ? i.symKind : i.type === 'module' ? 'file' : i.type;
  const where = i.type === 'node' ? (i.n.paths || []).join('\n') : i.type === 'route' ? `${i.f.p}${i.r.h ? ` · ${i.r.h}()` : ''}` : i.path || '';
  const size = !st?.files ? '' : PLAN ? (i.type === 'file' || i.type === 'module' ? 'planned' : plural(st.files, 'planned file')) : i.type === 'file' || i.type === 'module' ? `${fmt(st.loc)} lines` : `${plural(st.files, 'file')} · ${fmt(st.loc)} lines`;
  const hints = [drillable(id) && state.container !== id ? '<span><span class="kbd">2×click</span> open</span>' : '', '<span><span class="kbd">right-click</span> more</span>'].join('');
  return `<div class="tt">${h(i.name)}</div><div class="td" style="text-transform:capitalize">${h(kind)}${size ? ` · ${size}` : ''}</div>${where ? `<div class="tp">${h(where)}</div>` : ''}${recentTip(id)}<div class="th">${hints}</div>`;
}
/** Hover lines for recent work: what changed on this card and how it serves the request, or what changed inside it. */
function recentTip(id) {
  if (!recentShown) return '';
  const key = id.startsWith('m:') ? 'f:' + id.slice(2) : id;
  const task = (t) => h(recentTasks[t]?.title || 'Recent work');
  const rec = recentBy.get(key);
  if (rec) return rec.map((x) => `<div class="trw"><div class="trh">${x.change === 'new' ? 'New' : 'Changed'} · ${task(x.task)}</div>${x.note ? `<div class="trn">${h(x.note)}</div>` : ''}</div>`).join('');
  const inside = recentIn.get(key);
  if (!inside) return '';
  const tasks = [...new Set(inside.flatMap((x) => recentBy.get(x).map((r) => r.task)))];
  const names = inside.slice(0, 3).map((x) => info(x).name);
  return `<div class="trw"><div class="trh">${inside.length} changed inside · ${tasks.map(task).join(', ')}</div><div class="trn">${h(names.join(', '))}${inside.length > 3 ? ` and ${inside.length - 3} more` : ''}</div></div>`;
}
