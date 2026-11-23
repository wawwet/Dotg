import { getLang } from "./i18n.js";
import { uploadLibraryFileTransport } from "./library-transport.js";

export { MAX_LIBRARY_UPLOAD_BYTES, libraryFileUrl } from "./library-transport.js";

/** Regular app preserves its language preference; transport is also Board-safe. */
export async function uploadLibraryFile(botId, file) {
  return uploadLibraryFileTransport(botId, file, getLang());
}
