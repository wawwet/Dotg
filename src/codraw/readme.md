# Codraw — code-driven drawing and rendering

Codraw is Dotg's code-driven visual production engine, relocated from the
repository root `cincode/` to `src/codraw/` without splitting its source.

- `core/`: TypeScript integration, source, runtime, media and output contracts; entry `core/index.ts`.
- `starter/index.html`: the one rendering entry, with native WebGL2, Canvas2D, SVG and lazy pinned Three.js, p5.js and React. Original drawing fixtures are opt-in (`demo=1`); no external library is loaded by the default shader renderer.
- `starter/` also contains the shared Camera, Looks, Typography, Motion, Drawing and Sound utilities, and the existing trusted Board smoke-test helper. React renders self-contained SVG onto the same canvas (not arbitrary DOM capture).
- `scripts/`: generation, capture, rendering, animation, audio, and quality checks.
- `templates/`, `styles/`, `references/`, `docs/`, `tests/`: original source groups.
- `SKILL.md`: local skill identifier `codraw`.

Colab operations coordinates edits; Library owns assets and files; Synapse/Meta
authorize and identify resources; Session scopes work; Codraw Output records
published results in Library without a workspace board.

Original Cinecode runtime environment variables (`CINECODE_*`) and
generated film project conventions are retained for compatibility.
Adapted from [sarpstar/cinecode](https://github.com/sarpstar/cinecode) by
Sarp Yıldız. See the upstream repository for the original source manual and
[LICENSE](LICENSE) for the retained MIT licence.

## Dotg project initialization

The existing DSH `codraw_project` tool calls the trusted
`CodrawProjects` adapter (`src/codraw/core/index.ts`). After verifying the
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
runtime and output publication are separate concerns.

## Session-linked output

The project, source and state retain their canonical Library and Session identities.
Framer inspection returns recorded output for supported creative sources. The former
Codraw-specific Frames preview adapter and its separate preview tool have been removed.

The previously embedded Board preview and Three.js Board smoke-test page
have been removed. Codraw's independent render/capture workflow and
starter scene remain available, without embedding arbitrary project HTML
into the privileged Dotg UI origin.

## Browser-first execution

Framer authors and validates source; preview returns source data only. No server capture or process-isolation service is part of Framer. Browser rendering is not connected yet. Publish associates an existing authorized Library image, not a renderer attestation. The original offline capture script is retained solely as an optional standalone production utility.
