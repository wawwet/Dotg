/** Scene lens uses the same admitted source graph and existing resource identities. */
import { createGraphQuery, type GraphProjection } from '../../core/graph-query.js';
import { h } from '../details.js';
import { iconI } from '../../../board/cards.js';
export interface SceneLens {
  id: string;
  name: string;
  entry: string;
  items: readonly {
    id: string;
    note: string
  }[];
  limited: boolean
}
export function sceneLenses(graph: GraphProjection, frameUnitId: string, entry: string, assets: readonly string[]): SceneLens[] {
  const q = createGraphQuery(graph),
    frame = 'n:ref:' + frameUnitId,
    root = 'f:' + entry;
  if (!q.exists(frame) || !q.exists(root))
    return [];
  const ids = new Map<string, string>([[frame, 'Selected committed frame'], [root, 'Source entry']]);
  const queue = [root],
    seen = new Set([root]),
    out = new Map<string, GraphProjection['links'][number][]>();
  let limited = false;
  const add = (id: string, note: string) => {
    if (ids.has(id))
      return true;
    if (ids.size >= 128) {
      limited = true;
      return false;
    }
    ids.set(id, note);
    return true;
  };
  for (const l of graph.links) {
    if (l.metaLinkId)
      continue;
    const list = out.get(l.a) ?? [];
    list.push(l);
    out.set(l.a, list);
  }
  for (let i = 0; i < queue.length; i++)
    for (const l of out.get(queue[i]) ?? []) {
      if (!q.exists(l.b) || seen.has(l.b))
        continue;
      seen.add(l.b);
      if (add(l.b, 'Source ' + l.k + ' from ' + (q.brief(l.a)?.name ?? l.a)))
        queue.push(l.b);
    }
  for (const n of graph.nodes)
    if (n.creative && (!n.creative.location || seen.has('f:' + n.creative.location.file)))
      add('n:' + n.id, 'Derived ' + n.creative.kind + ' from reachable committed source');
  for (const unitId of assets) {
    const id = 'n:ref:' + unitId;
    if (q.exists(id))
      add(id, 'Declared Library reference');
  }
  for (const l of graph.links) {
    if (!l.metaLinkId || l.a !== frame && l.b !== frame)
      continue;
    const id = l.a === frame ? l.b : l.a;
    if (q.exists(id))
      add(id, 'Canonical ' + l.k + ' relationship');
  }
  return [{
    id: frame,
    name: q.brief(frame)!.name,
    entry,
    items: [...ids].map(([id, note]) => ({ id, note })),
    limited
  }];
}
export function mountScreens(root: HTMLElement, header: HTMLElement, actions: {
  lenses(): readonly SceneLens[];
  show(lens: SceneLens): void
}) {
  const ctl = new AbortController(),
    options = { signal: ctl.signal };
  const menu = document.createElement('div');
  menu.id = 'sc-menu';
  menu.className = 'menu glass';
  root.append(menu);
  const button = document.createElement('button');
  button.id = 'screens-btn';
  button.className = 'btn';
  button.innerHTML = iconI('ui') + '<span class="bl">Screens</span>';
  header.append(button);
  const close = () => {
    menu.classList.remove('open');
    button.setAttribute('aria-expanded', 'false');
  };
  function render(query = '') {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean),
      list = actions.lenses().filter(s => terms.every(t => (s.name + ' ' + s.entry).toLowerCase().includes(t)));
    const host = menu.querySelector('.sc-l')!;
    host.innerHTML = list.map((s, i) => '<button class="sc-r' + (i === 0 ? ' on' : '') + '" data-sc="' + i + '"><b>' + h(s.name) + '</b><span>' + h(s.entry) + '</span></button>').join('') || '<div class="sc-none">No matching scene</div>';
    host.querySelectorAll<HTMLButtonElement>('[data-sc]').forEach(el => el.onclick = () => {
      close();
      const item = list[Number(el.dataset.sc)];
      if (item)
        actions.show(item);
    });
  }
  function open() {
    menu.innerHTML = '<div class="sc-f"><input placeholder="Find a scene…" spellcheck="false" autocomplete="off"></div><div class="sc-l"></div>';
    menu.classList.add('open');
    button.setAttribute('aria-expanded', 'true');
    const r = button.getBoundingClientRect();
    menu.style.top = (r.bottom + 8) + 'px';
    menu.style.right = Math.max(8, innerWidth - r.right) + 'px';
    menu.style.maxWidth = 'calc(100vw - 16px)';
    const input = menu.querySelector('input')!;
    input.oninput = () => render(input.value);
    input.onkeydown = e => {
      if (e.key === 'Enter')
        menu.querySelector<HTMLButtonElement>('.sc-r')?.click();
    };
    render();
    input.focus();
  }
  button.onclick = () => menu.classList.contains('open') ? close() : open();
  document.addEventListener('pointerdown', e => {
    if (e.target instanceof Node && !menu.contains(e.target) && !button.contains(e.target))
      close();
  }, options);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape')
      close();
  }, options);
  return {
    sync() {
      button.hidden = !actions.lenses().length;
      close();
    },
    dispose() {
      ctl.abort();
      menu.remove();
      button.remove();
    }
  };
}
