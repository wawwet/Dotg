# Boards API

Board is a headless spatial module in `src/board/`. It has no UI, shell page,
browser assets, or build step. The trusted DotG backend serves its JSON API at
`/amb/api/boards` using the existing web authorization boundary.

| Endpoint | Purpose |
| --- | --- |
| `GET /boards` | List persisted boards. |
| `POST /boards` | Create a board with `{ name, botId }`. |
| `GET /boards/mentions?bot=…&q=…` | Discover Synapse references available to the bot. |
| `GET /boards/:id` | Fetch the board, placements, and revision. |
| `POST /boards/:id/place` | Place a shared Library Unit with `{ revision, unitId, bounds }`. |
| `POST /boards/:id/text` | Create a shared text element with `{ revision, botId, bounds, text, mentions }`. Edit with `elementId` and `assetRevision` instead of `bounds`. |
| `POST /boards/:id/move` | Move one or more placements with `{ revision, elements: [{ id, x, y }] }`. |
| `POST /boards/:id/run` | Submit `{ revision, botId, selected, prompt }` and return the confirmed result on the board. |

All endpoint paths in the table are relative to `/amb/api`. Placement bounds
are `{ x, y, width, height }`; `selected` contains placement IDs. Positions
belong to a Board. Text and pictures remain their original Library Units,
so multiple boards can refer to the same resource without a copy. Writes
check revisions, and selected mentions must resolve through Synapse.

Moving things does not start a session or create execution bindings. An
explicit run sends at most ten selected elements through the existing
Session and bot runtime. A vision-capable model can receive up to four
selected raster images within the 10 MiB request budget. Confirmed results
are also retained in that work's chat. The initial version retains the
same bot for subsequent runs on that work.

Verify with `npm test -- test/board.e2e.test.ts`. It exercises the real HTTP
and chat paths against a local mock model and verifies that Board browser
assets are not served.
