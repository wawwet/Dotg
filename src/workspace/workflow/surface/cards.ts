/** Creative card presentation. The Board still owns canvas interaction;
 * Synapse and Library remain the only relationship and content authorities. */
import { GUTTER, sourcePresentation } from '../../board/cards.js';
import type { BoardPresentation, BoardNode } from '../../board/board.js';
import type { PlacedNode } from '../../board/layout.js';
import type { GraphNode, GraphProjection, GraphResource, GraphPort } from '../../../synapse/query.js';
import type { CreativeConfiguration, Implementation, SettingValue } from '../../../library/configuration.js';

/** Preview only actual owner-linked output files; never use a reference input as a result. */
export function operationOutputs(graph: GraphProjection, id: string) {
  const byId = new Map(graph.nodes.map(n => ['n:' + n.id, n]));
  const source = byId.get(id)?.resource;
  if (!source?.operation)
    return [];
  const kind = source.operation.kind,
    seen = new Set<string>();
  return graph.links.flatMap(l => {
    if (!l.metaLinkId || l.k !== 'produces' || l.a !== id || seen.has(l.b))
      return [];
    const target = byId.get(l.b),
      file = target?.resource?.preview;
    if (!target || !file || file.kind !== kind)
      return [];
    seen.add(l.b);
    return [{
      id: l.b,
      label: target.label,
      file
    }];
  });
}
export function cardPreview(graph: GraphProjection, node: BoardNode): GraphResource['preview'] {
  if (node.type === 'connector')
    return;
  return graph.nodes.find(n => 'n:' + n.id === node.id)?.resource?.preview ?? operationOutputs(graph, node.id)[0]?.file;
}
type MediaPreview = NonNullable<GraphResource['preview']>;
type PreviewUrl = (file: MediaPreview) => string | undefined;

export function libraryPreviewUrl(file: MediaPreview): string {
  return '/amb/api/library/' + encodeURIComponent(file.assetId) + '/file';
}

export interface ModelChoice {
  readonly id: string;
  readonly declared: Readonly<Record<string, unknown>>;
}

export interface CardCatalog {
  readonly image?: readonly ModelChoice[];
  readonly video?: readonly ModelChoice[];
  readonly runtimes?: readonly string[];
}

export interface CardActions {
  catalog(): CardCatalog;
  catalogReady(): Promise<void>;
  editable(node: BoardNode): boolean;
  connect(source: string, sourceHandle: string, target: string, targetHandle: string): Promise<void>;
  save(unit: GraphResource, configuration: CreativeConfiguration): Promise<void>;
}

type RowKind = 'preview' | 'output' | 'prompt' | 'input' | 'chips' | 'settings' | 'save';
interface CardRow {
  readonly kind: RowKind;
  readonly height: number;
  readonly port?: GraphPort;
  readonly direction?: 'input' | 'output';
}

const TITLE_HEIGHT = 25;
const BODY_PADDING = 10;
const ROW_GAP = 8;
const CHIP_HEIGHT = 24;
const PROMPT_CAPTION = 18;
const PROMPT_FIELD = 48;

function bareMedia(item: GraphNode): boolean {
  const resource = item.resource;
  return !!resource?.preview && (!resource.implementation || resource.implementation === 'asset') &&
    !resource.configurable && !resource.configuration && !resource.operation &&
    !resource.ports?.inputs.length;
}

export function creativeCardKind(item: GraphNode): string {
  return item.resource?.operation?.kind ?? item.planned?.kind ??
    item.resource?.kind ?? item.creative?.kind ?? item.kind;
}

export function creativeCardWidth(item: GraphNode): number {
  const kind = creativeCardKind(item);
  if (bareMedia(item) && kind === 'image') return 148;
  if (kind === 'image') return 340;
  if (kind === 'text') return 220;
  return 300;
}

