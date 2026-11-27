/** Direct browser surface, not a separate owner, iframe or execution host. */
import { mountBoard, projectBoardGraph, type BoardGraph, type BoardHandle, type BoardEdge } from '../../board/board.js';
import { creativePortPoint, libraryPreviewUrl, mediaPresentation, type CardCatalog } from './cards.js';
import type { CreativeConfiguration } from '../../../library/configuration.js';
import { mountTheme } from './ui/theme.js';
import type { BoardAssetKind } from '../../ui/dock.js';
import { mountGlossary } from './ui/glossary.js';
import { mountTour } from './ui/tour.js';
import { mountAsk, type WorkflowAnswer, type Scope } from './ui/ask.js';
import { mountRecent, observedChanges, recentProjection, type ObservedChanges } from './ui/recent.js';
import { mountHealth } from './ui/health.js';
import { mountScreens, sceneLenses } from './ui/screens.js';
import { mountExport, type ExportSnapshot } from './ui/export.js';
import { mountOpenWork, frameUrl, workUrl } from './ui/open-work.js';
import { mountSourceEditor, type EditorView, type Parameter, type Value, type PlannedOperation } from './ui/blueprint.js';
import { createGraphQuery, type GraphProjection, type GraphResource } from '../../../synapse/query.js';
import { arrangeWorkflow, routeWorkflowConnection, type ElkEngine } from './layout.js';
import { connectionPath } from '../../board/connections.js';
import { canImportMedia, isMediaKind, pickMedia, validMedia, withLocalMedia, type LocalMedia, type MediaKind } from './local-media.js';
import { renderDetails, h } from './details.js';
import { searchItems, searchMarkup, legendMarkup, flowMarkup, type SurfaceFlow } from './ui/controls.js';
type SourceView = {
  graph: GraphProjection;
  frameUnitId: string;
  sourceRevision: string;
  workId?: string;
  entry?: string;
  assets?: readonly string[];
  operations?: readonly PlannedOperation[];
  parameters?: Readonly<Record<string, Parameter>>;
  values?: Readonly<Record<string, Value>>;
  diagnostics?: readonly {
    file: string;
    line: number;
    message: string
  }[];
  truncated?: boolean
};
interface InspectResult {
  result?: {
    workflow?: SourceView;
    revision?: number;
    source?: unknown
  }
}
const $ = <T extends HTMLElement = HTMLElement>(id: string) => {
  const e = document.getElementById(id);
  if (!e)
    throw Error('Missing surface element: ' + id);
  return e as T;
};
const exportedData = document.getElementById('workflow-export-data');
const exported = !!exportedData;
// Only the explicitly staged, detached demo may resolve these public files.
const demo = exportedData?.dataset.demo === 'true';
const localMedia = new Map<string, LocalMedia>();
function previewUrl(file: NonNullable<GraphResource['preview']>): string | undefined {
  const local = localMedia.get(file.assetId);
  if (local) return local.url;
  if (demo) {
    if (file.assetId === 'demo-city' && file.kind === 'image')
      return '/amb/static/workflow/demo/city.png';
    if (file.assetId === 'demo-signal' && file.kind === 'video')
      return '/amb/static/workflow/demo/signal.webm';
    return undefined;
  }
  return exported ? undefined : libraryPreviewUrl(file);
}
if (exported)
  document.body.classList.add('exported');
const params = new URLSearchParams(location.search);
const botId = params.get('botId'),
  conversationId = params.get('conversationId'),
  frameUnitId = params.get('frameUnitId'),
  workId = params.get('workId');
const sourceMode = !exported && !!(botId && conversationId && frameUnitId);
const workMode = !exported && !frameUnitId && !!(botId && conversationId && workId);
const emptyMode = !exported && !sourceMode && !workMode;
const root = $('workflow-app'),
  panel = $('panel'),
  ask = $<HTMLInputElement>('ask-input'),
  askForm = $<HTMLFormElement>('ask-form');
let graph: GraphProjection = {
  project: { name: 'Workflow' },
  nodes: [],
  files: [],
  links: []
},
  board: BoardGraph = {
    nodes: [],
    edges: [],
    title: 'Workflow'
  };
let handle: BoardHandle | undefined,
  current = 'root',
  selected: string | null = null,
  sourceView: SourceView | undefined,
  selectionContext: string | null = null;
let refreshGeneration = 0,
  committedRevision: number | undefined,
  structured = false;
let answerView = false,
  lastChanges: ObservedChanges | undefined,
  undoRevision: number | undefined;
function canUndo(changes: ObservedChanges) {
  const current = scope();
  return !!current && changes.from !== changes.to && current.sourceRevision === changes.to && current.revision === undoRevision;
}
async function restoreSource(changes: ObservedChanges) {
  const current = scope();
  if (!current || !canUndo(changes))
    throw Error('Refresh before restoring the source.');
  const res = await fetch('/amb/api/framer', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      botId: current.botId,
      conversationId: current.conversationId,
      request: {
        operation: 'edit',
        frameUnitId: current.frameUnitId,
        expectedRevision: current.revision,
        restoreRevision: changes.from
      }
    })
  });
  const body = await res.json();
  if (!res.ok || body.result?.sourceRevision !== changes.from)
    throw Error(body.error ?? 'Restore was not verified');
  if (!await refresh())
    throw Error('Source restored but refresh failed');
  recent.open();
}
const scope = (): Scope | undefined => !exported && botId && conversationId && frameUnitId && sourceView?.workId && committedRevision !== undefined ? {
  botId,
  conversationId,
  frameUnitId,
  workId: sourceView.workId,
  sourceRevision: sourceView.sourceRevision,
  revision: committedRevision
} : undefined;
const editorView = (): EditorView | undefined => {
  const s = scope();
  return s && structured && sourceView ? {
    scope: s,
    graph,
    parameters: sourceView.parameters ?? {},
    values: sourceView.values ?? {},
    assets: sourceView.assets ?? [],
    operations: sourceView.operations ?? []
  } : undefined;
};
const editor = !sourceMode ? undefined : mountSourceEditor($('modal'), { view: editorView, refresh });
const askHost = (id: string) => {
  if (localMedia.has(id.replace(/^n:/, ''))) {
    connectionMessage('Local previews are not yet available to the agent.');
    return;
  }
  selectionContext = id; 
  $('ask-chips').textContent = id === 'root' ? 'Current view' : id;
  ask.focus();
};
const glossary = mountGlossary(root, panel, $('context'));
const details = (id: string | null, edge?: BoardEdge) => {
  const local = id && localMedia.get(id.replace(/^n:/, ''));
  if (local) {
    renderDetails(panel, visibleBoard(), displayGraph(), id, {
      reveal: revealWork,
      open: () => {},
      preview: resource => resource.preview ? previewUrl(resource.preview) : undefined
    });
    const remove = document.createElement('button');
    remove.className = 'btn soft';
    remove.textContent = 'Remove local preview';
    remove.disabled = local.status === 'Uploading';
    remove.onclick = () => {
      releaseLocalMedia(local.id);
      selected = null;
      renderLocalMedia();
      details(null);
    };
    panel.append(remove);
    return;
  }
  renderDetails(panel, board, graph, id ?? (current === 'root' ? null : current), {
    reveal: revealWork,
    open: id => {
      handle?.go(id);
    },
    ...(sourceMode ? {      
ask: askHost, change: (id: string) => {
        askHost(id);
        agent.change();
      }    
} : {}),
    ...(workMode && botId && conversationId && workId ? {
      openSource: (id: string) => location.assign(frameUrl(botId, conversationId, id, workId))
    } : {}),
    ...(editorView() && editor ? {
      editSource: () => editor.open(),
      editOperation: (id?: string) => editor.openOperation(id),
      frameId: 'n:ref:' + frameUnitId
    } : {}),
    preview: (resource: GraphResource) => resource.preview ? previewUrl(resource.preview) : undefined,
  }, edge);
  queueMicrotask(() => glossary.refresh());
};
const phone = matchMedia('(max-width: 700px)');
const header = root.querySelector('header')!,
  zoom = $('zoom'),
  zoomHome = zoom.parentNode!,
  zoomNext = zoom.nextSibling;
