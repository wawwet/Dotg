/** Reference surface controls: presentation over the existing Board, never a second graph. */
import type { BoardNode, BoardGraph } from '../../../board/board.js';
import { iconI } from '../../../board/cards.js';

const h = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]!));
const visualKinds = new Set([
  'ui',
  'service',
  'worker',
  'library',
  'feature',
  'data',
  'config',
  'test',
  'script',
  'infra',
  'external',
  'misc',
  'dir',
  'file',
  'module',
  'route',
  'symbol'
]);
const creativeColors: Readonly<Record<string, string>> = {
  scene: 'ui',
  group: 'ui',
  object: 'feature',
  geometry: 'data',
  material: 'library',
  camera: 'config',
  light: 'feature',
  renderer: 'service',
  texture: 'library',
  motion: 'feature',
  effect: 'feature',
  canvas: 'ui',
  context: 'service',
  draw: 'script',
  timeline: 'config',
  parameter: 'config',
  image: 'library',
  video: 'library',
  audio: 'library',
  component: 'ui',
  loader: 'service'
};
const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'CALL', 'ANY']);
export function itemVisual(n: BoardNode) {
  const type = n.type ?? 'node',
    kind = n.kind ?? type;
  const color = type === 'node' ? (visualKinds.has(kind) ? kind : Object.hasOwn(creativeColors, kind) ? creativeColors[kind] : 'misc') : visualKinds.has(type) ? type : 'misc';
  const icon = type === 'symbol' ? (kind === 'class' ? 'class' : 'function') : color;
  return {
    color,
    icon,
    kind: type === 'route' ? 'Endpoint' : kind
  };
}
export function itemIcon(n: BoardNode) {
  if (n.type === 'route' && n.method) {
    const method = methods.has(n.method) ? n.method : 'ANY';
    return '<span class="method" style="--m:var(--m-' + method + ')">' + h(n.method) + '</span>';
  }
  const { color, icon } = itemVisual(n);
  return '<span class="ico" style="--c:var(--n-' + color + ')">' + iconI(icon) + '</span>';
}
export function searchItems(board: BoardGraph, query: string, technical: boolean): BoardNode[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length)
    return board.nodes.filter(n => (n.parentId ?? 'root') === 'root').slice(0, 40);
  return board.nodes.flatMap(n => {
    if (!technical && n.type === 'symbol')
      return [];
    const name = n.label.toLowerCase(),
      desc = (n.description ?? '').toLowerCase(),
      path = (n.path ?? '').toLowerCase();
    let score = 0;
    for (const term of terms) {
      const s = name === term ? 30 : name.startsWith(term) ? 20 : name.includes(term) ? 12 : path.includes(term) ? 6 : desc.includes(term) ? 4 : 0;
      if (!s)
        return [];
      score += s;
    }
    const weight = n.type === 'node' ? 4 : n.type === 'route' ? 3 : n.type === 'symbol' ? 1 : 2;
    return [{ n, score: score + weight * 2 - name.length * .02 }];
  }).sort((a, b) => b.score - a.score).slice(0, 40).map(x => x.n);
}
export function searchMarkup(items: readonly BoardNode[], active: number) {
  return items.map((n, i) => '<div class="r' + (i === active ? ' active' : '') + '" data-i="' + i + '" role="option" aria-selected="' + (i === active) + '">' + itemIcon(n) + '<span class="rt"><div class="rn">' + h(n.label) + '</div><div class="rd">' + h(n.description || n.path) + '</div></span><span class="rk">' + h(n.type === 'route' ? n.path : itemVisual(n).kind) + '</span></div>').join('') || '<div class="empty">No matches</div>';
}
const connectionKinds = ['import', 'http', 'call', 'rpc', 'event', 'queue', 'data', 'config', 'contains'];
const labels: Record<string, string> = {
  import: 'Imports',
  http: 'HTTP',
  call: 'Calls',
  rpc: 'RPC',
  event: 'Events',
  queue: 'Queues',
  data: 'Data',
  config: 'Configuration',
  contains: 'Contains',
  uses: 'Uses',
  produces: 'Produces',
  'declares-operation': 'Declares operation',
  'planned-input': 'Planned input',
  'source-component': 'Source component',
  'source-location': 'Source location',
  'creative-dependency': 'Creative dependency',
  'scene-member': 'Scene member',
  'render-input': 'Render input',
  'canvas-context': 'Canvas context',
  'draw-target': 'Draw target',
  'svg-reference': 'SVG reference',
  'asset-binding': 'Library asset binding',
  'parameter-binding': 'Parameter binding',
  'member-binding': 'Source member binding',
  'animation-registration': 'Animation registration',
  'css-animation': 'CSS animation',
  'jsx-component': 'JSX component'
};
export function legendMarkup(board: BoardGraph, visibility: ReadonlyMap<string, boolean>, technical: boolean) {
  const counts = new Map<string, number>();
  for (const e of board.edges) {
    const k = e.kind ?? 'import';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const kinds = [...connectionKinds.filter(k => counts.has(k)), ...[...counts.keys()].filter(k => !connectionKinds.includes(k))];
  const row = (k: string) => {
    const on = visibility.get(k) !== false,
      color = connectionKinds.includes(k) ? 'var(--k-' + k + ')' : 'var(--text-2)';
    return '<label' + (on ? '' : ' class="off"') + ' tabindex="0"><input type="checkbox" data-kind="' + h(k) + '" ' + (on ? 'checked' : '') + '><span class="sw" style="background:' + color + '"></span><span>' + h(Object.hasOwn(labels, k) ? labels[k] : k) + '</span><span class="n">' + counts.get(k) + '</span><span class="tog"></span></label>';
  };
  return {
    html: '<div class="lh">Show connections</div>' + kinds.map(row).join('') + '<label class="tech' + (technical ? '' : ' off') + '" tabindex="0"><input id="technical" type="checkbox" ' + (technical ? 'checked' : '') + '><span>Show technical detail</span><span class="tog" style="margin-left:auto"></span></label>',
    off: kinds.filter(k => visibility.get(k) === false).length
  };
}
export type SurfaceFlow = {
  title: string;
  steps: readonly {
    ref: string;
    note: string
  }[]
};
export function flowMarkup(flow: SurfaceFlow, index: number, board: BoardGraph) {
  const step = flow.steps[index],
    next = flow.steps[index + 1];
  const name = (id: string) => board.nodes.find(n => n.id === id)?.label ?? id;
  return '<div class="ft"><div class="fk">' + h(flow.title) + ' · step ' + (index + 1) + ' of ' + flow.steps.length + '</div><b>' + h(name(step.ref)) + '</b>' + (next ? ' <span>→</span> <b>' + h(name(next.ref)) + '</b>' : '') + '<br><span>' + h(step.note) + '</span><div class="dots">' + flow.steps.map((_, k) => '<i class="' + (k <= index ? 'on' : '') + '"></i>').join('') + '</div></div><button class="btn icon" id="fl-prev" aria-label="Previous step" ' + (index === 0 ? 'disabled' : '') + '>' + iconI('left') + '</button><button class="btn icon" id="fl-next" aria-label="' + (next ? 'Next step' : 'Finish flow') + '">' + iconI(next ? 'right' : 'x') + '</button><button class="btn icon" id="fl-x" title="Exit" aria-label="Exit flow">' + iconI('x') + '</button>';
}