const headerIcons: Readonly<Record<string, string>> = Object.freeze({
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.5-3.5a2 2 0 0 0-3 0L6 20"/>',
  video: '<polygon points="6 3 20 12 6 21 6 3"/>',
  audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  text: '<path d="M4 7V5h16v2M12 5v14M9 19h6"/>',
  geometry: '<path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8"/>',
  material: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a12 12 0 0 1 0 18"/>',
  camera: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 9 5-3v12l-5-3"/>',
  motion: '<path d="M3 15h3l4-8 4 10 4-6h3"/>',
  effect: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',
  character: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  environment: '<path d="M3 19 9 9l4 6 3-4 5 8z"/><circle cx="17" cy="6" r="2"/>',
  scene: '<path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5M3 18l9 5 9-5"/>',
  composition: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>',
  component: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 12h8M12 8v8"/>'
});

function creativeIcon(kind: string): SVGSVGElement {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '1.5');
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  icon.setAttribute('aria-hidden', 'true');
  if (Object.hasOwn(headerIcons, kind)) icon.innerHTML = headerIcons[kind];
  else {
    const template = el('template');
    template.innerHTML = sourcePresentation.iconMarkup(kind);
    const existing = template.content.querySelector('svg');
    icon.innerHTML = existing?.innerHTML ?? headerIcons.component;
  }
  return icon;
}
const creativeKinds = new Set([
  'image', 'video', 'audio', 'character', 'environment', 'motion', 'effect',
  'geometry', 'material', 'component', 'text', 'camera', 'scene', 'composition'
]);

function graphItem(graph: GraphProjection, id: string): GraphNode | undefined {
  return graph.nodes.find(node => 'n:' + node.id === id);
}

export function creativeRows(item: GraphNode | undefined): readonly CardRow[] | undefined {
  if (!item) return;
  const resource = item.resource;
  if (!resource && !item.planned) return;
  if (!item.planned && !resource?.preview && !resource?.operation &&
      !resource?.configuration && !resource?.sourceBacked && !creativeKinds.has(resource?.kind ?? '') && !resource?.ports)
    return;
  const kind = creativeCardKind(item);
  const inputs = resource?.ports?.inputs ?? [];
  const outputs = resource?.ports?.outputs ?? [];
  const file = bareMedia(item);
  const previewKind = resource?.preview?.kind ?? kind;
  // Reference proportions: source image 4:5, generated image 16:10, video 16:9.
  // The body reserves 10px on both sides. The same height is rendered and measured.
  const previewWidth = creativeCardWidth(item) - BODY_PADDING * 2;
  const previewHeight = previewKind === 'audio' ? 64 : Math.round(previewWidth /
    (previewKind === 'video' ? 16 / 9 : file ? 4 / 5 : 16 / 10));
  if (file) {
    return [
      { kind: 'preview', height: previewHeight,
        ...(outputs.length === 1 ? { port: outputs[0], direction: 'output' as const } : {}) },
      ...(outputs.length === 1 ? [] : outputs.map(port => ({
        kind: 'output' as const, height: CHIP_HEIGHT, port, direction: 'output' as const
      })))
    ];
  }

  const prompt = inputs.find(port => port.id.toLowerCase() === 'prompt' &&
    (port.type === 'text' || port.type === 'string'));
  const configured = !!resource?.configuration || !!resource?.configurable;
  const rows: CardRow[] = [];
  if (resource?.preview || resource?.operation || item.planned || ['image', 'video', 'audio'].includes(kind))
    rows.push({ kind: 'preview', height: previewHeight });
  for (const port of inputs)
    if (port !== prompt)
      rows.push({ kind: 'input', height: CHIP_HEIGHT, port, direction: 'input' });
  if (configured || item.planned || prompt)
    rows.push({ kind: 'prompt', height: PROMPT_CAPTION + PROMPT_FIELD,
      ...(prompt ? { port: prompt, direction: 'input' as const } : {}) });
  for (const port of outputs)
    rows.push({ kind: 'output', height: CHIP_HEIGHT, port, direction: 'output' });
  if (configured || item.planned || resource?.operation || resource?.implementation)
    rows.push({ kind: 'chips', height: CHIP_HEIGHT });
  if (configured)
    rows.push({ kind: 'settings', height: 40 });
  if (resource?.configurable)
    rows.push({ kind: 'save', height: 30 });
  return rows.length ? rows : undefined;
}

