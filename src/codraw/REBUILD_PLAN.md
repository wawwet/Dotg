# Codraw — browser-first architecture

**Decision (2026-11-25):** The agent writes and edits code; the user's browser renders it. Retire the experimental server-rendering path, including headless Chromium orchestration, resource download/proxy, fixture transfers, Bubblewrap, cgroup and isolated process output handling. These are not requirements for Codraw or Pages. Existing standalone production scripts remain optional, outside Framer.

## Canonical responsibilities

- Framer: create, inspect, edit, preview (data only), publish existing Library output.
- Codraw Source: single/multi-file immutable revisions, size, optional timeline, declared parameters and versioned dependencies.
- Codraw Runtime: verify and return revision data and effective parameters; no scene code evaluation, browser launch or dependency download on server.
- Codraw Output: validate already attached Library PNG and associate it with the selected revision; client-reported provenance, not execution attestation.
- Formation: edits and output association; Meta/Synapse/Session/Library: existing identity, authorization and resources. Board is display only.

## Next acceptance

1. Verify native source contracts, typecheck and Cloudflare Pages test/build pipeline.
2. Connect browser rendering through a least-privilege boundary that does not expose application credentials, privileged APIs or unrelated Library assets. Never eval untrusted scene code in the authenticated Dotg origin. No server process sandbox is required for this design.
3. Reuse the existing drawing, motion, camera, looks, typography and sound implementations. Client loads only needed libraries using pinned versions; no mandatory vendoring. Preview changes stay transient, edits create revisions.
4. Validate actual browser rendering and client export separately. Preview data is not proof of rendered pixels. Browser integration and export are not yet implemented.

No additional engine, process manager, dependency proxy or persistent store. Existing standalone film scripts, audio utilities and historical source/output records are preserved. Earlier server execution requirements are superseded; prior detailed plan remains in Git history.

## Tests

Normal Cloudflare Pages deployment runs the existing browser build's strict Board compiler checks, JavaScript syntax and required bundle/asset checks. It does not install backend and Astro site test dependencies. Full repository validation remains available on Cloudflare with the explicit build variable `DOTG_FULL_VALIDATION=1`, or via `npm run test:pages` with dependencies installed. Failures in that mode remain fatal. The full 2026-11-25 build of `3f186d8` exposed 133 failed root test files (32 executed failed cases), stale paths and root TypeScript 7 JS compiler API incompatibility; these are unresolved suite issues, not a successful validation. Correct confirmed moved imports, restore the audio test's prerequisite check, and use the existing web compiler for Board checks. No headless capture, Docker, cgroup or special Linux sandbox is required for normal deployment. Standalone legacy capture regressions are optional.

The detailed earlier plan is retained at [the previous revision](https://github.com/wawwet/Dotg/blob/285cc2033c9348b091de7cd3492fb466b33de067/src/codraw/REBUILD_PLAN.md), including the creative-library and later script/template work. Its server-rendering requirements are obsolete.
