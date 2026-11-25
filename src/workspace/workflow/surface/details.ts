/** Original inspector classes and hierarchy with trusted Dotg resource references. */
import type { BoardGraph, BoardNode, BoardEdge } from '../../board/board.js';
import { iconI } from '../../board/cards.js';
import { itemIcon, itemVisual } from './ui/controls.js';
import { createGraphQuery, type GraphProjection, type GraphResource } from '../core/graph-query.js';
export const h = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]!));
export interface DetailActions {
  reveal(id: string): void; 
  open(id: string): void; 
  ask?(id: string): void; 
  change?(id: string): void;
  preview?(resource: GraphResource): string | undefined;
  editSource?(): void;
  editOperation?(id?: string): void;
  frameId?: string;
  openSource?(unitId: string): void;
}
const button = (label: string, attr: string, value: string) => '<button class="btn soft" ' + attr + '="' + h(value) + '">' + h(label) + '</button>';
const row = (n: BoardNode, extra = '') => '<a class="row" data-go="' + h(n.id) + '"><span class="dot" style="background:var(--n-' + itemVisual(n).color + ')"></span><span class="rt"><div class="rn">' + h(n.label) + '</div>' + (n.description ? '<div class="rd">' + h(n.description) + '</div>' : '') + '</span>' + (extra ? '<span class="rc">' + h(extra) + '</span>' : '') + '</a>';
const section = (title: string, rows: string[], max = 30) => rows.length ? '<div class="sec"><h3>' + h(title) + ' <span class="c">' + rows.length + '</span></h3><div class="list">' + rows.slice(0, max).join('') + (rows.length > max ? '<div class="more">+' + (rows.length - max) + ' more</div>' : '') + '</div></div>' : '';
const pathBox = (p: string) => '<div class="pp"><span>' + h(p) + '</span><button data-copy="' + h(p) + '" title="Copy">' + iconI('copy') + '</button></div>';
const header = (n: BoardNode) => '<div class="ph">' + itemIcon(n) + '<span class="kindlabel">' + h(itemVisual(n).kind) + '</span></div><h2 class="pt">' + h(n.label) + '</h2><p class="pd' + (n.description ? '' : ' empty') + '">' + h(n.description ?? 'No description yet.') + '</p>';
export function detailsHtml(board: BoardGraph, graph: GraphProjection, selected: string | null, actions: DetailActions, edge?: BoardEdge): string {
  const byId = new Map(board.nodes.map(n => [n.id, n]));
  const toRow = (id: string, extra = '') => {
    const n = byId.get(id.replace(/^x:(in|out):/, ''));
    return n ? row(n, extra) : '';
  };
  const item = selected ? byId.get(selected) : undefined;
  let markup = '';
  if (edge) {
    const actual = edge.metaLinkId ? graph.links.find(l => l.metaLinkId === edge.metaLinkId) : undefined;
    const source = actual?.a ?? edge.source.replace(/^x:(in|out):/, ''),
      target = actual?.b ?? edge.target.replace(/^x:(in|out):/, '');
    markup = '<div class="sec"><div class="ph"><span class="kindlabel">' + h(edge.kind ?? 'Connection') + '</span></div><h2 class="pt">' + h(byId.get(source)?.label ?? source) + ' → ' + h(byId.get(target)?.label ?? target) + '</h2><div class="actions">' + button('Go to source', 'data-go', source) + button('Go to target', 'data-go', target) + '</div></div>' + section('Imported names', (edge.names ?? []).map(n => '<div class="row">' + h(n) + '</div>'));
    if (actual) {
      const a = graph.nodes.find(n => 'n:' + n.id === source)?.resource,
        b = graph.nodes.find(n => 'n:' + n.id === target)?.resource;
      const out = a?.ports?.outputs.find(p => p.id === actual.sourceHandle),
        input = b?.ports?.inputs.find(p => p.id === actual.targetHandle);
      markup += '<div class="sec"><h3>Canonical connection</h3>' + pathBox(actual.metaLinkId!) + '<p class="pd">' + h(actual.k) + '</p></div>';
      if (actual.sourceHandle && actual.targetHandle)
        markup += section('Ports', [
          '<div class="row">' + h(actual.sourceHandle) + ' · ' + h(out?.type ?? 'Unknown type') + '</div>',
          '<div class="row">' + h(actual.targetHandle) + ' · ' + h(input?.type ?? 'Unknown type') + '</div>'
        ]);
    }
  } else if (item) {
    const node = graph.nodes.find(n => 'n:' + n.id === item.id),
      resource = node?.resource;
    const children = board.nodes.filter(n => n.parentId === item.id);
    const preview = resource ? actions.preview?.(resource) : undefined;
    markup = '<div class="sec">' + header(item) + (item.path ? pathBox(item.path) : resource ? pathBox(resource.unitId) : '') + '<div class="actions">' + (children.length ? button('Open', 'data-open', item.id) : '') + button('Show on map', 'data-go', item.id) + (actions.openSource && resource?.kind === 'scene' ? button('Open source', 'data-open-source', resource.unitId) : '') + (actions.ask ? button('Ask about this', 'data-ask', item.id) : '') + (actions.change ? button('Change', 'data-change', item.id) : '') + (actions.editSource && item.id === actions.frameId ? button('Edit source', 'data-edit-source', item.id) : '') + (actions.editOperation && node?.planned ? button('Edit operation', 'data-edit-operation', node.planned.id) : '') + '</div></div>';
    if (node?.creative) {
      const c = node.creative,
        l = c.location;
      markup += '<div class="sec"><h3>Creative source</h3><p class="pd">' + h(c.kind) + ' · ' + h(c.api) + '</p><p class="pd">Derived from the selected revision; not a separate resource or runtime observation.</p>' + pathBox(c.sourceRevision) + (l ? pathBox(l.file + ':' + l.line + '–' + l.endLine) + '<p class="pd">Offsets ' + h(l.start) + '–' + h(l.end) + '</p>' + button('Show source member', 'data-go', 'f:' + l.file) : c.field ? pathBox(c.field) : '') + '</div>';
    }
    if (preview && resource?.preview)
      markup += '<div class="sec"><h3>Preview</h3>' + (resource.preview.kind === 'image' ? '<img style="width:100%;border-radius:12px" src="' + h(preview) + '" alt="' + h(item.label) + '">' : resource.preview.kind === 'video' ? '<video controls preload="metadata" style="width:100%" src="' + h(preview) + '"></video>' : '<audio controls preload="metadata" style="width:100%" src="' + h(preview) + '"></audio>') + '</div>';
    if (resource) {
      markup += '<div class="sec"><h3>Resource</h3><div class="pd">' + h(resource.owner) + ' · Revision ' + h(resource.revision) + '</div></div>' + section('Inputs', (resource.ports?.inputs ?? []).map(p => '<div class="row">' + h(p.id) + ' · ' + h(p.type) + '</div>')) + section('Outputs', (resource.ports?.outputs ?? []).map(p => '<div class="row">' + h(p.id) + ' · ' + h(p.type) + '</div>'));
    }
    if (resource?.operation) {
      const op = resource.operation;
      markup += '<div class="sec"><h3>Media operation</h3><div class="pd">' + h(op.model) + ' · ' + h(op.status) + '</div><p class="pd">' + h(op.updatedAt) + '</p>' + (op.progress !== undefined ? '<p class="pd">Provider progress: ' + h(op.progress) + '</p>' : '') + '<p class="pd">Observed journal state; not a runnable node.</p></div>';
    }
    if (resource?.operation) {
      const related = (kind: string) => graph.links.filter(l => l.metaLinkId && l.a === item.id && l.k === kind).map(l => toRow(l.b, kind)).filter(Boolean);
      markup += section('Reference inputs', related('uses')) + section('Saved outputs', related('produces'));
    }
    if (node?.planned) {
      const op = node.planned;
      markup += '<div class="sec"><h3>Planned operation</h3><p class="pd">' + h(op.kind) + ' · ' + h(op.model) + '</p><p class="pd">Declared in source. Not submitted or validated against the provider.</p></div><div class="sec"><h3>Prompt</h3><p class="pd" style="white-space:pre-wrap">' + h(op.prompt) + '</p></div>' + section("Planned inputs", op.inputs.map(x => toRow("assetUnitId" in x ? "n:ref:" + x.assetUnitId : "n:op:" + x.operationId)).filter(Boolean));
    }
    const query = createGraphQuery(graph);
    if (query.exists(item.id) && (node?.creative || resource || node?.planned || item.type === 'file')) {
      const impact = query.trace(item.id, 'impact'),
        lineage = query.trace(item.id, 'lineage');
      markup += section('Possible downstream impact', impact.items.map(x => toRow(x.id, x.via + ' · ' + x.depth)).filter(Boolean)) + section('Prerequisites', lineage.items.map(x => toRow(x.id, x.via + ' · ' + x.depth)).filter(Boolean));
      if (impact.items.length || lineage.items.length)
        markup += '<p class="pd">Bounded dependency evidence, not a runtime trace.' + (impact.limited || lineage.limited ? ' Results limited.' : '') + '</p>';
    }
    const inside = (id: string) => {
      let n = byId.get(id);
      const seen = new Set<string>();
      while (n && !seen.has(n.id)) {
        if (n.id === item.id)
          return true;
        seen.add(n.id);
        n = n.parentId ? byId.get(n.parentId) : undefined;
      }
      return false;
    };
    const recent = (graph.recent?.items ?? []).filter(r => inside(r.id));
    markup += section('Recent work inside', recent.map(r => toRow(r.id, r.note)).filter(Boolean)) + section('Inside', children.map(n => row(n))) +
      section('Used by', board.edges.filter(e => !inside(e.source) && inside(e.target)).map(e => toRow(e.source, e.kind)).filter(Boolean)) +
      section('Depends on', board.edges.filter(e => inside(e.source) && !inside(e.target)).map(e => toRow(e.target, e.kind)).filter(Boolean));
  } else 
    markup = '<div class="sec"><h2 class="pt">' + h(board.title ?? 'Workflow') + '</h2><p class="pd">' + h(board.summary ?? 'Source and authorized work resources') + '</p><div class="stats"><div><b>' + graph.nodes.length + '</b><span>elements</span></div><div><b>' + graph.files.length + '</b><span>files</span></div><div><b>' + graph.links.length + '</b><span>connections</span></div></div></div>' + section('Inside', board.nodes.filter(n => !n.parentId || n.parentId === 'root').map(n => row(n)));
  return markup;
}
export function renderDetails(panel: HTMLElement, board: BoardGraph, graph: GraphProjection, selected: string | null, actions: DetailActions, edge?: BoardEdge) {
  panel.innerHTML = detailsHtml(board, graph, selected, actions, edge);
  panel.scrollTop = 0;
  panel.querySelectorAll<HTMLElement>('[data-go],[data-open],[data-open-source],[data-ask],[data-change],[data-edit-source],[data-edit-operation],[data-copy]').forEach(el => el.addEventListener('click', ev => {
    ev.preventDefault();
    const d = el.dataset;
    if (d.go)
      actions.reveal(d.go);
    else if (d.open)
      actions.open(d.open);
    else if (d.openSource)
      actions.openSource?.(d.openSource);
    else if (d.ask)
      actions.ask?.(d.ask);
    else if (d.change)
      actions.change?.(d.change);
    else if (d.editSource)
      actions.editSource?.();
    else if (d.editOperation)
      actions.editOperation?.(d.editOperation);
    else if (d.copy)
      void navigator.clipboard?.writeText(d.copy).then(() => el.textContent = '✓').catch(() => { });
  }));
}
