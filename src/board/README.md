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
