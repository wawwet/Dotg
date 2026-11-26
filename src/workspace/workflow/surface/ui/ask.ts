/** Direct browser adapter to the existing scoped chat stream. */
import { createGraphQuery, type GraphProjection } from '../../../../synapse/query.js';
import type { WorkflowRequest } from '../../../../codraw/core/request.js';
import { h } from '../details.js';
import { iconI } from '../../../board/cards.js';
export interface AnswerItem {
  id: string;
  note: string
}
export interface WorkflowAnswer {
  title: string;
  answer: string;
  items: AnswerItem[];
  steps: AnswerItem[];
  followups: string[]
}
export interface Scope {
  botId: string;
  conversationId: string;
  workId: string;
  frameUnitId: string;
  sourceRevision: string;
  revision: number
}
export interface AgentEvent {
  name: string;
  data: unknown
}
const object = (v: unknown): Record<string, unknown> | undefined => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
export function parseAnswer(text: string, graph: GraphProjection): WorkflowAnswer {
  let raw: Record<string, unknown> | undefined;
  try {
    raw = object(JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*/i, '').replace(/\s*\x60\x60\x60$/, '')));
  } catch { }
  const q = createGraphQuery(graph);
  const clean = (arr: unknown, limit: number): AnswerItem[] => Array.isArray(arr) ? arr.slice(0, limit).flatMap(x => {
    const v = typeof x === 'string' ? { id: x, note: '' } : object(x);
    return v && typeof v.id === 'string' && q.exists(v.id) ? [{ id: v.id, note: typeof v.note === 'string' ? v.note.slice(0, 2000) : '' }] : [];
  }) : [];
  const steps = clean(raw?.steps, 30),
    items = clean(raw?.items, 18);
  for (const s of steps)
    if (!items.some(i => i.id === s.id) && items.length < 18)
      items.push(s);
  return {
    title: typeof raw?.title === 'string' ? raw.title.slice(0, 300) : 'Answer',
    answer: typeof raw?.answer === 'string' ? raw.answer : text,
    items,
    steps,
    followups: Array.isArray(raw?.followups) ? raw.followups.filter((x): x is string => typeof x === 'string').slice(0, 3).map(x => x.slice(0, 2000)) : []
  };
}
/** SSE framing matches the normal chat transport, including split UTF-8 and CRLF. */
export function eventParser(onEvent: (event: AgentEvent) => void) {
  let buffer = '',
    name = 'message',
    data: string[] = [];
  const line = (l: string) => {
    if (!l) {
      if (data.length) {
        const text = data.join('\n');
        let value: unknown = text;
        try {
          value = JSON.parse(text);
        } catch { }
        onEvent({ name, data: value });
      }
      name = 'message';
      data = [];
      return;
    }
    if (l.startsWith('event:'))
      name = l.slice(6).trim();
    else if (l.startsWith('data:'))
      data.push(l.slice(5).replace(/^ /, ''));
  };
  return {
    push(chunk: string) {
      buffer += chunk;
      let i: number;
      while ((i = buffer.indexOf('\n')) >= 0) {
        line(buffer.slice(0, i).replace(/\r$/, ''));
        buffer = buffer.slice(i + 1);
      }
    },
    end() {
      if (buffer)
        line(buffer.replace(/\r$/, ''));
      buffer = '';
      line('');
    }
  };
}
export function agentRequest(scope: Scope, mode: WorkflowRequest['mode'], question: string, selected: string | null, requestId: string) {
  const query = new URLSearchParams({ bot: scope.botId, conversation: scope.conversationId });
  const workflow: WorkflowRequest = {
    mode,
    frameUnitId: scope.frameUnitId,
    sourceRevision: scope.sourceRevision,
    expectedRevision: scope.revision,
    ...(selected ? { selected } : {})
  };
  return {
    url: '/amb/api/sessions/' + encodeURIComponent(scope.workId) + '/stream?' + query,
    body: {
      text: question,
      requestId,
      workflow
    }
  };
}
export async function streamWorkflow(scope: Scope, mode: WorkflowRequest['mode'], question: string, selected: string | null, signal: AbortSignal, onEvent: (e: AgentEvent) => void) {
  const request = agentRequest(scope, mode, question, selected, crypto.randomUUID());
  const response = await fetch(request.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-amb-lang': navigator.language },
    body: JSON.stringify(request.body),
    signal
  });
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => ({}));
    throw Error(typeof body.error === 'string' ? body.error : 'HTTP ' + response.status);
  }
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let ended = false;
  const parser = eventParser(event => {
    if (event.name === 'done' || event.name === 'error')
      ended = true;
    onEvent(event);
  });
  try {
    for (; ;) {
      const chunk = await reader.read();
      if (chunk.done)
        break;
      parser.push(decoder.decode(chunk.value, { stream: true }));
    }
    parser.push(decoder.decode());
    parser.end();
    if (!ended && !signal.aborted)
      throw Error('Connection ended before the agent reported completion. Check the same chat before retrying.');
  }
  finally {
    reader.releaseLock();
  }
}
export interface AskActions {
  scope(): Scope | undefined;
  graph(): GraphProjection;
  selected(): string | null;
  refresh(): Promise<boolean>;
  reveal(id: string): void;
  answerBoard(answer: WorkflowAnswer): void;
  back(): void;
  walkthrough(answer: WorkflowAnswer): void;
}
export function mountAsk(form: HTMLFormElement, input: HTMLInputElement, sheet: HTMLElement, send: HTMLButtonElement, engine: HTMLElement, actions: AskActions) {
  let mode: WorkflowRequest['mode'] = 'ask',
    controller: AbortController | undefined,
    answer: WorkflowAnswer | undefined,
    question = '',
    partial = '',
    lines: string[] = [],
    busy = false,
    pendingStop = false;
  const sw = document.createElement('span');
  sw.id = 'ask-mode';
  sw.innerHTML = '<button type="button" data-m="ask" title="Ask a question about the work">Ask</button><button type="button" data-m="change" title="Request a change through the existing agent">Change</button>';
  form.prepend(sw);
  const setMode = (m: WorkflowRequest['mode']) => {
    mode = m;
    sw.querySelectorAll<HTMLButtonElement>('button').forEach(b => {
      b.classList.toggle('on', b.dataset.m === mode);
      b.setAttribute('aria-pressed', String(b.dataset.m === mode));
      b.disabled = busy;
    });
    input.placeholder = mode === 'change' ? 'Ask for a change to this work…' : 'Ask anything about this work…';
    send.title = busy ? 'Stop' : mode === 'change' ? 'Make this change' : 'Ask';
  };
  function setBusy(on: boolean) {
    busy = on;
    send.classList.toggle('stop', on);
    send.innerHTML = on ? '<svg class="i" viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>' : '<svg class="i" viewBox="0 0 24 24"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    send.disabled = on ? pendingStop : !actions.scope();
    setMode(mode);
  }
  function shell(body: string) {
    sheet.hidden = false;
    sheet.innerHTML = '<div class="sh"><span class="q" title="' + h(question) + '">' + h(question) + '</span>' + (answer?.items.length ? '<button class="btn soft" data-act="board">Show answer board</button><button class="btn soft" data-act="map">Back to map</button>' : '') + '<button class="btn icon" data-act="close" title="Close">' + iconI('x') + '</button></div><div class="sb">' + body + '</div>';
    sheet.querySelector<HTMLElement>('[data-act="close"]')!.onclick = () => {
      sheet.hidden = true;
    };
    sheet.querySelector<HTMLElement>('[data-act="board"]')?.addEventListener('click', () => {
      if (answer)
        actions.answerBoard(answer);
    });
    sheet.querySelector<HTMLElement>('[data-act="map"]')?.addEventListener('click', actions.back);
    sheet.querySelector<HTMLElement>('[data-act="steps"]')?.addEventListener('click', () => {
      if (answer)
        actions.walkthrough(answer);
    });
    sheet.querySelectorAll<HTMLElement>('[data-ref]').forEach(el => el.onclick = () => {
      if (el.dataset.ref)
        actions.reveal(el.dataset.ref);
    });
    sheet.querySelectorAll<HTMLElement>('[data-follow]').forEach(el => el.onclick = () => {
      input.value = el.dataset.follow ?? '';
      input.focus();
    });
  }
  function progress() {
    shell('<div class="progress">' + lines.slice(-6).map((l, i, arr) => '<div>' + (i === arr.length - 1 ? '<span class="spin"></span>' : '✓ ') + h(l) + '</div>').join('') + '</div>' + (partial ? '<div class="md" style="white-space:pre-wrap">' + h(partial) + '</div>' : ''));
  }
  function render(note = '') {
    if (!answer)
      return;
    const q = createGraphQuery(actions.graph());
    shell((note ? '<p class="pd">' + h(note) + '</p>' : '') + '<div class="md" style="white-space:pre-wrap">' + h(answer.answer) + '</div><div class="sheet-actions">' + answer.items.map(i => '<button class="btn soft" data-ref="' + h(i.id) + '" title="' + h(i.note) + '">' + h(q.brief(i.id)?.name ?? i.id) + '</button>').join('') + (answer.steps.length >= 2 ? '<button class="btn soft" data-act="steps">Walk through ' + answer.steps.length + ' steps</button>' : '') + '</div><div class="followups">' + answer.followups.map(f => '<button data-follow="' + h(f) + '">' + h(f) + '</button>').join('') + '</div>');
  }
  async function stop() {
    if (!busy || pendingStop)
      return;
    const scope = actions.scope();
    if (!scope)
      return;
    pendingStop = true;
    setBusy(true);
    try {
      const response = await fetch('/amb/api/conversations/' + encodeURIComponent(scope.conversationId) + '/stop', { method: 'POST' });
      if (!response.ok)
        throw Error('Stop failed');
      const result = await response.json();
      lines.push(result.stopped ? 'Stop requested…' : 'No active turn found; waiting for final status…');
      progress();
    } catch (e) {
      lines.push(String(e));
      progress();
    } finally {
      pendingStop = false;
      setBusy(busy);
    }
  }
  async function submit() {
    if (busy) {
      await stop();
      return;
    }
    const scope = actions.scope(),
      text = input.value.trim();
    if (!scope || !text)
      return;
    const requestMode = mode,
      selected = actions.selected();
    question = text;
    input.value = '';
    partial = '';
    answer = undefined;
    lines = ['Reading the committed work…'];
    controller = new AbortController();
    setBusy(true);
    progress();
    let success = false,
      terminalError = '',
      approval = false;
    try {
      await streamWorkflow(scope, requestMode, text, selected, controller.signal, event => {
        const d = object(event.data);
        if (event.name === 'text' || event.name === 'snapshot') {
          if (typeof d?.text === 'string')
            partial = d.text;
        }
        else if (event.name === 'activity') {
          const label = d?.title ?? d?.label ?? d?.name;
          if (typeof label === 'string')
            lines.push(label);
        }
        else if (event.name === 'prompt') {
          approval = true;
          lines.push('The agent needs your input or approval in the existing chat.');
        }
        else if (event.name === 'error')
          terminalError = typeof d?.message === 'string' ? d.message : 'Agent request failed';
        else if (event.name === 'done') {
          if (d?.conversationId !== scope.conversationId)
            terminalError = 'Unexpected conversation identity';
          else 
            success = true;
        }
        if (event.name !== 'done' && event.name !== 'error')
          progress();
      });
      if (terminalError || !success)
        throw Error(terminalError || 'No completed agent response');
      if (requestMode === 'change') {
        const refreshed = await actions.refresh();
        const after = actions.scope();
        answer = parseAnswer(partial, actions.graph());
        render(!refreshed || !after ? 'Agent finished; the committed result could not be verified.' : after.sourceRevision !== scope.sourceRevision ? 'A different committed source revision was observed.' : after.revision !== scope.revision ? 'Frame revision changed; source revision is unchanged.' : 'No new committed source revision was observed.');
      } else {
        answer = parseAnswer(partial, actions.graph());
        render(approval ? 'Check the existing chat for any pending approvals.' : '');
      }
    } catch (e) {
      if (!controller.signal.aborted)
        shell('<p class="err">' + h(e instanceof Error ? e.message : String(e)) + '</p>' + (partial ? '<div class="md" style="white-space:pre-wrap">' + h(partial) + '</div>' : ''));
    }
    finally {
      controller = undefined;
      setBusy(false);
    }
  }
  sw.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.onclick = () => {
    if (!busy) {
      setMode(b.dataset.m === 'change' ? 'change' : 'ask');
      input.focus();
    }
  });
  form.onsubmit = e => {
    e.preventDefault();
    void submit();
  };
  setMode(mode);
  return {
    sync() {
      engine.textContent = actions.scope() ? 'Dotg' : 'No active work';
      setBusy(busy);
    },
    change() {
      if (!busy) {
        setMode('change');
        input.focus();
      }
    },
    dispose() {
      controller?.abort();
      form.onsubmit = null;
      sw.remove();
    }
  };
}
