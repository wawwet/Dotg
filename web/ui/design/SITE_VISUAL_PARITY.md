# Site ↔ Application visual parity

Sources of the design values:
- `site/src/styles/tokens.css` — website palette, two glass surfaces, glass highlight/edge, noise grain, dark and light contrast, lime/dark-ink primary actions.
- `site/src/styles/components.css` — layered secondary controls and glass popovers/cards.

Applied in the original UI:
- `web/ui/design/tokens/site-visual.css` maps **verified site values** to existing application semantic tokens. It loads after `semantic.css` via `design/index.css`.
- `design/components/glass.css`, `popover.css`, `sheet.css`, `button.css` and existing `web/ui/css/chat.css` reuse the grain/highlight/glass-ring material.
- No site CSS selectors, Astro components, JavaScript, or browser assets are imported into the application. The original `ChatScreen`, `Composer`, Sidebar, settings and native server logic are not replaced.
- Typography, grid/desktop/mobile breakpoints, spacing, control sizes, original icon set, animation durations, accessibility rules, local themes, and preference management are unchanged.
- `data-glass="off"` keeps solid materials and disables noise; local `data-theme` scopes still work.
- Website values not suitable for a workspace (marketing hero layout, responsive section sizes, giant typography, decorative glows, footer/nav, global resets) stay in `site/`.

Keep the two systems visually aligned by updating the mapped values whenever `site/src/styles/tokens.css` changes. Never import the whole site stylesheet into the app because identical class names (such as `.btn`, `.menu`, `.card`) mean different things there.
