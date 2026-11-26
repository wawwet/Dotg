/** Compare two observed authorized source projections, never infer a task history. */
import type { GraphProjection } from '../../../../synapse/query.js';
import { h } from '../details.js';
import { iconI } from '../../../board/cards.js';
export interface Snapshot {
  workId?: string;
  frameUnitId: string;
  sourceRevision: string;
  graph: GraphProjection;
  truncated?: boolean
}
export interface ObservedChanges {
  from: string;
  to: string;
  items: NonNullable<GraphProjection['recent']>['items'];
  removed: readonly string[];
  scopeIncomplete: boolean
}
export function observedChanges(before: Snapshot, after: Snapshot): ObservedChanges | undefined {
  if (!before.workId || before.workId !== after.workId || before.frameUnitId !== after.frameUnitId)
    return;
  const items: {
    id: string;
    task: number;
    note: string;
    change: 'new' | 'changed'
  }[] = [],
    removed: string[] = [];
  const oldFiles = new Map(before.graph.files.map(f => [f.p, f]));
  for (const f of after.graph.files) {
    const previous = oldFiles.get(f.p);
    if (!previous)
      items.push({
        id: 'f:' + f.p,
        task: 0,
        note: 'New source member',
        change: 'new'
      });
    else if (previous.digest && f.digest && previous.digest !== f.digest)
      items.push({
        id: 'f:' + f.p,
        task: 0,
        note: 'Committed member content changed',
        change: 'changed'
      });
    oldFiles.delete(f.p);
  }
  if (!after.truncated)
    for (const p of oldFiles.keys())
      removed.push(p);
  const oldResources = new Map(before.graph.nodes.filter(n => n.resource).map(n => [n.id, n.resource!]));
  for (const n of after.graph.nodes) {
    const r = n.resource;
    if (!r)
      continue;
    const previous = oldResources.get(n.id);
    if (!previous && !before.truncated)
      items.push({
        id: 'n:' + n.id,
        task: 0,
        note: 'Newly visible resource',
        change: 'new'
      });
    else if (previous && previous.revision !== r.revision)
      items.push({
        id: 'n:' + n.id,
        task: 0,
        note: 'Resource revision ' + previous.revision + ' → ' + r.revision,
        change: 'changed'
      });
    else if (previous?.operation && r.operation && previous.operation.status !== r.operation.status)
      items.push({
        id: 'n:' + n.id,
        task: 0,
        note: 'Media Journal: ' + previous.operation.status + ' → ' + r.operation.status,
        change: 'changed'
      });
  }
  if (before.sourceRevision === after.sourceRevision && !items.length && !removed.length)
    return;
  return {
    from: before.sourceRevision,
    to: after.sourceRevision,
    items,
    removed,
    scopeIncomplete: !!before.truncated || !!after.truncated
  };
}
export function recentProjection(graph: GraphProjection, changes: ObservedChanges): GraphProjection {
  return {
    ...graph,
    recent: {
      tasks: [{
        title: 'Observed changes',
        summary: 'Comparison of two admitted work views; not an execution trace or complete history.'
      }],
      items: changes.items
    }
  };
}
export function mountRecent(header: HTMLElement, panel: HTMLElement, actions: {
  openPanel(): void;
  graph(): GraphProjection;
  show(ids: readonly string[]): void;
  reveal(id: string): void;
  back(): void;
  canUndo(changes: ObservedChanges): boolean;
  undo(changes: ObservedChanges): Promise<void>
}) {
  let changes: ObservedChanges | undefined;
  const button = document.createElement('button');
  button.className = 'btn';
  button.id = 'btn-recent';
  button.hidden = true;
  header.append(button);
  function sync(next: ObservedChanges | undefined) {
    changes = next;
    button.hidden = !next;
    button.innerHTML = iconI('feature') + '<span class="bl">Recent work</span><span class="badge">' + (next ? next.items.length + next.removed.length : 0) + '</span>';
  }
  function open() {
    if (!changes)
      return;
    const c = changes;
    actions.openPanel();
    const byId = new Map(actions.graph().nodes.map(n => ['n:' + n.id, n.label]));
    for (const f of actions.graph().files)
      byId.set('f:' + f.p, f.name);
    panel.innerHTML = '<div class="sec"><h2 class="pt">Recent work</h2><div class="rw-task"><div class="rw-tt">Observed changes</div><div class="rw-s">' + h(c.from.slice(0, 12)) + ' → ' + h(c.to.slice(0, 12)) + '</div><div class="rw-q">Compared two authorized views. ' + (c.scopeIncomplete ? 'Scope was incomplete; absence is not deletion.' : 'Not a complete work history.') + '</div><div class="rw-a"><button class="btn soft" data-show>Show ' + c.items.length + ' cards</button><button class="btn soft" data-back>Back to map</button></div></div></div>' +
      '<div class="sec"><h3>Changed items <span class="c">' + c.items.length + '</span></h3><div class="list">' + c.items.map(i => '<a class="row" data-go="' + h(i.id) + '"><span class="dot" style="background:var(--recent)"></span><span class="rt"><div class="rn">' + h(byId.get(i.id) ?? i.id) + '</div><div class="rd">' + h(i.note) + '</div></span></a>').join('') + '</div></div>' +
      (c.removed.length ? '<div class="sec"><h3>Removed source members <span class="c">' + c.removed.length + '</span></h3>' + c.removed.map(p => '<div class="rw-note">' + h(p) + '</div>').join('') + '</div>' : '');
    panel.querySelector<HTMLElement>('[data-show]')!.onclick = () => actions.show(c.items.map(i => i.id));
    panel.querySelector<HTMLElement>('[data-back]')!.onclick = actions.back;
    if (actions.canUndo(c)) {
      const undo = document.createElement('button');
      undo.className = 'btn soft';
      undo.textContent = 'Undo source change';
      panel.querySelector('.rw-a')?.append(undo);
      undo.onclick = async () => {
        if (!confirm('Restore the earlier committed source? Other resources, generated media and agent actions will not be undone.'))
          return;
        undo.disabled = true;
        try {
          await actions.undo(c);
        } catch (e) {
          alert(e instanceof Error ? e.message : String(e));
          undo.disabled = false;
        }
      };
    }
    panel.querySelectorAll<HTMLElement>('[data-go]').forEach(el => el.onclick = () => {
      if (el.dataset.go)
        actions.reveal(el.dataset.go);
    });
  }
  button.onclick = open;
  return {
    sync,
    open,
    dispose() {
      button.remove();
    }
  };
}
