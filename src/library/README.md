# Dotg Library

A single, user-facing catalog of real assets, not a second media database or a replacement file system.

## Ownership
- `src/meta/` owns the existing SQLite Store and canonical Unit/Link graph.
- `src/library/Library.ts` indexes the files' names, types, sizes, timestamps, and favorites **inside the same SQLite connection** (`library_files`).
- `src/synapse/` assigns stable owner-scoped reference IDs and records only verified links.
- Actual bytes remain in `dataDir/workspaces/<botId>/media/`, `inbox/`, and `inbox/uploads/`, as before.
- `src/tools/media/` continues to generate media and notifies the catalog once a real file has been saved.

## Web
- `#/library` is a dedicated page opened via the existing Files item in the sidebar.
- `GET /amb/api/library` accepts `bot`, `kind`, `q`, `limit`, `offset`.
- `POST /amb/api/library/upload?bot=<botId>&name=<name>` accepts `application/octet-stream`, streams at most 200 MiB into the existing owner's uploads directory, and registers the result.
- `GET /amb/api/library/<id>/file` supports secure inline images/PDF and range-capable audio/video playback. Add `download=1` to save.
- `PUT /amb/api/library/<id>/favorite` accepts `{"favorite": true|false}`.

Existing web admission gates still apply: the agent sandbox cannot call these browser routes. Do not expose arbitrary absolute paths, read private host data, follow symlinks, or silently share another bot's workspace with agents.

The page is deliberately a minimal **functional** presentation until the user provides its visual reference. Cloudflare Pages alone is frontend-only; the personal Dotg Node backend provides actual file storage and SQLite.

## Folder organization

The Library content page has a reference-matched folder grid and 178px asset tiles. Folders are real logical collections stored in `library_folders` and `library_folder_items` in the **existing** Meta SQLite Store. The folder never becomes an alternate source of asset identity or file bytes.

- `GET /amb/api/library/folders` lists real folders; `POST` creates one.
- `PATCH /amb/api/library/folders/:id` renames; `DELETE` releases assets to the root **without deleting any files**.
- `PUT /amb/api/library/folders/:id/favorite` saves folder favorites.
- `PUT /amb/api/library/:assetId/folder` moves a file between virtual folders, or returns it to the root with `{"folderId":null}`.
- `GET /amb/api/library?folder=` shows root files; `?folder=<id>` shows files in a particular folder. Without `folder`, existing clients still see all files.

Native drag-and-drop moves a real Library file into a folder. It never moves or copies bytes, changes the file owner, or changes the Synapse Unit ID. Folder icon, hover-selection, action button, and thumbnail tile presentation remain isolated in `web/ui/components/library-content.js` so the design can be refined without touching Meta.
