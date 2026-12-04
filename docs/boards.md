# Boards

Open **Boards** in the web sidebar, or navigate to `#/boards` in the DotG
web app. Name a board, then double-click an empty place to write, or select
**Text** and choose a position. Inside text, type `@` to pick a Synapse
reference available to the selected bot. A mention does not send a request.

- **Image** uploads through the shared Library. **Library** places an existing
  resource without duplicating it. Images can also be dropped onto the canvas.
- Drag any element to move it. Drag from empty space to select with a marquee,
  or Shift-click to add and remove individual items. Drag selected items
  together to retain their spacing. Use **Pan** or the middle mouse button
  for navigation, and the zoom controls to change the view.
- Select up to ten elements and submit an explicit request. The normal bot
  runtime receives their verified Synapse references and selected text.
  Vision-capable models also receive up to four selected raster images within
  the runtime's 10 MiB budget. The reply is placed to the right of the
  selection and remains in the same work's chat. Shared Library files delivered
  by the runtime can be placed next to the text result.

`src/board/` owns placement. A Board is a user-owned Meta-backed Library
asset containing positions and references. A text element is a separate
Library asset reused by identity, not a copy of text in the layout. Board
and text writes check their respective revisions. Opening or moving
elements does not create a chat. The first run uses the existing Session and
chat machinery and associates that work with the board. This first version
keeps the same bot for subsequent runs in that work. No execution bindings
are inferred from visual position, and Board is not a workflow runner.

The runtime is required to save and run boards. The Pages-only build serves
the interface, not a simulated backend.

Run `npm test -- test/board.e2e.test.ts` for coverage of the actual HTTP
and chat path. This test uses a local mock model, with no remote model calls.
