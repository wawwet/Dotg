import { getLang } from "./i18n.js";
import { frontendOnly } from "./runtime.js";
export const MAX_LIBRARY_UPLOAD_BYTES = 200 * 1024 * 1024;
export const libraryFileUrl = (id, download = false) =>
  "/amb/api/library/" + encodeURIComponent(id) + "/file" + (download ? "?download=1" : "");
export async function uploadLibraryFile(botId, file) {
  if (frontendOnly) throw new Error("Connect the Dotg backend to upload files.");
  if (!botId) throw new Error("Choose a bot for this upload.");
  if (!file || !Number.isFinite(file.size) || file.size < 0 || file.size > MAX_LIBRARY_UPLOAD_BYTES) throw new Error("File exceeds 200 MiB.");
  const url = "/amb/api/library/upload?bot=" + encodeURIComponent(botId) + "&name=" + encodeURIComponent(file.name);
  const response = await fetch(url, { method: "POST",
    headers: { "content-type": "application/octet-stream", "x-amb-lang": getLang() }, body: file });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Upload failed");
  return data.item;
}
