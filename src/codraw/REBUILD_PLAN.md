# Codraw Rebuild Plan — Inside Dotg

**Status:** All four architectural decisions adopted. Phase 1 remains in progress and runtime acceptance is not established. User-directed Phase 2 work has begun on a separate experimental branch; it is not an accepted migration or permission to bypass the Phase 1 gate. See [Phase 1 evidence](docs/baseline.md).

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
2. **No mandatory local pinning of libraries.** No mandatory local installation or vendoring is required. Record the versions and resolved dependencies to improve reproducibility.
   - Canvas2D, WebGL2, and Web Audio are native browser technologies.
   - Three.js, p5.js, and Postprocessing load on demand, with pinned versions, from CDN.
   - Any additional library is used by the agent as the work requires.
   - Codraw imposes no specific libraries and does not need to load them all at startup.
   - **Pin the version of the library used in the source, not the library inside the project.** Each executed source records the actual dependency versions it used, to improve reproducibility. Pinning a version alone does not guarantee identical results: browser version, GPU, fonts, timing, seed/randomness, and network can also change the output. No absolute reproducibility guarantee is given.
   - **Open risk:** a CDN outage can break re-running a Source. Use the adopted bounded retry and fail-closed policy in Decision 3. Never silently replace the requested version, bypass isolation, or require mandatory local vendoring.
3. **Minimum isolation comes before Phase 1 runtime tests, not in Phase 4.** Isolation is not deferred entirely to Phase 4. Before any runtime test in Phase 1, agent-authored code must run isolated in Chromium/CDP: no unrestricted host file access or direct outbound network access, a time limit, and forced termination of hung execution. Only explicitly authorised Source files and Library assets are exposed by the trusted host; the trusted host may retrieve explicitly authorised versioned CDN dependencies on demand. This does not give the Source arbitrary network access. Phase 4 hardens isolation; it does not introduce it.
4. **No single mandatory running contract.** `window.READY`, `window.renderFrame`, `window.captureFrame`, and `window.renderAudio` are optional capabilities, discovered per Source type — not a fixed interface with mandatory functions. A static drawing needs only Render and Inspect, not Play, Seek, or Audio. The contract is declarative capability discovery before execution, followed by verification during authorised execution, not a uniform mandatory interface.
5. **One Source, one entry, any number of linked files within operational limits.** Single-file and multi-file works are equally valid. A Source grows naturally with the work. There is no mandatory project directory tree or separate project engine. Decision 2 is adopted in Section 4 and detailed in Phase 3.

---

## 4. Architectural Decisions

All four architectural decisions are adopted. Implementation proceeds in the established phase order, subject to the mandatory baseline and isolation gates. Adopted architectural rules are binding for the rebuild; illustrative filenames, examples and implementation signatures are not final API schemas.

### Decision 1 — Baseline: what counts as "working"? (Adopted)

- Preserve a traceable operational reference to the existing implementation at baseline `021ff351`. The purpose is to establish what actually works and what must be preserved or repaired during the rebuild, not to repair every legacy film-production feature before beginning.
- The minimum successful execution set is **Canvas2D, native WebGL2 and frame capture through the existing capture implementation**, all under demonstrated minimum isolation (Decision 3). These three must pass. Failure, blockage or absence of testing in any of them prevents Phase 1 completion.
- Three.js, p5.js, Web Audio and `mix.py` must each be investigated and attempted under the authorised environment. They are required coverage, but not additional mandatory pass gates for Phase 1. A documented failure or genuine environmental/safety blockage may be carried forward explicitly; it never counts as a passed or supported capability.
- Record each result as Passed, Failed, Blocked or Not tested, with evidence and the reason. File presence, a successful process exit, a declaration, or an unverified output is not sufficient evidence of working execution. Not tested is an incomplete result, not an exemption from required coverage.
- Diagnose the existing CI failure(s) from the relevant run evidence, distinguish test defects, implementation defects and environmental failures, and record their disposition. Do not bypass guards or weaken assertions to obtain a passing baseline.
- Record the source revision, fixture, environment, resolved dependencies, effective resource budgets, timing, available memory measurements, actual output and diagnostics. Evaluate Decision 3's provisional targets without treating them as already enforced or measured.
- Do not refactor an existing capability without a verified behavioural reference or an evidenced diagnosis of why it cannot currently run. Do not remove useful implementation until its replacement has passed the relevant acceptance checks. A blocked or failed capability remains explicitly unavailable or unverified until repaired and retested.

The concrete test matrix, result definitions, evidence requirements and completion gates are specified in Phase 1. This decision defines the baseline acceptance policy, not the results of running it.

### Decision 2 — Core: Source and Parameters (Adopted)

- A Source is one coherent creative work's code definition and linked file set, with exactly one entry per revision. One HTML file is a valid minimal case; linked multi-file sources are equally first-class, not an exception or a separate mode.
- The author (agent or user) chooses how to split files and folders. A Source may grow from one HTML file to a large modular work without changing its identity, API or execution contract. No forced folders, file naming scheme, framework or build system.
- A single declarative definition describes the entry, file membership, dimensions, optional timeline, exposed parameters, declared capabilities, dependencies and asset references. Framer can read it without evaluating HTML or JavaScript. Extend the existing Source definition rather than creating a competing metadata authority.
- Parameters are typed, validated data. Capabilities are declarations of intended support, not proof of implementation or permission. Runtime verifies actual support only during authorised execution. Static and temporal sources expose only relevant operations.
- Library owns files and assets, Meta owns identity, Synapse owns relationships, Formation coordinates edits, and Session supplies authorised context. Codraw executes; Framer remains the sole creative access point. No new store, graph, project manager or workflow engine.
- Each committed Source revision identifies the complete file set, definition and parameter values; outputs identify the exact revision and actual resolved inputs. Changing one file must not mutate earlier revisions or change the work's identity.

The detailed contract, storage boundary, illustrative organisation and acceptance criteria are in Phase 3. The precise serialized field names and API signatures are implementation details, not a second open architectural decision.

### Decision 3 — Execution and Isolation (Adopted)

- Reuse the existing Chromium/CDP execution and capture implementation in `scripts/capture.mjs`. Adapt its cinematic assumptions to the general Source contract; do not create a second execution engine, one runner per drawing library, or a separate process-management subsystem.
- Framer is the sole creative request surface. Codraw runs only in response to an authorised execution request; creation, saving, inspection of declarations, and opening saved work do not implicitly execute author code. An authorised combined create-and-render request or live preview may execute without a separate approval for every frame, but only after isolation is demonstrated.
- Minimum enforced isolation precedes the first Phase 1 runtime test. Phase 1 uses manually initiated, reviewed fixtures inside the isolated environment; no automatic agent-authored execution until the relevant isolation tests pass. Phase 4 strengthens and generalises this boundary.
- No unrestricted host filesystem or direct outbound network access from the Source. The trusted host supplies only explicitly authorised revision members, Library assets and versioned dependencies. No mandatory local installation or vendor bundle.
- Establish configurable initial resource targets: 30 seconds for initialisation, 10 seconds for an individual frame, 64 MiB total Source size, and 512 MiB execution memory. These are provisional test targets, not proven limits or claims of current enforcement. Export has a separately bounded overall deadline. Enforce memory at the execution-environment level, not through CDP alone.
- Dependency resolution fails closed. For a transient delivery failure, allow at most two retries after the first attempt, within the existing deadline, using the same authorised dependency and exact requested version. No retry for policy violations or permanently invalid requests. On failure, report diagnostics to Framer, preserve the Source and last valid output, and never substitute a different version or relax isolation.
- Browser execution and native scripts require their own appropriate isolation controls. Terminate hung execution and all associated resources, including subprocesses; cleanup and bounded resource enforcement must be proven before enabling automatic execution.

Phase 4 contains the detailed execution contract, trigger matrix, initial budget policy, baseline evidence and acceptance gates. The architecture and behaviour are adopted; specific platform enforcement mechanisms and calibrated limits remain implementation and validation work, not a claim that the existing runner is already safe.

### Decision 4 — Creative Rules in Legacy Scripts (Adopted)

