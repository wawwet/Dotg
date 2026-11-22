import { useEffect, useState } from "preact/hooks";
import { html, IconButton } from "../components/ui.js";
import { Markdown, Linkified } from "../components/markdown.js";
import { api } from "../lib/api.js";
import { fmtTime } from "../lib/format.js";

// A scoped history reader. It must never fall back to an entire conversation:
// saved work may contain multiple exact manual boundaries.
export function SavedSessionScreen({ botId, sessionId, conversationId, onBack }) {
  const [state, setState] = useState({ session: null, messages: [], next: null, snapshot: null, loading: true, error: "" });
  const [paging, setPaging] = useState(false);
  const params = "bot=" + encodeURIComponent(botId) + "&conversation=" + encodeURIComponent(conversationId);
  const prefix = "/sessions/" + encodeURIComponent(sessionId);

  useEffect(() => {
    const controller = new AbortController();
    setState({ session: null, messages: [], next: null, snapshot: null, loading: true, error: "" });
    api(prefix + "?" + params, { signal: controller.signal }).then(async ({ session }) => {
      if (!session.historyAvailable) return { session, page: null };
      const page = await api(prefix + "/messages?" + params + "&limit=50", { signal: controller.signal });
      return { session, page };
    }).then(({ session, page }) => {
      if (controller.signal.aborted) return;
      setState({
        session, messages: page?.messages || [], next: page?.nextMessageId ?? null,
        snapshot: page?.snapshotMessageId ?? null, loading: false, error: "",
      });
    }).catch((error) => {
      if (!controller.signal.aborted) setState((old) => ({ ...old, loading: false, error: error.message || "Unable to open session" }));
    });
    return () => controller.abort();
  }, [botId, sessionId, conversationId]);

  const loadMore = async () => {
    if (paging || state.next === null || state.snapshot === null) return;
    setPaging(true);
    try {
      const page = await api(prefix + "/messages?" + params + "&limit=50&after=" + state.next + "&snapshot=" + state.snapshot);
      setState((old) => ({ ...old, messages: [...old.messages, ...(page.messages || [])], next: page.nextMessageId ?? null, error: "" }));
    } catch (error) {
      setState((old) => ({ ...old, error: error.message || "Unable to load more history" }));
    } finally { setPaging(false); }
  };

  return html`<section class="chat history-screen has-chat-tools" data-screen="saved-session">
    <header class="chat-head">
      <${IconButton} icon="chevLeft" label="Back to chat" onClick=${onBack} />
      <span class="head-bot"><span class="name">${state.session?.title || "Session"}</span></span>
      <span class="grow"></span>
    </header>
    <div class="chat-tools"><p class="history-channel-note">Saved session history · Exact work boundary · Read-only</p></div>
    <div class="chat-scroll"><div class="chat-col ready">
      ${state.loading && html`<p class="mainsidnav-sessions-empty" role="status">Loading session…</p>`}
      ${state.error && html`<p class="mainsidnav-sessions-empty" role="alert">${state.error}</p>`}
      ${state.session && !state.session.historyAvailable && html`<p class="mainsidnav-sessions-empty" role="status">
        ${state.session.historyUnavailableReason === "legacy-boundary"
          ? "This older session needs a verified history boundary before it can be opened safely."
          : "This session does not have an independently readable history."}
      </p>`}
      ${state.messages.map((m) => html`<article class=${"msg-row " + m.role} data-message-id=${m.id} key=${m.id}>
        <div class="msg-author">${m.role === "user" ? "You" : "Assistant"}</div>
        <div class="msg">${m.role === "user"
          ? html`<${Linkified} text=${m.content} />`
          : html`<${Markdown} text=${[...(m.interim || []), m.content].join("\n\n")} conv=${m.conversationId} />`}
        </div>
        <time class="t-meta">${fmtTime(m.createdAt)}</time>
      </article>`)}
      ${!state.loading && state.next !== null && html`<button type="button" class="mainsidnav-sessions-more" disabled=${paging} onClick=${loadMore}>
        ${paging ? "Loading…" : "Load more messages"}
      </button>`}
      ${!state.loading && state.session?.historyAvailable && !state.messages.length && !state.error && html`<p class="mainsidnav-sessions-empty">No messages in this session yet.</p>`}
    </div></div>
  </section>`;
}