const syncHeader = () => document.documentElement.style.setProperty('--hh', header.offsetHeight + 'px');
const headerObserver = new ResizeObserver(syncHeader);
headerObserver.observe(header);
const panelPreference = () => {
  try {
    return localStorage.getItem('workflow-panel') !== 'closed';
  } catch {
    return true;
  }
};
function setPanel(open: boolean) {
  const was = !document.body.classList.contains('no-panel');
  document.body.classList.toggle('no-panel', !open);
  $('btn-panel').setAttribute('aria-expanded', String(open));
  panel.inert = !open;
  if (!phone.matches) {
    try {
      localStorage.setItem('workflow-panel', open ? 'open' : 'closed');
    } catch { }
    if (was !== open)
      handle?.fit(true);
  }
  else if (open && was !== open)
    handle?.focusSelection();
}
function placeZoom() {
  if (phone.matches) {
    header.insertBefore(zoom, header.querySelector('.hc'));
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Details');
    panel.tabIndex = -1;
  }
  else {
    zoomHome.insertBefore(zoom, zoomNext);
    panel.removeAttribute('role');
    panel.removeAttribute('aria-label');
    panel.removeAttribute('tabindex');
  }
  syncHeader();
}
const adaptPhone = () => {
  placeZoom();
  setPanel(!phone.matches && panelPreference());
  handle?.fit(false);
};
phone.addEventListener('change', adaptPhone);
window.addEventListener('resize', syncHeader);
placeZoom();
setPanel(!phone.matches && panelPreference());
if (/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|OPR/.test(navigator.userAgent))
  document.documentElement.classList.add('wk');
$('btn-panel').onclick = () => setPanel(document.body.classList.contains('no-panel'));
const grip = $('panel-resize');
grip.onpointerdown = e => {
  if (e.button !== 0)
    return;
  grip.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing');
};
grip.onpointermove = e => {
  if (!grip.hasPointerCapture(e.pointerId))
    return;
  document.documentElement.style.setProperty('--panel-w', Math.max(280, Math.min(600, innerWidth - e.clientX - 16)) + 'px');
};
grip.onlostpointercapture = () => {
  document.body.classList.remove('resizing');
  handle?.fit(true);
};
const palette = $('palette'),
  search = $<HTMLInputElement>('search'),
  results = $('results');
let matches: ReturnType<typeof searchItems> = [],
  active = 0;
const searchRun = () => {
  matches = searchItems(visibleBoard(), search.value, false);
  active = 0;
  drawSearch();
};
function drawSearch() {
  results.innerHTML = searchMarkup(matches, active);
}
function setActive(i: number) {
  active = Math.max(0, Math.min(matches.length - 1, i));
  results.querySelectorAll<HTMLElement>('[data-i]').forEach((el, k) => {
    el.classList.toggle('active', k === active);
    el.setAttribute('aria-selected', String(k === active));
  });
  results.children[active]?.scrollIntoView({ block: 'nearest' });
}
function pick(i: number) {
  const r = matches[i];
  if (!r)
    return;
  palette.classList.remove('open');
  stopFlow();
  revealWork(r.id);
  setPanel(true);
}
const openSearch = () => {
  palette.classList.add('open');
  search.value = '';
  searchRun();
  search.focus();
};
$('search-btn').onclick = openSearch;
search.oninput = searchRun;
results.setAttribute('role', 'listbox');
results.onclick = e => {
  const el = (e.target as Element).closest<HTMLElement>('[data-i]');
  if (el)
    pick(Number(el.dataset.i));
};
results.onmousemove = e => {
  const el = (e.target as Element).closest<HTMLElement>('[data-i]');
  if (el && Number(el.dataset.i) !== active)
    setActive(Number(el.dataset.i));
};
search.onkeydown = e => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    setActive(active + (e.key === 'ArrowDown' ? 1 : -1));
  } else if (e.key === 'Enter') {
    e.preventDefault();
    pick(active);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    palette.classList.remove('open');
    $('search-btn').focus();
  }
};
palette.onclick = e => {
  if (e.target === palette)
    palette.classList.remove('open');
};
const legend = $('legend'),
  flowmenu = $('flowmenu'),
  flowbar = $('flowbar');
function toggleMenu(menu: HTMLElement, other: HTMLElement) {
  other.classList.remove('open');
  menu.classList.toggle('open');
}
$('filters-btn').onclick = () => toggleMenu(legend, flowmenu);
$('flows-btn').onclick = () => toggleMenu(flowmenu, legend);
document.addEventListener('pointerdown', e => {
  if (e.target instanceof Element && !e.target.closest('#legend,#filters-btn'))
    legend.classList.remove('open');
  if (e.target instanceof Element && !e.target.closest('#flowmenu,#flows-btn'))
    flowmenu.classList.remove('open');
});
const connectionVisibility = new Map<string, boolean>();
function displayGraph(): GraphProjection {
  return localMedia.size ? withLocalMedia(graph, localMedia.values()) : graph;
}