- Preserve the creative knowledge, working algorithms, technical validation and production safeguards of Cinecode. Remove inherited ownership of agent sessions, approvals, permissions, usage, credentials and revision storage; these belong to existing Dotg systems.
- Keep the current `scripts/` organisation and implementation languages during migration. Do not rewrite Python to TypeScript merely for uniformity; do not introduce a parallel runtime, scheduler, agent manager, credential store, history engine or mandatory film workflow.
- Separate technical correctness from creative judgement. Technical output validity, authorised access and execution safety are hard requirements. Film-specific rhythm, narration, direction, taste, sound and review heuristics remain optional creative guidance/checks when the author requests applicable work. They must not block unrelated static drawing, design, 3D or other Sources.
- Retain and adapt useful production operations in `make.py` only where their behaviour is not already provided by the existing Codraw execution/output code or specialised scripts. Keep a single owner for each shared operation; reuse actual algorithms rather than rebuilding them blindly.
- Preserve useful creative rules embedded in `guard.py` through existing references, skills and relevant optional production checks, without adopting its Claude-specific hooks, transcript parsing, implicit stage gates or fail-open security logic.
- `keys.py` is a live credential dependency, not a creative engine. Do not delete it before migrating and testing its consumers (`tts.py`, `asset_search.py`, and host integration). Use existing Dotg-authorised provider credentials, not a new Codraw credential store or unrestricted inherited environment.
- Remove legacy administration only after verifying consumers, equivalent existing ownership, compatibility and regression evidence. A file's final retention or removal follows responsibility transfer and dependency checks, not a target file count.

Phase 5 records the source-backed inventory, preservation map, migration sequence and acceptance gates. The architectural decisions are closed; exact function consolidation, environment enforcement, compatibility testing and deletion eligibility remain evidence-driven implementation work.

---

## 5. Phase 1 — Pin Down and Protect the Current Implementation

Before rewriting anything, pin the current version as a comparison reference. Decision 1 defines the minimum successful execution set and the complete required coverage. This phase measures the existing implementation; it is not a claim that all inherited capabilities already work.

### Required work

- Preserve the original baseline commit and identify the exact source revision, fixture versions and runner changes used for each actual test. If minimum isolation or a legitimate test repair requires changes before measuring execution, record them separately from the original reference so results are not attributed to unmodified legacy code.
- Inspect the existing CI failure logs, failed checks and relevant source/tests. Record the cause and disposition of each diagnosed failure. Correct legitimate test defects or required baseline blockers without disabling independent architectural checks, hiding failures or mixing in unrelated refactors.
- Assess all four existing graphical templates and both core scripts. Use manually initiated reviewed fixtures in the environment required by Decision 3.
- Record internal and external dependencies, actual resolution failures, runtime prerequisites and available evidence.
- Identify duplicated functions and compare their behaviour before extraction or consolidation.
- Preserve the original licences and applicable third-party attribution.
- Protect the observed capabilities with behavioural regression checks. A failed or blocked capability must be tracked separately from verified support.

### Primary test sources and acceptance matrix

The six existing files cover seven independently reported capability checks. All seven require a recorded assessment; only the three marked **minimum pass gate** must succeed for Phase 1 to complete. Minimum isolation is a separate mandatory precondition, not an optional capability.

| Source | Capability and acceptance evidence | Gate |
| --- | --- | --- |
| `templates/quick/film.html` | Canvas2D: load the reviewed visual fixture and render a real, decodable image at the expected intrinsic dimensions; verify the expected visible content, not merely a blank or constant error frame. | Minimum pass gate |
| `starter/index.html` | Native WebGL2: initialise the context, compile/link the existing shader, execute drawing and produce a decodable image with expected dimensions and visible content; report shader/context errors. | Minimum pass gate |
| `scripts/capture.mjs` | Frame capture: exercise the existing Chromium/CDP capture path on an authorised source, save the requested frame, verify its decoded format, dimensions and expected content, and record capture/cleanup diagnostics. A successful command or file existence alone is insufficient. | Minimum pass gate |
| `starter/scene.html` | Three.js: load the authorised versioned dependencies, render the existing 3D fixture and validate its output; distinguish dependency delivery failures from rendering defects. | Required coverage |
| `starter/p5.html` | p5.js: initialise the existing procedural fixture and render valid expected content; exercise explicit frame rendering where the fixture supports it. | Required coverage |
| `templates/quick/film.html` | Web Audio: separately exercise the audio hook and capture/export path, validate the WAV and expected duration/sample properties and audible/non-silent fixture content where expected. A passing image is not evidence of passing audio. | Required coverage |
| `scripts/mix.py` | Audio mixing: use reviewed, authorised input files and a known mix plan under native process containment; decode the resulting WAV, verify the expected duration and audio properties and verify the intended inputs are represented. | Required coverage |

For time-based fixtures, sample representative frames or time positions as appropriate and record the expected change or stability. Preserve useful output evidence for future comparisons, but do not impose a general pixel-identical or sample-identical result across different browser/GPU/font environments. Existing deterministic behaviour should be tested under recorded conditions, not assumed.

Additional existing export, analysis and creative-helper capabilities may be inventoried and tested as applicable. The three minimum pass gates do not certify every function inside their source files or the whole final Codraw acceptance suite in Phase 10. For example, passing frame capture does not establish video export, live preview or audio mixing support.

### Result classification

| Result | Meaning | Effect on Phase 1 |
| --- | --- | --- |
| Passed | The specified execution completed in the authorised environment and its expected output/behaviour was validated with evidence. | Satisfies that check. |
| Failed | Execution was attempted under valid test conditions and a concrete defect or unmet acceptance assertion was observed. | Blocks a minimum pass gate; for other required coverage, record the defect and follow-up without claiming support. |
| Blocked | A specific prerequisite, safe execution boundary or external dependency is unavailable, preventing a meaningful or authorised run. | Blocks a minimum pass gate; for other required coverage, document the attempted prerequisite checks and why execution could not proceed. |
| Not tested | No adequate assessment or test attempt has yet taken place. | Incomplete required coverage; cannot satisfy the completion gate. |

An unavailable CDN or denied dependency is not automatically a drawing-engine defect. Use the bounded retry and fail-closed policy in Decision 3, record the actual failure, and classify it according to evidence. Do not force an unsafe execution merely to replace a Blocked status with a test result.

### Evidence recorded for each check

Keep a traceable baseline record using the existing project documentation/test evidence mechanisms, not a new catalog, database or independent testing platform. Record at least:

- Capability, source path, test/fixture identity, baseline commit and actual tested revision (including any required runner or fixture changes).
- Expected behaviour, input parameters, dimensions, timeline and seed where applicable, plus authorised asset identities and actual dependency versions/resolution evidence when available.
- Execution environment: OS/host, browser version and renderer/GPU where applicable, Node/Python/FFmpeg versions for the relevant execution path, and relevant font/resource availability.
- Isolation mode, permission scope, effective resource limits and whether their enforcement was demonstrated. Record unavailable measurements explicitly rather than guessing.
- Initialisation and execution timing, representative frame/audio/export timing as relevant, and observed memory usage when measurable. Distinguish observations from enforced limits; compare observations with the provisional targets in Decision 3.
- Resulting file or test evidence reference, decoded format and output dimensions/duration/sample properties where relevant, and the actual assertion results.
- Result classification, diagnostic details, the evidenced reason for any failure/blockage, its effect on later phases and the required follow-up. Keep evidence scoped to the authorised context and avoid recording secrets.

Use these records to decide which implementations can be extracted safely, which require repair first, and which must remain unavailable pending evidence. Do not declare all dependencies installed or all functions supported merely because a template or script is present.

### Minimum isolation (required before any runtime test)

No template or script runs unisolated in Phase 1. Before the first runtime test, agent-authored browser code runs in isolated Chromium/CDP with no unrestricted host file access or direct outbound network access, a time limit, and forced termination of hung execution. Only authorised Source files, assets and explicitly authorised dependency responses may be delivered by the trusted host. Native scripts (including Python and FFmpeg) require separate bounded process isolation; Chromium/CDP does not isolate them. This minimum is a precondition for the tests above, not a later phase. Phase 1 runtime tests are manually initiated with reviewed fixtures. Demonstrate containment and enforced deadlines using controlled test fixtures before any automatic execution of agent-authored work. If the host cannot enforce the minimum boundary or a dependency cannot be delivered under this policy, record the test as blocked with a diagnostic; do not bypass isolation. Phase 1 must record the existing runner's measured behaviour and evaluate the provisional resource targets in Decision 3. Before running the reviewed graphical fixtures, demonstrate the minimum boundary with controlled checks for denied unrestricted host file access and direct outbound networking, bounded execution, forced termination and resource cleanup. Before native helper tests, demonstrate the corresponding bounded native process isolation. Do not confuse a demonstrated minimum boundary with complete Phase 4 hardening or permission for automatic agent execution.

### CI diagnosis and preservation

Inspect the actual failing checks at the reference revision and the current relevant CI state when implementation begins. Preserve run/job identifiers, relevant error evidence and the diagnosis. The previous source inventory identified a concrete mismatch: the existing `test/codraw-layout.test.ts` expects `README.en.md`, which was absent from the pinned baseline tree. Treat this as a candidate issue to confirm against actual CI logs, not as a proven sole cause of the CI failure.

Correct required baseline blockers and legitimate test defects; preserve independent guard execution and meaningful assertions. A CI failure that undermines minimum isolation, the three minimum execution gates or core architectural integrity must be resolved before proceeding. Other diagnosed non-blocking legacy/environment failures may be carried forward explicitly with evidence, impact and follow-up; no unexplained failure or falsely reported green CI is acceptable.

