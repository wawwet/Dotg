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

## /board/ — free workspace canvas

Both Cloudflare Pages and the authenticated Node server serve the same
`/board/` page. It starts with **zero nodes or cards** and loads only
six typed Board modules and the unmodified source `board.css`.
No ELK library, fixed layout, or second renderer is shipped.

The same `src/workspace/board/` folder owns the six generic Board
core modules, `board.css`, and optional `cards.ts` / `cards.css` UI
presentations. The card preset is compiled into the existing Board asset
directory; there is no separate Workflow code, graph, or `/workflow/` page.
The Board stays generic and free to pan, zoom, select and drag resources;
hosts can switch `BoardHandle.setPresentation()` without changing the graph.
Resource content, links and mutations continue to use Meta, Synapse,
Colab operations and Library; shared frame tool capabilities remain in
`src/workspace/frames.ts`.