function visibleBoard() {
  return localMedia.size ? projectBoardGraph(displayGraph()) : board;
}

function releaseLocalMedia(id: string) {
  const item = localMedia.get(id);
  if (!item) return;
  localMedia.delete(id);
  URL.revokeObjectURL(item.url);
}

function reconcileLocalMedia() {
  const committed = new Set(graph.nodes.map(node => node.resource?.unitId));
  for (const item of localMedia.values())
    if (item.unitId && committed.has(item.unitId)) releaseLocalMedia(item.id);
}

function renderLocalMedia() {
  handle?.setGraph(visibleBoard());
  buildMenus();
  if (localMedia.size) $('empty').hidden = true;
}

let mediaPicker: AbortController | undefined;
let nextLocalMediaId = 0;
async function addLocalMedia(kind: MediaKind) {
  if (!canImportMedia(exported, demo)) return;
  mediaPicker?.abort();
  const controller = new AbortController();
  mediaPicker = controller;
  let file: File | undefined;
  try {
    file = await pickMedia(kind, controller.signal);
  } catch (error) {
    connectionMessage('Unable to open file picker: ' + String(error));
    return;
  } finally {
    if (mediaPicker === controller) mediaPicker = undefined;
  }
  if (!file || controller.signal.aborted) return;
  if (!validMedia(kind, file)) {
    connectionMessage('Choose a supported ' + kind + ' file under 200 MiB.');
    return;
  }

  const id = 'local:' + ++nextLocalMediaId;
  let url: string;
  try {
    url = URL.createObjectURL(file);
  } catch (error) {
    connectionMessage('Unable to preview the selected file: ' + String(error));
    return;
  }
  const item: LocalMedia = { id, file, kind, url, status: 'Local preview' };
  localMedia.set(id, item);
  if (current !== 'root') handle?.go('root');
  renderLocalMedia();

  const activeWork = sourceView?.workId ?? workId;
  if (exported || !botId || !conversationId || !activeWork || !exportView || answerView) {
    connectionMessage('Local preview only. Open a connected work to save new files.');
    return;
  }
  item.status = 'Uploading';
  renderLocalMedia();
  try {
    const query = new URLSearchParams({
      bot: botId, conversation: conversationId, work: activeWork, name: file.name
    });
    const response = await fetch('/amb/api/library/upload?' + query, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: file
    });
    if (!response.ok) throw Error('Library upload failed (' + response.status + ')');
    const data = await response.json() as { item?: { unitId?: string; kind?: string } };
    if (!data.item?.unitId || data.item.kind !== kind)
      throw Error('Library did not confirm a matching media resource');
    if (!localMedia.has(id)) return;
    item.unitId = data.item.unitId;
    item.status = 'Awaiting refresh';
    await refresh();
    if (localMedia.has(id)) {
      renderLocalMedia();
      connectionMessage('Saved to Library; waiting for the work view to include it.');
    } else connectionMessage('Media added to the current work');
  } catch (error) {
    if (!localMedia.has(id)) return;
    item.status = 'Upload failed';
    renderLocalMedia();
    connectionMessage((error instanceof Error ? error.message : String(error)) + '. Local preview retained.');
  }
}
function buildMenus() {
  const view = legendMarkup(visibleBoard(), connectionVisibility, false);
  legend.innerHTML = view.html;
  const fb = $('filters-btn');
  fb.querySelector('.badge')?.remove();
  fb.classList.toggle('icon', !view.off);
  if (view.off) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = String(view.off);
    fb.append(badge);
  }
  legend.querySelectorAll<HTMLInputElement>('[data-kind]').forEach(el => el.onchange = () => {
    connectionVisibility.set(el.dataset.kind!, el.checked);
    handle?.setConnectionVisible(el.dataset.kind!, el.checked);
    buildMenus();
  });
  legend.querySelectorAll<HTMLLabelElement>('label').forEach(el => el.onkeydown = e => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      el.querySelector('input')?.click();
    }
  });
  flowmenu.innerHTML = (graph.flows ?? []).map((f, i) => '<div class="r" role="button" tabindex="0" data-flow="' + i + '"><b>' + h(f.title) + '</b><span>' + f.steps.length + ' steps</span></div>').join('') || '<div class="r" style="cursor:default"><span>No declared flows yet</span></div>';
  flowmenu.querySelectorAll<HTMLElement>('[data-flow]').forEach(el => {
    const run = () => {
      flowmenu.classList.remove('open');
      startFlow(Number(el.dataset.flow));
    };
    el.onclick = run;
    el.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        run();
      }
    };
  });
}
let playing: {
  flow: SurfaceFlow;
  step: number
} | undefined;
function startFlow(i: number) {
  const flow = graph.flows?.[i];
  if (flow)
    playFlow(flow);
}
function stopFlow() {
  if (!playing)
    return;
  playing = undefined;
  flowbar.hidden = true;
  document.body.classList.remove('in-flow');
  handle?.clearFlow();
}
function flowStep() {
  if (!playing)
    return;
  const { flow, step } = playing;
  document.body.classList.add('in-flow');
  flowbar.hidden = false;
  flowbar.innerHTML = flowMarkup(flow, step, board);
  handle?.showFlowStep(flow.steps[step].ref, flow.steps[step + 1]?.ref);
  $('fl-prev').onclick = () => {
    if (playing && playing.step > 0) {
      playing.step--;
      flowStep();
    }
  };
  $('fl-next').onclick = () => {
    if (!playing)
      return;
    if (playing.step + 1 >= playing.flow.steps.length)
      stopFlow();
    else {
      playing.step++;
      flowStep();
    }
  };
  $('fl-x').onclick = stopFlow;
}
function playFlow(flow: SurfaceFlow) {
  if (!flow.steps.length)
    return;
  playing = { flow, step: 0 };
  if (phone.matches)
    setPanel(false);
  flowStep();
}
window.addEventListener('keydown', e => {
  const editing = e.target instanceof HTMLElement && !!e.target.closest('input, textarea, select, [contenteditable]');
  if (e.key === 'Escape' && palette.classList.contains('open')) {
    e.preventDefault();
    palette.classList.remove('open');
    $('search-btn').focus();
    return;
  }
  if (editing || $('modal').classList.contains('open'))
    return;
  if (e.key === 'Escape' && (legend.classList.contains('open') || flowmenu.classList.contains('open'))) {
    e.preventDefault();
    legend.classList.remove('open');
    flowmenu.classList.remove('open');
    return;
  }
  if (e.key === 'Escape' && phone.matches && !document.body.classList.contains('no-panel')) {
    e.preventDefault();
    setPanel(false);
    return;
  }
  if (playing && (e.key === 'Escape' || e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    e.preventDefault();
    if (e.key === 'Escape')
      stopFlow();
    else 
      $(e.key === 'ArrowRight' ? 'fl-next' : 'fl-prev').click();
    return;
  }
  if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || e.key === '/') {
    e.preventDefault();
    openSearch();
  }
  else if (e.key.toLowerCase() === 'p') {
    e.preventDefault();
    setPanel(document.body.classList.contains('no-panel'));
  }
}, true);
const ext = $('hdr-ext');
function tool(label: string, path: string, run: () => void) {
  const b = document.createElement('button');
  b.className = 'btn';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="' + path + '"/></svg><span class="bl">' + h(label) + '</span>';
  b.onclick = run;
  ext.append(b);
}
const health = mountHealth(ext, panel, {
  view: () => sourceView,
  openPanel: () => setPanel(true),
  reveal: revealWork,
  ...(sourceMode ? {    
fix: (id: string, text: string) => {
      askHost(id);
      agent.change();
      ask.value = text;
    }  
} : {})
});
const recent = mountRecent(ext, panel, {
  openPanel: () => setPanel(true),
  graph: () => graph,
  reveal: revealWork,
  back: restoreBoard,
  canUndo,
  undo: restoreSource,
  show: ids => showAnswerBoard({
    title: 'Recent work',
    answer: 'Observed changes',
    items: ids.map(id => ({ id, note: lastChanges?.items.find(i => i.id === id)?.note ?? '' })),
    steps: [],
    followups: []
  })
});
const screens = mountScreens(root, ext, {
  lenses: () => sourceView?.entry ? sceneLenses(graph, sourceView.frameUnitId, sourceView.entry, sourceView.assets ?? []) : [],
  show: lens => showAnswerBoard({
    title: lens.name,
    answer: lens.limited ? 'Bounded creative relationships' : 'Creative elements and their relationships',
    items: [...lens.items],
    steps: [],
    followups: []
  })
});
screens.sync();
const openWork = exported ? undefined : mountOpenWork(ext, $('modal'), botId);
/** Configure a canonical Library element. No local graph or execution job is created. */
type OutputChoice = {
  unitId: string;
  handle: string;
  type: string;
  label: string;
};

