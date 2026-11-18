# Dotg Cloudflare Pages — visual preview

This is **the actual application UI from `../ui/`**, not the Astro marketing site in `../site/`.
It is built as native browser modules with the same paths and styles as the desktop/local web UI.

## Connect from Cloudflare dashboard

1. Open **Workers & Pages → Create application → Pages → Connect to Git**.
2. Authorize the GitHub app for the private organization repository `wawwet/Dotg`.
3. Select the `main` branch and set:
   - **Root directory:** `cloudflare-preview`
   - **Framework preset:** None
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Node.js version:** 22 (set `NODE_VERSION=22` if needed)
4. Deploy. Cloudflare will generate the actual `*.pages.dev` URL after the project is created.

## Boundaries

- This preview renders the real Preact/htm UI, CSS, icons and local assets.
- `/amb/api/*` is a **synthetic, GET-only** Pages Function. Write requests return HTTP 403.
- No live agents, model providers, private keys, account credentials, messaging, Electron or local files are accessible.
- Only use the preview for visual inspection, navigation, screen size checks and theme/layout review.
- It is not a working multiuser app or a deployed version of `src/web/server.ts`.
- Cloudflare Pages URLs are publicly reachable by default. Use **Cloudflare Access** to restrict access if this preview is private.
- Keep `ui/`, `src/`, `electron/` and `site/` unchanged. Build files are generated under `cloudflare-preview/dist/`.

### Local build (Node.js >=22.13)

```sh
cd cloudflare-preview
npm install
npm run build
```

Deploy the `dist/` output **with Pages Functions enabled**, rather than direct static upload, so the mock API is present. Do not point Cloudflare at the repository root's `npm run build`, which builds the Node application instead of this preview.
