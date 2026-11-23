# Board

Vendored from Floorplan (https://github.com/haydenschmitty/floorplan), release 0.11.0,
upstream commit 94f81b463b7617e06d873ac71323ce71644c8399. MIT License, see LICENSE.
Keep LICENSE and vendor/elkjs-LICENSE.md with any derived use.

Imported as the foundation for Dotg's board: zoom/pan, selection, search, groups,
inspector, light/dark CSS. Not wired into Dotg yet; the existing board is untouched.

## Files

- viewer.html: the board page template (upstream skills/floorplan/assets/viewer.html)
- graph-query.js: graph query helpers the viewer calls at runtime (assets/graph-query.js)
- vendor/elk.bundled.js: ELK layout engine, required by viewer.html (assets/vendor/)
- vendor/elkjs-LICENSE.md: elkjs license
- ui/05-theme.js: the theme toggle button, Auto/Light/Dark (assets/ui/05-theme.js).
  Self-contained: talks to the viewer only through window.Floorplan and
  window.floorplanTheme, both defined by viewer.html itself.
- logo.png, favicon.png: assets referenced by viewer.html placeholders

viewer.html is a build template. Upstream scripts/build.mjs inlines data and assets at
these placeholders: __FLOORPLAN_DATA__ (graph JSON), __ELK_SCRIPT__
(vendor/elk.bundled.js), __GRAPH_QUERY__ (graph-query.js), __FONTS__,
__UI_EXTENSIONS__, __FLOORPLAN_TITLE__, __FLOORPLAN_LOGO__, __FLOORPLAN_FAVICON__.

## Deliberately not imported (upstream paths, can be added later)

- assets/vendor/fonts/ (Inter, JetBrains Mono): the viewer falls back to system fonts
- assets/ui/*.js other than 05-theme.js: optional extensions (blueprint, glossary,
  health, recent work, screens, tour, cloud, export)
- scripts/, assets/serve.mjs, assets/page-safety.mjs, assets/query-cli.mjs: scanner,
  build, and ask-server pipeline

## Internal board source (7 files)

The original browser runtime has been separated into seven `.ts` files directly under `src/board/`:

- `board.ts` — bootstrapping, common graph/view helpers, UI chrome, panel and extension API;
- `connections.ts` — connection aggregation and visible graph projection;
- `cards.ts` — card markup, metadata, and sizing;
- `layout.ts` — ELK layout, SVG drawing, edges, hover/tooltip and menus;
- `viewport.ts` — SVG transform, pan, wheel zoom, two-finger pinch and fit;
- `navigation.ts` — history/hash, drill-down and centering;
- `interaction.ts` — selection and connection highlighting.

**Important:** These seven TypeScript files are build-time source slices of one original
closure, not separately executable browser modules. They intentionally keep
upstream JavaScript syntax and use a file-local `// @ts-nocheck` while the
vendored code is migrated; renaming does not introduce static type coverage.
The assembler strips this compiler directive and leaves the delivered
JavaScript byte-for-byte identical. This avoids changing behavior or adding
bundled code merely to change filenames. The single-IIFE approach
intentionally preserves the original lexical scope, runtime ordering, bundling
behavior, rendering model and number of browser requests. `board.ts` contains
the `/*__BOARD_MODULES__*/` insertion marker; the six focused slices are
inserted in the order listed in `scripts/build-board.mjs`. Do not load the
slices with separate script tags.

Run `npm run board:build` after modifying a source file, and
`npm run board:check` to verify that the generated `viewer.html` is current.
`npm test -- --run test/board-vendored-runtime.test.js` validates assembly and
script syntax. This change does **not** replace or hook up the existing
`web/ui/screens/board.js` / `src/workspace/board/` board, nor introduce a
separate state engine or iframe. Synapse and Codraw remain untouched.
