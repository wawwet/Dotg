/** Original guided tour card, adapted to the current source and resource view. */
import { h } from '../details.js';
import { iconI } from '../../../board/cards.js';
import type { GraphProjection } from '../../../../synapse/query.js';
interface TourStep {
  ref: string;
  kicker: string;
  title: string;
  note: string;
  flow?: number
}
export function tourSteps(g: GraphProjection): TourStep[] {
  const clip = (s: string | undefined, max = 230) => {
    s = String(s || '').trim();
    if (s.length <= max)
      return s;
    const cut = s.slice(0, max),
      end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
    return end > 80 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '…';
  };
  const steps: TourStep[] = [{
    ref: 'root',
    kicker: 'The work',
    title: g.project.name,
    note: clip(g.project.summary) || 'A map of the committed source and authorized creative resources.'
  }];
  const tops = g.nodes.filter(n => !n.parent && n.kind !== 'external').sort((a, b) => b.stats.files - a.stats.files);
  for (const n of tops.slice(0, 5))
    steps.push({
      ref: 'n:' + n.id,
      kicker: n.resource ? 'Resource' : 'Source',
      title: n.label,
      note: clip(n.summary, 200)
    });
  const external = g.nodes.filter(n => !n.parent && n.kind === 'external');
  if (external.length)
    steps.push({
      ref: 'n:' + external[0].id,
      kicker: 'Dependencies',
      title: external[0].label,
      note: clip(external[0].summary, 200)
    });
  const flow = g.flows?.findIndex(f => f.steps.length > 0) ?? -1;
  if (flow >= 0)
    steps.push({
      ref: 'root',
      flow,
      kicker: 'Declared flow',
      title: g.flows![flow].title,
      note: 'Press Play to follow the declared connections. This is not an execution trace.'
    });
  return steps.slice(0, 9);
}
export function mountTour(root: HTMLElement, header: HTMLElement, graph: () => GraphProjection, actions: {
  overview(): void;
  reveal(id: string): void;
  flow(i: number): void;
  fit(): void;
  toast(text: string): void
}) {
  const controller = new AbortController(),
    options = { signal: controller.signal };
  const card = document.createElement('div');
  card.id = 'tour';
  card.className = 'glass';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Start here tour');
  root.append(card);
  const btn = document.createElement('button');
  btn.className = 'btn';
  btn.id = 'tour-btn';
  btn.title = 'A one-minute tour of this work';
  btn.innerHTML = '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.2 4.8-4.8 2.2 2.2-4.8z"/></svg><span class="bl">Start here</span>';
  header.append(btn);
  let steps: TourStep[] = [],
    at = -1;
  const end = () => {
    at = -1;
    card.hidden = true;
  };
  const place = () => {
    let bottom = 76;
    const ask = document.getElementById('ask');
    if (ask) {
      const a = ask.getBoundingClientRect(),
        c = card.getBoundingClientRect();
      const top = [...ask.children].filter((x): x is HTMLElement => x instanceof HTMLElement && !!x.offsetParent && x.getBoundingClientRect().height > 0).reduce((m, x) => Math.min(m, x.getBoundingClientRect().top), a.bottom);
      if (a.width && a.left < 16 + c.width + 12 && top < innerHeight)
        bottom = Math.max(bottom, innerHeight - top + 12);
    }
    card.style.bottom = Math.min(bottom, Math.max(76, innerHeight - card.offsetHeight - 80)) + 'px';
  };
  function show(i: number) {
    at = i;
    card.hidden = false;
    const s = steps[at],
      last = at === steps.length - 1;
    card.innerHTML = '<button class="btn icon tx" data-x title="Close (Esc)">' + iconI('x') + '</button><div class="tk"><span>Start here</span><i></i><span>' + (at + 1) + ' of ' + steps.length + '</span><i></i><span>' + h(s.kicker) + '</span></div><div class="tt">' + h(s.title) + '</div>' + (s.note ? '<div class="tn">' + h(s.note) + '</div>' : '') + (last ? '<div class="tip">Replay this tour any time from <b>Start here</b> at the top.</div>' : '') + '<div class="tf"><div class="dots">' + steps.map((_, k) => '<i class="' + (k <= at ? 'on' : '') + '"></i>').join('') + '</div>' + (at > 0 ? '<button class="btn icon soft" data-back title="Back (←)">' + iconI('left') + '</button>' : '<button class="btn" data-x>Skip</button>') + (s.flow !== undefined ? '<button class="btn primary" data-play>Play it</button>' : '<button class="btn primary" data-next>' + (last ? 'Done' : 'Next') + '</button>') + '</div>';
    card.querySelectorAll<HTMLElement>('[data-x]').forEach(el => el.onclick = end);
    card.querySelector<HTMLElement>('[data-back]')?.addEventListener('click', back);
    card.querySelector<HTMLElement>('[data-next]')?.addEventListener('click', next);
    card.querySelector<HTMLElement>('[data-play]')?.addEventListener('click', () => {
      end();
      if (s.flow !== undefined)
        actions.flow(s.flow);
    });
    place();
    if (s.ref === 'root') {
      actions.overview();
      actions.fit();
    } else 
      actions.reveal(s.ref);
  }
  function next() {
    if (at >= steps.length - 1)
      end();
    else 
      show(at + 1);
  }
  function back() {
    if (at > 0)
      show(at - 1);
  }
  function start() {
    steps = tourSteps(graph());
    if (steps.length < 2) {
      actions.toast('There is not enough on this map for a tour yet.');
      return;
    }
    show(0);
  }
  btn.addEventListener('click', () => at >= 0 ? end() : start(), options);
  window.addEventListener('resize', () => {
    if (at >= 0)
      place();
  }, options);
  window.addEventListener('keydown', ev => {
    if (at < 0 || ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement)
      return;
    if (ev.key === 'Escape' || ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
      ev.stopPropagation();
      ev.preventDefault();
      if (ev.key === 'Escape')
        end();
      else if (ev.key === 'ArrowRight')
        next();
      else 
        back();
    }
  }, { ...options, capture: true });
  return {
    start,
    end,
    dispose() {
      controller.abort();
      card.remove();
      btn.remove();
    }
  };
}
