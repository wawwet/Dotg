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
