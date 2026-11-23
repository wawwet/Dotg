# Workflow card presentation — reference parity

The Workflow card presentation **uses** the complete original Board styles,
without copying, replacing or adding any CSS declarations:

- `../../board/board.css`: original host, dark/light tokens, SVG stage,
  connection traces and ports, zoom, menus, tooltips, selection and motion
- `../../board/cards.css`: the entire original Floorplan card rule section
  previously extracted unchanged from `board.css`
- `../../board/viewer.html`: the upstream visual reference and SVG hierarchy

`cards.ts` delegates sizing, text measurement, HTML markup, SVG icons and
rendering to the original `floorplanPresentation`. It only maps Workflow step
kinds onto **existing** Floorplan visual icons and color tokens. The semantic
Workflow step kinds remain unchanged in Meta and Synapse.

The Board page loads **both full stylesheets**, so it presents Workflow cards
with the exact original padding, dimensions, shadows, hover, selected states,
animations, breakpoints and layout. There is deliberately **no**
`workflow/ui/cards.css`: such a copy would create a competing visual authority.

For a static visual review before enabling real execution, load:
`/board/?preview=workflow`. It uses the same Board engine and CSS and labels
itself as a visual-only preview. It does not represent live execution.