### Phase 1 completion gate (adopted)

All of the following must hold before progressing to Phase 2:

1. Minimum isolation and bounded termination/cleanup are demonstrated for the mandatory browser test path; any native script run uses demonstrated native process containment. No unisolated test or automatic agent-authored execution is used to satisfy the gate.
2. Canvas2D, native WebGL2 and existing frame capture each have an evidenced Passed result under that minimum boundary.
3. All four graphical templates and both core scripts have been assessed, covering all seven checks in the matrix. Three.js, p5.js, Web Audio and audio mixing have either Passed, evidenced Failed, or genuinely Blocked results; none is silently skipped or left Not tested.
4. Current relevant CI failures are diagnosed, required blockers are corrected, and any permitted non-blocking failure has an explicit recorded disposition. Architectural guards are not bypassed.
5. Traceable behavioural references, input/dependency information, output evidence and relevant resource measurements are available for the capabilities that passed. Failures and blockers are visible and not counted as support.
6. Before extracting, replacing or removing an existing function, establish its reference behaviour or document its evidenced inability to run. Preserve existing useful implementation and licences until a replacement is verified; a Phase 1 exception does not authorise deleting or advertising an unverified capability.

Phase 1 is an operational baseline, not the final release gate. It may complete with the explicitly permitted failed or blocked non-minimum capabilities; these remain unresolved until repaired and tested. The Phase 10 acceptance requirements and Phase 4 automatic-execution safety gate remain independent. No baseline tests have been run or passed merely by adopting this policy.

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

**Experimental implementation (Phase 2 branch):** `starter/motion.mjs`, `drawing.mjs`, `sound.mjs` and `type.mjs` supply the shared functions. New Quick films embed their code via the existing scaffold and preserve their standalone classic-script interface; the checked-in Quick template is an unchanged comparison reference. Three.js shares the existing motion math and keeps its own rendering/look path. Native WebGL shaders and p5 use their own drawing APIs; no new renderer is introduced. Film scaffolding includes p5 and the shared modules. The source-level equivalence tests live under `tests/test-{motion,type,drawing,sound}.mjs`.

**Acceptance remains open:** actual Chromium/Canvas2D/WebGL and offline audio output equivalence, font loading and Arabic shaping/RTL, and Phase 1 baseline/runtime gates have not been established. The generated Quick source contains inlined code by design; the reference remains separate. No deletion of that reference, merge or progression to Phase 3 is authorized.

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

#### Source contract (adopted)

A Source is the complete, editable code of a creative work, not a generated image, not an HTML-only format and not a new project-management subsystem. It is a logical unit with one execution entry and one or more files. HTML is the normal browser entry today; internal JavaScript modules, CSS, GLSL and other authorised supported resources can be linked from it. No separate execution mode is introduced when the file set grows.

| Part | Required behaviour |
| --- | --- |
| Definition | One versioned declarative record, extending the current Source metadata. Read and validate it as data without running any author code. |
| Entry | Exactly one explicit relative entry path in the declared file set per revision. No automatic entry guessing. |
| Files | Explicit membership of the complete Source revision. Each member has a normalised relative path and a Library-backed reference or verified content identity. Preserve relative imports. |
| Content kind | Describes the work, e.g. 2D, 3D or motion; it is not a choice of mandatory renderer. Mixed techniques are allowed. |
| Dimensions | Positive validated intrinsic work dimensions, separate from how any consumer displays the output. |
| Timeline | Optional duration and frame rate for time-based work; absent for static work. Validate finite values and enforce runtime limits. |
| Parameters | Optional declarative typed controls, defaults, constraints and revisioned values. |
| Capabilities | Optional declared operations/outputs; actual availability is established by the authorised Runtime. |
| Dependencies | Explicit external dependency requests, exact versions where applicable, resolved URLs and actual resolution evidence when available. No mandatory installation. |
| Assets | Explicit authorised Library references; do not grant access merely because a reference is declared. |
| Revision | One immutable logical snapshot of the definition, entire file membership, file contents and effective committed parameter values. |

The canonical record is owned through the existing Source/Library/Meta/Synapse integration. The precise serialization and filename may be chosen during implementation after reviewing the current `scene.ts` contract. A JSON document is a suitable declarative representation, but a separate physical `source.json` is not mandatory and must not become a competing metadata source.

#### Flexible source organisation

The following are illustrative layouts, not directories to add to `src/codraw/` or structures to impose on authors.

Minimal static work:

```text
source/
└── index.html
```

A growing work:

```text
source/
├── index.html
├── scene.js
├── motion.js
└── sound.js
```

A larger modular work:

```text
source/
├── index.html
├── scene.js
├── characters/
│   ├── girl.js
│   └── rabbit.js
├── environment/
│   ├── forest.js
│   └── lighting.js
├── motion/
│   └── transitions.js
├── materials/
│   └── surfaces.js
├── shaders/
│   └── atmosphere.glsl
└── sound/
    └── effects.js
```

A single-file Source can grow into the second or third structure by ordinary file edits, additions and imports. Authors may choose entirely different names or groupings. There is no architecture-level fixed file count, but actual size, count, nesting and resource limits must be bounded by the execution policy (Decision 3). Do not require a bundler, npm installation, separate scene graph or one module per creative capability.

#### Declarative parameters and capabilities

The following is an illustrative definition, not an adopted wire schema or a second persistent record:

```json
{
  "entry": "index.html",
  "files": ["index.html", "scene.js", "motion.js"],
  "kind": "3d",
  "width": 1920,
  "height": 1080,
  "timeline": { "durationSeconds": 10, "fps": 30 },
  "capabilities": ["render", "inspect", "play", "pause", "seek", "update"],
  "parameters": {
    "light": { "type": "number", "default": 0.8, "min": 0, "max": 2 },
    "background": { "type": "color", "default": "#101010" }
  }
}
```

In the actual definition, file paths resolve to authorised revision members, not arbitrary filesystem paths. Dependency and asset records are added when needed. A static work omits the timeline and temporal capabilities; it may omit parameters entirely.

- Parameters use a small data-only vocabulary: numbers with optional finite bounds, booleans, strings, colours and enumerated choices. Validate defaults, current values, type, range, length and unknown parameter IDs. No executable validators, expressions, callbacks or code fragments in the definition.
- Framer reads the declaration through Codraw without loading or evaluating the Source. User and agent use the same parameter interface. Runtime passes validated values through the approved execution contract; authors decide how those values affect the work.
- A parameter change may update a running preview if supported or require reinitialisation. Do not silently claim live update support. A transient preview does not mutate durable Source state; a committed parameter change creates a coherent revision through Formation.
- Separate declared support, runtime-verified support and caller authorisation. A declaration cannot grant capabilities, access or successful execution. Missing implementations, unsupported operations and failed checks return clear diagnostics.
- Structural changes are ordinary code/file edits; do not infer a generic scene graph or expose every JavaScript variable as a parameter.

#### Storage and ownership

Generated work belongs in the existing authorised bot file area under Library management, never in the repository's `src/codraw/` implementation directory. Reuse the current scoped allocation where appropriate: `codraw/<session-id>/<project-id>/`. The project ID here is the existing work identity/allocation reference, not a new project database. Illustrative `source/` and `outputs/` subpaths describe logical separation only; preserve existing allocations and compatibility during migration.

Library stores/registers file and asset content and resolves access. Meta retains the stable work identity and Synapse records authorised relationships and lineage. Session supplies scope and continuity; Formation coordinates committed mutations. Codraw resolves the definition and runs the selected revision through Framer's authorised request. No new database, independent catalog, duplicate file store or graph.

#### Revisions, edits and resolution

- Freeze one coherent logical revision from the definition and the full linked file set before execution. Record file paths and content digests or immutable content references. Reuse unchanged content through existing storage where possible; do not require copying every file or adding a parallel history system.
- Editing, adding, removing or renaming a file updates the complete revision membership. Validate entry and references, use the existing expected-revision/concurrency checks, and commit through Formation. Conflicts must not silently overwrite a newer revision.
- The trusted host resolves relative paths inside the authorised revision, rejects absolute paths, traversal and symlink escapes, and delivers only authorised files/assets/dependencies to the isolated execution. Missing or denied imports are diagnostic failures, not invitations to read another project's files.
- Running and exporting use a selected immutable revision rather than mutable working files. Keep the same work identity across revisions. Outputs record the revision, effective parameters, execution settings, resolved dependencies and asset identities/digests as available. Recording this evidence improves reproducibility but does not guarantee identical pixels or samples.
- Existing single-HTML works retain their identity and remain valid; migrate their existing definition and revision history without requiring a directory expansion or breaking Quick/Film compatibility.

#### Phase 3 implementation status

