# Board — workspace Floorplan core for Dotg

Source of truth: `viewer.html`, the original Floorplan 0.11.0 viewer
(upstream commit `94f81b463b7617e06d873ac71323ce71644c8399`).
The original source and CSS are retained as the reference; the six strict
TypeScript files below port the board's geometry and interactive presentation.

## Six Board TypeScript source modules

- `board.ts`: project/file/route/symbol hierarchy, original SVG stage and render lifecycle
- `viewport.ts`: original `{x,y,k}` transforms, fit, wheel-zoom anchors, pinch and framing
- `connections.ts`: original `roundedPath`, strokes, port circles and flow overlays
- `interaction.ts`: original pointer lifecycle, 4px drag threshold, two-finger pan/pinch
- `layout.ts`: original ELK layered configuration; receives measured card sizes from an injected presentation
- `navigation.ts`: graph projection, outside connectors, hierarchy, hash navigation

Only local imports between these files are allowed. There is **no dependency**
on the retired workspace-board engine, no custom fallback layout, no second graph
persistence engine, no iframe, and no React inside this board. The retired workspace-board engine was removed; this is the relocated typed Board implementation, not that engine. The typed board remains independent.

The original viewer uses one SVG layer with CSS transform to pan and zoom,
ELK for changes of visible graph scope, and HTML cards in SVG `foreignObject`.
The typed renderer follows those same mechanisms. Upstream's analyzer, agent
workflow, Ask UI, flows, full inspector and extension system are outside this
board-only extraction; don't treat the port as those features' replacement.

## Stylesheet

`board.css` is the **board-only** styling extracted from the original
`viewer.html`: dark/light tokens, SVG stage, connection traces, ports,
selection, zoom, LOD, original SVG icons, mouse-only 420ms tooltips,
context menus, keyboard navigation, responsive description folding and motion.
The original full card renderer and CSS are now owned by `../workflow/ui/cards.ts`
and `../workflow/ui/cards.css`. Board imports neither. The optional Workflow
card CSS and the original Board CSS remain scoped to the `.dotg-board` host. The normal module entry `board.ts` imports the board stylesheet;
`scripts/build-board.mjs` injects it exactly once into the standalone generated
script without an extra network request. The upstream HTML stays as a source
reference until its template-dependent build path is removed.

## Reference calculations

All source ranges below refer to the preserved `viewer.html`:

- Lines 1000–1005: `SIZES`, `NOTE_H`, `FOOT_H`, `TITLE2_H`, `GUTTER`
- Lines 1090–1119: ELK children and options
- Lines 1123–1136, 1170–1205: curved connections and original SVG node construction
- Lines 1333–1430: zoom range `0.08–2.5`, fit, pan, wheel, pinch
- Lines 1433–1527: navigation, hashes, selected element framing
- Lines 780–995: original hierarchical view projection and connector rules

## Build and verification

`viewer.html` is never overwritten by the TypeScript build.
`npm run board:build` strictly typechecks six Board source files plus Workflow card source and
writes `viewer.generated.html` (one generated browser script, no dynamic imports).
`npm run board:check` verifies types and compilation without writing.
The root build commands run the builder automatically.

`npx vitest run test/board-vendored-runtime.test.js test/board-typed-core.test.ts`
checks the architecture, reference formulas and generated JS syntax.
These tests are not a substitute for browser performance/visual parity tests.

## Licenses

Floorplan: `LICENSE` (MIT). ELK.js: `vendor/elkjs-LICENSE.md`.
Keep both while deriving this board.

## Browser preview

Both Dotg Cloudflare Pages and the authenticated Node server expose `/board/` as a standalone interactive
preview of these six Board modules. It uses `board.css` and the vendored
ELK engine from this directory, **not** a new rendering engine, iframe, or
session graph. The default `/board/` is an empty, generic Board. `?preview=workflow` loads
Workflow-owned cards and their CSS for an explicit visual-only reference preview.
It is not synchronized with a Synapse conversation. The retired session board is gone; session data remains owned by Session and Meta. The web build emits native JS modules into
`/amb/static/board/engine/` and uses no `viewer.html` input for that page.

The `/board/` page uses the original board-stage layout and SVG buttons from
`viewer.html`, not a separate invented preview header. The Workflow preview demonstrates the original visual style; it does not
claim to reproduce the full Floorplan AI/Ask/Flows/Inspector application.
