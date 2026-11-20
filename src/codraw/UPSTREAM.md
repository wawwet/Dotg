# Codraw — Cinecode upstream provenance

This directory vendors the essential runtime files from **sarpstar/cinecode** into Dotg.

- Upstream repository: https://github.com/sarpstar/cinecode
- Pinned source commit: `c8a3e7552699360a2b0142c9620882af2069eedb`
- Upstream licence: MIT (see `LICENSE`); third-party style licence: `styles/LICENSE-lemo-opuscar`.
- Upstream skill identifier: `cinecode`. Dotg renamed its local skill identifier to `codraw` and moved this directory from `cincode/` to `src/codraw/`.
- Original file groups preserved (local name/path metadata updated): `SKILL.md`, `AGENTS.md`, `scripts/`, `starter/`, `references/`, `templates/`, `styles/`, `tests/`, `docs/type-library.md`, and `README.en.md`.
- Omitted: demonstration images and animations under `docs/media/`, alternate-language README files, and upstream GitHub configuration.

This upstream snapshot remains a **source transfer**, not a finished runtime integration. It does not register a Dotg bot skill, install FFmpeg/Chromium/Python, or guarantee that Claude Code-specific hooks execute in Dotg. Keep the original relative folder structure intact until a separate integration and runtime validation step is completed.

When updating the snapshot, preserve the upstream attribution and licences and record the new upstream commit here.
