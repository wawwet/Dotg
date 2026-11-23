// @ts-nocheck
// ======================= selection =======================
function select(sel) {
  custom.panel = null; state.selected = sel; if (typeof sel === 'string' || sel === null) setHash(state.container, sel); applySelection(); renderPanel();
  // on a phone, tapping a box shows its details: open the sheet, then bring the box into the part of the screen the sheet leaves free
  if (sel && isPhone() && document.body.classList.contains('no-panel')) { setPanel(true); if (typeof sel === 'string') bringIntoView(sel); }
}
function applySelection() {
  const sel = state.selected;
  svg.classList.remove('dim');
  for (const g of state.chipEls?.values() || []) g.classList.remove('sel', 'hl');
  for (const { g, pg } of state.edgeEls?.values() || []) { g.classList.remove('hl'); pg.classList.remove('hl'); }
  if (!sel) return;
  const mark = (x) => { x.g.classList.add('hl'); x.pg.classList.add('hl'); };
  if (typeof sel === 'object' && sel.edge) {
    const x = state.edgeEls.get(sel.edge); if (!x) return;
    svg.classList.add('dim'); mark(x);
    for (const id of [x.e.a, x.e.b]) state.chipEls.get(id)?.classList.add('hl');
    return;
  }
  const g = state.chipEls?.get(sel); if (!g) return;
  svg.classList.add('dim'); g.classList.add('sel', 'hl');
  for (const x of state.edgeEls.values()) if (x.e.a === sel || x.e.b === sel) { mark(x); state.chipEls.get(x.e.a === sel ? x.e.b : x.e.a)?.classList.add('hl'); }
}
