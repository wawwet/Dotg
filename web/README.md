# Dotg Web

Dotg has a **single original web application** in this package:

- `ui/` — the original Preact/htm client, styles, fonts, assets, locales and components.
- `src/` — the original Node HTTP server and real API routes (previously `src/web/`).
- `package.json` — dedicated web package and commands.
- `scripts/build.mjs` — builds the genuine browser UI for Cloudflare Pages without changing its components.
- `_worker.js` — Cloudflare Pages request router; non-static requests go to the real Node backend.

The root runtime `src/app.ts` imports `web/src/server.ts` and runs **the same real agent, models, storage, chat streaming and other services**. `web/src/` imports the rest of `../src/` directly; it is a separate package directory, not a separate or duplicated agent engine.

## Running the complete web application

From the repo root:

```sh
npm ci
npm run setup
npm run start
```

Web HTTP server uses `AMB_UI_HOST`, `AMB_UI_PORT` and a persistent `AMB_DATA_DIR`. The existing repository Dockerfile also runs the real server together with agents. All UI resources are served from `web/ui/`.

## Cloudflare Pages

Cloudflare Pages build config:

| Setting | Value |
| --- | --- |
| Root directory | `web` |
| Production branch | `main` |
| Framework | `None` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node | `22` |

Set environment variable `DOTG_ORIGIN_URL` to the HTTPS URL of the **running real Dotg Node backend**. If no live backend exists, Pages returns 503 for application routes. No fake API or demo mode is used.

This is a platform limitation: Pages cannot itself run the existing long-lived Node HTTP process, its native agent subprocesses or persistent local SQLite. Cloudflare Pages serves the real UI and proxies all real API calls/SSE to your backend. **Do not consider the application deployed until that backend is running.**

Keep `AMB_UI_TOKEN` enabled on the backend; visit your Pages URL with `?token=...` once to establish the original HttpOnly cookie. Restrict both Pages and the origin with appropriate access controls before using real agents. Avoid logging or sharing the token.

## /board/ workspace Board

The Cloudflare Pages app publishes a standalone `/board/` route for a live
browser preview of the typed Floorplan-inspired SVG board. `web/ui/board//`
contains only the page markup and a small example-graph adapter; it imports
and runs the **seven modules from `src/workspace/board/`**, compiled to native ESM by
`web/scripts/build.mjs`. The original ELK vendor and `src/workspace/board/board.css` and the exact extracted `cards.css`
are loaded only on this page. It works without a connected backend, but the
graph shown is explicitly a source-file preview, **not live session data**.
The retired workspace-board engine stays removed; the relocated typed Board is now the canonical `src/workspace/board/` source. Cloudflare
`web/_worker.js` serves `/board/` and `/board//` directly as static assets.

For the original Node web server, `npm start` and `npm run dev` stage the same
checked Board modules and CSS under `web/ui/board/` before launch, so authenticated
`/board/` works on Node as well. The generated modules and asset copies are ignored
by Git; only the canonical TypeScript and source CSS are edited.

The standalone `/board/` page is an empty generic canvas. The independent
`/workflow/` page loads Workflow-owned cards and their exact reference CSS,
using the shared Board engine. Neither static preview executes tasks.
