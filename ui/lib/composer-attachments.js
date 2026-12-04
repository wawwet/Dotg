// Shared authenticated Composer attachment transport. The existing bot endpoint
// stores files under the bot's workspace; both the Command Picker and Discover
// references use this exact route and its 10 MB limit.
import { getLang } from "./i18n.js";
import { frontendOnly } from "./runtime.js";

export const MAX_COMPOSER_FILE_BYTES = 10 * 1024 * 1024;

export async function uploadComposerAttachment(botId, file) {
  if (!botId || frontendOnly) throw new Error("Connect the Dotg backend and a bot to attach files.");
  if (!file || !file.size || file.size > MAX_COMPOSER_FILE_BYTES)
    throw new Error("Each file must be 1 byte to 10 MB: " + (file?.name || "attachment"));
  const res = await fetch("/amb/api/bots/" + encodeURIComponent(botId) +
    "/chat/attachments?name=" + encodeURIComponent(file.name), {
    method: "POST",
    headers: { "content-type": "application/octet-stream", "x-amb-lang": getLang() },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Unable to attach " + file.name);
  if (typeof data.path !== "string" || !data.path.startsWith("inbox/uploads/")) throw new Error("Invalid attachment response");
  return data;
}
