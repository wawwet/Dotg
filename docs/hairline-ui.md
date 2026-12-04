# DotG UI

The application browser source is `ui/` at the repository root. `web/src/`
owns the HTTP server, APIs, bot routing and Sessions. Deployment remains
static on Cloudflare Pages when there is no connected backend.

- `ui/entry.tsx` mounts React. `ui/main.js` retains the existing navigation and
  application logic. The same React runtime renders both the new TSX and
  existing HTM-based screens; there is no Preact runtime or Next.js server.
- `ui/design/hairline/` contains the app-wide visual tokens and Home styles.
  Buttons, dialogs, navigation and other existing surfaces use the same
  styling while retaining their behavior. `ui/components/hairline/` contains
  the React TSX Home and original Hairline assembly.
- `ui/build.mjs` compiles the browser entrypoints and one shared React bundle.
  The local server and Pages serve the same module paths. Private bots use a
  self-contained copy inside the existing iframe sandbox. No external CDN,
  analytics or sponsor scripts were copied.
- The Board stays headless. No Board screen was added.

The reference is [Hairline at 034f4bf](https://github.com/lucasmarkes/hairline/tree/034f4bf9902c6adcf3cf39d82f85e6010cb4e094/apps/site).
Its MIT license is retained in `ui/components/hairline/license.txt`.
Locally hosted Geist and Instrument Serif carry their OFL notices in
`ui/assets/hairline/`.

Checks: `npm run typecheck`, `npm run typecheck:ui`,
`npm run test:pages`, and `npm run web:build`.
