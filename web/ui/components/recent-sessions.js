// Home "Recent sessions": the newest saved sessions across all bots, as one compact list. Read-only; a row opens the session through
// onSession (the same opener the sidebar uses). Hidden completely when there is nothing to show: no server, no bots, loading,
// an error (logged only) or no sessions. Layout and colours live in css/home.css with Home tokens.
import { useEffect, useState } from "preact/hooks";
import { html } from "./ui.js";
import { fetchSessionsPage } from "../lib/sessions.js";
import { fmtAgo } from "../lib/format.js";
import { frontendOnly } from "../lib/runtime.js";

const SHOWN = 5;

function ChatIcon() {
  return html`<svg class="home-recent-icon" fill="none" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18" style="stroke-width: 1.5;" aria-hidden="true" focusable="false"><path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" d="M11.625 15.938c-2.382 0-4.312-1.763-4.312-3.938s1.93-3.937 4.312-3.937S15.938 9.825 15.938 12a3.6 3.6 0 0 1-.317 1.483c-.275.619-.505 1.297-.273 1.934q.053.144.11.289a9 9 0 0 1-.852-.092c-.558-.089-1.132-.018-1.675.14q-.62.182-1.306.184m-6.186-4.127a2.3 2.3 0 0 0-1.27-.118q-.726.15-1.502.197.131-.337.243-.677c.206-.635-.006-1.303-.313-1.896a4.76 4.76 0 0 1-.534-2.192c0-2.796 2.434-5.062 5.437-5.062 2.66 0 4.874 1.778 5.345 4.127"></path></svg>`;
}

export function RecentSessions({ bots = [], onSession }) {
  const [sessions, setSessions] = useState([]);
  const botIds = bots.map((bot) => bot.id).filter(Boolean).join("\n");
  useEffect(() => {
    if (frontendOnly || !botIds) { setSessions([]); return undefined; }
    const controller = new AbortController();
    Promise.all(botIds.split("\n").map((bot) => fetchSessionsPage(bot, { limit: SHOWN, order: "recent", signal: controller.signal })))
      .then((pages) => {
        if (controller.signal.aborted) return;
        setSessions(pages.flatMap((page) => page.sessions || [])
          .filter((session) => session && session.id && session.conversationId)
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, SHOWN));
      })
      .catch((error) => { if (!controller.signal.aborted) console.error("Recent sessions unavailable:", error); });
    return () => controller.abort();
  }, [botIds]);
  if (frontendOnly || !sessions.length) return null;
  const botById = new Map(bots.map((bot) => [bot.id, bot]));
  return html`<section class="home-recent" aria-label="Recent sessions">
    <div class="home-recent-head"><${ChatIcon} /><h2 class="home-recent-title">Recent sessions</h2></div>
    <ul class="home-recent-list">
      ${sessions.map((session) => {
        const title = String(session.title || botById.get(session.botId)?.name || "Untitled").trim() || "Untitled";
        return html`<li key=${session.id} class="home-recent-item">
          <button type="button" class="home-recent-row" aria-label=${"Open session: " + title} onClick=${() => onSession?.(session)}>
            <span class="home-recent-name" dir="auto">${title}</span>
            <span class="home-recent-time" dir="auto">${fmtAgo(session.updatedAt)}</span>
          </button>
        </li>`;
      })}
    </ul>
  </section>`;
}
