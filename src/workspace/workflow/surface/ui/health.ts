/** Source diagnostics shown with the original issue panel styles. */
import { h } from '../details.js';
import { iconI } from '../../../board/cards.js';
import { createGraphQuery, type GraphProjection } from '../../core/graph-query.js';
export interface Diagnostic {
  file: string;
  line: number;
  message: string
}
export interface HealthView {
  workId?: string;
  sourceRevision: string;
  graph: GraphProjection;
  diagnostics?: readonly Diagnostic[];
  truncated?: boolean
}
export function mountHealth(header: HTMLElement, panel: HTMLElement, actions: {
  view(): HealthView | undefined;
  openPanel(): void;
  reveal(id: string): void;
  fix?(id: string, text: string): void
}) {
  const button = document.createElement('button');
  button.className = 'btn';
  button.id = 'btn-health';
  header.append(button);
  // Dismissal is a temporary view preference for an exact revision, not a persisted diagnosis.
  let key = '',
    dismissed = new Set<string>();
  function admitted() {
    const v = actions.view(),
      next = v ? v.workId + ':' + v.sourceRevision : '';
    if (next !== key) {
      key = next;
      dismissed = new Set();
    }
    return v;
  }
  const id = (d: Diagnostic) => JSON.stringify([d.file, d.line, d.message]);
  function sync() {
    const v = admitted(),
      count = (v?.diagnostics ?? []).filter(d => !dismissed.has(id(d))).length;
    button.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M3 12h4l2.5-6 4 12 2.5-6H21"/></svg><span class="bl">Health</span>' + (count ? '<span class="badge">' + count + '</span>' : '');
    button.disabled = !v;
  }
  function open() {
    const v = admitted();
    if (!v)
      return;
    actions.openPanel();
    const diagnostics = v.diagnostics ?? [],
      q = createGraphQuery(v.graph);
    panel.innerHTML = '<div class="sec"><h2 class="pt">Health</h2><p class="pd">Static source reference diagnostics. This is not an execution or security audit.' + (v.truncated ? ' Extraction or resource scope is incomplete.' : '') + '</p></div>' +
      '<div class="sec"><h3>Source issues <span class="c">' + diagnostics.filter(d => !dismissed.has(id(d))).length + '</span></h3>' +
      (diagnostics.length ? diagnostics.map((d, i) => {
        const off = dismissed.has(id(d)),
          ref = 'f:' + d.file;
        return '<div class="hc-issue' + (off ? ' off' : '') + '"><div class="hc-title">' + h(d.message) + '</div><p class="pd">' + h(d.file) + ':' + d.line + '</p><div class="actions">' + (q.exists(ref) ? '<button class="btn soft" data-go="' + i + '">Show on map</button>' + (actions.fix ? '<button class="btn soft" data-fix="' + i + '">Fix</button>' : '') : '') + '<button class="btn soft" data-dismiss="' + i + '">' + (off ? 'Restore' : 'Hide for this view') + '</button></div></div>';
      }).join('') : '<p class="pd empty">No recorded static source diagnostics.</p>') + '</div>';
    panel.querySelectorAll<HTMLElement>('[data-go],[data-fix],[data-dismiss]').forEach(el => el.onclick = () => {
      const d = diagnostics[Number(el.dataset.go ?? el.dataset.fix ?? el.dataset.dismiss)];
      if (!d)
        return;
      if (el.dataset.go !== undefined)
        actions.reveal('f:' + d.file);
      else if (el.dataset.fix !== undefined)
        actions.fix?.('f:' + d.file, 'Inspect and fix this source diagnostic at ' + d.file + ':' + d.line + ' — ' + d.message);
      else {
        const k = id(d);
        if (dismissed.has(k))
          dismissed.delete(k);
        else 
          dismissed.add(k);
        sync();
        open();
      }
    });
  }
  button.onclick = open;
  sync();
  return {
    sync,
    open,
    dispose() {
      button.remove();
    }
  };
}
