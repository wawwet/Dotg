# Codraw — code-driven drawing and rendering

Codraw is Dotg's code-driven visual production engine, relocated from the
repository root `cincode/` to `src/codraw/` without splitting its source.

- `starter/`: native HTML, Three.js, WebGL, Camera, Looks and Typography.
- `scripts/`: generation, capture, rendering, animation, audio, and quality checks.
- `templates/`, `styles/`, `references/`, `docs/`, `tests/`: original source groups.
- `SKILL.md`: local skill identifier `codraw`.

Formation coordinates edits; Library owns assets and files; Synapse/Meta
authorize and identify resources; Session scopes work; Frames/Board will
host output. **This move alone does not implement Frames integration.**

Original Cinecode runtime environment variables (`CINECODE_*`) and
generated film project conventions are retained for compatibility.
See [README.en.md](README.en.md) for original provenance and the source manual,
and [LICENSE](LICENSE) for the licence.

## Dotg project initialization

The existing DSH `codraw_project` tool calls the trusted
`CodrawProjects` adapter (`src/codraw/project.ts`). After verifying the
owning bot and conversation, the adapter invokes the original
`scripts/init_film.py --dotg --workspace ...` scaffold. This mode generates
only film-specific templates and starter scene sources inside the bot's
workspace; it **does not** copy executable scripts, register another agent,
create `AGENTS.md`, or create a nested Git repository.

The existing Library indexes the scene source and `STATE.md` as files,
owns the generic `scene` asset and a source reference, and the existing
Session attaches those canonical Units through Synapse/Meta. The project
does not invent another identity, graph or filesystem. The standalone
initializer without `--dotg` remains unchanged.

Python 3 is needed by this scaffold on the trusted host; drawing/rendering
runtime and Frames/Board integration are separate concerns.

## Board / Frames (native preview)

`src/codraw/frames.ts` is a lightweight owner adapter plugged into the
existing `Frames` instance along with Brush. On project creation, the
host places the one Library `scene` asset on the current session's Board;
the bot gets its stable placement ID. The `codraw_previews` tool and
`GET /board/frames/:placementId` use Frames permissions to discover actual
rendered frames and video in that project's `review/`, `renders/`, and
`frames/` directories. Library indexes only the verified files and retains
the original bytes and ownership. Frames keeps only transient mounts.

The existing Board draws rendered images into native Canvas2D and plays
video in the browser's built-in video element. No iframe, separate graph,
shadow file catalog or arbitrary scene-JS evaluation is used. To see a new
scene, render it with the existing Codraw tools; live execution of authored
HTML/Three.js is not embedded in Dotg's privileged browser origin.

## Native Three.js Board smoke test

The Board toolbar offers an explicitly requested **Three.js Test** action.
It creates a trusted `scene` asset (or a clearly unsaved Cloudflare-only
preview), places it on the same Board, and mounts a native WebGL canvas
with the simple tower/sphere/torus-knot world based on the existing
`starter/scene.html` test-world geometry and its pinned Three.js version.

This **does not** set the type of a neutral `+ Frame`, execute an arbitrary
`.html` file, create a second agent or geometry kernel, or replace the
actual Codraw render/capture workflow. The scene is a smoke test for live
canvas/Three.js mounting, resize, animation and cleanup; the full Codraw
starter still has its own looks and postprocessing as before. The test
loads pinned Three.js from CDN on demand; show its error if connectivity
or WebGL support is unavailable.