/** Anchor on the field itself, excluding its reference caption. */
function portRowOffset(row: CardRow): number {
  return row.kind === 'prompt' ? PROMPT_CAPTION + PROMPT_FIELD / 2 : row.height / 2;
}

export function creativeRowsHeight(rows: readonly CardRow[]): number {
  return TITLE_HEIGHT + BODY_PADDING * 2 +
    rows.reduce((height, row) => height + row.height, 0) +
    Math.max(0, rows.length - 1) * ROW_GAP;
}

/** Only persisted links with exact handles count as connected sockets. */
export function creativePortConnections(graph: GraphProjection, nodeId: string,
  portId: string, direction: 'input' | 'output'): number {
  return graph.links.filter(link => link.metaLinkId && link.sourceHandle && link.targetHandle &&
    (direction === 'input'
      ? link.b === nodeId && link.targetHandle === portId
      : link.a === nodeId && link.sourceHandle === portId)).length;
}

/** Pure presentation geometry: wires and HTML handles use the very same rows. */
export function creativePortPoint(graph: GraphProjection, id: string, handle: string,
  direction: 'input' | 'output', placement: PlacedNode) {
  const rows = creativeRows(graphItem(graph, id));
  if (!rows) return;
  let y = TITLE_HEIGHT + BODY_PADDING;
  for (const row of rows) {
    if (row.port?.id === handle && row.direction === direction) {
      const offset = portRowOffset(row);
      return { x: placement.x + (direction === 'output' ? placement.width : 0),
        y: placement.y + y + offset, type: row.port.type };
    }
    y += row.height + ROW_GAP;
  }
}

