# Orbital city — Codraw demo

The original multi-member creative scene remains intact. The source includes
a 3D robot, environment, cameras, lighting, motion, Canvas2D telemetry and
SVG. Its procedural PNG and WebM fixtures are decoded by the Pages build.

- `/workflow/demo/` shows the scene and its two explicit media inputs using
  the same creative projection as the live work. Source internals do not become cards.
- `/amb/static/workflow/demo/scene/index.html` runs the standalone scene with
  WebGL and the pinned Three.js module.
- The demo is detached and read-only; fixture IDs are not live Meta Units,
  and no model jobs or canonical links are fabricated.
- The Framer integration test registers the media through Library and Session,
  substitutes actual Unit IDs, commits the full source, and verifies that the
  work graph is independent of source internals.

Separate creative elements should be explicitly created through the existing
Library and connected through Synapse. This demo has one committed scene, not
independently produced robot or HUD assets. No per-object rendering is implied.
