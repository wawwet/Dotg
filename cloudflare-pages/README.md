# Dotg — Cloudflare Pages (full web frontend)

**Production web frontend of Dotg**, not a mock, demo, or separate preview.

Cloudflare Pages hosts `ui/` exactly as served by `src/web/server.ts`. An advanced-mode Pages Worker forwards all application routes to the **real running Dotg server**. The app's browser-side UI, API paths and chat SSE use the same origin.

## Cloudflare Pages Git build

- GitHub repository: `wawwet/Dotg`
- Branch: `main`
- Root directory: `cloudflare-pages`
- Framework: `None`
- Build command: `npm run build`
- Build output directory: `dist`
- Node: `22` (`NODE_VERSION=22`)

## Required production environment variable

`DOTG_ORIGIN_URL=https://your-real-dotg-node-backend.example.com`

The origin must run the actual `src/main.ts` / `src/web/server.ts` process with a persistent `AMB_DATA_DIR`. It must be reachable over HTTPS from Cloudflare; the variable must NOT point to the Pages URL. Without a real running backend, the Pages site reports **HTTP 503** instead of displaying a fake application.

The existing server can be deployed with the root `Dockerfile` (and its vendor/magpie submodule), exposing the configured `AMB_UI_PORT` through HTTPS. It already serves the same app APIs and streaming routes. Cloudflare Pages **cannot run** its Node HTTP server, agent subprocesses or persistent local SQLite filesystem by itself.

## Authentication and safety

- Keep the actual Node server's authentication enabled: set a strong `AMB_UI_TOKEN` secret and `AMB_UI_HOST=0.0.0.0` when appropriate for the host.
- Visit the **Pages URL** once using `?token=YOUR_SECRET`; the original server redirects and sets an `HttpOnly` cookie on the Pages hostname. Remove the token from any shared link. All API calls thereafter use that cookie.
- Use Cloudflare Access to restrict the Pages deployment. Apply authentication/network restrictions to the backend origin as well. Do not expose unprotected agent/command execution to the public internet.
- All non-static routes (including `/amb/api/*`, `/amb/botapp/*`, `/oauth/*`, streaming responses and previews) go to the real Node backend.
- The UI, agent runtime, source API and other repository folders are untouched; no test data, synthetic endpoints, or demo behavior is introduced.

## Local build

From the `cloudflare-pages/` directory with Node >=22.13:

```sh
npm install
npm run build
```

The output `dist/_worker.js` is a Cloudflare Pages advanced-mode function (rather than a static-only page). Its use of `env.ASSETS` is specific to the Pages runtime.