The initial migration extracts the existing revision store into `source.ts`, capture planning into `runtime.ts`, and still-output publication into `output.ts`. `index.ts` now owns the public entry point and coordinates the existing Session/Formation transaction; the previous project and scene files are removed after transferring their responsibilities. The original production scaffold is retained in `runtime.ts`. Legacy source revision hashes and physical paths are retained. The inspect response exposes a validated, derived Source definition; it does not persist a second record. The validator accepts nested file membership and typed parameters as data, with owner-supplied checks for file and asset references. Structured Source create/edit now stores a canonical manifest and verified UTF-8 file members under the same project and revision allocation; old HTML snapshots keep their original hashes and paths. The existing Formation expected-revision checks still govern edits. Structured Source capture is deliberately denied until authorized runtime isolation and dependency/asset delivery are implemented. Runtime now loads an exact verified revision through the existing Source store, exposes data-only execution state and member resolution, and disposes its ephemeral snapshot. Inspect and legacy capture preparation share this path. No live browser instance, renderer-verified capability, playback or parameter update is claimed; these remain gated on Phase 4 isolation. Production callers use `codraw/index.ts`; the existing media processing remains a separate implementation module. By explicit owner decision, the Codraw-specific Frames adapter and its preview bridge have been removed; the system-wide Frames service is unchanged. Still output publication validates PNG container structure and dimensions, persists capture settings with the source revision, and returns the latest intact published output on inspect without running source. Agent-reported provenance is retained; neither PNG container validation nor file digests establish an execution attestation. Video/audio export from a Source and verified rendering remain gated on the isolated runner. Actual typecheck, integration tests, Phase 2 acceptance and isolated execution must still be verified.

### Phase 3 acceptance

Before declaring this phase complete, demonstrate definition validation without executing author code; acceptance of minimal and nested multi-file definitions by the same interface; rejection of invalid entries, unsafe paths, invalid parameter values and unauthorised asset references; stable identity across single-to-multi-file evolution; coherent revision creation and conflict handling; and preservation of existing single-file sources. Runtime tests requiring the hardened execution contract are completed in Phases 4 and 10. No new repository folders are required merely to implement this contract.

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

These are proposed conceptual operations, not final code signatures. Do not impose all operations on every source: declared operations are discovered from its definition without executing code, and actual support is verified during authorised execution. A static drawing needs only Load, Initialise, Render, Inspect, and Dispose — not Play, Pause, Seek, or audio operations.

### `output.ts` — Output

Produces results from the executed Source. It supports previews, frame capture, images, video, and audio, according to the Source's capabilities and the runtime environment. Output must be linked to its Source version, execution settings, and the assets that produced it, and recorded through Library.

### Fate of current files

| Current file | Proposed fate |
| --- | --- |
| `project.ts` | Move its necessary responsibilities to the new foundation gradually |
| `scene.ts` | Reuse version saving, verification, and output linking |
| `media.ts` | Keep safe processing and link it to the new implementation |
| `runtime.ts` | Rebuild its responsibility |
| `frames.ts` | Removed by owner decision; no replacement adapter |

New and old files may coexist only during migration. In the end, do not keep two parallel paths for the same responsibility.

---

## 8. Phase 4 — Unify Running Graphic Libraries

Codraw does not draw instead of the libraries; it provides a running contract for a Source that uses them, discovered per Source type. Build on the existing contract — `window.READY`, `window.renderFrame`, `window.captureFrame`, `window.renderAudio` — and develop what is missing gradually instead of discarding it entirely. None of these functions is mandatory for every Source: a Source exposes only the operations its kind needs (see Section 3.4).

### Phase 4 implementation — initial increment

The existing `scripts/capture.mjs` has an explicit manual `--static WIDTHxHEIGHT` path for reviewed local HTML fixtures. It uses the same Chrome/CDP session, sets intrinsic viewport dimensions before navigation, waits for document load and fonts, and captures the viewport without requiring `window.READY`, `window.captureFrame`, fps, or a timeline. The static path does not use `--allow-file-access-from-files` or arbitrary flag overrides; it rejects temporal/audio export options. Its document-load and screenshot timeouts are provisional, not a proven whole-process deadline. It is **not** an isolation boundary and must not be invoked automatically on agent-authored Sources. The legacy cinematic path remains unchanged in behavior. Actual browser verification and the host file/network/memory containment gates remain open. No new browser runner or dependency was introduced.

The next increment adds `LoadedSource.fixtureResources()` and `capture.mjs --revision-fixture <json>` for reviewed, self-contained static fixtures. The transfer contains the selected revision ID, dimensions, entry and verified UTF-8 members, never workspace paths. The existing CDP session fulfills exact declared GET requests at a synthetic HTTPS origin, with no file lookup or network fallback for intercepted requests; other intercepted requests fail. CSP and bypassing service workers are defense in depth, not proof of process/network containment. Dependencies, Library assets, temporal and parameter delivery remain explicitly unavailable rather than silently substituted. This is fixture-only: the host does not launch the runner or expose it as an agent capability. Browser integration and independent network/file/memory containment still require testing.

A third increment implements host-only `resolveFixtureResources(policy)`. The policy must explicitly admit each dependency. The provisional fixture implementation accepts exact JS files on jsDelivr npm and unpkg with the declared package and version in the URL, no redirects or query aliases, a shared 30-second resolution deadline, at most three attempts for transient failures, a 2 MiB per-dependency budget, a 4 MiB per-image budget and 8 MiB aggregate raw bytes. These are conservative fixture limits, not final execution budgets. File-backed PNG/JPEG Library images are reauthorized through the active Session and owner, copied with bounded reads, and served at `https://codraw.invalid/__codraw_assets/<unit-id-without-r-prefix>`. Resolved bytes and SHA-256 evidence travel in the fixture package; the runner revalidates them and reports the resources actually served, including versions and IDs. No browser request triggers a download. Multiple explicit module URLs of the same package/version are accepted, allowing declared transitive imports without guessing or mixing versions. Admission for the entire dependency list finishes before any download. Transitive imports must be explicitly supplied; package-wide dependency discovery, additional asset types, runtime publication of this evidence, and full isolation remain open. Host admission is not exposed through Framer or the agent API.

A fourth increment shares `effectiveParameterValues` between saved parameter edits and ephemeral execution inputs. `Framer.edit` accepts `parameterValues` alone (with existing frame identity and expected revision), validates against the committed Source's declared constraints, and commits through Formation without replacing member code. A no-op keeps the same revision. Reviewed static fixtures accept transient overrides without committing. The runner exposes initial values as JSON at `https://codraw.invalid/__codraw_parameters`, records their digest and whether the resource was requested, and rejects malformed transfer data. Authors explicitly read and apply values; delivery is not evidence of visual effect. Live updates remain unavailable until a supervised renderer verifies the operation. This is not an agent execution grant.

A fifth increment transfers the existing Source timeline and declared temporal capabilities through the same reviewed fixture package. The existing CDP session verifies `renderFrame` and, when supplied, READY metadata against the declared timeline. An explicit `--playback` JSON sequence exercises seek, bounded play (sequential frame advances), and logical pause without introducing a parallel clock or renderer. Undeclared operations and out-of-range frames are rejected before Chrome opens. The provisional fixture cap is 32 render calls and a 60-second stepped-exercise deadline, with at most 10 seconds per render; these are not hard process limits. The last rendered viewport and exact frame/transition trace are returned. This is not real-time playback, a persistent session or an audio synchronization guarantee. Live control and automatic execution remain gated on isolation and actual browser tests.

The isolation increment adds a host-only reviewed-fixture launcher in `runtime.ts`, reusing the Linux Bubblewrap backend already used by AgentHost and the existing capture script. Unlike the agent workspace shim, it requires an administrator-provisioned dedicated read-only runtime image, a delegated cgroup v2 with memory/pids controllers, network/PID namespaces, an empty child environment and only staged input/output mounts. It enrolls a trusted waiting bootstrap before releasing the runner, verifies cgroup limits (512 MiB, no swap, group OOM, host-selected process count), bounds diagnostics/output, and kills/drains the entire cgroup before reading results or removing staging. Missing requirements fail closed; no shell fallback, no new agent API. Host-selected fixture deadline is bounded to 120 seconds and output to 128 MiB as provisional implementation limits. This is not verified containment on any deployment: the local test environment lacks Bubblewrap and writable delegated cgroups. Native helpers, real Chrome sandbox compatibility, adversarial escape tests, cleanup under host crash, runtime authorization integration and full Output publication remain open. The validation follow-up removes the writable host output mount: output and status travel through one bounded stdout envelope; `/output` is a private tmpfs and the host enforces its receive budget. This removes that particular host disk-write route, but memory accounting, process escape resistance and cleanup still require real containment tests. Fixture results are not committed outputs.

