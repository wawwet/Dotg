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