function openElement(preselected?: OutputChoice, initialKind?: string) {
  const activeWork = sourceView?.workId ?? workId;
  if (!botId || !conversationId || !activeWork || exported || !exportView)
    return;
  const modal = $('modal');
  const box = modal.querySelector<HTMLElement>('.box')!;
  const sources: OutputChoice[] = graph.nodes.flatMap(node => {
    const resource = node.resource;
    if (!resource || resource.implementationOnly ||
        (resource.owner !== 'library' && resource.owner !== 'files'))
      return [];
    return (resource.ports?.outputs ?? []).map(port => ({
      unitId: resource.unitId, handle: port.id, type: port.type, label: node.label
    }));
  });
  const kinds = ['image', 'video', 'audio', 'character', 'environment', 'text',
    'effect', 'motion', 'camera', 'scene', 'composition', 'component', 'geometry', 'material'];
  const methods = ['model', 'code', 'asset', 'hybrid', 'composition'];
  const types = [...new Set([...kinds, 'number', 'boolean', ...sources.map(source => source.type)])];
  box.innerHTML = '<h2>New element</h2><div class="mb">' +
    '<p>Choose the content and its implementation. Declare exact input roles from the selected tool or composition. This does not execute it.</p>' +
    '<label class="wf-edit-field"><span>Name</span><input data-element-name maxlength="160" required></label>' +
    '<label class="wf-edit-field"><span>Type</span><select data-element-kind>' +
    kinds.map(kind => '<option>' + h(kind) + '</option>').join('') +
    '</select></label><label class="wf-edit-field"><span>Implementation</span><select data-element-method>' +
    methods.map(method => '<option>' + h(method) + '</option>').join('') +
    '</select></label><h3>Named inputs</h3><div data-element-ports></div>' +
    '<button class="btn soft" data-add-port>Add input</button>' +
    '<p class="xp-err" hidden></p></div><div class="ma">' +
    '<button class="btn soft" data-close>Cancel</button><button class="btn primary" data-create>Create element</button></div>';

  const list = box.querySelector<HTMLElement>('[data-element-ports]')!;
  const addPort = (source?: OutputChoice, role?: { id: string; type: string }) => {
    const row = document.createElement('div');
    row.className = 'wf-edit-assets';
    row.dataset.elementPort = '';
    row.innerHTML = '<label class="wf-edit-field"><span>Input role</span><input data-port-id placeholder="e.g. start-frame" maxlength="128"></label>' +
      '<label class="wf-edit-field"><span>Data type</span><select data-port-type>' +
      types.map(type => '<option>' + h(type) + '</option>').join('') +
      '</select></label><label class="wf-edit-field"><span>Multiple</span><input type="checkbox" data-port-multiple></label>' +
      '<label class="wf-edit-field"><span>Source</span><select data-port-source><option value="">Not connected</option>' +
      sources.map((item, i) => '<option value="' + i + '">' +
        h(item.label + ' · ' + item.handle + ' (' + item.type + ')') + '</option>').join('') +
      '</select></label><button class="btn soft" data-remove-port>Remove input</button>';
    const select = row.querySelector<HTMLSelectElement>('[data-port-source]')!;
    const type = row.querySelector<HTMLSelectElement>('[data-port-type]')!;
    const syncType = () => {
      const selected = select.value === '' ? undefined : sources[Number(select.value)];
      if (selected) type.value = selected.type;
    };
    select.onchange = syncType;
    if (role) {
      row.querySelector<HTMLInputElement>('[data-port-id]')!.value = role.id;
      type.value = role.type;
    }
    row.querySelector<HTMLButtonElement>('[data-remove-port]')!.onclick = () => row.remove();
    if (source) {
      const index = sources.findIndex(item => item.unitId === source.unitId && item.handle === source.handle);
      if (index !== -1) select.value = String(index);
      syncType();
    }
    list.append(row);
  };
  box.querySelector<HTMLButtonElement>('[data-add-port]')!.onclick = () => addPort();
  // The prompt is an explicit creative instruction, not a guessed model field.
  // The user can remove it, and other roles remain explicitly declared.
  addPort(undefined, { id: 'prompt', type: 'text' });
  if (preselected) addPort(preselected);

  if (initialKind && kinds.includes(initialKind))
    box.querySelector<HTMLSelectElement>('[data-element-kind]')!.value = initialKind;
  modal.classList.add('open');
  const close = box.querySelector<HTMLButtonElement>('[data-close]')!;
  const create = box.querySelector<HTMLButtonElement>('[data-create]')!;
  const error = box.querySelector<HTMLElement>('.xp-err')!;
  const name = box.querySelector<HTMLInputElement>('[data-element-name]')!;
  close.onclick = () => modal.classList.remove('open');
  name.focus();
  create.onclick = async () => {
    const value = name.value.trim();
    const rows = [...list.querySelectorAll<HTMLElement>('[data-element-port]')];
    const inputs = rows.map(row => ({
      id: row.querySelector<HTMLInputElement>('[data-port-id]')!.value.trim(),
      type: row.querySelector<HTMLSelectElement>('[data-port-type]')!.value,
      multiple: row.querySelector<HTMLInputElement>('[data-port-multiple]')!.checked
    }));
    if (!value || inputs.some(port => !port.id)) {
      error.hidden = false;
      error.textContent = 'Enter the element name and every input role.';
      return;
    }
    const bindings = rows.flatMap((row, i) => {
      const selected = row.querySelector<HTMLSelectElement>('[data-port-source]')!.value;
      const source = selected === '' ? undefined : sources[Number(selected)];
      return source ? [{
        sourceUnitId: source.unitId,
        sourceHandle: source.handle,
        targetHandle: inputs[i].id
      }] : [];
    });
    const query = new URLSearchParams({ bot: botId, conversation: conversationId, work: activeWork });
    create.disabled = true;
    close.disabled = true;
    error.hidden = true;
    try {
      const response = await fetch('/amb/api/library/assets?' + query, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: value,
          kind: box.querySelector<HTMLSelectElement>('[data-element-kind]')!.value,
          implementation: box.querySelector<HTMLSelectElement>('[data-element-method]')!.value,
          dependencyUnitIds: [],
          inputPorts: inputs,
          bindings
        })
      });
      if (!response.ok)
        throw Error('Unable to create element (' + response.status + ')');
      modal.classList.remove('open');
      await refresh();
    } catch (e) {
      error.hidden = false;
      error.textContent = e instanceof Error ? e.message : String(e);
    } finally {
      create.disabled = false;
      close.disabled = false;
    }
  };
}
if (sourceMode || workMode)
  tool('Refresh', 'M20 7v5h-5M20 12a8 8 0 1 0-2.3 5.7', () => void refresh());