The integration increment adds explicit render and preview request contracts through existing Framer/owner admission. Production requests load the exact committed revision, check frame and transient parameters, then fail closed before downloads, execution or publication. Capability metadata reports both requests as blocked; the agent tool does not advertise them as runnable. Trusted test/operator `CodrawProjects.reviewRender` shares owner lookup, requires exact bot/session/revision and final input digest admission, composes the resolver, isolated fixture runner and Output PNG validation, and rechecks scope and revision on completion. It returns in-memory reviewed results only (`published:false`). Specific temporal frame capture does not require seek capability. Isolated result publication remains gated on proven containment, output quotas and authority integration. No second scheduler or persistent store.

### Phase 4 validation checkpoint — 2026-11-25

- Cloudflare Pages reported successful deployment of commit `99feeee`. This is a web deployment check, not a Codraw runtime test.
- The private repository could not be cloned in the local execution environment (GitHub hostname resolution failed); there were no PR workflow runs for that commit. The complete native TypeScript build and Vitest suite were not run.
- Reviewed output no longer uses a writable host mount (commit `e0668cd`); the host reads a size-bounded stdout envelope, with private tmpfs output inside the namespace. JavaScript syntax checks passed for the modified capture script and tests.
- Node 22.16 ran ten native tests on extracted, unchanged `decodeFixtureEnvelope` and `fixtureIsolationPreflight` functions: eight envelope cases and two denial cases, all passed. Equivalent cases are included in the repository tests. These are isolated function tests, not full-module or integration tests.
- The local host has Chromium 144, but the root launch refused to run without its sandbox; a non-root headless smoke with a temporary profile timed out (EGL initialization errors). Bubblewrap was absent and the cgroup hierarchy was read-only. No sandbox-disabling flag was used.
- Gate remains closed. Before Phase 5, run the native repository suite, then execute reviewed single-file/modular/parameter/temporal fixtures and negative network/file/memory/cancellation/cleanup cases on the actual provisioned isolated host. Verify output evidence and publication separately. No claim of successful rendering or production isolation is made.

### Cloudflare Pages validation migration

Automatic repository validation runs in the existing `web/scripts/build.mjs` entry when Cloudflare sets `CF_PAGES=1`. The shared `scripts/test-pages.mjs` invokes the complete root Vitest suite (TS and JS), strict TypeScript and Board checks, script syntax checks, Codraw's native Node and Python regression suites, and site Vitest. It installs only existing locked dependencies for the root and site, without lifecycle scripts or Electron binary download. Each required suite reports its exit status; failures prevent Pages publishing. Nested test builds do not recursively run the suite. GitHub Actions workflows are manual-only, retained for explicit host-specific checks rather than automatic CI. Local invocation: `npm run test:pages` after installing root/site dependencies.

Native browser cases retain their existing environment/availability gates; `DOTG_PAGES_BROWSER_TESTS=1` requires Chrome, Python, FFmpeg, and a pinned p5 test fixture. No sandbox bypass or browser installation is introduced. The Linux Bubblewrap/cgroup and OCI baseline acceptance checks still require a separately provisioned host; Pages deployment success cannot certify those tests. No test result is asserted until the actual Pages build runs. The public site bundle contains no test reports, test runner, or host runtime.

### Dependencies

Study how to record library versions and improve their availability instead of unconditional reliance on CDN — by recording the version used in the Source (see Section 3.2), not by mandatory local vendoring. Link every execution to the actual dependency versions it used. Recording a version improves reproducibility; it does not guarantee identical results, because browser version, GPU, fonts, timing, seed/randomness, and network can also affect the output.

### Multi-file execution

Load the exact selected Source revision and resolve relative imports from its explicit file membership. Support the same runtime contract for a single HTML entry and linked modules, styles and shader files. Do not require authors to concatenate them into one document. The trusted host resolves authorised Library assets and explicitly authorised versioned CDN dependencies; the isolated Source receives only approved resources and cannot issue arbitrary outbound requests. Record resolution failures (including CDN outage or missing import), the affected file or dependency and execution stage. No mandatory local library installation, independent dependency catalog or unrestricted filesystem/network bridge.

### Isolation and safety

Phase 4 hardens the minimum isolation already required before Phase 1 runtime tests (see Section 3.3 and Decision 3). Agent-authored code must never run in the trusted application context. The trusted host remains responsible for authorisation, input delivery, resource enforcement and lifecycle supervision. Chromium/CDP is the execution/control mechanism, not a complete security boundary by itself.

#### Existing implementation and required adaptation

The current `scripts/capture.mjs` (reviewed on main before this documentation update) already provides headless Chromium, CDP over WebSocket, temporary browser profiles, frame capture, optional audio export, timeouts, error reporting and browser cleanup. It uses no additional npm runtime dependency. Retain and adapt the useful execution code; no second browser runner or separate isolation subsystem is required.

| Current behaviour | Required generalisation |
| --- | --- |
| Requires `window.READY` and `window.captureFrame` before proceeding | Resolve declared Source capabilities and verify only those required for the requested operation during authorised execution. |
| READY metadata requires frames and fps | Require time metadata only for temporal work. Static Source dimensions do not imply a timeline. |
| Optional `window.renderAudio` | Keep audio optional, only for Sources that support it. |
| `CINECODE_FRAME_TIMEOUT` defaults to 180 seconds for an evaluation (frame, READY or audio chunk) | Separate initialisation, frame, audio/processing and overall export budgets; evaluate the new provisional targets rather than silently imposing them on all existing works. |
| Starts Chrome with `--allow-file-access-from-files` | Remove unrestricted file access from the untrusted Source execution path; deliver only authorised revision resources. |
| Kills tracked browsers on exit and attempts temporary profile cleanup | Preserve useful cleanup; ensure cancellation, deadlines and failures terminate all associated child processes and release resources, not merely reject a CDP promise. |
| Existing runner has no proven per-Source file/network allowlist or enforced total memory cap | Establish and test these boundaries before permitting automatic execution. |

The existing capture tool is not proof of live preview, general static rendering, isolation or hard resource enforcement. Existing cinematic Sources may continue to use their supported hooks; they are not the mandatory contract for every Source.

#### Runtime lifecycle and optional operations

`runtime.ts` owns the general lifecycle: Load → Initialise as needed → Execute/Render → Inspect → Dispose. Reuse `capture.mjs` implementation where applicable; avoid duplicate control paths. Load selects a specific authorised revision and resolves its inputs. Inspect of the declarative definition requires no execution; inspection of a running instance is an authorised runtime operation.

Static work needs only the basic lifecycle (Load, Render, Inspect and Dispose; initialisation is internal as needed). Temporal playback, pause, seek, frame capture, audio and live parameter updates apply only when declared, relevant and verified. No mandatory `READY`, `captureFrame`, timeline or audio hook for static work. A static export still requires a supported output/capture path. Unsupported operations return an explicit diagnostic rather than creating a synthetic timeline or claiming success. Do not discover declarations by evaluating arbitrary author code.

#### Execution triggers (adopted)

| Request or event | Behaviour |
| --- | --- |
| Create Source or save an edit | Persist the authorised revision only; no implicit execution. |
| Read definition, declared parameters or capabilities | Data-only inspection; no execution. |
| Open saved work | Return the last valid saved output and its revision; no automatic Source execution. If no output exists, indicate that explicitly. |
| Framer Render request | Execute the selected revision after permission, capability and isolation checks. |
| Framer Preview request | Start an authorised, isolated preview of the selected Source. |
| Parameter change during an authorised preview | Update automatically only if the verified Source supports it; otherwise report that reinitialisation or a new execution is required. Transient preview changes do not commit a revision. |
| Framer Export request | Execute the selected revision using the relevant export budget and capability; publish only validated output. |
| Combined create-and-render or other explicitly authorised execution request from an agent | Allowed once the required isolation has been proven; no extra human approval per frame when existing Dotg authority already covers the operation. |
| Cancel, timeout, failure or end of preview | Stop the run and release its resources; do not leave an unsupervised background execution. |

All execution requests, including updates within a preview, remain bound to the initiating actor, bot/session scope, selected revision and approved resources. Opening, saving, a graph link or a Source declaration never grants execution authority. Phase 1 remains restricted to manual reviewed test fixtures; automatic agent execution is gated on demonstrated containment and relevant resource controls, not merely on implementing an API or on the passage of a phase.

#### Files, dependencies and network

