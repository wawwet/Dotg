# Codraw Phase 1 — Baseline evidence

**Status:** In progress; Phase 1 is NOT passed. No graphical Source execution has been performed.  
**Reference:** `021ff351ab27a6878311fe02c2131a01bece701d`.  
**Planning head / branch start:** `c946c65cca30d0882e4ab22dcd624e7f38b8e9f1`, branch `codraw/phase-1-baseline`.

## CI evidence

| Run | Job | Observed result |
| --- | --- | --- |
| [45443787574](https://github.com/wawwet/Dotg/actions/runs/45443787574) | 138621841428 | Failed; steps array empty; 2 seconds between start and completion. Logs request returns HTTP 404 BlobNotFound. |
| [45388006628](https://github.com/wawwet/Dotg/actions/runs/45388006628) | 138423914977 | Failed; steps array empty; 2 seconds between start and completion. Logs request returns HTTP 404 BlobNotFound. |

The actual cause of the CI failures is unresolved: no step output is available. Do not assert billing, compiler failure or the README mismatch as the sole cause. Obtain the Actions run annotation or runner/billing evidence when available.

Confirmed independent test defect: `test/codraw-layout.test.ts` asserted that `README.en.md` existed and read it for upstream attribution. The tracked file is `src/codraw/readme.md`, which also contained a stale link to the absent file. The repair preserves both the existence and attribution assertions, points at the real lowercase file, and restores the verified upstream link and MIT licence attribution. No guard has been removed. A full Vitest/CI run is still required.

## Isolation and execution

The inherited capture runner launches a file URL with `--allow-file-access-from-files`; it has no demonstrated per-source network/filesystem boundary. The existing Framer and capture browser regressions are not isolation evidence. No reviewed graphical fixture may run outside demonstrated containment.

The available local environment has Node 22.16.0, Chromium 144, FFmpeg and FFprobe, but repository Git fetch is blocked by DNS/network access; Docker/Podman and bubblewrap are not installed. Do not treat Chromium availability as proof of host isolation. The manual Phase 1 harness, where available, must run only reviewed fixtures in a verified disposable host execution boundary. No automatic agent execution or unsafe fallback. Exact image provisioning and enforcement must be verified on the target host before using the harness as evidence.

## Initial acceptance record

| Capability | Result | Reason |
| --- | --- | --- |
| Minimum isolation | Blocked | No demonstrated complete boundary for the actual repository runner in the available environment |
| Canvas2D | Blocked | Minimum isolation prerequisite not demonstrated |
| Native WebGL2 | Blocked | Minimum isolation prerequisite not demonstrated |
| Frame capture | Blocked | Minimum isolation prerequisite not demonstrated |
| Three.js | Blocked | Isolation prerequisite plus authorised versioned dependency delivery not demonstrated |
| p5.js | Blocked | Isolation prerequisite plus authorised versioned dependency delivery not demonstrated |
| Web Audio | Blocked | Minimum isolation prerequisite not demonstrated |
| Audio mixing | Blocked | Native helper process isolation prerequisite not demonstrated |

These are prerequisite assessments, not attempted graphical or audio executions. No measured output, timing or memory result is available. Required coverage and the three minimum pass gates remain unsatisfied. No later-phase migration is authorised by this evidence.

## Manual containment harness (implementation candidate)

`tests/baseline.py` is a test-only harness that invokes the existing `scripts/capture.mjs`, not an application runner. It uses a reviewed, already-provisioned local Linux OCI image with Node 22+, Chromium with its sandbox enabled, Python and FFmpeg. Docker is one test-host option, not a production dependency or architectural requirement. It never pulls an image or passes a no-sandbox flag. It stages only the fixed reviewed fixtures; starts containers without external networking, host capabilities or privileged access; uses a read-only source mount and disposable output; checks effective cgroup limits, host sentinel isolation and a controlled timeout/descendant cleanup fixture before the controlled browser probe and template runs. If any required control is unavailable, stop and record the blocker.

Run manually on an appropriate test host, substituting the verified local immutable image ID:

```sh
python3 src/codraw/tests/baseline.py --image sha256:<reviewed-image-id> --out /path/to/new-evidence-directory
```

The harness is an initial candidate for minimum containment, not proof of a safe production runtime. Its actual Docker/Chromium execution, cleanup and fixture outputs are not yet verified. No authorised CDN delivery is implemented in this harness; Three.js and p5.js still require that prerequisite. It collects candidate Canvas2D/WebGL2 capture outputs for decoded/content review and does not satisfy the full seven-check matrix, audio checks or Phase 1 acceptance by itself. The existing 180-second capture evaluation default is unchanged; the harness applies a separate bounded overall deadline and provisional 512 MiB container limit. No workflow is enabled to run this automatically.

## Local execution evidence — 2026-11-24

Tested in the local Linux execution environment, independently of GitHub Actions. Branch reference at start: `c737d7bdead233a5c1972b597f77e356aca41a69`. The inherited capture file was transferred from the authenticated repository file response into the local test area and verified with `git hash-object`: **`4be2d544eb2d9ba0526c0fd832ef65478732c7e6`**, matching the repository blob exactly. No code modifications were needed for these CLI tests.

### Actual capture CLI checks

Node v22.16.0: `node --check capture.mjs` passed. Ran the existing `test_capture.py` Arguments cases manually against the exact captured script, with a nonexistent Chrome executable override for the invalid-argument cases (to ensure no browser is intentionally launched). The help command passed and all 14 invalid options exited with code 2, named the relevant option, and left no output directory.

- Workers: fractional, nonnumeric, zero, infinite and missing values.
- Start/end: fractional start and negative end.
- Quality: greater than one and missing value.
- Format: unsupported webp.
- Frames: nonnumeric member, empty member, negative index and fractional index.

**15/15 CLI cases passed; 0.56 seconds total.** This is actual non-rendering execution evidence for the existing capture script, not a pass for the frame-capture graphical capability or the full Python/Vitest suite.

### Local host containment feasibility (controlled fixtures only)

The environment provides Node v22.16.0, Chromium 144.0.7559.96 and FFmpeg/FFprobe 7.1.5. Direct Git fetch fails DNS resolution; the repository is private. Docker, Podman and bubblewrap are absent. No real repository graphical Source was executed.

| Controlled check | Observed result |
| --- | --- |
| User, mount, network, IPC and PID namespaces | Created using local Linux namespace support; network namespace distinct from host. |
| Isolated loopback | Enabled within the network namespace; no default route. |
| Outbound connection to a test address | Denied with errno 101 (Network is unreachable). |
| Filesystem separation | Non-root controlled fixture in a disposable tmpfs/chroot after capability drop and no-new-privileges; host sentinel absent, approved fixture readable, source bind read-only, scratch output writable. |
| PID namespace termination | Started an init and a child; forced termination of namespace init resulted in exit 137 and neither probe process remained. |
| Fresh procfs mount | Blocked: Operation not permitted / VFS mount too revealing. |
| Per-run cgroup limits | Unavailable: cgroup2 mounted read-only, host environment memory limit 4 GiB, pids.max unlimited. This is not the agreed per-execution 512 MiB/128-PID containment candidate. |
| Chromium startup under the restricted local filesystem/network/PID setup | Failed even with the controlled blank document: trace/breakpoint trap, exit 133. Browser sandbox was not disabled. Exact Chromium failure cause has not been established. |

These local feasibility checks were ephemeral controlled host probes, not the committed Docker harness or a newly adopted production runtime. Partial containment evidence is useful but does **not** prove the complete minimum browser/native boundary. Do not run the graphical fixtures using an unisolated fallback. The reviewed OCI harness remains unexecuted, because the required host/image is absent. All three graphical minimum pass gates, remaining audio/CDN-dependent coverage and the full CI/typecheck/Vitest diagnosis remain unsatisfied. Phase 1 is still blocked at verified browser containment, with the exact existing capture CLI now tested locally.

## Phase 2 preparation — static overlap and extraction inventory

**Scope:** preparatory source inspection under the Phase 1 inventory requirement. Phase 2 implementation is not started. The approved minimum isolation and graphical pass gates are still unresolved. No extraction, replacement, new shared runtime file, template edit or behavioural equivalence claim is made.

Inspected at branch commit `75bcd224f8e3591678da727d003759469728b9c8`. Source blob identities:

| Source | Git blob |
| --- | --- |
| templates/quick/film.html | 4a2117e0c70f8cddd794b0a040339d563836b271 |
| starter/type.mjs | 38caf4f35940ab249f921638087a5766a557415d |
| starter/camera.mjs | 7c68d1cf885657736eb2dd788d5b281c56e6bdd9 |
| starter/looks.mjs | ca34efbf94e3529f5811f4976148d9a4c7542ccd |

### Typography — confirmed textual overlap

Compared full function declarations through their top-level closing braces, excluding only any leading export keyword. **12 of the 13 named functions are textually identical**; the remaining one differs in local font path resolution.

| Function | Quick lines | type.mjs lines | Comparison |
| --- | --- | --- | --- |
| roleFaces | 623–651 | 32–63 | Different |
| loadType | 898–910 | 66–78 | Identical |
| typeFont | 914–935 | 82–103 | Identical |
| autoTrack | 938–942 | 106–110 | Identical |
| setType | 944–949 | 112–117 | Identical |
| wrap | 956–979 | 124–147 | Identical |
| headroom | 983–987 | 151–155 | Identical |
| typeReveal | 991–1013 | 159–181 | Identical |
| kineticCaptions | 1023–1061 | 191–229 | Identical |
| captionPunch | 1064–1072 | 232–240 | Identical |
| missingGlyphs | 1084–1094 | 252–262 | Identical |
| minCap | 1097–1101 | 265–269 | Identical |
| typeCheck | 1105–1129 | 273–297 | Identical |

The supporting constants TYPE_SUBSETS, TYPE_FALLBACK, TYPE_TR_TEST, STRETCH and helpers stopKey/typeRole are also textually identical in Quick 610–621 and type.mjs 19–30. Existing shared module exports the public typography functions; roleFaces is private. Quick treats local font URLs as document-relative, whereas type.mjs resolves local paths relative to the parent of its module location using import.meta.url; absolute or URL paths take a separate branch. Do not blindly replace Quick's loader with the module implementation. Preserve authorised resource resolution and the intended project-relative font references. Typography convenience wrappers text/label use Quick's TYPE and canvas size; preserve these caller semantics without making them the generic font API. Formula rendering (857–897) is separate from the duplicated typography, conditionally loading MathJax only when formulas exist; do not force it on all work. Existing Latin/Latin-ext and Turkish checks are not evidence of Arabic shaping, bidi, line breaking or font coverage. Those require explicit representative tests.

### Motion and camera — shared mathematics, distinct projection

| Quick lines | Existing implementation | Extraction boundary |
| --- | --- | --- |
| 230–238 | rng, hash1, noise1, clamp, lerp | Seed is currently captured from SEED; make it explicit in reusable calls. Preserve mulberry32 sequence and salt behaviour. camera.mjs 106–107 already implements the same hash/noise formulas with an explicit seed. lerp shares the arithmetic in camera.mjs 18. |
| 240–244 | EASE | The five named easing formulas correspond to camera.mjs 12–16; only parentheses/comment differ in the inspected definitions. Preserve endpoint and floating-point behaviour. |
| 246–270 | MOTION | at, back, anticipate, spring, stagger, arc; stagger random depends on seeded hash1. No need for a new animation scheduler or implicit clock. |
| 275–335 | CAM | Canvas 2.5D projection and movement, with lerp/noise dependencies. Do not substitute Three.js vector/camera semantics for the flat-plane model. |
| 336–384 | VIEW | Canvas projection uses explicit dimensions/short-side coordinates. Preserve coordinate convention and perspective. |
| 385–395 | retime | Same trapezoidal speed integration as camera.mjs 115–125, with parenthesis differences. Compare numerical results before using a single function. |
| 399–419 | plane | Canvas rendering and blur scratch canvas depend on DOM, context and dimensions. Scratch belongs to the work/instance, not shared mutable global state. |
| 420–443 | TRANSITION | dissolve, wipe, whip, iris. Require the caller's frame dimensions, palette background where used, easing and drawing context. Preserve compositing, alpha and clipping behaviour. |

Keep camera.mjs's existing public exports usable when common math is unified. Do not impose 3D camera on Canvas2D or force a timeline on static work. Distinct implementations for distinct rendering semantics are not duplication.

### Drawing — explicit dependency map

| Quick lines | Existing functions | Required preservation |
| --- | --- | --- |
| 446–484 | poly, resampleShape, morphShape, fillShape | Closed polygon geometry, arc-length sampling, cyclic alignment, bounded morphPairs cache and interpolation. Separate pure geometry from Canvas drawing; preserve output for identical input points and progress. |
| 485–496 | lightSweep, dot, circle | Existing gradient/clip and simple primitives; avoid redundant wrappers around native APIs unless behaviour matters. |
| 501–526 | text, label | TYPE and Canvas dimensions; delegate shared typography to existing type.mjs after resolving path compatibility. |
| 527–609 | lazy, flash, grain, shade, inkLine, lookTextures, lookTexture, vignette | Grain/texture cache, deterministic seeded appearance, LOOK and PALETTE context, canvas dimensions and DOM scratch resources. No mutable scene-global context in shared helpers. |
| 657–700 | EMOTIONS, actionPose | Existing expression/pose data and normalized progress; preserve clamp and angular math. |
| 701–838 | characterLimb, characterDot, character, characterFace, characterHair | Preserve drawing order, pose, view, character appearance, CAST mapping and seeded detail; explicit character definition and render context instead of film-global CAST. |
| 839–853 | modelSheet | Optional character preview with explicit dimensions/palette. Not a mandatory source operation. |

The current eight look names are shared concepts, not identical implementations. Quick 49–66 has 2D CSS/canvas grading, palette objects (bg/ink/accent/dim), texture/hold/line fields. looks.mjs 31 onward has different palette arrays, 3D materials, illumination, postprocessing and rendering policies. Preserve both rendering semantics; do not import Three.js merely to obtain 2D defaults, equate their palettes, or replace renderer-specific effects by name alone. Existing looks.mjs remains the owner of its 3D implementation.

### Sound — reuse Web Audio, remove film-global state only after baseline

| Quick lines | Existing functionality | Dependencies and boundary |
| --- | --- | --- |
| 1220–1319 | noiseBuffer, env, pad, kick, tick, hit, riser, whoosh, air, pluck, lead, foley, ambience | AudioContext, output node, scheduling time, envelopes and seeded noise. Preserve transitive helper calls and the original RNG. ambience also uses DURATION; pass the relevant time boundary explicitly. |
| 1320–1349 | ROOM_IN, makeRoom, wet, sfx | ROOM settings and seeded impulse response; ROOM_IN is context-specific. Avoid sharing AudioNodes across different contexts. Preserve dry/wet routing and dispatch/error behaviour. |
| 1350–1364 | spans, beats | ARRANGEMENT and BPM; preserve merged adjacent spans and half-open beat boundaries. |
| 1365–1403 | NOTE_PC, midiOfName, hz, CHORD, chord, chordAt, grid | Pitch parsing, voicings, optional inversion/open spacing, bar/BPM/BEAT0, arrangement spans, step accents and swing. Compare boundary behaviour before consolidation. |
| 1404–1446 | snare, hat, clap, sub808, bass, stab | Existing instrument algorithms; preserve synthesis and gain/frequency envelopes. |
| 1447–1477 | checkArrangement, duck | Arrangement validity versus DURATION and dialogue timing/gain; film-specific constraints remain optional, not all Sources require a soundtrack. |
| 1478–1532 | BANK, loadSamples, noteName, midiOf, sample, loadAudio | Per-context decoded buffers, INSTRUMENTS, sample index and relative resource URLs, note selection/velocity and pitch-range checks. Use authorised resource resolution instead of arbitrary network/filesystem access. Compare the two pitch parsers before deduplication; midiOf additionally accepts numeric MIDI input. |
| 1533–1550 | window.renderAudio | Film orchestration: OfflineAudioContext, duration/sample rate, dialogue ducking, compressor, room, samples, SCENES, VO, SFX, OWN_MUSIC and score. Keep orchestration with the author Source; no compulsory score or audio hook. |

Existing Python mixing/mastering/QC and Web Audio synthesis serve different jobs. Do not merge them into a new audio engine. Preserve audio scheduling, sample rates, pitch, amplitude, seeded noise and repeat-render behaviour when relevant.

### Compatibility and verification before any extraction

The existing Quick scaffold in init_film.py create_dotg (318–382) copies only STATE.md, film.html and LICENSES.csv. Film scaffold copies starter ENGINE files (line 48: index.html, scene.html, looks.mjs, camera.mjs, type.mjs); TYPE_KIT also stages type.mjs for the specimen tooling. Thus adding a relative import to Quick now would break new Quick projects unless its authorised resource delivery/scaffold compatibility is addressed. Do not copy the entire skill or add another store to fix this. Account for single-file Sources, existing saved Quick/Film projects, standalone initialisation, staged skill packaging and the current declared Source architecture. Exact adaptation belongs to the implementation gate, not this inventory.

Once Phase 1 passes, proposed extraction order within the existing approved Phase 2:
1. Compare shared deterministic math and typography against reference fixtures; preserve the camera public interface and font resolution distinction.
2. Extract the existing shape and character functions with explicit dependencies; leave canvas compositing and project-specific content separate.
3. Extract Web Audio helper groups with context-local nodes and buffers, preserve source orchestration.
4. Integrate template callers with verified authorised dependencies, test existing and new projects, then remove only verified duplicate definitions.

Required future regression evidence: same seeded random sequence, easing/retime samples and shape endpoints/alignment; comparable pixels for reviewed shape/character/2D transition/typography fixtures under identical recorded environment; both local-font path conventions, variable fonts and Arabic coverage; comparable decoded audio duration/sample properties, timing/envelopes and repeated-context output for the same inputs. These are planned checks, not results. Run the original fixtures under the approved containment boundary before claiming behavioural equivalence or changing their implementation.

**Gate:** Phase 1 still has zero evidenced graphical minimum passes. This static comparison is completed preparatory work only. Do not create or activate drawing.mjs, motion.mjs or sound.mjs, or edit the original templates, until the mandatory Phase 1 conditions are met. No architectural decision or phase completion criterion has been changed.
