# Workflow card presentation — actual ownership

The original Floorplan card implementation has been moved from Board into
`cards.ts`, including SVG icon paths, original HTML and foreignObject
structure, measurement, sizes, footer/description rules and animation.
Workflow's reference-kind mapping also lives here.

`cards.css` contains the complete original card CSS, transferred byte-for-byte
from Board: all hover, selection, transition, shadows, color behavior, LOD and
responsive card rules remain intact. It is not a duplicate or a proxy.

`../../board/board.css` retains the original shared canvas, grid, viewport,
edge/ports, toolbars, color tokens and motion. The untouched
`../../board/viewer.html` remains the source reference.

Board owns neither cards implementation nor card CSS. The default `/board/`
loads only the Board engine and stylesheet. The opt-in
`/board/?preview=workflow` loads this card source and `cards.css` as a
separate feature, without changing Board's engine or running any tasks.