- Default deny. Resolve the selected revision's normalised relative paths and approved Library references through existing authority checks. Reject traversal, absolute host paths, symlink escapes and cross-work or cross-bot access without explicit authorisation. Do not expose credentials, environment variables, application cookies, privileged APIs or arbitrary file bridges.
- Supply only the authorised files/assets through an isolated resource-delivery boundary. The Source may use relative imports and declared resources without inheriting access to the rest of the host filesystem.
- Block direct outbound networking from author code, including attempts through browser resource loads, redirects, workers or alternate request mechanisms. The trusted host may retrieve explicitly authorised versioned dependencies on demand; enforce the same policy across redirects and transitive requests. The author cannot turn this into a general network proxy. The exact mechanism must be verified against the target host and fail closed when unavailable.
- Use native browser facilities and on-demand CDN libraries; no mandatory npm installation, mandatory local vendoring or single imposed library. Record requested and resolved dependency identities and available content evidence for the selected execution.
- For a transient dependency delivery failure, allow an initial attempt plus **at most two retries**, using the same authorised dependency/version and bounded by the run deadline. Never retry indefinitely, retry an access denial, silently substitute a library/version, bypass policy or extend the resource budget to conceal failure. Record the requested dependency, failure stage, attempts and actionable reason without exposing secrets.
- If delivery fails, return a structured failure to Framer. The Source revision and the last valid published output remain intact and identifiable. Partial, timed-out or invalid output must not replace a valid output.

#### Initial execution budgets (provisional)

| Resource | Initial target | Enforcement and meaning |
| --- | ---: | --- |
| Initialisation | 30 seconds | Bounded loading/initialisation of an execution; dependency retries do not reset the deadline. |
| Individual frame | 10 seconds | Per requested frame/render operation, not the entire animation or film. |
| Total Source size | 64 MiB | Aggregate declared revision file contents, checked before execution; not a per-file allowance. Assets and fetched resources require separate bounded limits. |
| Execution memory | 512 MiB | Initial target for the execution's resource envelope; validate using the relevant host-level enforcement across its process group, not merely a JavaScript heap setting or CDP metric. |
| Dependency retries | 2 | Maximum retries after the initial attempt for transient failures only. |

30 seconds and 10 seconds are stricter than the existing 180-second evaluation default. These are **initial configurable targets to benchmark**, not established performance guarantees or evidence of present enforcement. Do not apply them retroactively to the legacy capture CLI without testing. No caller may bypass host-authorised resource maxima by supplying its own configuration. Record effective limits and observed failures. Calibration and exact host mechanisms are implementation work; do not treat an unsupported limit as successfully enforced.

Bound whole-export time separately based on the work and authorised environment; do not use the 10-second frame target as the total export deadline. Audio processing, download sizes, output dimensions/bytes, number of files, concurrency and native subprocesses also require explicit bounded policies before the relevant capability is enabled. Do not invent final numeric values for those not yet agreed. Measure representative 2D, 3D, shader, temporal and audio works to establish practical defaults.

#### Process isolation and cleanup

Reuse existing process and temporary-profile cleanup where useful. Browser execution requires an appropriately isolated and supervised environment, with the browser sandbox enabled where supported, no trusted application origin, no shared privileged browser profile, and independently enforced file/network/resource boundaries. CDP controls execution and reports diagnostics; a CDP timeout is not termination and CDP cannot by itself enforce a total process memory budget.

Native Python, FFmpeg and other authorised helpers are not isolated by Chromium. Run them under their own bounded host process containment with only approved inputs/outputs, a deadline, controlled environment and network policy, and termination of their subprocesses. Do not expose an arbitrary shell bridge to the Source. Reuse current Dotg authority and supervision facilities where available; do not create a second process-management subsystem.

On success, error, cancellation, timeout or abnormal exit, close execution handles, stop associated browser/native descendants, release temporary profiles and staging resources, and preserve durable Library-managed Source/output records. If the environment cannot enforce the required controls, the relevant execution capability is unavailable; do not claim safe operation or fall back to an unisolated runner.

#### Diagnostics and Phase 4 acceptance

Return through Framer the selected revision, requested operation, execution stage, effective budgets and relevant safe error information (such as source-relative file/line, missing dependency/version, unsupported capability, timeout, resource exhaustion, cancellation or policy denial). Keep detailed diagnostics scoped to the authorised caller; never expose other works' paths, secrets or forbidden resource existence.

Before enabling automatic execution or completing Phase 4, demonstrate:

- The same runtime path supports authorised static single-file and modular Sources, and temporal/audio work where supported; no mandatory cinematic hooks for static work.
- Declaration discovery does not execute source; declared support that cannot be verified returns an explicit failure.
- Create/save/open/definition inspection do not execute code; explicit authorised requests and supported live preview updates do, and unauthorised requests do not.
- Allowed revision imports, Library assets and approved dependency delivery work, while unsafe paths, unapproved imports, direct network access and privilege escapes are denied.
- Temporary dependency failure performs at most two bounded retries after the first attempt; permanent/policy failures do not retry. No version substitution. Failed execution leaves the last valid output and Source unchanged.
- Actual deadline and memory enforcement, cancellation and hung-execution termination are tested at the host level, including browser descendants and native helpers. Resources are released and repeated runs do not leave orphan processes or profiles.
- The provisional budgets are measured and calibrated for the real target environment; record which capabilities remain blocked rather than treating untested controls as passing.
- Output is validated and linked to the exact authorised revision and effective execution inputs. No partial output is published as a successful replacement.

These are acceptance requirements, not completed tests. Implementation must remain inside the existing Codraw/Framer responsibilities and reuse current runner code where appropriate. No new folders, alternate rendering engines, independent scheduler, Board or Workspace execution path are introduced by this decision.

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
| Legacy administration | `guard.py`, `hook.cjs`, `handoff.py`, `snapshot.py`, `usage.py`, `keys.py` | Retire independent ownership only after preserving useful rules, migrating consumers and proving compatibility; see the detailed inventory below |

### Source-backed legacy inventory and preservation policy

This inventory is based on inspection of the current repository sources before adopting Decision 4 (including `guard.py`, `make.py`, `keys.py`, their named consumers, and the existing specialised checks). It identifies concrete responsibility groups and known overlaps, not a claim that every function has been executed or that identical algorithms have been proven equivalent. During Phases 1, 2 and 5, compare implementations and callers before consolidating. A reference document that describes a check is not proof of an equivalent executable check.

#### `guard.py` — retain creative intent, retire Claude administration

The existing guard is a Claude Code event hook (`prompt`, `tool`, `stop`), operating on film directories, tool names, transcripts and temporary state. It is not a general Codraw execution or security boundary; its exception handler normally exits successfully on internal errors. Do not adopt that fail-open behaviour for any Dotg permission, isolation or publication check.

| Existing implementation / evidence | Preservation and destination |
| --- | --- |
| `card_unwritten`, `build_rules_unread`, `writes_picture` | Preserve intentional choices of medium, finishing and motion devices, including a deliberate choice of none; reuse existing `references/finish.md`, `motion-design.md`, `craft.md` and film guidance where covered. Preserve any missing useful guidance there. Do not require STATE.md, a director card or a pre-code approval for general Sources. |
| `ideas_unprepared`, `idea_prep_missing`, `idea_unprepared`, `overlap_checked`, `habit_image_unasked` | Preserve exploration of distinct ideas, avoiding unrequested habitual imagery, and respecting the user's own direction; use existing creative references and `deal.py`/style knowledge. No mandatory rounds, keyword gates, prediction workflow or transcript heuristics. |
| `board_unprepared` | Preserve reference diversity and the user's choice of medium/look; existing `direction.py`, `deal.py` and style resources are relevant. A direction board is optional creative work, not the Dotg Board or a runtime prerequisite. |
| `gates` keep-list check for revision notes | Preserve explicitly requested unchanged parts when editing. Apply through existing task context, Source revision and Formation edit scope. No forced notes/round-N.md format. |
| `cold_read_missing`, `script_sha`, `noted`, `script_rows`, `script_unread` | Preserve independent script comprehension, complete material shown for review, and review tied to the actual revision. Use existing Session/task context and optional film-review guidance; no transcript polling, minimum report byte counts or unconditional film approval gate. |
| `gates` draft checks and long-film comprehension review | Retain relevant technical cut checks via existing quality tools, and optional independent comprehension review for narrative work. Report unresolved issues honestly. Do not treat duration thresholds or review-file timestamps as general publication authority. |
| `unshown`, `delivery_choices`, `open_gate`, `stop`, `approved_and_idle` | Preserve the intent of showing the actual deliverable before asking for feedback and respecting approval/stop requests. Existing Session, agent and UI ownership; no Claude SendUserFile/wrap_up protocol, forced review buttons or automatic next-stage progression. |
| `key_touch`, key-file and shell regex rules | Preserve secret non-disclosure, but enforce it at the actual Dotg authorisation, credential and isolated resource boundaries. Regex-based transcript/tool policing is not security enforcement. |
| `helper_brief`, `helper_bounds`, `scoped_handoff` | Preserve clear task scope and completion expectations; use existing agent task machinery and `brief.py --dotg`. Do not copy helper routing, model-selection defaults, call-count bookkeeping or shared-film-file locks. |
| `image_size`, image-size checks, `prompt`, `once`, `seen`, language/context checks | Keep useful review thumbnails through `qc.py thumb` and concise task context through existing host facilities. Legacy 1.2-megapixel, 25-call and 160K/260K-token policies are not adopted as Codraw limits. Do not create a separate language detector, chat budget system or temporary guard state. |

