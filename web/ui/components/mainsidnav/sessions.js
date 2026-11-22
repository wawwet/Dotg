import { useEffect, useState } from "preact/hooks";
import { html } from "../ui.js";
import { BotAvatar } from "../avatar.js";
import { api } from "../../lib/api.js";
import { frontendOnly } from "../../lib/runtime.js";

// A read-only view of canonical SessionHistory. Never derive work identities
// from a conversation, re-create an engine, or manufacture preview assets.
export function MainSidNavSessions({ expanded = false, bots = [], selectedSession = "", onSession }) {
  const [folded, setFolded] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [state, setState] = useState({ sessions: [], cursors: {}, loading: false, error: "" });
  const botIds = bots.map((bot) => bot.id).filter(Boolean).join("\n");

  useEffect(() => {
    if (!expanded || frontendOnly || !botIds) return;
    const controller = new AbortController();
    const ids = botIds.split("\n");
    setState({ sessions: [], cursors: {}, loading: true, error: "" });
    Promise.all(ids.map(async (bot) => {
      const page = await api("/sessions?bot=" + encodeURIComponent(bot) + "&limit=100", { signal: controller.signal });
      return { bot, page };
    })).then((pages) => {
      if (controller.signal.aborted) return;
      setState({
        sessions: pages.flatMap(({ page }) => page.sessions || []),
        cursors: Object.fromEntries(pages.filter(({ page }) => !!page.nextCursor).map(({ bot, page }) => [bot, page.nextCursor])),
        loading: false, error: "",
      });
    }).catch((error) => {
      if (!controller.signal.aborted) setState((old) => ({ ...old, loading: false, error: error.message || "Unable to load sessions" }));
    });
    return () => controller.abort();
  }, [expanded, botIds]);

  const more = async () => {
    if (state.loading || !Object.keys(state.cursors).length) return;
    const cursors = state.cursors;
    setState((old) => ({ ...old, loading: true, error: "" }));
    try {
      const pages = await Promise.all(Object.entries(cursors).map(async ([bot, cursor]) => {
        const page = await api("/sessions?bot=" + encodeURIComponent(bot) + "&limit=100&cursor=" + encodeURIComponent(cursor));
        return { bot, page };
      }));
      setState((old) => ({
        sessions: [...old.sessions, ...pages.flatMap(({ page }) => page.sessions || [])],
        cursors: Object.fromEntries(pages.filter(({ page }) => !!page.nextCursor).map(({ bot, page }) => [bot, page.nextCursor])),
        loading: false, error: "",
      }));
    } catch (error) {
      setState((old) => ({ ...old, loading: false, error: error.message || "Unable to load sessions" }));
    }
  };

  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  const needle = query.trim().toLocaleLowerCase();
  const visible = state.sessions
    .filter((session) => session && session.id && session.conversationId)
    .map((session) => {
      const bot = botById.get(session.botId);
      const title = String(session.title || bot?.name || "Untitled").trim() || "Untitled";
      const type = session.current ? "Session" : "Saved session";
      return { session, bot, title, type };
    })
    .filter(({ title, type, bot }) => !needle || (title + " " + type + " " + (bot?.name || "")).toLocaleLowerCase().includes(needle));

  return html`<section class="mainsidnav-sessions" data-slot="sidebar-group" data-sidebar="group" aria-label="Sessions">
    <div class="mainsidnav-sessions-head">
      <button type="button" class="mainsidnav-sessions-toggle" aria-expanded=${!folded}
        aria-controls="mainsidnav-session-list" onClick=${() => setFolded((value) => !value)}>
        Sessions
      </button>
      <button type="button" class="mainsidnav-sessions-search-toggle" aria-label="Search sessions"
        title="Search sessions" aria-expanded=${searchOpen}
        onClick=${() => { setFolded(false); setSearchOpen((value) => !value); setQuery(""); }}>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
          stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.34-4.34"></path>
        </svg>
      </button>
    </div>
    ${searchOpen && html`<input type="search" class="mainsidnav-sessions-search" value=${query}
      placeholder="Search sessions" aria-label="Search sessions"
      onInput=${(event) => setQuery(event.currentTarget.value)} />`}
    <ul id="mainsidnav-session-list" data-slot="sidebar-menu" data-sidebar="menu"
      class="mainsidnav-sessions-list" hidden=${folded}>
      ${visible.map(({ session, bot, title, type }) => html`<li key=${session.id}
        data-slot="sidebar-menu-item" data-sidebar="menu-item" class="mainsidnav-session-item">
        <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button"
          data-size="lg" data-active=${session.id === selectedSession ? "true" : "false"}
          class="mainsidnav-session-button" title=${title}
          aria-label=${"Open session: " + title}
          aria-current=${session.id === selectedSession ? "page" : undefined}
          disabled=${typeof onSession !== "function"} onClick=${() => onSession?.(session)}>
          <span class="mainsidnav-session-thumb"><${BotAvatar} bot=${bot} id=${session.botId} size=${36} /></span>
          <span class="mainsidnav-session-info">
            <span class="mainsidnav-session-title">${title}</span>
            <span class="mainsidnav-session-type">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor"
                stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3 8.5 8.5 0 0 1 21 11.5Z"></path>
              </svg>${type}
            </span>
          </span>
        </button>
      </li>`)}
      ${!state.loading && !visible.length && html`<li class="mainsidnav-sessions-empty">${state.error || (needle ? "No matching sessions" : frontendOnly ? "Sessions require a connected server" : "No sessions yet")}</li>`}
      ${state.loading && html`<li class="mainsidnav-sessions-empty" role="status">Loading sessions…</li>`}
      ${!state.loading && Object.keys(state.cursors).length > 0 && html`<li><button type="button" class="mainsidnav-sessions-more" onClick=${more}>Load more sessions</button></li>`}
    </ul>
  </section>`;
}