if (sourceMode && botId && conversationId && workId)
  tool('Whole work', 'M3 5h18v14H3zM9 5v14', () => location.assign(workUrl(botId, conversationId, workId)));
if (sourceMode) {
  tool('New operation', 'M12 5v14M5 12h14', () => {
    if (editorView())
      editor?.openOperation();
    else 
      alert('Open a structured source revision first.');
  });
}
const disposeTheme = mountTheme(ext, root);
const tour = mountTour(root, ext, () => graph, {
  overview: () => handle?.go('root'),
  reveal: revealWork,
  flow: startFlow,
  fit: () => handle?.fit(true),
  toast: text => {
    const t = $('toast');
    t.textContent = text;
    t.classList.add('on');
    setTimeout(() => t.classList.remove('on'), 2500);
  }
});
let exportView: ExportSnapshot | undefined;
const exporter = exported ? undefined : mountExport(ext, $('modal'), () => exportView);
exporter?.sync();
function restoreBoard() {
  stopFlow();
  if (answerView) {
    answerView = false;
    handle?.setGraph(visibleBoard());
  }
  handle?.go('root');
}
function revealWork(id: string) {
  if (answerView)
    restoreBoard();
  handle?.reveal(id);
}
function showAnswerBoard(answer: WorkflowAnswer) {
  const ids = new Set(answer.items.map(i => i.id));
  const nodes = board.nodes.filter(n => ids.has(n.id)).map(n => ({
    ...n,
    parentId: 'root',
    note: {
      n: answer.items.findIndex(i => i.id === n.id) + 1,
      text: answer.items.find(i => i.id === n.id)?.note ?? ''
    }
  }));
  if (!nodes.length)
    return;
  answerView = true;
  handle?.setGraph({
    ...board,
    title: answer.title,
    nodes,
    edges: board.edges.filter(e => ids.has(e.source) && ids.has(e.target))
  });
  handle?.go('root');
}
const agent = mountAsk(askForm, ask, $('ask-sheet'), $<HTMLButtonElement>('ask-send'), $('ask-engine'), {
  scope,
  graph: () => graph,
  selected: () => selectionContext ?? selected,
  refresh,
  reveal: revealWork,
  answerBoard: showAnswerBoard,
  back: restoreBoard,
  walkthrough: a => {
    restoreBoard();
    playFlow({ title: a.title, steps: a.steps.map(s => ({ ref: s.id, note: s.note })) });
  },
});
agent.sync();

function connectable(id: string) {
  if (exported || !exportView || answerView || !botId || !conversationId ||
      !(sourceView?.workId ?? workId))
    return;
  const resource = graph.nodes.find(node => 'n:' + node.id === id)?.resource;
  return resource && (resource.owner === 'library' || resource.owner === 'files') &&
    !resource.implementationOnly && resource.ports
    ? resource
    : undefined;
}

function connectionMessage(message: string) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('on');
  setTimeout(() => toast.classList.remove('on'), 3500);
}

let cardCatalog: CardCatalog = {};
let catalogRequest: Promise<void> | undefined;

function loadCardCatalog(): Promise<void> {
  if (!botId || exported) return Promise.resolve();
  if (!catalogRequest) {
    const bot = botId;
    const models = async (kind: 'image' | 'video') => {
      try {
        const response = await fetch('/amb/api/media/capabilities?' + new URLSearchParams({ bot, kind }));
        const data = await response.json() as { models?: CardCatalog['image'] };
        return response.ok && Array.isArray(data.models) ? data.models : [];
      } catch { return []; }
    };
    const runtimes = async () => {
      try {
        const response = await fetch('/amb/api/framer/capabilities?group=runtime');
        const data = await response.json() as { service?: { runtimes?: string[] } };
        return response.ok && Array.isArray(data.service?.runtimes) ? data.service.runtimes : [];
      } catch { return []; }
    };
    catalogRequest = Promise.all([models('image'), models('video'), runtimes()]).then(([image, video, runtimes]) => {
      cardCatalog = { image, video, runtimes };
    });
  }
  return catalogRequest;
}