Where a creative rule is already represented in a reference, keep one authoritative version and add only missing substance after comparison. The user's creative choices remain controlling; advisory rules are not mandatory restrictions. Security and execution checks are governed by Decision 3, not by the former hook.

#### `make.py` — preserve production and quality, not a required film cycle

The current script orchestrates stills, draft, final and cut checking. It invokes the existing capture, mix, mastering and QC tools, contains additional checks of its own, and conditionally publishes a validated output using temporary-file replacement. Preserve useful operations and evidence; do not make `STATE.md`, `shots.json`, draft approval, a viewer report or a film mode prerequisites of general Source execution.

| Existing functions / operation | Responsibility to retain | Existing owner or destination |
| --- | --- | --- |
| `frame_size`, `even`, `probe`, `variant_of` | Intrinsic output size, optional aspect variants, encoder-compatible dimensions and source probing | Source definition / Runtime / Output; do not impose film aspect presets on all works |
| `render`, `stills`, `check`, `Step.run` | Capture selected frames, render picture, capture audio, mix/master, mux, inspect and report | Existing `capture.mjs`, `mix.py`, `master_audio.py`, `qc.py`; Runtime coordinates and Output publishes. Retain required sequencing as optional operations, not mandatory stills→draft→final |
| `delivers`, temporary delivery copy and atomic `os.replace` | Valid output is published only after checks; failed/partial output must not replace the last valid result | Output / Library, with exact Source revision and Formation commit where appropriate; do not transplant film-specific gate predicates as a universal validity test |
| `disk_short`, `missing_tools`, `unplugged_line`, `read_json` | Resource/prerequisite diagnostics, safe input validation and explicit failures | Runtime and existing authorised environment checks; validate estimates/limits against Decision 3, rather than inheriting film-specific budgets |
| `too_dark_line`, `blank_line`, `report_lines`, `small_sheet` | Measured darkness/blank/freeze/repetition diagnostics, contact sheets and useful QC reports | Compare with `qc.py` black/bright/freeze/dup/hook/sheet and `scene_check.py` action/repeats. Preserve missing measurements once; intentional black/static content must not be universally rejected |
| `av_start_line`, `sound_sync_line`, `lead_silence` | A/V start alignment, effect onset timing and trim-aware silence detection | Technical audio/quality tools (`master_audio.py`, `qc.py`, `scene_check.py`, `mix.py`) where equivalent; retain missing executable checks in the relevant existing script. Legacy 20/40 ms thresholds are contextual defaults, not fixed universal limits |
| `sound_budget_line`, `sound_buried_line`, `sound_thin_line`, `peaks`, `sound_source_line`, `sound_by_choice` | Sound balance, audibility, sparse/overloaded sound design, respecting chosen silence or music-only work | Existing audio/QC tools and optional sound guidance; preserve genuinely missing measurements, avoid mandatory soundtrack or external samples |
| `music_palette`, `progression_shape`, `music_choice_line`, `music_line`, `own_music_file`, `sound_plan` | Chosen music source, musical structure/rhythm, licensing, preserving the user's own track, optional mixing | Existing sound/reference guidance, `beat_grid.py`, `mix.py`, `sounds.py`, `samples.py`, Library asset records. No global shown-music history as a second catalog or enforced taste rule |
| `rhythm_line`, `tempo_card`, `bounds_of`, `motion_per_second`, `rests_line` | Scene timing, pacing variation, rests and motion-versus-speech analysis | Compare with `validate_shots.py`, `scene_check.py`, `beat_grid.py`; keep additional useful measurements, film pacing thresholds as optional judgement |
| `voice_spans`, `layer_seconds`, `script_table_spans`, `text_spans`, `narration_line`, `ending_need`, `ending_line`, `words_before_card`, `end_card_line` | Narration/text timing, readable holds, room for endings | Existing captions/shot validation/writing guidance and applicable optional film checks; retain missing timing calculations. Legacy 2/4/6-second ending targets are creative heuristics, not universal duration laws |
| `text_line`, `words_line` | Text inspection/readability and writing checks | Reuse capture text-check, `type.mjs`, `words_check.py` and existing typography/writing guidance; avoid duplicating parsers. Language/style preferences must remain optional and support the user's language |
| `taste_line`, `ai_palette_line`, `cliche_line`, `colour_line`, `old_cg_line`, `format_copy_line`, `view_line` | Creative review of palette, clichés, effects, visual direction and reuse | Preserve meaningful advice in existing looks/style/creative references; optional measured review where useful. Never prohibit a palette, style, effect or user-requested repetition as a general rule |
| `credits_file`, poster generation, `cover_platforms`, loop checks | Attribution, optional poster/cover variants, loop continuity | Library provenance/licences, Output and existing QC tools; variants only when requested, not mandatory film deliverables |
| `mark_running`, `clear_running`, `wait_cmd`, `next_version`, `draft_gate`, `notes_since`, `viewer_report`, `guard_off`, `remember_film`, `show`, `finish` | Retain useful cancellation, diagnostics and coherent output/revision bookkeeping, not the old host orchestration | Existing Runtime lifecycle, Framer, Session, Library and Source revisions. Retire independent PID/status files, numbered-delivery authority, viewer/approval protocol and global history only after their consumers are migrated |

These are responsibility-level assignments, not instructions to duplicate the listed functions into new files. Some rules already exist in references or specialised scripts; compare the actual behaviour first. Where an executable check is unique, keep its working implementation or extract it into its existing responsible module/script with a regression fixture. Do not silently downgrade a useful measured check into a prose note. Creative review signals remain distinct from technical validity and security gates. An optional film workflow may still compose existing operations via Framer without becoming a new engine.

#### `keys.py` — live dependency, not creative knowledge

The inspected implementation resolves credentials via environment → current film `.env` → `CINECODE_KEYS` or `~/.cinecode/keys.env`; it also implements credential presence reporting, local store writes, import/remove and editor/terminal interaction. Its local-store mode and non-printing conventions do not by themselves establish Dotg scope or isolation.

Verified current consumers:

| Consumer | Dependency | Required migration |
| --- | --- | --- |
| `asset_search.py` | imports `keys`, calls `keys.get("PIXABAY_API_KEY")` | Supply authorised asset-search provider credentials through the existing host; preserve usable search and clear missing-credential diagnostics |
| `tts.py` | imports `keys`, calls `keys.get` for Gemini/ElevenLabs | Preserve TTS and provider selection; pass only authorised provider credentials to the trusted helper, never to the Source |
| `runtime.ts` | explicitly sets `CINECODE_KEYS` to a controlled path for script execution | Review the actual host invocation and migrate its compatibility path together with the consumers; do not assume the current path is the final credential architecture |
| `init_film.py`, `SKILL.md`, inherited documentation and tests | tool inventory, key setup instructions and standalone compatibility | Update references/installation inventories only after verifying the new authorised provider path |

Preserve provider resolution and clear non-secret missing-key diagnostics; do not transfer a second key database, automatic local `.env` lookup or global home-directory access into general Codraw execution. Use the existing Dotg provider/credential mechanism where verified suitable. If an authorised provider credential mechanism is absent, record the affected capability as blocked rather than inventing an unscoped store or leaking keys. A compatibility adapter, if necessary, must be minimal, scoped, and temporary or explicitly justified within the existing architecture. Verify all direct, indirect, dynamic and installed-skill consumers before removing `keys.py` or any of its compatibility functions. Never read, print, migrate or delete actual user secrets as part of a source refactor without appropriate separate authorisation.

#### Remaining administrative and context scripts

| File | Existing responsibility | Adopted disposition |
| --- | --- | --- |
| `hook.cjs` | Claude hook bridge, Python executable discovery and global cache | Retire Dotg hook integration; reuse existing Runtime prerequisite checks. Preserve standalone compatibility only until consumers/inventory are addressed |
| `handoff.py` | Claude session handoff, terminal/editor/clipboard integration | Session and existing agent continuity; no Claude-specific child-session or clipboard mechanism in Codraw |
| `snapshot.py` | Local per-film Git snapshots of text | Use existing Source revision integrity, Formation and Library; no nested Git repositories or second history mechanism |
| `usage.py` | Reads Claude transcripts and estimates token usage/cost | Outside Codraw; existing agent/model usage facilities own accounting. Do not copy pricing tables or transcript access |
| `brief.py` | Formats helper/task briefs; existing `--dotg` mode emits a compact brief for `task_start` | Keep the useful side-effect-free Dotg brief; do not reintroduce model/agent routing or a new task manager |
| `formats.py` | Reusable creative formats/styles, currently with a legacy global saved-format location | Preserve creative reuse as existing authorised Library/skill/reference content, not a new style store or training system |
| `init_film.py` | Optional Quick/Film scaffold; existing `--dotg` mode avoids copied tools, agent files and Git | Keep old work compatible and the optional useful template operation. General Source creation does not depend on film scaffolding |