const methodNames: Readonly<Record<Implementation, string>> = {
  model: 'AI Model', code: 'Codraw', asset: 'Library asset',
  hybrid: 'Hybrid', composition: 'Composition'
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** One direct Workflow shell; keep the existing SVG gutter and measured bounds. */
function cardShell(node: BoardNode, placement: PlacedNode, kind: string,
  status?: string, operationStatus?: string) {
  const ns = 'http://www.w3.org/2000/svg';
  const group = document.createElementNS(ns, 'g');
  group.setAttribute('class', 'node workflow-creative-node');
  group.setAttribute('transform', 'translate(' + placement.x + ',' + placement.y + ')');
  group.dataset.boardId = node.id;
  const fo = document.createElementNS(ns, 'foreignObject');
  fo.setAttribute('x', String(-GUTTER));
  fo.setAttribute('y', String(-GUTTER));
  fo.setAttribute('width', String(placement.width + GUTTER * 2));
  fo.setAttribute('height', String(placement.height + GUTTER * 2));
  const pad = el('div', 'fo-pad');
  const host = el('div', 'card creative-card');
  host.dataset.creativeKind = kind;
  host.dataset.creativeStatus = operationStatus ?? '';
  const header = el('div', 'creative-title');
  header.append(creativeIcon(kind), el('span', 'creative-name', node.label));
  if (status) header.append(el('span', 'creative-status', status));
  const body = el('div', 'creative-body');
  const brackets = el('span', 'creative-brackets');
  brackets.setAttribute('aria-hidden', 'true');
  body.append(brackets);
  host.append(header, body);
  pad.append(host);
  fo.append(pad);
  group.append(fo);
  return { group, host, header, body };
}

/** Render existing technical metadata in the same shell, without imaginary ports. */
function referenceBody(node: BoardNode, shell: ReturnType<typeof cardShell>) {
  const { host, header, body } = shell;
  if (node.type === 'connector') {
    host.classList.add('creative-compact');
    const direction = node.connectorSide === 'in' ? 'in' : 'out';
    const icon = el('span', 'dir-ico');
    icon.innerHTML = sourcePresentation.iconMarkup(direction);
    header.append(icon);
    body.append(header);
    return;
  }
  body.classList.add('creative-reference-body');
  if (node.method || node.path) {
    const context = el('div', 'creative-reference-context');
    if (node.method) context.append(el('span', 'creative-reference-chip', node.method));
    if (node.path) context.append(el('span', 'creative-reference-path', node.path));
    body.append(context);
  }
  if (node.description)
    body.append(el('div', 'creative-reference-description', node.description));
  else if (node.type !== 'symbol')
    body.append(el('div', 'creative-reference-description', 'No description yet'));
  if (node.note) {
    const note = el('div', 'anote');
    note.append(el('b', '', String(node.note.n)), el('span', '', node.note.text));
    body.append(note);
  }
  const count = node.childrenCount
    ? node.childrenCount + (node.childrenCount === 1 ? ' module' : ' modules')
    : node.type === 'module' ? 'this file'
    : node.type === 'file' && node.endpointCount
      ? node.endpointCount + (node.endpointCount === 1 ? ' endpoint' : ' endpoints')
    : (node.type === 'node' && node.kind !== 'external') || node.type === 'dir'
      ? (node.fileCount ?? 0) + ((node.fileCount ?? 0) === 1 ? ' file' : ' files') : '';
  const recent = node.recent === 'new' ? 'New' : node.recent === 'changed' ? 'Changed'
    : node.recentInside ? node.recentInside + ' changed' : '';
  if (count || recent) {
    const footer = el('div', 'foot');
    footer.append(el('span', count ? 'creative-reference-chip' : '', count));
    if (recent) footer.append(el('span', 'rw', recent));
    body.append(footer);
  }
}

function choice(select: HTMLSelectElement, value: string, label: string) {
  const option = el('option', '', label);
  option.value = value;
  select.append(option);
}

function controls(select: HTMLSelectElement, values: readonly string[], saved: string, placeholder: string) {
  select.replaceChildren();
  choice(select, '', placeholder);
  for (const value of values) choice(select, value, value);
  if (saved && !values.includes(saved)) choice(select, saved, saved + ' (saved)');
  select.value = saved;
}

function referenceText(label: string): string {
  return label.startsWith('@') ? label : '@' + label;
}

function attached(graph: GraphProjection, nodeId: string, portId: string) {
  return graph.links.filter(link => link.metaLinkId && link.b === nodeId &&
    link.targetHandle === portId && !!link.sourceHandle).map(link => ({
    nodeId: link.a, handle: link.sourceHandle!, label: graphItem(graph, link.a)?.label ?? 'Reference'
  }));
}

function handleFor(graph: GraphProjection, node: BoardNode, row: CardRow, connectable: boolean) {
  const port = row.port!;
  const direction = row.direction!;
  const button = el('button', 'creative-handle ' +
    (direction === 'input' ? 'workflow-input-handle' : 'workflow-output-handle'));
  button.type = 'button';
  button.dataset.portId = port.id;
  button.dataset.portType = port.type;
  button.dataset.portDirection = direction;
  const connections = creativePortConnections(graph, node.id, port.id, direction);
  button.dataset.portState = connections ? 'connected' : 'open';
  button.dataset.portConnections = String(connections);
  button.dataset.boardControl = '';
  button.style.setProperty('--socket-y', portRowOffset(row) + 'px');
  if (connectable) {
    if (direction === 'input') button.dataset.workflowInput = node.id;
    else button.dataset.workflowOutput = node.id;
  } else button.disabled = true;
  button.title = direction + ' · ' + port.id + ' (' + port.type + ') · ' +
    (connections ? connections + (connections === 1 ? ' connection' : ' connections') : 'Not connected');
  button.setAttribute('aria-label', button.title);
  return button;
}

function mediaBox(file: MediaPreview | undefined, url: string | undefined, label: string, kind: string,
  status?: NonNullable<GraphResource['operation']>['status']) {
  const box = el('div', 'creative-preview');
  if (!file || !url) {
    const loading = status === 'submitting' || status === 'pending';
    if (loading) {
      box.classList.add('is-loading');
      const message = el('span', 'creative-loading-label');
      message.append(el('span', 'creative-spinner'), document.createTextNode('Loading ' + kind + '…'));
      box.append(message);
    } else if (status === 'failed') {
      box.append(el('span', 'creative-error-label', 'Generation failed'));
    } else {
      box.append(el('span', 'creative-empty-preview', kind === 'audio' ? 'No saved audio' : 'No saved output'));
    }
    return box;
  }
  if (file.kind === 'image') {
    const img = el('img');
    img.alt = label;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = url;
    box.append(img);
  } else {
    const media = document.createElement(file.kind);
    media.preload = 'metadata';
    media.controls = true;
    media.dataset.boardControl = '';
    media.src = url;
    box.append(media);
  }
  return box;
}

const declaredSettings = [
  ['ratios', 'ratio', 'Aspect ratio'], ['resolutions', 'resolution', 'Resolution'],
  ['sizes', 'size', 'Size'], ['qualities', 'quality', 'Quality'],
  ['seconds', 'seconds', 'Duration'], ['fps', 'fps', 'Frame rate'],
  ['modes', 'mode', 'Mode']
] as const;

/** Only choices actually advertised by the selected owner catalog. */
export function modelSettings(model: ModelChoice | undefined) {
  return declaredSettings.flatMap(([catalogKey, key, label]) => {
    const options = model?.declared[catalogKey];
    return Array.isArray(options) && options.length &&
      options.every(value => typeof value === 'string' || typeof value === 'number')
      ? [{ key, label, options: options as readonly (string | number)[] }] : [];
  });
}

export function mediaPresentation(
  graph: () => GraphProjection,
  resolvePreview: PreviewUrl = libraryPreviewUrl,
  canConnect: (node: BoardNode) => boolean = () => false,
  actions?: CardActions
): BoardPresentation {
  return {
    ...sourcePresentation,
    measure(node, degree) {
      const item = graphItem(graph(), node.id);
      const rows = creativeRows(item);
      return rows && item ? {
        width: creativeCardWidth(item),
        height: creativeRowsHeight(rows)
      }
        : sourcePresentation.measure(node, degree);
    },
    render(node, placement) {
      const view = graph();
      const item = graphItem(view, node.id);
      const rows = creativeRows(item);
      const kind = item ? creativeCardKind(item) : node.kind ?? node.type ?? 'component';
      const status = item?.resource?.owner === 'local-preview' ? item.summary :
        item?.planned ? 'Planned' : item?.resource?.operation?.status;
      const shell = cardShell(node, placement, kind, status, item?.resource?.operation?.status);
      const { group, host, body } = shell;
      if (!rows || !item) {
        referenceBody(node, shell);
        return group;
      }

      const resource = item.resource;
      const configuration = resource?.configuration;
      const editable = !!(resource?.configurable && actions?.editable(node));
      const connectable = canConnect(node);
      let catalog = actions?.catalog() ?? {};
      let models = kind === 'image' ? catalog.image : kind === 'video' ? catalog.video : undefined;
      const file = cardPreview(view, node);
      const method = configuration?.implementation ?? resource?.implementation ??
        (item.planned || resource?.operation ? 'model' : 'asset');
      let draft: CreativeConfiguration = configuration ?? { implementation: method };
      let settings: Record<string, SettingValue> = { ...draft.settings };

      const implementation = el('select', 'creative-control');
      implementation.dataset.boardControl = '';
      implementation.setAttribute('aria-label', 'Implementation');
      for (const key of Object.keys(methodNames) as Implementation[]) choice(implementation, key, methodNames[key]);
      implementation.value = method;
      implementation.disabled = !editable;
      const executor = el('select', 'creative-control');
      executor.dataset.boardControl = '';
      const chipsBox = el('div', 'creative-chips');
      chipsBox.dataset.boardControl = '';
      chipsBox.addEventListener('wheel', event => event.stopPropagation());
      const promptText = el('textarea', 'creative-prompt');
      promptText.dataset.boardControl = '';
      promptText.setAttribute('aria-label', 'Prompt');
      promptText.placeholder = 'Describe the creative result...';
      promptText.maxLength = 8192;
      promptText.value = draft.prompt ?? item.planned?.prompt ?? '';
      promptText.disabled = !editable;
      const settingsBox = el('div', 'creative-settings');
      settingsBox.dataset.boardControl = '';
      const settingsTitle = el('span', 'creative-settings-title', 'Settings');
      // Scroll in the chip area without zooming the underlying canvas.
      settingsBox.addEventListener('wheel', event => event.stopPropagation());
      promptText.addEventListener('wheel', event => event.stopPropagation());
      const save = el('button', 'creative-save', 'Save');
      save.type = 'button';
      save.dataset.boardControl = '';
      save.disabled = !editable;
      const feedback = el('span', 'creative-feedback');
      feedback.setAttribute('role', 'status');

      function updateSettings() {
        chipsBox.replaceChildren();
        settingsBox.replaceChildren(settingsTitle, implementation);
        if (draft.implementation === 'model' || draft.implementation === 'code')
          chipsBox.append(executor);
        else chipsBox.append(el('span', 'creative-reference-chip', methodNames[draft.implementation]));
        if (draft.implementation !== 'model') return;
        const modelId = draft.model ?? resource?.operation?.model ?? item.planned?.model;
        const available = modelSettings(models?.find(model => model.id === modelId));
        const primary = new Set(['ratio', 'resolution', 'size', 'seconds']);
        for (const definition of available) {
          const select = el('select', 'creative-control');
          select.dataset.boardControl = '';
          select.setAttribute('aria-label', definition.label);
          select.title = definition.label;
          choice(select, '', definition.label);
          definition.options.forEach((option, index) => choice(select, String(index), String(option)));
          const selected = definition.options.findIndex(option => option === settings[definition.key]);
          select.value = selected < 0 ? '' : String(selected);
          select.disabled = !editable;
          select.onchange = () => {
            if (select.value === '') delete settings[definition.key];
            else settings[definition.key] = definition.options[Number(select.value)];
          };
          (primary.has(definition.key) ? chipsBox : settingsBox).append(select);
        }
        // Saved values are still visible when their catalog is unavailable.
        for (const [key, value] of Object.entries(settings))
          if (!available.some(definition => definition.key === key))
            settingsBox.append(el('span', 'creative-reference-chip', key + ': ' + String(value)));
      }

      const plannedModel = item.planned?.model;
      function updateExecutor() {
        const model = draft.implementation === 'model';
        const code = draft.implementation === 'code';
        const label = model ? 'Model' : code ? 'Runtime' : 'Executor';
        executor.setAttribute('aria-label', label);
        executor.title = label;
        const saved = model ? draft.model ?? resource?.operation?.model ?? plannedModel ?? ''
          : code ? draft.runtime ?? '' : '';
        controls(executor, model ? models?.map(item => item.id) ?? [] : code ? catalog.runtimes ?? [] : [],
          saved, model ? (models?.length ? 'Select model' : 'No model catalog') :
            code ? (catalog.runtimes?.length ? 'Select runtime' : 'No runtime catalog') : '—');
        executor.disabled = !editable || (!model && !code);
        updateSettings();
      }
      implementation.onchange = () => {
        draft = { implementation: implementation.value as Implementation };
        settings = {};
        updateExecutor();
      };
      executor.onchange = () => {
        if (draft.implementation === 'model') {
          draft = { ...draft, model: executor.value };
          settings = {};
        } else if (draft.implementation === 'code') draft = { ...draft, runtime: executor.value };
        updateSettings();
      };
      save.onclick = async () => {
        if (!resource || !actions || !editable) return;
        save.disabled = true;
        feedback.textContent = 'Saving…';
        try {
          await actions.save(resource, {
            ...draft, prompt: promptText.disabled && rows.some(row => row.kind === 'prompt' && row.port &&
              attached(view, node.id, row.port.id).length) ? configuration?.prompt ?? '' : promptText.value,
            ...(Object.keys(settings).length ? { settings } : { settings: {} })
          });
          feedback.textContent = 'Saved';
        } catch (error) {
          feedback.textContent = error instanceof Error ? error.message : 'Save failed';
        } finally {
          save.disabled = false;
        }
      };
      updateExecutor();
      if (editable && actions) {
        // Populate real catalog choices in-place without resetting a draft,
        // moving the viewport or rebuilding the card.
        void actions.catalogReady().then(() => {
          if (!host.isConnected) return;
          catalog = actions.catalog();
          models = kind === 'image' ? catalog.image : kind === 'video' ? catalog.video : undefined;
          updateExecutor();
        });
      }

      for (const row of rows) {
        const wrapper = el('div', 'creative-row creative-row-' + row.kind);
        wrapper.style.height = row.height + 'px';
        wrapper.dataset.rowKind = row.kind;
        if (row.kind === 'preview') {
          wrapper.append(mediaBox(file, file && resolvePreview(file), node.label, kind, resource?.operation?.status));
        } else if (row.kind === 'output') {
          const output = el('span', 'creative-output-name', row.port!.id === 'result' ? row.port!.type : row.port!.id);
          output.title = row.port!.id + ' · ' + row.port!.type;
          wrapper.append(output);
        } else if (row.kind === 'chips') wrapper.append(chipsBox);
        else if (row.kind === 'prompt') {
          const caption = el('div', 'creative-prompt-label', 'Prompt');
          wrapper.append(caption, promptText);
          if (row.port) {
            const connected = attached(view, node.id, row.port.id);
            if (connected.length) {
              caption.textContent = 'from: ' + connected.map(link => referenceText(link.label)).join(', ');
              caption.title = caption.textContent;
              promptText.value = connected.map(link => referenceText(link.label)).join(', ');
              promptText.disabled = true;
            }
          }
        } else if (row.kind === 'settings') wrapper.append(settingsBox);
        else if (row.kind === 'save') wrapper.append(feedback, save);
        else if (row.kind === 'input') {
          const port = row.port!;
          const connections = attached(view, node.id, port.id);
          const label = el('span', 'creative-field-label', port.id);
          label.title = port.id + ' · ' + port.type;
          const values = el('select', 'creative-control');
          values.dataset.boardControl = '';
          values.setAttribute('aria-label', port.id);
          choice(values, '', connections.length ? connections.map(link => referenceText(link.label)).join(', ') : 'Connect @' + port.type);
          const candidates = view.nodes.flatMap(candidate => {
            if ('n:' + candidate.id === node.id || candidate.resource?.implementationOnly ||
                !['files', 'library'].includes(candidate.resource?.owner ?? '')) return [];
            return (candidate.resource?.ports?.outputs ?? []).filter(output =>
              output.type === port.type && !connections.some(link =>
                link.nodeId === 'n:' + candidate.id && link.handle === output.id)).map(output => ({
                id: 'n:' + candidate.id, handle: output.id, label: referenceText(candidate.label) + ' · ' + output.id
              }));
          });
          candidates.forEach((candidate, index) => choice(values, String(index), candidate.label));
          values.disabled = !connectable || !actions || (!port.multiple && connections.length > 0) || !candidates.length;
          values.onchange = async () => {
            if (!actions || values.value === '') return;
            const candidate = candidates[Number(values.value)];
            if (!candidate) return;
            values.disabled = true;
            try {
              await actions.connect(candidate.id, candidate.handle, node.id, port.id);
            } finally {
              values.value = '';
              values.disabled = !connectable || (!port.multiple && connections.length > 0);
            }
          };
          const sourceField = el('div', 'creative-source-field');
          const first = connections[0] && graphItem(view, connections[0].nodeId)?.resource?.preview;
          if (first?.kind === 'image') {
            const url = resolvePreview(first);
            if (url) {
              const thumb = el('img', 'creative-source-thumb');
              thumb.src = url;
              thumb.alt = '';
              thumb.loading = 'lazy';
              sourceField.append(thumb);
            }
          }
          sourceField.append(values);
          wrapper.append(label, sourceField);
        }
        if (row.port) {
          const handle = handleFor(view, node, row, connectable);
          if (row.direction === 'input' && connectable) {
            wrapper.dataset.workflowInput = node.id;
            wrapper.dataset.portId = row.port.id;
          }
          wrapper.append(handle);
        }
        body.append(wrapper);
      }
      return group;
    }
  };
}
