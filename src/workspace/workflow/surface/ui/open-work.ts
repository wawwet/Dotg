/** Navigate to current work; a scene is an optional detail, not an admission requirement. */
interface Bot {
  id: string;
  name?: string
}
interface Work {
  id: string;
  conversationId: string;
  title?: string;
  current?: boolean
}
export function workUrl(botId: string, conversationId: string, workId: string) {
  return '/workflow/?' + new URLSearchParams({
    botId,
    conversationId,
    workId
  });
}
export function frameUrl(botId: string, conversationId: string, frameUnitId: string, workId?: string) {
  return '/workflow/?' + new URLSearchParams({
    botId,
    conversationId,
    frameUnitId,
    ...(workId ? { workId } : {})
  });
}
export function mountOpenWork(header: HTMLElement, modal: HTMLElement, botHint: string | null) {
  const button = document.createElement('button');
  button.className = 'btn';
  button.id = 'open-work';
  button.title = 'Open work';
  button.setAttribute('aria-label', 'Open work');
  button.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 9h18"/></svg><span class="bl">Open work</span>';
  header.append(button);
  let controller: AbortController | undefined;
  async function json<T>(path: string, signal: AbortSignal): Promise<T> {
    const response = await fetch('/amb/api' + path, { signal, headers: { accept: 'application/json' } });
    if (!response.ok)
      throw Error(response.status === 503 ? 'No connected backend. Connect the existing Dotg backend to open work.' : 'Unable to load work (' + response.status + ').');
    return response.json() as Promise<T>;
  }
  const close = () => {
    controller?.abort();
    modal.classList.remove('open');
  };
  const open = async () => {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    const box = modal.querySelector<HTMLElement>('.box')!;
    box.innerHTML = '<h2>Open work</h2><div class="mb"><p>Choose a current session to open its resources and relationships.</p><div data-choices class="list"></div><p class="pd" data-status>Loading bots…</p></div><div class="ma"><button class="btn soft" data-close>Close</button></div>';
    modal.classList.add('open');
    box.querySelector<HTMLElement>('[data-close]')!.onclick = close;
    const host = box.querySelector<HTMLElement>('[data-choices]')!,
      status = box.querySelector<HTMLElement>('[data-status]')!;
    const rows = (items: readonly {
      label: string;
      sub?: string;
      run(): void
    }[]) => {
      host.replaceChildren(...items.map(item => {
        const b = document.createElement('button');
        b.className = 'btn soft';
        b.style.width = '100%';
        b.style.textAlign = 'left';
        b.textContent = item.label + (item.sub ? ' · ' + item.sub : '');
        b.onclick = item.run;
        return b;
      }));
    };
    const fail = (e: unknown) => {
      if (!signal.aborted)
        status.textContent = e instanceof Error ? e.message : String(e);
    };
    const sessions = async (bot: Bot) => {
      rows([]);
      status.textContent = 'Loading current sessions…';
      try {
        const data = await json<{
          sessions: Work[];
          nextCursor?: string
        }>('/sessions?bot=' + encodeURIComponent(bot.id) + '&limit=100', signal);
        if (signal.aborted)
          return;
        const active = (data.sessions ?? []).filter(w => w.current && w.id && w.conversationId);
        rows(active.map(w => ({
          label: w.title || 'Untitled session',
          run: () => location.assign(workUrl(bot.id, w.conversationId, w.id))
        })));
        status.textContent = active.length ? (data.nextCursor ? 'Showing current sessions from the first 100 records.' : 'Choose a session.') : 'No current session found.';
      } catch (e) {
        fail(e);
      }
    };
    try {
      const data = await json<{
        bots: Bot[]
      }>('/bots', signal);
      if (signal.aborted)
        return;
      const bots = (data.bots ?? []).filter(b => b.id);
      const hinted = bots.find(b => b.id === botHint);
      if (hinted || bots.length === 1) {
        await sessions(hinted ?? bots[0]);
        return;
      }
      rows(bots.map(b => ({ label: b.name || b.id, run: () => void sessions(b) })));
      status.textContent = bots.length ? 'Choose a bot.' : 'No bots available.';
    } catch (e) {
      fail(e);
    }
  };
  button.onclick = open;
  return {
    open,
    dispose() {
      controller?.abort();
      button.remove();
    }
  };
}