The native section of `SKILL.md` already disallows using Claude hooks/handoff/usage as substitutes for Dotg host security or lifecycle, and already directs scoped production briefs to Dotg's task tools. Retain this boundary. Do not delete old files merely because they are not used by the native path; inspect standalone/installed-skill and compatibility consumers first.

### Migration order and dependency gate

1. Phase 1: inventory actual functions, call sites, shell/subprocess invocations, documentation, staging/installer manifests, templates and tests; record behavioural references or evidenced failures/blockers. Preserve licences and known legacy projects.
2. Phase 2: compare overlap before extracting shared drawing, motion, typography and sound helpers. One implementation per genuinely shared responsibility; preserve necessary technique-specific differences.
3. Phases 3–4: establish Source/Runtime/Output ownership, authorised input/credential boundaries, verified process lifecycle, diagnostics and coherent revision/publication rules. No dependency on Claude hooks for safety.
4. Phase 5: adapt one responsibility group at a time in the existing files; reuse specialised algorithms and existing references. Keep old/new paths only during necessary migration, not as parallel permanent engines. Test optional film and general Source operations separately.
5. Migrate every credential consumer and verify authorised success, missing/denied credential failure and non-disclosure before retiring legacy credential lookup. Do not expose any secret to untrusted Source execution.
6. Remove a legacy file or responsibility only when actual remaining callers are migrated or a documented compatibility boundary is retained, the useful behaviour is preserved and tested, and relevant guards pass. Update SKILL.md, initialisation/staging lists, references and tests consistently. No wholesale deletion or forced file-count reduction.

### Phase 5 acceptance (adopted)

- Each inspected legacy responsibility has an explicit keep/adapt/retire/compatibility disposition, evidence of its current callers and an identified existing owner. Verify the inventory against actual source and installed/staged paths at implementation time.
- Technical checks retained from `make.py` have representative positive and negative fixtures, including output failure preserving the previous valid result, A/V and audio timing where supported, and diagnostic reporting. Compare equivalent implementations before removing duplicates.
- Optional film creative guidance remains accessible; static, modular, 3D and other non-film Sources are not forced through film stages, script approvals, direction cards, fixed taste rules or legacy session gates.
- Asset search and TTS use authorised scoped provider credentials, report missing credentials without secret values, and cannot bypass the runtime isolation policy. `keys.py` cannot be retired while unresolved live consumers remain.
- Dotg Session, agent task/permission machinery, Formation, Meta, Synapse, Library, Source revisions and Runtime retain their existing respective ownership. No independent Claude lifecycle, usage/accounting, local Git history, credential store, project manager, scheduler or parallel graphics runner is introduced.
- Existing useful Quick/Film works and tool entry points remain compatible or have an explicit tested migration. Removed paths have no unresolved required references; regression tests and architectural guards remain intact.

Decision 4 authorises this migration policy, not immediate deletion or implementation. No legacy script has been changed by adopting this plan, and no behavioural equivalence or runtime success is claimed.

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

Provide a minimal single-file example and a linked multi-file example using the same Source definition and runtime contract. Demonstrate natural growth through optional modules and folders without imposing a fixed project tree or duplicating common creative helpers. These are examples, not mandatory source layouts.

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

This is a core phase for the vision. A frame is not just a resulting image; it is a continuing work whose source can be revisited and edited. When the user or the agent edits the work, keep its identity, produce a new Source version when needed, and link the output to the version that produced it. Do not attempt to extract a general Scene Graph from arbitrary code. A Source may expose controllable parameters such as colours, sizes, lighting, and speed. Structural edits are done by editing the Source itself. Support individual file edits, additions, removals and renames without rewriting unrelated files. A single-file Source may grow into a modular work under the same identity; every committed revision records the complete coherent file set and validated parameter values. Use existing Formation conflict checks and Library-backed history, not a separate source repository or history engine.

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

The existence of a file or a description of a capability is not proof that it works. Framer exposes the declared Source parameters and capabilities without executing author code, distinguishing declarations from runtime-verified availability and current authorisation. Single-file and multi-file Sources use the same Framer operations.

### `index.ts`

Receives capability requests, validates them, and calls Codraw using Dotg's current permissions and context. Framer creates no drawing engine and contains no duplicated Codraw implementation. Apply the adopted execution trigger matrix in Phase 4: no implicit execution on save/open/definition inspection; execute only authorised requests and supported updates within an authorised preview. Surface failure diagnostics and preserve the last valid output.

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
7. **Source editing** — create a single-file Source, grow it into a nested multi-file Source and edit, add, rename and remove individual members while retaining work identity. Test declarative parameter discovery without evaluation, validation and supported preview/update behaviour.
8. **Revision integrity** — bind output to the complete immutable Source revision (definition, file membership/content, effective parameters), actual resolved dependencies, assets and execution settings; verify older revisions are unaffected by later edits and stale updates conflict. These records improve reproducibility, not guarantee identical output on re-run (see Section 3.2).
9. **Diagnostics** — report code, loading, dependency/version, policy, unsupported-operation, timeout and resource errors with the affected execution stage; test bounded retries and fail-closed behaviour without losing the last valid output.
10. **Isolation** — reject unsafe entry/member paths, traversal, unauthorised assets and undeclared imports; prevent unrestricted host file/network access, enforce host-level resource limits and terminate hung execution and descendants. Verify approved resource delivery separately from outbound Source networking; test native helper containment, cleanup and explicit execution triggers as specified in Phase 4.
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

1. **Baseline** — pin down and test what exists under minimum isolation; pass Canvas2D, native WebGL2 and existing frame capture, assess all required coverage, diagnose CI and preserve behavioural evidence before refactoring (Decisions 1 and 3).
2. **Unification** — unify duplicated executable functions and extract the useful ones from the templates.
3. **Core** — rebuild Source, Runtime, and Output with the adopted single-entry, multi-file-capable Source definition.
4. **Execution** — adapt the existing Chromium/CDP runner, harden isolation, enforce the adopted trigger and dependency-failure policy, benchmark provisional limits, and unify the per-Source running contract.
5. **Scripts** — preserve verified creative algorithms, technical checks and optional film guidance; migrate credential and other legacy consumers to existing Dotg owners before retiring independent administrative responsibilities (Decision 4).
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
- No mandatory single HTML file, mandatory source directory layout, parallel project manager, source metadata authority or history engine.
- No execution of arbitrary author code for parameter or capability discovery.
- No implicit execution on create/save/open; no automatic agent execution before proven isolation; no unrestricted host file or direct outbound network access from Source code.
- No silent dependency substitution, unbounded retries, unisolated fallback or claim that CDP alone enforces memory/process containment.
- No second browser runner, separate execution engine per graphics library or parallel process-management subsystem.
- Floorplan is deferred as a separate later initiative; no integration, extraction or dependency on it in this rebuild.
- No Workspace; Board is display only, not part of Codraw.
- No film production cycle imposed on all work.
- The existence of a file is not proof that a capability works.
- No untested baseline reported as passed; no deletion of useful existing implementation before replacement validation, no bypass of isolation or architectural guards to obtain a green baseline.
- No absolute guarantee of identical results on re-run; version recording improves reproducibility only.

---

## Status

- This plan is built on an inventory of the actual source at baseline `021ff351`.
- Running all tools, isolation, and removing duplication have not yet been proven.
- Phase 1 evidence remains on `codraw/phase-1-baseline`; see [baseline evidence](docs/baseline.md). The separate `codraw/phase-2-unification` branch contains an initial experimental motion extraction at the user's direction. Quick remains the unchanged standalone reference; camera imports the common math and Film scaffolding includes the dependency. No runtime acceptance, deletion of legacy Quick functions or merge is authorised by this work.
- Decision 1 (Baseline) is adopted: mandatory minimum isolation, Canvas2D, native WebGL2 and frame capture pass gates, complete required coverage, evidence-based result classification, CI diagnosis and preservation criteria. No baseline results have been established yet.
- Decision 2 (Source and Parameters) is adopted, including first-class multi-file Sources, declarative discovery and revision ownership. Exact API signatures and serialization are implementation details.
- Decision 3 (Execution and Isolation) is adopted, including reuse of the existing Chromium/CDP runner, explicit execution triggers, bounded dependency retries, fail-closed behaviour and minimum/hardened isolation gates. Initial resource targets remain provisional and untested.
- Decision 4 (Legacy Scripts) is adopted: source-backed preservation map, optional creative guidance, technical quality checks, live credential dependencies and evidence-gated migration/retirement. No script has been removed or changed.
- All four architectural decisions are closed. Phase 1 remains in progress until the operational Baseline passes under demonstrated minimum isolation. No automatic agent execution, later-phase refactor or legacy deletion may bypass its applicable gates.
