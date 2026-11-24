# Codraw — code-driven drawing and rendering

Codraw is Dotg's code-driven visual production engine, relocated from the
repository root `cincode/` to `src/codraw/` without splitting its source.

- `starter/`: native HTML, Three.js, WebGL, Camera, Looks and Typography.
- `scripts/`: generation, capture, rendering, animation, audio, and quality checks.
- `templates/`, `styles/`, `references/`, `docs/`, `tests/`: original source groups.
- `SKILL.md`: local skill identifier `codraw`.

Formation coordinates edits; Library owns assets and files; Synapse/Meta
authorize and identify resources; Session scopes work; Frames exposes authorized
output from those resources without a workspace board.

Original Cinecode runtime environment variables (`CINECODE_*`) and
generated film project conventions are retained for compatibility.
Adapted from [sarpstar/cinecode](https://github.com/sarpstar/cinecode) by
Sarp Yıldız. See the upstream repository for the original source manual and
[LICENSE](LICENSE) for the retained MIT licence.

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
runtime and Frames integration are separate concerns.

## Session-linked Frames (native media access)

`src/codraw/frames.ts` is the existing capability adapter plugged into
`Frames` alongside Brush. On project creation, Library owns the one
canonical `scene` resource and Session attaches the project, source and
state Units using Synapse/Meta. **No board, spatial placement or duplicate
graph is created.**

The `codraw_project` tool returns `projectUnitId`. The
`codraw_previews` tool accepts that same ID and verifies that the asset
is linked to the requesting conversation's Session before discovering
rendered frames/videos in `review/`, `renders/` and `frames/`.
Library retains the verified file bytes and ownership; Frames owns only
transient, authorized tool activations.

The previously embedded Board preview and Three.js Board smoke-test page
have been removed. Codraw's independent render/capture workflow and
starter scene remain available, without embedding arbitrary project HTML
into the privileged Dotg UI origin.
