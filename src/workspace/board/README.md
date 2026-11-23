# Board — free canvas (Dotg)

Board is a **generic free canvas**, not a graph auto-layout engine.
Its six TypeScript files are the only core: `board.ts`,
`viewport.ts`, `interaction.ts`, `layout.ts`, `connections.ts`,
and `navigation.ts`.

- **Position:** each BoardNode has optional `x` and `y` in world coordinates;
  absent values are the origin, never automatically distributed or snapped
- **Selection:** one click selects an element and shows one thin yellow outline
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
The four-button navigation toolbar uses the shared Composer glass. Its Plus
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

Workflow remains an optional feature with its own cards and CSS under
`src/workspace/workflow/ui/`, not a second page or engine. Workflow tools
can inject their presentation and graph into Board later. No tools, agent
placement rules, or durable position storage are claimed by this change.

The original full `board.css` and Workflow `cards.css` values were not
replaced or recreated. The base page imports only the Board stylesheet;
Workflow's cards are packaged separately.

Use `npm run board:check` and `npm run board:build` for Node; the
Cloudflare Pages build compiles the same checked TypeScript. Both builders
retire stale ELK assets. Floorplan's original MIT `LICENSE` is preserved.