async function saveCard(resource: GraphResource, configuration: CreativeConfiguration): Promise<void> {
  const activeWork = sourceView?.workId ?? workId;
  if (!botId || !conversationId || !activeWork || exported || answerView || !resource.configurable)
    throw Error('Element is not editable');
  const query = new URLSearchParams({ bot: botId, conversation: conversationId, work: activeWork });
  const response = await fetch('/amb/api/library/assets/' + encodeURIComponent(resource.unitId) + '/configuration?' + query, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expectedRevision: resource.revision, configuration })
  });
  if (!response.ok)
    throw Error(response.status === 409 ? 'Element changed. Refresh before saving.' : 'Unable to save settings');
  if (!await refresh()) throw Error('Saved; refresh to see the current revision');
}

let connecting = false;
async function connectInput(inputId: string, sourceHandle: string, targetId: string, targetHandle: string) {
  const input = connectable(inputId);
  const target = connectable(targetId);
  const activeWork = sourceView?.workId ?? workId;
  if (!input || !target || !botId || !conversationId || !activeWork || connecting ||
      input.unitId === target.unitId)
    return;
  const output = input.ports?.outputs.find(port => port.id === sourceHandle);
  const destination = target.ports?.inputs.find(port => port.id === targetHandle);
  if (!output || !destination || output.type !== destination.type) {
    connectionMessage('Incompatible input and output ports');
    return;
  }
  connecting = true;
  try {
    const query = new URLSearchParams({ bot: botId, conversation: conversationId, work: activeWork });
    const response = await fetch(
      '/amb/api/library/assets/' + encodeURIComponent(target.unitId) + '/inputs?' + query,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ inputUnitId: input.unitId, sourceHandle, targetHandle })
      }
    );
    if (!response.ok)
      throw Error('Unable to connect elements (' + response.status + ')');
    if (await refresh())
      connectionMessage('Input connected');
  } catch (error) {
    connectionMessage(error instanceof Error ? error.message : String(error));
  } finally {
    connecting = false;
  }
}

// A transient gesture only: refresh reads the committed canonical link.
let wire: {
  pointer: number;
  id: string;
  handle: string;
  startX: number;
  startY: number;
  source: HTMLButtonElement;
  viewport: SVGGElement;
  line: SVGGElement;
  path: SVGPathElement;
  moved: boolean;
} | undefined;
let wireTarget: HTMLElement | undefined;
let wireTargetSocket: HTMLElement | undefined;
function markWireTarget(next?: HTMLElement, socket?: HTMLElement) {
  if (wireTarget !== next) {
    wireTarget?.classList.remove('is-connect-target');
    wireTarget = next;
    wireTarget?.classList.add('is-connect-target');
  }
  if (wireTargetSocket !== socket) {
    wireTargetSocket?.classList.remove('is-wire-target');
    wireTargetSocket = socket;
    wireTargetSocket?.classList.add('is-wire-target');
  }
}
function clearWire() {
  markWireTarget();
  wire?.source.classList.remove('is-wire-source');
  wire?.line.remove();
  wire = undefined;
}
function worldPoint(viewport: SVGGElement, x: number, y: number) {
  const matrix = viewport.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(x, y).matrixTransform(matrix.inverse());
  if (Number.isFinite(point.x) && Number.isFinite(point.y))
    return { x: point.x, y: point.y };
}

