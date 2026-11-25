# Orbital city — Codraw demo

A real, multi-member creative source for exercising the existing Workflow analyzer.
The source includes a 3D robot, environment, two cameras, lighting, materials,
textures, motion, Canvas2D telemetry, SVG HUD, CSS keyframes and a 540-frame timeline.
The original PNG and WebM fixtures are stored as base64 text and decoded by the
Pages build. They are procedural samples, not model-generated outputs or Media receipts.

- Open `/workflow/demo/` after the Pages build for the actual static source projection.
- Open `/amb/static/workflow/demo/scene/index.html` for the standalone scene.
  The scene needs WebGL and the pinned Three.js CDN module; the Workflow view does not.
- Toggle Technical to inspect files and symbols, and select cards to inspect source evidence.
- This is an explicitly detached, read-only demo. Fixture IDs are not live Meta Units,
  no fake Media jobs or canonical links are created, and no user work is modified.
- To use it in a real work, index both media files through Library, attach them
  through Session, substitute their real Unit IDs in the source members, and
  call the existing Framer create/inspect contract. The integration test does this.

The demo is separate from the default starter and the normal empty Workflow.
Static extraction is intentionally partial; running the scene is not part of the
Workflow projection. Literal browser video/audio/image element creation is now
recognized, but dynamic DOM queries and arbitrary runtime data flow remain unresolved. The demo is not a new renderer or execution engine.
