/** Explicit, offline, read-only share projection. Never export owner IDs or source bytes. */
import type { GraphProjection } from '../../../../synapse/query.js';
import type { Diagnostic } from './health.js';
import { h } from '../details.js';
import { iconI } from '../../../board/cards.js';
export interface ExportOptions {
  flows: boolean;
  notes: boolean;
  recent: boolean;
  health: boolean
}
export interface ExportSnapshot {
  graph: GraphProjection;
  diagnostics?: readonly Diagnostic[];
  truncated?: boolean
}
export function exportSnapshot(view: ExportSnapshot, options: ExportOptions): ExportSnapshot {
  const g = view.graph,
    ids = new Map(g.nodes.map((n, i) => [n.id, 'item-' + (i + 1)]));
  const knownFiles = new Set(g.files.map(f => f.p));
  const mapRef = (id: string): string | undefined => {
    if (id.startsWith('n:')) {
      const v = ids.get(id.slice(2));
      return v ? 'n:' + v : undefined;
    }
    if (id.startsWith('f:'))
      return knownFiles.has(id.slice(2)) ? id : undefined;
    if (id.startsWith('s:'))
      return knownFiles.has(id.slice(2).replace(/#\d+$/, '')) ? id : undefined;
    return undefined;
  };
  const graph: GraphProjection = {
    project: { name: g.project.name, ...(g.project.summary ? { summary: g.project.summary } : {}) },
    nodes: g.nodes.map(n => ({
      id: ids.get(n.id)!,
      label: n.label,
      kind: n.kind,
      ...(n.parent && ids.has(n.parent) ? { parent: ids.get(n.parent) } : {}),
      ...(n.summary ? { summary: n.summary } : {}),
      stats: { files: n.stats.files, loc: n.stats.loc }
    })),
    files: g.files.filter(f => ids.has(f.n)).map(f => ({
      p: f.p,
      n: ids.get(f.n)!,
      name: f.name,
      loc: f.loc,
      ...(f.d ? { d: f.d } : {}),
      ...(options.notes && f.note ? { note: f.note } : {}),
      ...(f.s ? { s: f.s.map(s => [s[0], s[1], s[2], s[3]] as const) } : {})
    })),
    links: g.links.flatMap(l => {
      const a = mapRef(l.a),
        b = mapRef(l.b);
      return a && b ? [{
        a,
        b,
        k: l.k,
        w: l.w,
        ...(l.names ? { names: [...l.names] } : {})
      }] : [];
    }),
    ...(options.flows && g.flows ? {
      flows: g.flows.map(f => ({
        title: f.title,
        steps: f.steps.flatMap(s => {
          const ref = mapRef(s.ref);
          return ref ? [{ ref, note: s.note }] : [];
        })
      }))
    } : {}),
    ...(options.recent && g.recent ? {
      recent: {
        tasks: g.recent.tasks.map(t => ({ title: t.title, ...(t.summary ? { summary: t.summary } : {}) })),
        items: g.recent.items.flatMap(i => {
          const id = mapRef(i.id);
          return id ? [{
            id,
            task: i.task,
            note: i.note,
            change: i.change
          }] : [];
        })
      }
    } : {}),
  };
  return {
    graph,
    ...(options.health && view.diagnostics ? {
      diagnostics: view.diagnostics.map(d => ({
        file: d.file,
        line: d.line,
        message: d.message
      }))
    } : {}),
    ...(view.truncated ? { truncated: true } : {})
  };
}
const MARKER = '__DOTG_EXPORT_SNAPSHOT__';
export function embedSnapshot(template: string, snapshot: ExportSnapshot) {
  // The bundled renderer also contains the marker constant; replace only the
  // dedicated inert JSON element, never an occurrence in executable code.
  const slot = '<script id="workflow-export-data" type="application/json">' + MARKER + '</script>';
  if (template.split(slot).length !== 2)
    throw Error('Invalid export template');
  const json = JSON.stringify(snapshot).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return template.replace(slot, () => '<script id="workflow-export-data" type="application/json">' + json + '</script>');
}
function download(content: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function mountExport(header: HTMLElement, modal: HTMLElement, view: () => ExportSnapshot | undefined) {
  const ctl = new AbortController(),
    options = { signal: ctl.signal };
  const button = document.createElement('button');
  button.className = 'btn';
  button.id = 'btn-export';
  button.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg><span class="bl">Export</span>';
  header.append(button);
  const close = () => modal.classList.remove('open');
  function open() {
    const snapshot = view();
    if (!snapshot)
      return;
    const box = modal.querySelector<HTMLElement>('.box')!;
    const parts = [
      {
        id: 'flows',
        label: 'Flows and walkthroughs',
        hint: 'Declared sequences and their notes.',
        on: true
      },
      {
        id: 'notes',
        label: 'Notes pinned to files',
        hint: 'Annotations shown on file cards.',
        on: true
      },
      {
        id: 'recent',
        label: 'Recent work',
        hint: 'Observed changes, not the full history.',
        on: false
      },
      {
        id: 'health',
        label: 'Health check',
        hint: 'May reveal private paths and dependency names. Only include for people you trust.',
        on: false
      }
    ];
    box.innerHTML = '<h2>Export a copy</h2><div class="mb"><p>One offline HTML file or JSON snapshot of the work. It contains visible names, paths, symbols and relationships. Review this information before sharing. Source code, Library media bytes, owner IDs, and the Ask bar are not included.</p><div class="xp-opts">' + parts.map(p => '<label class="xp-opt' + (p.id === 'health' ? ' warn' : '') + '"><input type="checkbox" data-xp="' + p.id + '" ' + (p.on ? 'checked' : '') + '><div><b>' + h(p.label) + '</b><span>' + h(p.hint) + '</span></div></label>').join('') + '</div><p class="xp-note">This is a detached snapshot, not a live collaboration link. No login or server is needed to open the HTML.</p><div class="xp-err" hidden></div></div><div class="ma"><button class="btn soft" data-close>Cancel</button><button class="btn soft" data-json>JSON</button><button class="btn primary" data-html>Export HTML</button></div>';
    modal.classList.add('open');
    box.querySelector<HTMLElement>('[data-close]')!.onclick = close;
    const run = async (format: 'html' | 'json') => {
      if (view() !== snapshot) {
        box.querySelector<HTMLElement>('.xp-err')!.textContent = 'Work changed. Close and reopen Export.';
        box.querySelector<HTMLElement>('.xp-err')!.hidden = false;
        return;
      }
      const opts = {
        flows: false,
        notes: false,
        recent: false,
        health: false
      };
      box.querySelectorAll<HTMLInputElement>('[data-xp]').forEach(el => {
        const k = el.dataset.xp as keyof ExportOptions;
        opts[k] = el.checked;
      });
      const data = exportSnapshot(snapshot, opts),
        buttons = [...box.querySelectorAll<HTMLButtonElement>('button')];
      buttons.forEach(b => b.disabled = true);
      try {
        if (format === 'json')
          download(JSON.stringify(data, null, 2), 'workflow.json', 'application/json');
        else {
          const response = await fetch('/amb/static/workflow/offline-template.txt', { signal: ctl.signal });
          if (!response.ok)
            throw Error('Offline template unavailable');
          const template = await response.text();
          if (view() !== snapshot)
            throw Error('Work changed. Reopen Export.');
          download(embedSnapshot(template, data), 'workflow.html', 'text/html');
        }
        close();
      }
      catch (e) {
        const error = box.querySelector<HTMLElement>('.xp-err')!;
        error.hidden = false;
        error.textContent = e instanceof Error ? e.message : String(e);
      }
      finally {
        buttons.forEach(b => b.disabled = false);
      }
    };
    box.querySelector<HTMLElement>('[data-json]')!.onclick = () => void run('json');
    box.querySelector<HTMLElement>('[data-html]')!.onclick = () => void run('html');
  }
  button.onclick = open;
  modal.addEventListener('click', e => {
    if (e.target === modal)
      close();
  }, options);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape')
      close();
  }, options);
  return {
    sync() {
      button.disabled = !view();
    },
    dispose() {
      ctl.abort();
      button.remove();
      close();
    }
  };
}
