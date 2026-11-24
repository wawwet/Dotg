# Codraw Rebuild Plan — Inside Dotg

**Status:** Plan for review — implementation has not started. No repository files have been modified under this plan yet.

**Baseline:** `main` at [`021ff351ab27a6878311fe02c2131a01bece701d`](https://github.com/wawwet/Dotg/commit/021ff351ab27a6878311fe02c2131a01bece701d) (wawwet/Dotg).

**Scope:** Rebuild Codraw inside Dotg. Codraw is Dotg's code-driven creative production engine, adapted from Cinecode and relocated from the repository-root `cincode/` to `src/codraw/`.

---

## 1. Goal

Turn Codraw from an inherited system specialised in film production into a general system for creative authoring and execution by code, designed for Dotg's needs and architecture.

Code remains the primary source of the creative work — whether a simple drawing, a design, a 3D scene, motion graphics, or a complete film.

We do not reinvent drawing engines, impose a single library, or create an independent storage or management system.

---

## 2. Fixed Architecture Principles

| System | Responsibility |
| --- | --- |
| Framer | Provide creative capabilities to the user and the agent |
| Codraw | Execute authoring, drawing, and production by code |
| Formation | Coordinate edits |
| Meta | Identity and structure |
| Synapse | Relationships and links |
| Library | Assets, files, and outputs |
| Session | Work context and continuity |
| Board | Display only — may show a resulting frame; not part of Codraw's architecture and not a condition for running it |

```
Agent / UI
    │
  Framer
    │
  Codraw
    ├── Source
    ├── Runtime
    └── Output
```

- **Framer** is the single unified access point for Codraw's creative capabilities. It serves user and agent requests.
- **Codraw** executes drawing, running, processing, and production.
- **Board** may display a resulting frame, but it is not part of Codraw's architecture and not a condition for running it.
- **Workspace is entirely out of scope for this plan.**

### Ownership rules

- Meta owns the one durable SQLite graph, identity, and indexed traversal. No new database.
- Synapse sits above Meta and owns semantic references (`@`), relationship meaning, scoped context, lineage, and impact queries. It does not own a separate graph, database, worker, task scheduler, or UI.
- A link never grants access. Cross-system edges are allowed only after both endpoints are resolved and the initiating actor has suitable authority.
- The graph stores references to real entities (owner + native ID), not media bytes or duplicated records.
- A human-readable `@label` is a presentation alias, not a globally unique identifier. A selected mention must carry a stable entity ID and be re-authorised server-side, including after renames. Ambiguous manual text must not silently resolve.
- All graph queries must have bounded depth/results, indexed traversal, and per-entity authorisation. Unauthorised nodes and paths must not leak through existence checks, counts, errors, or names. `Impact` reports potential consequences; it does not execute jobs.

---

## 3. Adopted Corrections

These corrections supersede earlier drafts of this plan:

1. **Framer only.** Codraw connects to Framer only as its unified access point. The earlier Board/Workspace linkage was a mistake. Decision 5 (Board vs. Workspace) is cancelled.
2. **No mandatory local pinning of libraries.** Local pinning is not required to guarantee version stability and reproducibility.
   - Canvas2D, WebGL2, and Web Audio are native browser technologies.
   - Three.js, p5.js, and Postprocessing load on demand, with pinned versions, from CDN.
   - Any additional library is used by the agent as the work requires.
   - Codraw imposes no specific libraries and does not need to load them all at startup.
   - **Pin the version of the library used in the source, not the library inside the project.** Each executed source records the actual dependency versions it used, to improve reproducibility. Pinning a version alone does not guarantee identical results: browser version, GPU, fonts, timing, seed/randomness, and network can also change the output. No absolute reproducibility guarantee is given.
   - **Open risk:** a CDN outage can break re-running a source. This is recorded as an open risk, to be handled as an explicit, diagnosable failure (with the required library version recorded) in Phase 4 — not by mandatory local vendoring.
3. **Minimum isolation comes before Phase 1 runtime tests, not in Phase 4.** Isolation is not deferred entirely to Phase 4. Before any runtime test in Phase 1, agent-authored code must run isolated in Chromium/CDP: no file or network access, a time limit, and forced termination of hung execution. Phase 4 hardens isolation; it does not introduce it.
4. **No single mandatory running contract.** `window.READY`, `window.renderFrame`, `window.captureFrame`, and `window.renderAudio` are optional capabilities, discovered per Source type — not a fixed interface with mandatory functions. A static drawing needs only Render and Inspect, not Play, Seek, or Audio. The contract is capability discovery, not a uniform mandatory interface.

---

## 4. Open Decisions (Unresolved)

These four decisions must be closed in writing before implementation. They are presented here with their questions and options, not decided.

### Decision 1 — Baseline: what counts as "working"?

- Must all four graphic templates and both core scripts pass for Phase 1 to complete, or is there a minimum set, with the rest recorded as "currently not working"?
- Failing CI must be diagnosed, not assumed. Any function that does not work now must be documented instead of assumed to succeed.

### Decision 2 — Core: Source and Parameters

- Is a single HTML file the primary Source case, with linked multi-file sources the exception?
- How does a Source expose controllable Parameters (colours, sizes, lighting, speed) without executing arbitrary code to discover them?
- Which operations apply to which sources? A static drawing does not need Play or Seek.

### Decision 3 — Execution and Isolation

- **Decided:** a minimum isolation level is required before any Phase 1 runtime test (see Section 3.3): isolated Chromium/CDP execution, no file or network access, a time limit, and forced termination. What remains open is the exact hardened limits for Phase 4: memory limits and the full file/network access policy.
- Is automatic execution allowed in Phase 1 at all, or manual only until the minimum isolation is proven?
- A CDN failure must produce an explicit, diagnosable error (see Section 3.2), not a silent failure.

### Decision 4 — Creative Rules in Legacy Scripts

- Before removing responsibilities from `guard.py`, `make.py`, and `keys.py`, list explicitly which useful creative rules they contain that are not available elsewhere.
- Do not delete the last group of scripts directly — especially `keys.py`, which other tools call.

---

## 5. Phase 1 — Pin Down and Protect the Current Implementation

Before rewriting anything, pin the current version as a comparison reference.

### Required work

- Fix the current tests and diagnose the causes of CI failures.
- Check that the four graphic templates run.
- Test the core executable scripts.
- Record internal and external dependencies.
- Identify duplicated functions and compare them.
- Preserve the original licences.
- Prevent loss of capabilities during the rebuild.

### Primary test sources

| Source | Must prove |
| --- | --- |
| `starter/index.html` | WebGL2 runs |
| `starter/scene.html` | Three.js runs |
| `starter/p5.html` | p5.js runs |
| `templates/quick/film.html` | Canvas2D and Web Audio |
| `scripts/capture.mjs` | Frame capture and export |
| `scripts/mix.py` | Audio processing and mixing |

### Minimum isolation (required before any runtime test)

No template or script runs unisolated in Phase 1. Before the first runtime test, agent-authored code runs in isolated Chromium/CDP with no file or network access, a time limit, and forced termination of hung execution. This minimum is a precondition for the tests above, not a later phase.

**Completion condition:** an operational reference exists that the new implementation can be compared against, and any function that does not currently work is documented instead of assumed to succeed.

---

## 6. Phase 2 — Unify the Existing Creative Implementation

This phase invents no new drawing engine. It frees the functions already inside the templates so they can be used independently during code authoring.

### Target files

```text
starter/
├── index.html
├── scene.html
├── p5.html
├── camera.mjs
├── looks.mjs
├── type.mjs
├── drawing.mjs
├── motion.mjs
├── sound.mjs
└── test-scene.mjs
```

`drawing.mjs`, `motion.mjs`, and `sound.mjs` are proposed extractions of existing implementations, not new engines.

### Drawing

Extract useful functions from `film.html` after separating them from the film's global variables.

| Existing function | Responsibility |
| --- | --- |
| resampleShape | Redistribute shape points |
| morphShape | Morph between shapes |
| fillShape | Fill shapes |
| character | Compose characters |
| characterFace | Draw facial expressions |
| characterHair | Draw hair |
| modelSheet | Show character model sheets |
| actionPose | Compute poses |

Simple functions already provided by Canvas2D or p5.js need not all be re-wrapped.

### Motion

Unify shared motion and time functions: interpolation, easing, graded motion, transitions, time redistribution, and sequential transforms. First verify the overlap between `camera.mjs` and `film.html`, so we do not end up with two sources for the same math.

### Camera

Keep `camera.mjs` and develop it as needed. It already supports Dolly, Orbit, Zoom, Pan, Tilt, Crane, Truck, Handheld, Rack Focus, and others. Do not impose a 3D camera on 2D drawings, and keep the necessary differences between a real Three.js camera and 2D Canvas2D simulation.

### Looks

Keep `looks.mjs` as the current implementation of materials, lighting, and effects tied to Three.js and postprocessing. Do not create separate files for materials, lighting, and effects without a proven need.

### Typography

Unify the typographic implementation inside `type.mjs` after comparing the thirteen shared functions with `film.html`. Keep one source for shared functions, preserving the necessary differences between drawing techniques. Also review Arabic support, text direction, letter shaping, and variable fonts.

### Sound

Extract the existing audio implementation inside Quick from the film context. Keep using Web Audio directly; do not create an alternative audio engine.

- **Sound synthesis:** pad · pluck · lead · bass · sub808 · stab
- **Sound effects:** hit · riser · whoosh · air · foley · ambience
- **Rhythm:** kick · snare · hat · clap · beats · grid
- **Processing:** makeRoom · wet · duck · env
- **Samples:** loadSamples · sample · loadAudio

**Completion condition:** templates can use the extracted functions without keeping duplicated implementations, and results match the operational reference.

---

## 7. Phase 3 — Rebuild Codraw Core

After the executable functions are pinned, redesign the central foundation.

```text
codraw/
├── index.ts
├── source.ts
├── runtime.ts
└── output.ts
```

### `index.ts` — Entry point

The single unified public interface for Codraw. It exposes Codraw operations to the system and coordinates calls to the internal implementation, without containing drawing algorithms or redefining Framer capabilities.

### `source.ts` — Source

Handles the creative work's code source.

| Property | Responsibility |
| --- | --- |
| Entry | Execution entry point |
| Files | Linked code files |
| Dimensions | Work dimensions |
| Parameters | Controllable parameters |
| Dependencies | Libraries used |
| Assets | Asset references |
| Timeline | Optional time properties |
| Revision | Source version reference |

A Source may be a single HTML file or a set of linked files. Library remains responsible for storing files, Meta for identity, and Synapse for relationships. `source.ts` creates no new storage system.

### `runtime.ts` — Runtime

Changes from a script runner and file reader into the actual owner of running the creative Source and controlling it.

| Operation | Responsibility |
| --- | --- |
| Load | Load the source and dependencies |
| Initialize | Initialise execution |
| Render | Draw the content |
| Update | Update parameters |
| Resize | Update sizes |
| Play | Play time-based content |
| Pause | Pause playback |
| Seek | Move through time |
| Inspect | Read execution state |
| Dispose | Free resources |
| Diagnostics | Provide errors and warnings |

These are proposed conceptual operations, not final code signatures. Do not impose all operations on every source: operations are discovered per Source type. A static drawing needs only Load, Initialise, Render, Inspect, and Dispose — not Play, Pause, Seek, or audio operations.

### `output.ts` — Output

Produces results from the executed Source. It supports previews, frame capture, images, video, and audio, according to the Source's capabilities and the runtime environment. Output must be linked to its Source version, execution settings, and the assets that produced it, and recorded through Library.

### Fate of current files

| Current file | Proposed fate |
| --- | --- |
| `project.ts` | Move its necessary responsibilities to the new foundation gradually |
| `scene.ts` | Reuse version saving, verification, and output linking |
| `media.ts` | Keep safe processing and link it to the new implementation |
| `runtime.ts` | Rebuild its responsibility |
| `frames.ts` | Unchanged in this phase |

New and old files may coexist only during migration. In the end, do not keep two parallel paths for the same responsibility.

---

## 8. Phase 4 — Unify Running Graphic Libraries

Codraw does not draw instead of the libraries; it provides a running contract for a Source that uses them, discovered per Source type. Build on the existing contract — `window.READY`, `window.renderFrame`, `window.captureFrame`, `window.renderAudio` — and develop what is missing gradually instead of discarding it entirely. None of these functions is mandatory for every Source: a Source exposes only the operations its kind needs (see Section 3.4).

### Dependencies

Study how to record library versions and improve their availability instead of unconditional reliance on CDN — by recording the version used in the Source (see Section 3.2), not by mandatory local vendoring. Link every execution to the actual dependency versions it used. Recording a version improves reproducibility; it does not guarantee identical results, because browser version, GPU, fonts, timing, seed/randomness, and network can also affect the output.

### Isolation and safety

Phase 4 hardens the minimum isolation already required before Phase 1 runtime tests (see Section 3.3). Agent-authored code source must not run directly inside the trusted application context. Control access to files, network, and assets, plus memory and time limits, and termination of hung execution. Use the Chromium and CDP already present in `capture.mjs`, but review file-access and isolation options before allowing automatic execution.

---

## 9. Phase 5 — Reorganise the Scripts

Keep the `scripts/` folder at first, and keep the current implementation languages. There is no need to convert Python to TypeScript merely to unify the language.

| Group | Files | Decision |
| --- | --- | --- |
| Capture | `capture.mjs` | Adapt running, export, and isolation |
| Audio processing | `mix.py`, `master_audio.py`, `voice_treat.py` | Keep; adapt inputs and outputs |
| Sound resources | `sounds.py`, `samples.py` | Link assets and cache to the system |
| Voice | `tts.py` | Link voice providers and manage keys |
| Audio analysis | `beat_grid.py`, `lyrics_align.py` | Keep the algorithms |
| Typography | `fonts.py`, `type_deal.py`, `type_refs.py`, `type_extract.py`, `captions.py` | Keep the functions and adapt them |
| References | `asset_search.py`, `direction.py`, `ref_video.py` | Link search and analysis to Library |
| Creative direction | `styles.py`, `deal.py`, `dice.py`, `moves.py` | Keep the knowledge and suggestions |
| Quality | `qc.py`, `scene_check.py` | Keep technical checks |
| Film production | `animatic.py`, `footage_cut.py`, `validate_shots.py`, `words_check.py` | Optional production tools |
| Initialisation | `init_film.py` | Remove dependence on it from general creation; keep old projects working |
| Production orchestration | `make.py` | Extract useful production logic; remove the imposed film cycle |
| Creative context | `brief.py`, `formats.py` | Adapt to Dotg tasks and Library |
| Legacy administration | `guard.py`, `hook.cjs`, `handoff.py`, `snapshot.py`, `usage.py`, `keys.py` | Remove their independent responsibilities after handling dependencies |

Do not delete the last group directly, especially `keys.py`, which other tools call. Keep any useful creative rules inside `guard.py` and `make.py` if they are not available elsewhere, without keeping the old agent management.

---

## 10. Phase 6 — Rebuild the Templates

A template must not impose creative content on the agent; it provides a sound basis for execution.

| Template | Proposed responsibility |
| --- | --- |
| `starter/index.html` | WebGL2 and shaders basis |
| `starter/scene.html` | Three.js basis |
| `starter/p5.html` | p5.js basis |
| `templates/quick/film.html` | Optional template for 2D and time-based production |

Remove the general runtime's dependence on demo scenes, default music, a pre-set duration, and a forced scenario. The Source defines the content. Film, scenario, and production-stage templates remain optional when film production is needed.

---

## 11. Phase 7 — Creative Knowledge and Assets

Keep the existing knowledge without confusing it with code implementation.

- **58** style recipes
- **74** listed fonts
- **80** font pairings

Current sources: `styles/`, `references/`, `docs/`, `scripts/seeds.json`, `scripts/sparks.json`.

Develop them gradually to fit general authoring instead of films only. Link search and import operations to Library, preserving each asset's source, licence, and attribution. Do not create a second Library inside Codraw.

---

## 12. Phase 8 — Continuous Editing of the Same Work

This is a core phase for the vision. A frame is not just a resulting image; it is a continuing work whose source can be revisited and edited. When the user or the agent edits the work, keep its identity, produce a new Source version when needed, and link the output to the version that produced it. Do not attempt to extract a general Scene Graph from arbitrary code. A Source may expose controllable parameters such as colours, sizes, lighting, and speed. Structural edits are done by editing the Source itself.

---

## 13. Phase 9 — Final Integration with Framer

Structure:

```text
src/tools/framer/
├── index.ts
└── caps.ts
```

### `caps.ts`

Remains the single unified source for defining capabilities that reach the agent and the user. It must clearly distinguish:

| Type | Meaning |
| --- | --- |
| Executable | A capability with an actually available implementation |
| Authoring | A function or knowledge the agent uses while writing the Source |
| Unavailable | A capability not currently available |

The existence of a file or a description of a capability is not proof that it works.

### `index.ts`

Receives capability requests, validates them, and calls Codraw using Dotg's current permissions and context. Framer creates no drawing engine and contains no duplicated Codraw implementation.

Framer Composer design and its link to Board come after the execution contract is complete, not during the rebuild of the foundation. Board may display a resulting frame; it is not part of Codraw's architecture.

---

## 14. Phase 10 — Tests and Architectural Guards

We need real runtime tests, not tests that only verify that files exist.

### Codraw acceptance criteria — 0 / 12

> Proposed list for future implementation, not results of tests that have been run.

1. **Static drawing** — a static drawing using Canvas2D.
2. **Procedural drawing** — procedural work using p5.js.
3. **3D rendering** — a Three.js scene with materials and lighting.
4. **Shader rendering** — an independent WebGL2 implementation.
5. **Motion** — playing and moving between time moments.
6. **Audio** — composing, mixing, and synchronising sound.
7. **Source editing** — editing the Source while the work's identity continues.
8. **Revision integrity** — linking output to its version and dependencies, recorded to improve reproducibility. This does not guarantee identical output on re-run (see Section 3.2).
9. **Diagnostics** — receiving code, loading, and execution errors.
10. **Isolation** — preventing unauthorised access to resources.
11. **Export** — producing images, video, and audio.
12. **Integration** — working in harmony with Formation, Library, Session, and Synapse.

Add architectural guards that prevent repeating drawing engines, creating independent stores, duplicating Framer capabilities, returning old administrative responsibilities, and imposing the film production cycle on all work.

---

## Target File Tree

This abbreviated tree represents the target distribution of responsibilities after migration, keeping the contents of the folders already inventoried.

```text
src/
├── codraw/
│   ├── index.ts
│   ├── source.ts
│   ├── runtime.ts
│   ├── output.ts
│   ├── frames.ts
│   │
│   ├── starter/
│   │   ├── index.html
│   │   ├── scene.html
│   │   ├── p5.html
│   │   ├── camera.mjs
│   │   ├── looks.mjs
│   │   ├── type.mjs
│   │   ├── drawing.mjs
│   │   ├── motion.mjs
│   │   ├── sound.mjs
│   │   └── test-scene.mjs
│   │
│   ├── scripts/
│   ├── styles/
│   ├── references/
│   ├── templates/
│   ├── tests/
│   ├── docs/
│   │
│   ├── SKILL.md
│   ├── readme.md
│   └── LICENSE
│
└── tools/
    └── framer/
        ├── index.ts
        └── caps.ts
```

The final fate of `project.ts`, `scene.ts`, and `media.ts` depends on the success of moving their responsibilities, not on deleting them merely to match the tree. Likewise, where the extracted functions live inside `starter/` remains an organisational proposal, revisable after their independence is proven.

---

## Execution Order (Approved for Discussion)

1. **Baseline** — pin down and test what exists, under minimum isolation (see Section 3.3).
2. **Unification** — unify duplicated executable functions and extract the useful ones from the templates.
3. **Core** — rebuild Source, Runtime, and Output.
4. **Execution** — harden isolation and unify the per-source library running contract.
5. **Scripts** — adapt the scripts and remove intrusive responsibilities.
6. **Templates** — separate the runtime environment from the content.
7. **Knowledge** — develop knowledge and link assets.
8. **Editing** — pin down editing, versions, and work continuity.
9. **Integration** — final integration with Framer.
10. **Validation** — prove full operation and architectural protection.

**Target result:** a Dotg-specific Codraw system — flexible, simple, and extensible — that uses the original drawing technologies directly and lets any agent author, edit, and produce creative work by code without mandatory reliance on image and video generation models.

---

## Explicit Non-Goals

- No parallel graphics engine.
- No imposed single library; libraries load on demand, with the version used recorded in the Source.
- No second store, graph, or catalog.
- No mandatory local library pinning.
- No Workspace; Board is display only, not part of Codraw.
- No film production cycle imposed on all work.
- The existence of a file is not proof that a capability works.
- No absolute guarantee of identical results on re-run; version recording improves reproducibility only.

---

## Status

- This plan is built on an inventory of the actual source at baseline `021ff351`.
- Running all tools, isolation, and removing duplication have not yet been proven.
- Implementation has not started, and no repository files have been modified under this plan.
- Next step: close the four open decisions in Section 4 in writing.
