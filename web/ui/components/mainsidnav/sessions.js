import { useState } from "preact/hooks";
import { html } from "../ui.js";
import { BotAvatar } from "../avatar.js";

// The Sessions section is a view over real Dotg conversations. Session
// ownership, persistence and navigation stay with the existing host/router.
export function MainSidNavSessions({ sessions = [], bots = [], selectedSession = "", onSession }) {
  const [folded, setFolded] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  const entries = sessions
    .filter((session) => session && session.id && session.kind !== "group" && !session.peerId?.startsWith("group:"))
    .map((session) => {
      const bot = botById.get(session.botId);
      const title = String(session.title || bot?.name || "Untitled").trim() || "Untitled";
      const type = session.channel === "web" ? "Chat" : (session.channel || "Chat");
      return { session, bot, title, type };
    })
    .filter((entry) => !needle || (entry.title + " " + entry.type + " " + (entry.bot?.name || "")).toLocaleLowerCase().includes(needle))
    .sort((a, b) => (b.session.updatedAt || 0) - (a.session.updatedAt || 0));

  return html`<section class="mainsidnav-sessions" data-slot="sidebar-group" data-sidebar="group" aria-label="Sessions">
    <div class="mainsidnav-sessions-head">
      <button type="button" class="mainsidnav-sessions-toggle" aria-expanded=${!folded}
        aria-controls="mainsidnav-session-list" onClick=${() => setFolded((value) => !value)}>
        Sessions
      </button>
      <button type="button" class="mainsidnav-sessions-search-toggle" aria-label="Search sessions"
        title="Search sessions" aria-expanded=${searchOpen} onClick=${() => { setFolded(false); setSearchOpen((value) => !value); setQuery(""); }}>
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
      ${entries.map(({ session, bot, title, type }) => html`<li key=${session.id}
        data-slot="sidebar-menu-item" data-sidebar="menu-item" class="mainsidnav-session-item">
        <button type="button" data-slot="sidebar-menu-button" data-sidebar="menu-button"
          data-size="lg" data-active=${session.id === selectedSession ? "true" : "false"}
          class="mainsidnav-session-button" title=${title} aria-label=${`Open session: ${title}`}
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
      ${!entries.length && html`<li class="mainsidnav-sessions-empty">${needle ? "No matching sessions" : "No sessions yet"}</li>`}
    </ul>
  </section>`;
}
