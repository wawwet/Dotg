# Board — free canvas (Dotg)

Board is a **generic free canvas**, not a graph auto-layout engine.
Its six TypeScript files are the only interaction core: `board.ts`,
`viewport.ts`, `interaction.ts`, `layout.ts`, `connections.ts`,
and `navigation.ts`.

- **Position:** each BoardNode has optional `x` and `y` in world coordinates;
  absent values are the origin, never automatically distributed or snapped
- **Selection:** one click selects an element and shows one thin theme-gray outline
  with a single curved grip in its **bottom-right** corner — no multi-handle box
- **Movement:** dragging the selected element body updates its transform; link traces/ports follow
  without re-rendering every card; dropping commits its current coordinates
- **Resize:** dragging the selected element's only corner grip changes its
  width/height from the bottom-right while keeping the top-left anchored.
  Images, frames and feature-rendered cards use exactly the same controls;
  changes commit through `onResize(node, { width, height })`.
- **Pan/Zoom:** dragging empty space pans; wheel/pinch zoom preserve the view
- **Persistence:** Board stores moved coordinates only in its mounted graph;
  an optional `onMove(node, position)` callback lets the owner save through
  the existing Formation/Meta authority; Board never creates a parallel store
- **Link geometry:** `layout.ts` reads fixed positions and draws simple direct
  connection routes. It **does not move nodes** or invoke a layout algorithm

There is no ELK bundle, worker, CSS or runtime in the deployed Board. The
original `viewer.html` is retained intact as a reference; it includes the
historical upstream ELK implementation but is not part of the active page.

The default `/board/` route deliberately loads an **empty canvas**.
The shared four-button workspace dock (`../ui/dock.ts` and `../ui/dock.css`) uses the original Composer glass. Its Plus
menu contains Text, Image, Audio, Video, 3D Object, Style, Moodboard and Number.

The page's `web/ui/board/assets.js` supplies a native SVG/HTML presentation
adapter, **not another Board engine**. Text, number and color fields are real
editable browser controls. Image, audio, video and Moodboard accept actual files
from the device; media controls stay interactive. 3D Object accepts a real
.glb/.gltf file and links to the file, but **does not claim 3D rendering**
until an existing 3D runtime is connected. Every element shares Board selection,
move, resize and viewport controls.

For a Node backend with an unambiguous owning bot (`?bot=<botId>`, or
exactly one registered bot), file bytes are saved through the existing Library
upload API and media streams are served through Library file URLs. In the
Cloudflare Pages-only mode or with no determined bot, object URLs are temporary
and revoked when the page exits. **Board positions, text, number and color edits
are not yet stored durably**: these are the local session preview until a trusted
Formation/Meta board owner is connected. No parallel database, browser storage
or fabricated persisted media is introduced.

**One Board folder, multiple presentations.** The original Floorplan
card preset and its exact visual styling live alongside the core in
`cards.ts` and `cards.css`. They are optional views over the same
`BoardGraph` used by native images, frames and text; no workflow owner,
separate graph, step schema, queue or scheduler is created. The host may call
`setPresentation(adapter)` on the existing Board handle to switch appearance
without replacing its resource IDs, graph, selection or editing callbacks.

Meta/Library own the underlying content and identity; Synapse resolves
stable `@` references; Formation commits authorized resource changes.
The original `frames.ts` remains outside Board as the shared tool capability
coordinator. Historical workflow Meta resources remain in SQLite and can be
read through Synapse's read-only legacy provider; new workflow mutations are
not created through a separate owner. Port links remain ordinary Meta Links.

The optional `cards.js` and `cards.css` are compiled into the same Board
UI directory. The free `/board/` page is still empty by default and does
not automatically mount the optional card view or insert demo nodes.
The original Floorplan `viewer.html` remains a reference and its card
style values have not been redesigned.

Use `npm run board:check` and `npm run board:build` for Node; the
Cloudflare Pages build compiles the same checked TypeScript. Both builders
retire stale ELK assets. Floorplan's original MIT `LICENSE` is preserved.
