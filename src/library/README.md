# Dotg Library

A single catalog for file-backed and non-file assets (2D/3D frames, scenes, UI, media). This is not a second media database, runtime or replacement filesystem.

## Ownership
- `src/meta/` owns the existing SQLite Store and canonical Unit/Link graph.
- `src/library/Library.ts` continues to index real files in `library_files` **inside the same SQLite connection**.
- Non-file assets are standard Meta Units with the versioned `library-asset` Facet (`Asset.ts`). Their `dotg-resource` owner is `library`, and their stable Unit ID is their Library asset ID; no `FrameAsset`, `SceneAsset`, duplicate graph or separate catalog table.
- `kind` and `properties` are open-ended JSON data: a `frame` can describe Canvas2D, SVG, Three.js, React or a later runtime, but Library never runs code or owns the renderer.
- `src/synapse/` assigns stable owner-scoped reference IDs and records only verified links.
- Actual bytes remain in `dataDir/workspaces/<botId>/media/`, `inbox/`, and `inbox/uploads/`, as before.
- `src/composition/media/` continues to generate media and notifies the catalog once a real file has been saved.

## Unified API

- `library.createAsset(botId, { name, kind, properties, capabilities, sourceUnitId? })` creates a non-file asset as a validated Meta Unit; optional source references are owner-authorized and recorded as real Synapse `references` Links.
- `library.getAsset(id, botId?)` and `library.listAssets(query)` return the same shape for file assets and Meta-backed assets. The `storage` discriminator distinguishes `file` (real file stream) from `meta` (declarative resource; never a fake downloadable file).
- `updateAsset(..., expectedRevision)` performs Meta revision-checked updates; favorite and folder edits also work on generic assets. Asset kind and owner identity are immutable.
- `library.list()`, `get()`, `index()` and the agent's existing workspace-file search remain compatible with previous callers.
- A Frame is a generic asset kind, **not** a workspace placement. Board instances will later reference its Unit ID; source code and runtime state stay with their true owner.

## Web
- `#/library` is a dedicated page opened via the existing Files item in the sidebar.
- `GET /amb/api/library` lists both file and non-file assets using the existing filters and pagination. `kind` accepts any validated generic kind.
- `POST /amb/api/library/assets?bot=<botId>` creates a non-file asset with JSON `{name, kind, properties?, capabilities?, sourceUnitId?}`.
- `GET /amb/api/library/assets/<unitId>?bot=<botId>` reads it. `PATCH` updates `name`, `properties`, `capabilities`, `favorite`, `folderId`, with required `expectedRevision`; source and type cannot silently change.
- Meta-backed assets can use the existing favorite/folder routes. Only file-backed assets expose `/file` streaming.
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

## Boundary guarantees

- Every external source reference is resolved through its own Synapse ResourceProvider before a Link is created or returned. Graph links never grant access.
- Files are never copied on placement or indexing. Source code is not stored or executed in Meta properties; use a verified existing file or other owner-backed reference.
- This phase provides persisted asset records, API access and generic Library presentation. Rendering or editing a Three.js/React/Canvas2D Frame requires a later Workspace/Frame host; the Library does not attempt to implement that host.
