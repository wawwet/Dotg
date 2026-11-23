# Drawing tools for Frames

This folder owns the first real 2D Brush tool. It does not own board selection,
Meta identity, Synapse authorization, or the UI. The same underlying Library
asset can be linked to multiple authorized sessions.

## Add a tool

1. Add a lowercase tool module in `src/tools/drawing/` describing its
   `FrameTool` capabilities, accepted content kinds, input schema and runtime.
2. Add its actual validated implementation; a descriptor alone does not draw.
3. Expose it through the owner adapter in `index.ts` (`list`, `supports`,
   `allow`, `validate`, `mount`). This is an adapter to the existing owner,
   not a second tool store.
4. The host supplies that source to `Frames`. Never introduce a hard-coded
   list of tool names or frame kinds inside `frames.ts`.
5. Test both discovery and actual invocation, including unauthorized access,
   stale writes, rendering, and runtime release.

## Brush v1

- Requires a Library **Meta asset** with
  `{ kind: "frame", properties: { contentKind: "2d", width: 640, height: 480 } }`.
  The editor viewport is independent of these intrinsic content coordinates.
- The host has already connected the source as `app.frames` in `src/app.ts`.
- `app.frames.describe(scope)` finds `draw.brush` even if the asset's
  `capabilities` list is empty. It does not load a renderer.
- `app.frames.invoke({ ...scope, capability: "draw.stroke" }, input)`
  validates and persists one freehand stroke through the existing
  `Library.updateAsset` Meta revision guard. Example input:
  `{ expectedRevision: 0, points: [[10, 20], [40, 50]], color: "#1288CC", size: 8, opacity: 0.7 }`.
- Read strokes from `readStrokes(asset.properties)` and paint them onto an
  actual browser Canvas2D context with `paintStrokes(ctx, strokes)`.
  The UI event host/editor mode is deliberately **not** chosen yet.
- File-backed images are not writable by this version; no original image bytes
  are changed. No Canvas2D context or geometry engine is created on the server.
- This first implementation uses bounded drawing data in the canonical asset
  properties (48 strokes, 128 points per stroke). Larger compositions will
  need a dedicated owned content representation within the existing
  Library/Meta model; do **not** silently remove the limits or create a
  parallel database.
- Coordinates are local to the content and don't change when moving/resizing
  a session-attached asset. The host must scale pointer coordinates into the
  intrinsic dimensions when it implements interactive editing.
- Use `app.frames.release(scope)` to release transient runtime mounts.

## Portable brush over any web surface

The same `src/tools/drawing/brush.ts` now exports `surfaceStroke()` for
bounded, validated pointer geometry outside a fixed-size frame. The browser
adapter lives in `web/ui/lib/brush-overlay.js`, **not** in a second drawing
engine. The browser obtains `paintStrokes` and `surfaceStroke` from the
canonical TypeScript file compiled to `/amb/static/lib/brush-core.js`.

- In Dotg, a minimal **Brush** toggle is installed across all web routes.
  Click Brush to enter drawing mode, Done or Escape to exit, Clear to remove
  temporary strokes. Alt+Shift+B toggles it on keyboards.
- The page-sized overlay draws over arbitrary DOM content (images, text,
  web components, and media views). It blocks pointer interaction **only while**
  drawing is enabled. Disabling makes the overlay click-through.
- For a dedicated target, use
  `mountBrushSurface({ target: htmlElement, paintStrokes, surfaceStroke, onStroke })`.
  Coordinates are mapped to the element's content space, including scroll
  and ordinary axis-aligned CSS scaling. When target is `document`, coordinates
  are document-relative and scroll redraws the same annotations in place.
- Page strokes are **temporary visual annotations**, not mutations to the
  HTML, images, embedded 3D scene, viewport placements, or Library file bytes.
  The owner can optionally persist each stroke with `onStroke`, after
  choosing a canonical asset. Do not auto-save arbitrary page coordinates
  into the wrong resource.
- The browser overlay requires installation within a page/app. It cannot
  inject itself into unrelated websites or cross-origin frames without a
  separate browser extension or explicit integration.
- Existing Frame 2D persistence and Synapse checks remain unchanged.
