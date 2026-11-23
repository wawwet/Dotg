# Workflow card UI — independent feature

`cards.ts` owns the complete original Floorplan card renderer (HTML/SVG,
icons, `foreignObject`, measurements, title/description and animation).
`cards.css` holds the original complete card styles byte-for-byte,
transferred from Board without replacement.

`../../board/board.css` supplies the unchanged shared canvas, zoom,
grid, ports, connections and color tokens. The untouched
`../../board/viewer.html` is retained solely as reference.

There is **no standalone Workflow page**, no mandatory card rendering on
`/board/`, and no Workflow CSS inside Board. When tools are enabled later,
the host mounts `workflowPresentation` with a Workflow graph on the
existing free Board. Node positions are not arranged automatically.