function socketPoint(viewport: SVGGElement, socket: HTMLElement) {
  const rect = socket.getBoundingClientRect();
  return worldPoint(viewport, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

/** Use one compatibility decision for the highlighted target, snap and drop. */
function wireDestination(hit: Element | null, sourceId: string, sourceHandle: string) {
  const target = hit?.closest<HTMLElement>('[data-workflow-input]');
  const targetId = target?.dataset.workflowInput;
  const targetHandle = target?.dataset.portId;
  if (!target || !targetId || !targetHandle || targetId === sourceId) return;
  const input = connectable(targetId)?.ports?.inputs.find(port => port.id === targetHandle);
  const output = connectable(sourceId)?.ports?.outputs.find(port => port.id === sourceHandle);
  if (!input || !output || input.type !== output.type) return;
  const incoming = graph.links.filter(link =>
    link.metaLinkId && link.b === targetId && link.targetHandle === targetHandle);
  if ((!input.multiple && incoming.length) ||
      incoming.some(link => link.a === sourceId && link.sourceHandle === sourceHandle)) return;
  const socket = target.matches('.creative-handle')
    ? target : target.querySelector<HTMLElement>('.creative-handle.workflow-input-handle');
  if (!socket) return;
  return { targetId, targetHandle, socket, card: target.closest<HTMLElement>('.creative-card') ?? undefined };
}

function startWire(event: PointerEvent) {
  const button = event.target instanceof Element
    ? event.target.closest<HTMLButtonElement>('[data-workflow-output]')
    : null;
  if (!button || event.button !== 0 || !connectable(button.dataset.workflowOutput ?? '') || connecting)
    return;
  event.preventDefault();
  event.stopPropagation();
  clearWire();
  const viewport = root.querySelector<SVGGElement>('#viewport');
  const origin = viewport && socketPoint(viewport, button);
  if (!viewport || !origin) return;
  const ns = 'http://www.w3.org/2000/svg';
  const line = document.createElementNS(ns, 'g');
  line.setAttribute('class', 'workflow-drag-wire');
  line.dataset.portType = button.dataset.portType ?? '';
  const path = document.createElementNS(ns, 'path');
  line.append(path);
  path.setAttribute('d', 'M' + origin.x + ',' + origin.y);
  viewport.append(line);
  button.classList.add('is-wire-source');
  wire = {
    pointer: event.pointerId,
    id: button.dataset.workflowOutput!,
    handle: button.dataset.portId!,
    startX: event.clientX,
    startY: event.clientY,
    source: button,
    viewport,
    line,
    path,
    moved: false
  };
}
function moveWire(event: PointerEvent) {
  if (!wire || wire.pointer !== event.pointerId)
    return;
  event.preventDefault();
  event.stopPropagation();
  if (!wire.source.isConnected || !wire.line.isConnected) {
    clearWire();
    return;
  }
  wire.moved ||= Math.hypot(event.clientX - wire.startX, event.clientY - wire.startY) > 5;
  const hit = document.elementFromPoint(event.clientX, event.clientY);
  const destination = wireDestination(hit, wire.id, wire.handle);
  const start = socketPoint(wire.viewport, wire.source);
  const end = destination
    ? socketPoint(wire.viewport, destination.socket)
    : worldPoint(wire.viewport, event.clientX, event.clientY);
  markWireTarget(destination?.card, destination?.socket);
  if (!start || !end) return;
  wire.path.setAttribute('d', connectionPath({
    id: 'pending',
    points: [start, end],
    curve: 'cubic'
  }));
}
function finishWire(event: PointerEvent) {
  if (!wire || wire.pointer !== event.pointerId)
    return;
  event.preventDefault();
  event.stopPropagation();
  const id = wire.id;
  const sourceHandle = wire.handle;
  const moved = wire.moved;
  const input = connectable(id);
  const output = input?.ports?.outputs.find(port => port.id === sourceHandle);
  const hit = document.elementFromPoint(event.clientX, event.clientY);
  const target = hit?.closest<HTMLElement>('[data-workflow-input]');
  const destination = wireDestination(hit, id, sourceHandle);
  const card = hit?.closest<SVGElement>('[data-board-id]');
  const active = wire.source.isConnected && wire.line.isConnected;
  clearWire();
  if (!active) return;
  if (!input || !output)
    return;
  if (moved && destination) {
    void connectInput(id, sourceHandle, destination.targetId, destination.targetHandle);
  } else if (moved && target) {
    connectionMessage('Input is incompatible or already connected');
  } else if (!moved || (moved && !card && hit?.closest('#stage'))) {
    openElement({ unitId: input.unitId, handle: output.id, type: output.type, label: id });
  } else if (moved && card) {
    connectionMessage('Drop on a named input port');
  }
}
function cancelWire(event: PointerEvent) {
  if (wire?.pointer === event.pointerId)
    clearWire();
}
function keyboardWire(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    clearWire();
    return;
  }
  const button = event.target instanceof Element
    ? event.target.closest<HTMLButtonElement>('[data-workflow-output]')
    : null;
  if (button && (event.key === 'Enter' || event.key === ' ')) {
    const input = connectable(button.dataset.workflowOutput ?? '');
    const output = input?.ports?.outputs.find(port => port.id === button.dataset.portId);
    if (input && output) {
      event.preventDefault();
      event.stopPropagation();
      openElement({ unitId: input.unitId, handle: output.id, type: output.type, label: input.unitId });
    }
  }
}
root.addEventListener('pointerdown', startWire, true);
window.addEventListener('pointermove', moveWire, { capture: true, passive: false });
window.addEventListener('pointerup', finishWire, true);
window.addEventListener('pointercancel', cancelWire, true);
root.addEventListener('keydown', keyboardWire, true);
window.addEventListener('blur', clearWire);
// The shared dock exposes only kinds accepted by the existing element owner.
const dockKinds: Partial<Record<BoardAssetKind, string>> = {
  text: 'text',
  image: 'image',
  audio: 'audio',
  video: 'video',
  '3d-object': 'geometry'
};

const engineConstructor = (globalThis as unknown as {
  ELK?: new () => ElkEngine
}).ELK;
if (engineConstructor) {
  const elk = new engineConstructor();
  const fontsReady = document.fonts?.ready ? Promise.race([document.fonts.ready, new Promise<void>(resolve => setTimeout(resolve, 1500))]) : Promise.resolve();
  handle = mountBoard(root, board, {
    presentation: mediaPresentation(displayGraph, previewUrl, node => !!connectable(node.id), {
      catalog: () => cardCatalog,
      catalogReady: loadCardCatalog,
      editable: node => !exported && !answerView && !!exportView &&
        !!botId && !!conversationId && !!(sourceView?.workId ?? workId) &&
        !!graph.nodes.find(item => 'n:' + item.id === node.id)?.resource?.configurable,
      connect: connectInput,
      save: saveCard
    }),
    arrange: async (ns, es, m) => {
      await fontsReady;
      return arrangeWorkflow(elk, ns, es, m, (id, port, direction, position) =>
        creativePortPoint(displayGraph(), id, port, direction, position));
    },
    readOnlyGeometry: true,
    allowMove: true,
    routeConnection: (edge, positions) =>
      routeWorkflowConnection(edge, positions, (id, port, direction, position) =>
        creativePortPoint(displayGraph(), id, port, direction, position)),
    // Public demo permits page-local previews without modifying its fixture.
    // Offline exports remain completely read-only.
    canAdd: (kind: BoardAssetKind) => isMediaKind(kind)
      ? canImportMedia(exported, demo) : !exported && !!dockKinds[kind],
    onAdd: (kind: BoardAssetKind) => {
      if (isMediaKind(kind)) {
        if (canImportMedia(exported, demo)) void addLocalMedia(kind);
        return;
      }
      if (exported) return;
      const type = dockKinds[kind];
      if (!type) return;
      if (emptyMode) {
        void openWork?.open();
        return;
      }
      if (!exportView || answerView || !(sourceView?.workId ?? workId)) {
        connectionMessage('Open the current work before adding an element');
        return;
      }
      openElement(undefined, type);
    },
    ...(sourceMode ? {
      onAgent: () => {
        setPanel(false);
        askHost(selected ?? current);
      }
    } : {}),
    onSelect: n => {
      selected = n?.id ?? null;
      details(selected);
      if (n) {
        stopFlow();
        setPanel(true);
      }
    },
    onEdgeSelect: e => {
      stopFlow();
      details(null, e);
      setPanel(true);
    },
    onNavigate: id => {
      current = id;
      selected = null;
      if (phone.matches)
        setPanel(false);
      details(null);
    },
    ...(sourceMode ? { onAsk: askHost } : {}),
    onSearch: openSearch
  });
}
async function refresh(): Promise<boolean> {
  const empty = $('empty'),
    generation = ++refreshGeneration;
  if (!engineConstructor) {
    empty.hidden = false;
    empty.textContent = 'Layout engine unavailable';
    return false;
  }
  if (exported)
    return false;
  if (!botId || !conversationId || emptyMode) {
    empty.hidden = false;
    empty.textContent = 'Open a work to view its resources.';
    return false;
  }
  try {
    if (workMode && workId) {
      const query = new URLSearchParams({ bot: botId, conversation: conversationId });
      const response = await fetch('/amb/api/sessions/' + encodeURIComponent(workId) + '/workflow?' + query);
      const body = await response.json() as {
        workflow?: {
          workId: string;
          graph: GraphProjection;
          truncated?: boolean
        }
      };
      if (generation !== refreshGeneration)
        return false;
      const view = body.workflow;
      if (!response.ok || !view || view.workId !== workId)
        throw Error('Current work unavailable');
      stopFlow();
      sourceView = undefined;
      structured = false;
      committedRevision = undefined;
      lastChanges = undefined;
      undoRevision = undefined;
      graph = view.graph;
      reconcileLocalMedia();
      board = projectBoardGraph(graph);
      answerView = false;
      recent.sync(undefined);
      health.sync();
      screens.sync();
      exportView = { graph, truncated: view.truncated };
      exporter?.sync();
      $('proj-name').textContent = graph.project.name;
      handle?.setGraph(visibleBoard());
      buildMenus();
      details(selected);
      agent.sync();
      if (!graph.nodes.length && !localMedia.size) {
        empty.hidden = false;
        empty.textContent = 'No resources attached to this work yet.';
      }
      if (view.truncated) {
        const t = $('toast');
        t.textContent = 'Work view is bounded; some resources or links may be omitted.';
        t.classList.add('on');
        setTimeout(() => t.classList.remove('on'), 3500);
      }
      return true;
    }
    if (!frameUnitId)
      throw Error('Open a committed scene or current work.');
    const response = await fetch('/amb/api/framer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        botId,
        conversationId,
        request: { operation: 'inspect', frameUnitId }
      })
    });
    const result = await response.json() as InspectResult;
    if (generation !== refreshGeneration)
      return false;
    if (!response.ok || !result.result?.workflow || typeof result.result.revision !== 'number')
      throw Error('Committed workflow unavailable');
    const next = result.result.workflow,
      previous = sourceView;
    if (workId && next.workId !== workId)
      throw Error('Selected source is no longer in this work');
    if (previous) {
      const diff = observedChanges(previous, next);
      if (previous.workId !== next.workId || previous.frameUnitId !== next.frameUnitId) {
        lastChanges = undefined;
        undoRevision = undefined;
      } else if (diff) {
        lastChanges = diff;
        undoRevision = diff.from !== diff.to ? result.result.revision : undefined;
      }
    }
    stopFlow();
    sourceView = next;
    structured = !!result.result.source;
    committedRevision = result.result.revision;
    graph = lastChanges ? recentProjection(next.graph, lastChanges) : next.graph;
    reconcileLocalMedia();
    board = projectBoardGraph(graph);
    answerView = false;
    recent.sync(lastChanges);
    health.sync();
    screens.sync();
    exportView = {
      graph,
      diagnostics: next.diagnostics,
      truncated: next.truncated
    };
    exporter?.sync();
    if (selectionContext && selectionContext !== 'root' && !createGraphQuery(graph).exists(selectionContext)) {
      selectionContext = null;
      $('ask-chips').textContent = '';
    }
    $('proj-name').textContent = graph.project.name;
    handle?.setGraph(visibleBoard());
    buildMenus();
    details(selected);
    agent.sync();
    return true;
  } catch (e) {
    if (generation !== refreshGeneration)
      return false;
    sourceView = undefined;
    structured = false;
    committedRevision = undefined;
    lastChanges = undefined;
    undoRevision = undefined;
    graph = {
      project: { name: 'Workflow' },
      nodes: [],
      files: [],
      links: []
    };
    board = projectBoardGraph(graph);
    answerView = false;
    selected = null;
    selectionContext = null;
    $('ask-chips').textContent = '';
    handle?.setGraph(visibleBoard());
    recent.sync(undefined);
    health.sync();
    screens.sync();
    exportView = undefined;
    exporter?.sync();
    buildMenus();
    details(null);
    agent.sync();
    empty.hidden = localMedia.size > 0;
    empty.textContent = e instanceof Error ? e.message : String(e);
    return false;
  }
}
details(null);
buildMenus();
if (exported) {
  try {
    const data = JSON.parse(exportedData!.textContent ?? '') as ExportSnapshot & Partial<SourceView>;
    if (!data.graph || !Array.isArray(data.graph.nodes) || !Array.isArray(data.graph.files) || !Array.isArray(data.graph.links))
      throw Error('Invalid offline snapshot');
    sourceView = {
      graph: data.graph,
      frameUnitId: demo ? data.frameUnitId ?? '' : '',
      sourceRevision: demo ? data.sourceRevision ?? '' : '',
      ...(demo ? {
        entry: data.entry,
        assets: data.assets,
        parameters: data.parameters,
        values: data.values
      } : {}),
      diagnostics: data.diagnostics,
      truncated: data.truncated
    };
    graph = data.graph;
    board = projectBoardGraph(graph);
    $('proj-name').textContent = graph.project.name;
    handle?.setGraph(visibleBoard());
    buildMenus();
    details(null);
    health.sync();
  } catch (e) {
    $('empty').hidden = false;
    $('empty').textContent = e instanceof Error ? e.message : String(e);
  }
} else if (emptyMode) {
  $('proj-name').textContent = 'Workflow';
  $('empty').hidden = false;
  $('empty').textContent = 'Open a work to see its resources and relationships.';
  $('ask-input').setAttribute('readonly', '');
  $('ask-input').setAttribute('placeholder', 'Open a committed scene to ask or change its source…');
} else {
  if (workMode) {
    $('ask-input').setAttribute('readonly', '');
    $('ask-input').setAttribute('placeholder', 'Open a scene to use source-specific Ask or Change…');
  }
  void refresh();
}
window.addEventListener('pagehide', () => {
  ++refreshGeneration;
  mediaPicker?.abort();
  for (const id of localMedia.keys()) releaseLocalMedia(id);
  clearWire();
  root.removeEventListener('pointerdown', startWire, true);
  window.removeEventListener('pointermove', moveWire, true);
  window.removeEventListener('pointerup', finishWire, true);
  window.removeEventListener('pointercancel', cancelWire, true);
  root.removeEventListener('keydown', keyboardWire, true);
  window.removeEventListener('blur', clearWire);
  headerObserver.disconnect();
  phone.removeEventListener('change', adaptPhone);
  window.removeEventListener('resize', syncHeader);
  handle?.dispose();
  glossary.dispose();
  disposeTheme();
  tour.dispose();
  agent.dispose();
  recent.dispose();
  health.dispose();
  screens.dispose();
  exporter?.dispose();
  editor?.dispose();
  openWork?.dispose();
}, { once: true });
