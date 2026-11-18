/**
 * Read-only, synthetic responses for the Cloudflare Pages visual preview.
 * NEVER connect this route to a real agent, API key, account or filesystem.
 */
const BOT = {
  id: "dotg-preview",
  name: "Dotg Preview",
  origin: "local",
  defaultModel: "preview/visual-only",
  systemPrompt: "",
  settings: { permission: "read" },
  createdAt: 0,
  updatedAt: 0,
};
const EMPTY = {
  bots: [], groups: [], models: [], apps: [], connected: [],
  channels: [], accounts: [], connections: [], conversations: [],
  approvals: [], messages: [], tasks: [], rules: [], routines: [],
  skills: [], items: [], templates: [], results: [], entries: [],
};

function payload(path) {
  if (path === "/modelflare") {
    return { mode: "external", connected: true, official: false, setupRequired: false, keyTail: "", baseUrl: "", gateway: "" };
  }
  if (path === "/status") return { version: "preview", platform: "web", desktop: false };
  if (path === "/update") return { supported: false, available: false };
  if (path === "/settings") {
    return { lang: "en", desktop: false, defaultModel: "preview/visual-only", imageModel: "", videoModel: "" };
  }
  if (path === "/bots") return { bots: [BOT] };
  if (path === "/groups") return { groups: [] };
  if (path === "/models") return { models: ["preview/visual-only"], error: "" };
  if (path === "/catalog") return { bots: [] };
  if (path === "/account") return { state: "unavailable", profileState: "ready" };
  if (path === "/whats-new") return { show: false };
  if (path === "/guide") {
    return { owner: "dotg-preview", done: [], seen: [], hidden: true, welcomeAvailable: false, channel: "" };
  }
  if (path === "/agent") {
    return { hosts: {}, busy: [], background: {}, attention: 0, needs: {}, cuBlocked: [], appsAttention: false };
  }
  if (path === "/bots/dotg-preview/chat") {
    return {
      conversationId: "dotg-preview:web:console",
      model: "preview/visual-only",
      canOpen: false,
      messages: [{
        id: 1,
        role: "assistant",
        content: "Welcome to the Dotg visual preview. The layout is real; messages, models and agent actions are disabled in this preview.",
        createdAt: Date.now() - 60000,
      }],
      installs: [], live: [], dividers: [], pending: [],
    };
  }
  if (path === "/bots/dotg-preview/settings") return { settings: BOT.settings };
  if (path === "/bots/dotg-preview") return { bot: BOT };
  if (path === "/conversations") return { conversations: [] };
  if (path === "/approvals") return { approvals: [] };
  if (path === "/computer-use/relaunch-drafts") return { drafts: [] };
  if (path === "/about-me") return { notes: [], items: [] };
  if (path === "/channel-accounts") return { accounts: [] };
  if (path === "/apps") return { apps: [], connected: [], catalog: [] };
  if (path === "/tasks") return { tasks: [] };
  if (path === "/routines") return { routines: [] };
  if (path === "/rules") return { rules: [] };
  if (path === "/skills") return { skills: [] };
  if (path.startsWith("/bots/") && path.endsWith("/memory")) return { memory: [], items: [] };
  if (path.startsWith("/bots/") && path.endsWith("/chat")) return { messages: [], installs: [], live: [], pending: [], dividers: [] };
  if (path.startsWith("/conversations/") && path.endsWith("/messages")) return { messages: [], next: null };
  return { ...EMPTY };
}

export function onRequest({ request }) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (request.method !== "GET") {
    return new Response(JSON.stringify({ error: "Visual preview only: actions are disabled." }), { status: 403, headers });
  }
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/amb\/api/, "");
  return new Response(JSON.stringify(payload(path)), { status: 200, headers });
}
