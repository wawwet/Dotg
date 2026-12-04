import { api } from "./api.js";

// One reader for saved-session pages, shared by the sidebar list and the Home "Recent sessions" section.
// order "recent" returns the newest sessions first (each carries updatedAt in ms) and has no cursor.
export function fetchSessionsPage(bot, { limit = 100, cursor, order, signal } = {}) {
  let url = "/sessions?bot=" + encodeURIComponent(bot) + "&limit=" + limit;
  if (cursor) url += "&cursor=" + encodeURIComponent(cursor);
  if (order) url += "&order=" + encodeURIComponent(order);
  return api(url, signal ? { signal } : undefined);
}
