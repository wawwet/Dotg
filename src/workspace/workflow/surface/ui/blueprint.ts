/** Draft edits are ephemeral, and only Framer commits them. */
import type { GraphNode, GraphProjection } from '../../../../synapse/query.js';
import type { Scope } from './ask.js';
import { h } from '../details.js';
export type Value = string | number | boolean;
export type Parameter =
  | {
    type: 'number';
    default: number;
    min?: number;
    max?: number
  }
  | {
    type: 'boolean';
    default: boolean
  }
  | {
    type: 'string';
    default: string;
    maxLength?: number
  }
  | {
    type: 'color';
    default: string
  }
  | {
    type: 'enum';
    default: string;
    choices: readonly string[]
  };
export type PlannedOperation = NonNullable<GraphNode['planned']>;
export interface EditorView {
  scope: Scope;
  graph: GraphProjection;
  parameters: Readonly<Record<string, Parameter>>;
  values: Readonly<Record<string, Value>>;
  assets: readonly string[];
  operations?: readonly PlannedOperation[]
}
export interface SourcePatch {
  parameterValues?: Record<string, Value>;
  assetReferences?: string[];
  operations?: readonly PlannedOperation[]
}
export function sourcePatch(view: EditorView, values: Readonly<Record<string, Value>>, assets: readonly string[]): SourcePatch {
  const patch: Record<string, Value> = Object.create(null);
  for (const [id, value] of Object.entries(values)) {
    if (!Object.hasOwn(view.parameters, id))
      throw Error('Unknown parameter: ' + id);
    const p = view.parameters[id];
    const valid = p.type === 'number' ? typeof value === 'number' && Number.isFinite(value) && (p.min === undefined || value >= p.min) && (p.max === undefined || value <= p.max) :
      p.type === 'boolean' ? typeof value === 'boolean' :
        p.type === 'enum' ? typeof value === 'string' && p.choices.includes(value) :
          p.type === 'color' ? typeof value === 'string' && /^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(value) :
            typeof value === 'string' && value.length <= (p.maxLength ?? 4096);
    if (!valid)
      throw Error('Invalid parameter: ' + id);
    if (value !== (view.values[id] ?? p.default))
      patch[id] = value;
  }
  const allowed = new Set([...view.assets, ...view.graph.nodes.flatMap(n => n.resource?.preview ? [n.resource.unitId] : [])]);
  if (assets.length > 64 || new Set(assets).size !== assets.length || assets.some(id => !allowed.has(id)))
    throw Error('Invalid source references');
  return {
    ...(Object.keys(patch).length ? { parameterValues: patch } : {}),
    ...(JSON.stringify(assets) !== JSON.stringify(view.assets) ? { assetReferences: [...assets] } : {})
  };
}
const sameScope = (a: Scope, b: Scope) => a.botId === b.botId && a.conversationId === b.conversationId && a.workId === b.workId && a.frameUnitId === b.frameUnitId && a.sourceRevision === b.sourceRevision && a.revision === b.revision;
export function mountSourceEditor(modal: HTMLElement, actions: {
  view(): EditorView | undefined;
  refresh(): Promise<boolean>
}) {
  const ctl = new AbortController();
  let busy = false;
  const close = () => {
    if (!busy)
      modal.classList.remove('open');
  };
  const box = () => modal.querySelector<HTMLElement>('.box')!;
  function open() {
    const initial = actions.view();
    if (!initial || busy)
      return;
    const values: Record<string, Value> = Object.create(null);
    const ids = Object.keys(initial.parameters);
    for (const id of ids)
      values[id] = initial.values[id] ?? initial.parameters[id].default;
    const selected = new Set(initial.assets);
    const resources = new Map(initial.graph.nodes.flatMap(n => n.resource?.preview ? [[n.resource.unitId, n.label] as const] : []));
    for (const id of initial.assets)
      if (!resources.has(id))
        resources.set(id, initial.graph.nodes.find(n => n.resource?.unitId === id)?.label ?? id);
    const fields = ids.map((id, i) => {
      const p = initial.parameters[id],
        v = values[id],
        attr = ' data-param="' + i + '"';
      const control = p.type === 'boolean' ? '<input type="checkbox"' + attr + (v ? ' checked' : '') + '>' :
        p.type === 'enum' ? '<select' + attr + '>' + p.choices.map(c => '<option' + (c === v ? ' selected' : '') + '>' + h(c) + '</option>').join('') + '</select>' :
          '<input' + attr + ' type="' + (p.type === 'number' ? 'number' : 'text') + '" value="' + h(v) + '"' + (p.type === 'number' ? ' step="any"' + (p.min !== undefined ? ' min="' + h(p.min) + '"' : '') + (p.max !== undefined ? ' max="' + h(p.max) + '"' : '') : ' maxlength="' + (p.type === 'color' ? 9 : p.maxLength ?? 4096) + '"') + '>';
      return '<label class="wf-edit-field"><span>' + h(id) + '</span>' + control + '</label>';
    }).join('');
    const assets = [...resources];
    const node = box();
    node.innerHTML = '<h2>Edit source</h2><div class="mb"><p>Change declared parameters and existing Library references. Source files remain unchanged.</p><h3>Parameters</h3>' + (fields || '<p>No declared parameters.</p>') + '<h3>Library references</h3><p>Only media already available in this work. Removing a reference does not delete the asset.</p><div class="wf-edit-assets">' + assets.map(([id, label], i) => '<label class="wf-edit-field"><span>' + h(label) + '</span><input type="checkbox" data-asset="' + i + '"' + (selected.has(id) ? ' checked' : '') + '></label>').join('') + '</div><p class="xp-err" hidden></p></div><div class="ma"><button class="btn soft" data-close>Cancel</button><button class="btn primary" data-review>Review changes</button></div>';
    modal.classList.add('open');
    node.querySelector<HTMLElement>('[data-close]')!.onclick = close;
    node.querySelector<HTMLElement>('[data-review]')!.onclick = () => {
      try {
        node.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-param]').forEach(el => {
          const id = ids[Number(el.dataset.param)],
            p = initial.parameters[id];
          values[id] = p.type === 'boolean' ? (el as HTMLInputElement).checked : p.type === 'number' ? (el as HTMLInputElement).valueAsNumber : el.value;
        });
        const refs = [
          ...initial.assets.filter(id => {
            const i = assets.findIndex(a => a[0] === id);
            return node.querySelector<HTMLInputElement>('[data-asset="' + i + '"]')?.checked;
          }),
          ...assets.filter(([id], i) => !selected.has(id) && node.querySelector<HTMLInputElement>('[data-asset="' + i + '"]')?.checked).map(a => a[0])
        ];
        const patch = sourcePatch(initial, values, refs);
        if (!Object.keys(patch).length)
          throw Error('No changes to review');
        review(initial, patch);
      } catch (e) {
        const error = node.querySelector<HTMLElement>('.xp-err')!;
        error.hidden = false;
        error.textContent = e instanceof Error ? e.message : String(e);
      }
    };
  }
  /** One local draft and the same review/commit path as parameter edits. */
  function openOperation(id?: string) {
    const initial = actions.view();
    if (!initial || busy)
      return;
    const existing = initial.operations ?? [],
      prior = existing.find(o => o.id === id);
    if (id && !prior)
      return;
    const node = box(),
      media = initial.graph.nodes.flatMap(n => n.resource?.preview ? [{
        id: n.resource.unitId,
        label: n.label,
        kind: n.resource.preview.kind
      }] : []);
    const inputs = [
      ...media.map(m => ({
        value: 'asset:' + m.id,
        label: m.label + ' · ' + m.kind,
        input: { assetUnitId: m.id, kind: m.kind } as PlannedOperation['inputs'][number]
      })),
      ...existing.filter(o => o.id !== id).map(o => ({
        value: 'operation:' + o.id,
        label: o.id + ' · ' + o.kind,
        input: { operationId: o.id } as PlannedOperation['inputs'][number]
      }))
    ];
    const selected = new Set((prior?.inputs ?? []).map(x => 'assetUnitId' in x ? 'asset:' + x.assetUnitId : 'operation:' + x.operationId));
    // A truncated view may omit a previously declared input; retain it unless
    // the user explicitly removes it through a fully visible source revision.
    for (const x of prior?.inputs ?? []) {
      const value = 'assetUnitId' in x ? 'asset:' + x.assetUnitId : 'operation:' + x.operationId;
      if (!inputs.some(i => i.value === value))
        inputs.push({
          value,
          label: value + ' (existing reference)',
          input: x
        });
    }
    node.innerHTML = '<h2>' + (prior ? 'Edit operation' : 'New operation') + '</h2><div class="mb"><p>Declare creative work in the committed source. Saving does not generate media or spend credits.</p><label class="wf-edit-field"><span>ID</span><input data-id maxlength="80" value="' + h(prior?.id ?? '') + '" ' + (prior ? 'readonly' : '') + '></label><label class="wf-edit-field"><span>Kind</span><select data-kind><option value="image"' + (prior?.kind === 'image' ? ' selected' : '') + '>Image</option><option value="video"' + (prior?.kind === 'video' ? ' selected' : '') + '>Video</option></select></label><label class="wf-edit-field"><span>Model</span><input data-model list="wf-model-list" maxlength="200" value="' + h(prior?.model ?? '') + '"><datalist id="wf-model-list"></datalist></label><p class="pd" data-model-note>Model support is checked by the Media tools at execution.</p><label class="wf-edit-field"><span>Prompt</span><textarea data-prompt maxlength="8192" rows="5">' + h(prior?.prompt ?? '') + '</textarea></label><h3>Reference inputs</h3><div class="wf-edit-assets">' + inputs.map((x, i) => '<label class="wf-edit-field"><span>' + h(x.label) + '</span><input type="checkbox" data-input="' + i + '"' + (selected.has(x.value) ? ' checked' : '') + '></label>').join('') + '</div><p class="xp-err" hidden></p></div><div class="ma">' + (prior ? '<button class="btn soft" data-remove>Remove</button>' : '') + '<button class="btn soft" data-close>Cancel</button><button class="btn primary" data-review>Review changes</button></div>';
    modal.classList.add('open');
    const field = <T extends HTMLElement>(s: string) => node.querySelector<T>(s)!;
    const error = (e: unknown) => {
      const p = field<HTMLElement>('.xp-err');
      p.hidden = false;
      p.textContent = e instanceof Error ? e.message : String(e);
    };
    const kind = field<HTMLSelectElement>('[data-kind]'),
      model = field<HTMLInputElement>('[data-model]'),
      modelList = field<HTMLDataListElement>('#wf-model-list'),
      note = field<HTMLElement>('[data-model-note]');
    let catalog: {
      image: string[];
      video: string[]
    } | undefined;
    function syncModels() {
      modelList.replaceChildren(...(catalog?.[kind.value as 'image' | 'video'] ?? []).map(id => {
        const option = document.createElement('option');
        option.value = id;
        return option;
      }));
    }
    kind.onchange = syncModels;
    void fetch('/amb/api/media/models', { signal: ctl.signal }).then(async response => {
      if (!response.ok)
        return;
      const data = await response.json();
      if (Array.isArray(data.image) && Array.isArray(data.video)) {
        catalog = {
          image: data.image.filter((x: unknown): x is string => typeof x === 'string'),
          video: data.video.filter((x: unknown): x is string => typeof x === 'string')
        };
        syncModels();
        note.textContent = 'Catalog suggestions; actual availability and capabilities are checked at execution.';
      }
    }).catch(() => { });
    field<HTMLElement>('[data-close]').onclick = close;
    field<HTMLElement>('[data-review]').onclick = () => {
      try {
        const name = field<HTMLInputElement>('[data-id]').value.trim(),
          prompt = field<HTMLTextAreaElement>('[data-prompt]').value;
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(name) || ['constructor', 'prototype'].includes(name) || (!prior && existing.some(o => o.id === name)))
          throw Error('Use a unique operation ID.');
        if (!model.value.trim() || !prompt.trim())
          throw Error('Model and prompt are required.');
        const chosen = inputs.filter((_, i) => field<HTMLInputElement>('[data-input="' + i + '"]').checked).map(x => x.input);
        if (chosen.length > 16)
          throw Error('At most 16 inputs per operation.');
        const op: PlannedOperation = {
          id: name,
          kind: kind.value as PlannedOperation['kind'],
          model: model.value.trim(),
          prompt,
          inputs: chosen
        };
        const operations = prior ? existing.map(o => o.id === prior.id ? op : o) : [...existing, op];
        const refs = [...new Set([...initial.assets, ...chosen.flatMap(x => 'assetUnitId' in x ? [x.assetUnitId] : [])])];
        if (operations.length > 32 || refs.length > 64)
          throw Error('Source operation or asset limit reached.');
        // Full semantic validation, including cycles, is always done by Framer.
        review(initial, {
          operations,
          ...(JSON.stringify(refs) !== JSON.stringify(initial.assets) ? { assetReferences: refs } : {})
        });
      } catch (e) {
        error(e);
      }
    };
    const remove = node.querySelector<HTMLElement>('[data-remove]');
    if (remove && prior)
      remove.onclick = () => {
        if (existing.some(o => o.inputs.some(x => 'operationId' in x && x.operationId === prior.id))) {
          error('Remove dependent input references first.');
          return;
        }
        review(initial, { operations: existing.filter(o => o.id !== prior.id) });
      };
  }
  function review(initial: EditorView, patch: SourcePatch) {
    const node = box(),
      entries = Object.entries(patch.parameterValues ?? {}).map(([id, v]) => id + ': ' + String(initial.values[id] ?? initial.parameters[id].default) + ' → ' + String(v));
    if (patch.assetReferences) {
      const names = new Map(initial.graph.nodes.flatMap(n => n.resource ? [[n.resource.unitId, n.label] as const] : []));
      for (const id of patch.assetReferences.filter(id => !initial.assets.includes(id)))
        entries.push('Add reference: ' + (names.get(id) ?? id));
      for (const id of initial.assets.filter(id => !patch.assetReferences!.includes(id)))
        entries.push('Remove reference: ' + (names.get(id) ?? id));
    }
    if (patch.operations) {
      const before = initial.operations ?? [];
      for (const op of patch.operations) {
        const prior = before.find(o => o.id === op.id);
        if (!prior || JSON.stringify(prior) !== JSON.stringify(op))
          entries.push((prior ? 'Change' : 'Add') + ' operation: ' + op.id + ' · ' + op.kind + ' · ' + op.model + ' · ' + op.inputs.length + ' input(s)');
      }
      for (const op of before)
        if (!patch.operations.some(o => o.id === op.id))
          entries.push('Remove operation: ' + op.id);
    }
    if (!entries.length) {
      alert('No changes to review');
      return;
    }
    node.innerHTML = '<h2>Blueprint <span class="bp-pill">Proposed</span></h2><div class="mb"><p>Not committed. Review these proposed changes to the current source revision.</p><div class="wf-draft"><ul class="bp-list">' + entries.map(e => '<li>' + h(e) + '</li>').join('') + '</ul></div><p class="xp-err" hidden></p></div><div class="ma"><button class="btn soft" data-close>Cancel</button><button class="btn primary" data-apply>Apply to source</button></div>';
    node.querySelector<HTMLElement>('[data-close]')!.onclick = close;
    node.querySelector<HTMLButtonElement>('[data-apply]')!.onclick = async () => {
      if (busy)
        return;
      const current = actions.view(),
        error = node.querySelector<HTMLElement>('.xp-err')!;
      if (!current || !sameScope(current.scope, initial.scope)) {
        error.hidden = false;
        error.textContent = 'Source changed. Close and reopen the editor.';
        return;
      }
      busy = true;
      const buttons = [...node.querySelectorAll<HTMLButtonElement>('button')];
      buttons.forEach(b => b.disabled = true);
      try {
        const s = initial.scope,
          response = await fetch('/amb/api/framer', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            signal: ctl.signal,
            body: JSON.stringify({
              botId: s.botId,
              conversationId: s.conversationId,
              request: {
                operation: 'edit',
                frameUnitId: s.frameUnitId,
                expectedRevision: s.revision,
                ...patch
              }
            })
          });
        const body = await response.json();
        if (!response.ok || body.result?.frameUnitId !== s.frameUnitId || typeof body.result?.sourceRevision !== 'string')
          throw Error(body.error ?? 'Source commit not verified');
        const committed = body.result.sourceRevision;
        if (!await actions.refresh() || actions.view()?.scope.sourceRevision !== committed)
          throw Error('Commit returned, but current revision could not be verified. Refresh before retrying.');
        modal.classList.remove('open');
      } catch (e) {
        error.hidden = false;
        error.textContent = e instanceof Error ? e.message : String(e);
      }
      finally {
        busy = false;
        buttons.forEach(b => b.disabled = false);
      }
    };
  }
  return {
    open,
    openOperation,
    dispose() {
      ctl.abort();
    }
  };
}
