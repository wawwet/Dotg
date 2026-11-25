# Codraw — browser-first architecture

**Decision (2026-11-25):** The agent writes and edits code; the user's browser renders it. Retire the experimental server-rendering path, including headless Chromium orchestration, resource download/proxy, fixture transfers, Bubblewrap, cgroup and isolated process output handling. These are not requirements for Codraw or Pages. Existing standalone production scripts remain optional, outside Framer.

## Canonical responsibilities

- Framer: create, inspect, edit, preview (data only), publish existing Library output.
- Codraw Source: single/multi-file immutable revisions, size, optional timeline, declared parameters and versioned dependencies.
- Codraw Runtime: verify and return revision data and effective parameters; no scene code evaluation, browser launch or dependency download on server.
- Codraw Output: validate already attached Library PNG and associate it with the selected revision; client-reported provenance, not execution attestation.
- Formation: edits and output association; Meta/Synapse/Session/Library: existing identity, authorization and resources. Board is display only.

## Browser rendering — first increment

The existing Framer web route now provides a standalone document for committed, self-contained stills. Its preview response provides `browserUrl` when supported, and opening that URL repeats the exact authorized session/revision lookup. HTTP CSP sandbox creates an opaque document origin with no app bridge, external resource loads, forms, popups, worker creation or embedding. A scene may still navigate its own document; this is not a general network or resource sandbox. The browser runs the source and optional existing READY/renderFrame(0) hooks, not the server. No iframe, new route service, store or renderer. The source is unchanged, and preview remains `rendered:false` until actual output exists. The ordinary Pages-only interface still needs a connected Dotg backend to fetch a saved scene.

The initial increment did not deliver multi-file sources, declared external dependencies, Library assets, parameters, temporal playback, inline Board rendering or export. Browser behavior and actual output are not yet verified. The next increment should extend this same boundary for resources instead of adding another execution system.

## Browser rendering — multi-file sources

Committed stills can now contain HTML entry, JavaScript modules, CSS, JSON and text, using ordinary relative paths (including nested directories). Framer reuses the existing expiring FilePreviews capability map, with exact revision membership and digest checks instead of a directory grant. Each request revalidates the original bot, conversation and source revision; neither additional storage nor an execution process is introduced. The opaque document CSP permits resource loads only under its own capability path, with Pages supplying its public origin. Unsupported members and extra HTML entries remain unavailable; external dependencies were initially unavailable; parameters, Library assets, animation and export are later increments. Browser rendering and Cloudflare validation remain unverified.

## Browser rendering — dependencies

The existing Source dependency declarations now admit explicit version-pinned JS/MJS files from jsDelivr npm and unpkg for standalone browser previews. Each declared script must match the exact package and version; transitive files must be declared individually. The scene author writes the actual script tags or imports, so unused declarations trigger no downloads. The existing opaque-origin document CSP extends only script-src with these URLs; application APIs, external fetch, styles, images and other external resource categories remain blocked by the existing policy. No server fetch, dependency proxy, package installation, vendoring or new registry. CDN script requests expose ordinary connection metadata to the CDN. Version pinning is not cryptographic integrity; CSP path restrictions do not guarantee redirect confinement, and this is not a network sandbox. Actual CDN loading and browser rendering still need verification. Library assets were initially unavailable; parameters, temporal playback and export remain open.

## Browser rendering — Library resources

Source.assets now supplies the already-linked Library Unit IDs to the same standalone preview. The existing FilePreviews grant injects a read-only URL map as window.CODRAW_ASSETS, scoped to the exact source revision. Every request checks revision membership and revalidates the existing Session/Synapse and Library owner; no authenticated app API, workspace path, extra graph or file store is exposed. Common raster images, audio and video are streamed using the same byte-range transport as Library. Active formats (HTML, SVG and scripts) are not admitted as media. A resource is a live reference and can change or disappear; this does not freeze its bytes in the source revision. Supported media formats still depend on browser codecs. No new dependency or background process. Actual browser playback and Cloudflare validation remain unverified; parameter and timeline control are next.

## Browser rendering — parameters

The existing validated Source parameter definitions and effective values now reach the document as the immutable initial input map window.CODRAW_PARAMETERS, before scene scripts run. Number, boolean, string, color and enum validation remain in Source. Transfer values are checked against their digest and JSON-escaped before embedding. The committed document route uses saved values; an authenticated preview POST with parameterValues instead returns an expiring FilePreviews URL for that patch, with scope, revision and input digest rechecked on each request. No patch in URL query strings, new persistent state, new schema, engine or process. Existing Formation edits still create new revisions without rewriting scene member content. This increment provides fresh-preview input control, not a live control panel or an in-place scene update protocol. Actual browser execution and CI verification remain pending. Timeline and export remain open.

