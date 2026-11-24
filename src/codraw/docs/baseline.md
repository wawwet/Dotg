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
