# codraw

This directory hosts Codraw, Dotg's code-driven creative authoring and execution system, adapted from Cinecode. It is a general authoring system — drawing, design, 3D scenes, motion graphics, and film — not a film-only skill.

See `REBUILD_PLAN.md` in this directory for the rebuild plan (baseline `main` @ `021ff351`). The plan is for review; do not treat it as already implemented.

- **Access:** Codraw connects to Framer only. Framer (`src/tools/framer/`) is the single unified access point for Codraw's creative capabilities (`discover` / `describe` / `use`). Agent and UI requests go through Framer; Codraw executes (Source / Runtime / Output). Board may display a resulting frame, but it is not part of Codraw's architecture and not a condition for running it. Workspace is out of scope.
- **Ownership:** Meta owns identity and the graph; Synapse owns references and relationships; Formation coordinates edits; Library owns assets and files; Session holds work context. Codraw creates no new store, graph, or catalog, and imposes no single drawing library. Libraries load on demand, with the version used recorded in the Source; there is no mandatory local pinning.
- **Inside Dotg:** the current DSH agent owns execution through Framer and Codraw's Runtime. Follow `SKILL.md` and the Dotg contract in `references/context-protocol.md`; prepare compact production briefs with `scripts/brief.py --dotg`. Do not start Claude/Cursor sessions or automatic cross-bot collaborations. Only use the existing Dotg task tools when the work qualifies for background execution. The legacy helper hooks and handoffs are standalone-only.
- **Making a film:** when the user asks for a short film (for example "kısa film yapmak istiyorum", "make a short film with code"), read `./SKILL.md` and follow it (it starts with two questions: the mode and the purpose). The kit folder is the folder this file is in; create the film in a separate, empty project folder, never inside this repository. The same general authoring rules apply to non-film work: the Source defines the content; a template must not impose content.
- **Editing the kit itself:** keep the docs generic and positive (no personal paths or project names), keep scripts dependency-free (Node 22+ built-ins, Python 3 standard library, ffmpeg), keep `SKILL.md` frontmatter valid (`name` matches the folder name `codraw`), and update the Dotg `README.md` and upstream `README.en.md` when behaviour changes.

To use the skill from another project, add this to that project's `AGENTS.md` (adjust the path):

```markdown
When the user asks for a short film, read and follow ~/.cursor/skills/codraw/SKILL.md.
```