## Browser rendering — timeline

The existing timeline duration, FPS and frame bounds are carried into the standalone browser document. The browser calls the scene's existing READY/renderFrame(index) hooks, serializes asynchronous rendering, and exposes window.CODRAW_TIMELINE with play, pause and seek. It starts paused at the requested frame, advances from elapsed browser time (skipping intermediate frames if rendering is slow), stops at the last frame and cancels playback on pagehide. The stable committed preview URL accepts the selected frame; transient grants preserve both parameter digest and frame. No server rendering, playback database, animation engine, Board UI or extra library. This is a frame clock/control API, not an audio synchronization system, keyframe editor or video encoder. Host tests exercise the injected controller with a simulated browser clock; actual browser execution and Cloudflare validation remain unverified. Export is the next increment.

## Browser rendering — PNG export

An explicit authenticated POST to /amb/api/framer/export with a committed Framer preview request returns a standalone export URL. The existing FilePreviews capability now optionally admits a single PNG submission for five minutes, consumed before asynchronous work. Normal read grants never write. Only the exact capability endpoint handles opaque-origin OPTIONS/POST, without cookies or broad API access. Browser code awaits the scene's readiness and requested frame, uses its captureFrame hook or single canvas.toBlob, and submits up to 32 MiB. Server validates PNG container and composition dimensions, reuses the existing Library upload path, attaches the resulting Unit in Session and invokes existing Framer publish/Formation. No renderer, new database, dependency, video encoder or automatic export on ordinary preview. If a subsequent association fails, a saved Library file may remain; the caller must check Library before requesting another export. Output is client-reported, not a pixel decode or rendering attestation. Transient parameters must be committed before export because publish does not store their digest. The export entry point is an API; no new app UI button was introduced. Browser and full CI validation remain pending, as does video export.

## Browser rendering — WebM export

The same explicit authenticated export endpoint accepts an optional outer format:"webm", defaulting to PNG. It captures one canvas in the browser with native MediaRecorder/captureStream(0)/requestFrame and existing timeline.seek. No server encoder or dependency. Whole committed scene from frame zero; nominal duration <=60s, FPS <=60, <=3840x2160 pixels (each dimension <=4096), 64 MiB, a 120s recording watchdog and the five-minute one-use grant. Hidden tabs and page departure stop recording. Output is silent and real-time best-effort; slow rendering or scheduling may change duration and cadence. Server checks bounded WebM header, supported single video track, dimensions and cluster presence, not decoded frames or exact duration. Library/Session/Framer publish records format and digest; old PNG records are unchanged. No audio mixing, MP4, exact offline encoding or UI added. Actual browser recording and Cloudflare CI remain unverified.

## Next acceptance

1. Verify native source contracts, typecheck and Cloudflare Pages test/build pipeline.
2. Connect browser rendering through a least-privilege boundary that does not expose application credentials, privileged APIs or unrelated Library assets. Never eval untrusted scene code in the authenticated Dotg origin. No server process sandbox is required for this design.
3. Reuse the existing drawing, motion, camera, looks, typography and sound implementations. Client loads only needed libraries using pinned versions; no mandatory vendoring. Preview changes stay transient, edits create revisions.
4. Validate actual browser rendering and client export separately. Preview data is not proof of rendered pixels. Standalone browser document delivery, frame control, PNG and bounded WebM export are implemented; browser verification, UI integration and advanced video/audio export remain open.

No additional engine, process manager, dependency proxy or persistent store. Existing standalone film scripts, audio utilities and historical source/output records are preserved. Earlier server execution requirements are superseded; prior detailed plan remains in Git history.

## Tests

Cloudflare Pages is the automatic repository validation gate, including root TypeScript and Vitest (TS/JS), Board, Codraw creative regressions and site tests. No additional environment variable is required. Required suite failures block deployment; nested test builds avoid recursion. The previous lightweight-only deployment mode is superseded. The full build of `3f186d8` exposed unresolved suite failures; subsequent import and compiler fixes must be verified by the next full run. No new dependency or test suite is introduced by re-enabling the gate. Standalone headless capture, Docker, cgroup and privileged sandbox acceptance remain outside the required deployment checks. The existing optional native-helper cases retain their availability gates. Local verification remains available through `npm run test:pages` with dependencies installed.

The detailed earlier plan is retained at [the previous revision](https://github.com/wawwet/Dotg/blob/285cc2033c9348b091de7cd3492fb466b33de067/src/codraw/REBUILD_PLAN.md), including the creative-library and later script/template work. Its server-rendering requirements are obsolete.
