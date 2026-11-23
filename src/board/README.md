# Board

Lightweight, typed Floorplan-style board presentation for Dotg. Original reference:
https://github.com/haydenschmitty/floorplan, release 0.11.0, upstream commit
94f81b463b7617e06d873ac71323ce71644c8399.

The source files in this directory are **genuine strict TypeScript**, not JavaScript
fragments with renamed extensions. Every board module has its own explicit
imports, exports and data contracts. TypeScript error suppression is not
allowed. The build validates with the TypeScript compiler before bundling.

## Seven authoritative modules

- `board.ts` — typed graph data/entry point, DOM stage, async render lifecycle
- `viewport.ts` — DOM camera adapter using Dotg's existing workspace viewport math
- `cards.ts` — safe SVG foreignObject card renderer and selection feedback
- `connections.ts` — SVG connection paths and highlight state
- `interaction.ts` — wheel, pointer, drag threshold and two-finger gestures
- `layout.ts` — typed ELK integration with lightweight fallback
- `navigation.ts` — nested graph drill-down, breadcrumbs and visible projection

The implementation uses one SVG stage, one graph input and CSS transforms for
pan/zoom. ELK recalculates only when the graph or its visible scope changes.
No iframe, React runtime, duplicate Meta store, independent Synapse graph,
or replacement for Codraw is introduced.

The `src/workspace/board/viewport.ts` module remains the **single authority**
for world/screen transforms, pan, zoom and pinch math. This board imports it.

The viewer template `viewer.html` retains the Floorplan upstream theme and
styles as a reference. Its runtime script is generated from the TypeScript
sources by `scripts/build-board.mjs`; do not hand-edit the generated script.
The generated viewer expects the upstream `__FLOORPLAN_DATA__` and
`__ELK_SCRIPT__` build placeholders to be filled before opening it.
`fromFloorplan()` converts old graph data into generic board nodes/links.
This only ports the **board** experience; Floorplan's agent, scan, ask,
blueprint, inspection/search and export tools are intentionally not ported.
The existing Dotg session board is not replaced in this commit.

## Commands

- `npm run board:check` — strict TS checking and in-memory browser bundle validation
- `npm run board:build` — typecheck, compile and insert a single browser script into the viewer template
- `npm run typecheck` — project-wide TypeScript validation
- `npm test -- test/board-vendored-runtime.test.js` — board compiler and bundle tests

The root `build` and `web:build` commands automatically generate the
browser runtime before building.

## Vendored licenses

- `LICENSE` — Floorplan (MIT)
- `vendor/elkjs-LICENSE.md` — ELK.js third-party license

Keep both with derived sources.
