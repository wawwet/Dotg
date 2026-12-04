# Board Workspace API

A Board is a workspace for text, shared resources, and bot work. The headless
module in `src/board/` stores ordered references. Optional view positions are
stored separately on each board, never on the shared resource. The `#/board`
route projects the workspace onto a browser Canvas 2D, for free movement and
navigation rather than drawing. Double-tap or double-click an empty spot to start writing at that point.
The faint `text` hint disappears as soon as you type. A second tap pair on
existing text opens it in place, without a card. Tap an empty spot or
use Ctrl/Cmd+Enter to save; Escape cancels. The Node build
can pick shared Library items and Synapse mentions. Static Pages has a clearly
labelled local scratch workspace for notes and positions, not a live Library.

The trusted DotG backend serves the JSON API at `/amb/api/boards` using the
existing web authorization boundary.

| Endpoint | Purpose |
| --- | --- |
| `GET /boards` | List persisted boards. |
| `POST /boards` | Create a board with `{ name, botId }`. |
| `GET /boards/mentions?bot=…&q=…` | Discover Synapse references available to the bot. |
| `GET /boards/:id` | Fetch the board, its ordered elements, view positions, and revision. |
| `POST /boards/:id/elements` | Add a shared Library Unit with `{ revision, unitId, position? }`. |
| `POST /boards/:id/text` | Create text with `{ revision, botId, text, mentions, position? }`. Include `elementId` and `assetRevision` to edit. |
| `POST /boards/:id/position` | Move one element freely with `{ revision, elementId, position: { x, y } }`. |
| `POST /boards/:id/reorder` | Set the order with `{ revision, order }`, listing each current element ID exactly once. |
| `POST /boards/:id/run` | Submit `{ revision, botId, selected, prompt }` and append the confirmed result. |

Endpoint paths are relative to `/amb/api`. Each element has its own ID and
references a Library Unit, so multiple boards can refer to the same text,
images, or files without copying them. Writes check revisions. The former
`/place` and coordinate-based `/move` routes are replaced by `/elements` and
`/reorder`. For old records, the API preserves the element IDs, resources, and
stored order, but does not expose the old bounds or rewrite legacy metadata.

Adding or reordering entries does not start a session. A run sends at most ten
selected elements through the existing Session and bot runtime. A
vision-capable model can receive up to four selected raster images within the
10 MiB request budget. Confirmed results are also retained in that work's chat.
The initial version retains the same bot for subsequent runs on that work.

Verify with `npm test -- test/board.e2e.test.ts`. It exercises the real HTTP
and chat paths against a local mock model, including saved positions and
the separation between view positions and workspace elements.
