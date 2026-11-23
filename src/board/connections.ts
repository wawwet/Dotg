// @ts-nocheck
function buildView(container) {
  if (container === 'q:answer') return buildAnswerView();
  const isFile = container.startsWith('f:');
  const visible = visibleKids(container).slice();
  if (isFile) visible.unshift('m:' + container.slice(2));
  const ctx = { container, vis: new Set(visible), cchain: new Set(chain(container)) };
  const agg = new Map(), connectors = new Map();
  const add = (a, b, l, w = l.w) => {
    const key = `${a}>${b}>${l.k}`;
    let e = agg.get(key);
    if (!e) { e = { id: 'e' + agg.size, a, b, k: l.k, w: 0, links: [] }; agg.set(key, e); }
    e.w += w; if (!e.links.includes(l)) e.links.push(l);
  };
  const conn = (side, entity) => { const id = `x:${side}:${entity}`; if (!connectors.has(id)) connectors.set(id, { id, side, entity }); return id; };

  for (const l of G.links) {
    if (!state.kinds[l.k]) continue;
    if (isFile) {
      const fid = container, f = files.get(fid.slice(2));
      if (l.b === fid && l.a !== fid) {
        const pa = project(l.a, ctx); if (!pa?.outside) continue;
        const src = conn('in', pa.outside);
        if (l.calls?.length) { let hit = false; for (const [ri] of l.calls) if (ri != null && ctx.vis.has('r:' + ri)) { add(src, 'r:' + ri, l, 1); hit = true; } if (!hit) add(src, 'm:' + f.p, l); continue; }
        const targets = new Set();
        for (const nm of l.names || []) { const i = (f.s || []).findIndex((s) => nm === 'default' ? s[3] : s[0] === nm); if (i >= 0 && ctx.vis.has(`s:${f.p}#${i}`)) targets.add(`s:${f.p}#${i}`); }
        if (!targets.size) targets.add('m:' + f.p);
        for (const t of targets) add(src, t, l);
      } else if (l.a === fid && l.b !== fid) {
        const pb = project(l.b, ctx); if (!pb?.outside) continue;
        const dst = conn('out', pb.outside);
        if (l.calls?.length) { for (const [, line] of l.calls) add(enclosingSymbol(f, line) || 'm:' + f.p, dst, l, 1); continue; }
        add('m:' + f.p, dst, l);
      }
      continue;
    }
    const pa = project(l.a, ctx), pb = project(l.b, ctx);
    if (!pa || !pb) continue;
    if (pa.item && pb.item) { if (pa.item !== pb.item) add(pa.item, pb.item, l); }
    else if (pa.item && pb.outside) add(pa.item, conn('out', pb.outside), l);
    else if (pa.outside && pb.item) add(conn('in', pa.outside), pb.item, l);
  }
  const edges = [...agg.values()];
  let hidden = 0;
  if (isFile && visible.length > 22) {
    const used = new Set(edges.flatMap((e) => [e.a, e.b]));
    const keep = visible.filter((v) => v.startsWith('m:') || used.has(v));
    hidden = visible.length - keep.length;
    visible.length = 0; visible.push(...keep);
  }
  return { container, visible, connectors: [...connectors.values()], edges, hidden };
}
