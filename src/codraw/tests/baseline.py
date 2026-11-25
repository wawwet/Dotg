#!/usr/bin/env python3
"""Manual Phase 1 candidate harness; no application/runtime entry point.

Use a locally provisioned, reviewed Linux OCI image (image ID, no pull)
with Node 22+, Chromium with its sandbox enabled, Python 3 and FFmpeg.
Only the listed repository fixtures run. A successful harness run is
evidence for review, not a Phase 1 pass or permission for agent execution.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
import uuid

KIT = Path(__file__).resolve().parents[1]
FILES = ("scripts/capture.mjs", "starter/index.html",
         "templates/quick/film.html")
MEMORY = 512 * 1024 * 1024  # provisional manual test target, not production limit
PIDS = 128

# This check runs inside the disposable container before browser tests.
PREFLIGHT = r"""
import json, os, pathlib, socket, sys
assert os.getuid() != 0, 'execution user must not be root'
assert not pathlib.Path(sys.argv[1]).exists(), 'host sentinel is visible'
try:
    pathlib.Path('/source/denied-write').write_text('must not succeed')
except OSError:
    pass
else:
    raise RuntimeError('source mount writable')
routes = pathlib.Path('/proc/net/route').read_text().splitlines()[1:]
assert not any(line.split()[1] == '00000000' for line in routes), 'default IPv4 route exists'
try:
    sock = socket.create_connection(('192.0.2.1', 80), timeout=0.5)
except OSError:
    pass
else:
    sock.close()
    raise RuntimeError('outbound connection succeeded')
def limit(paths):
    for name in paths:
        p = pathlib.Path(name)
        if p.exists():
            return int(p.read_text().strip())
    raise RuntimeError('cannot verify cgroup limit')
memory = limit(['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes'])
pids = limit(['/sys/fs/cgroup/pids.max', '/sys/fs/cgroup/pids/pids.max'])
assert 0 < memory <= 512 * 1024 * 1024 and 0 < pids <= 128, 'unexpected enforced cgroup limits'
print(json.dumps({'uid': os.getuid(), 'memory_limit': memory, 'pids_limit': pids}))
"""

class Blocked(RuntimeError):
    pass

class ContainmentError(RuntimeError):
    """Fatal host boundary or cleanup failure; never continue to another fixture."""

class Sandbox:
    def __init__(self, image, source, output):
        if not shutil.which("docker"):
            raise Blocked("local Docker CLI unavailable; no unisolated fallback")
        if os.environ.get("DOCKER_HOST") or os.environ.get("DOCKER_CONTEXT"):
            raise Blocked("explicit Docker host/context override is not supported")
        ctx = self.command(["docker", "context", "show"]).strip()
        endpoint = self.command(["docker", "context", "inspect", ctx,
                                 "--format", "{{.Endpoints.docker.Host}}"]).strip()
        if not endpoint.startswith("unix://"):
            raise Blocked("a local Unix-socket Docker context is required")
        self.cli = ["docker", "--context", ctx]
        actual = self.docker("image", "inspect", "--format", "{{.Id}}", image).strip()
        if actual != image:
            raise Blocked("reviewed local image ID not available; no image pull")
        volumes = self.docker("image", "inspect", "--format", "{{json .Config.Volumes}}", image)
        if json.loads(volumes):
            raise Blocked("image declares extra volumes; review image first")
        self.image, self.source, self.output = image, source, output

    @staticmethod
    def command(args, timeout=20):
        try:
            r = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise Blocked(f"host control command unavailable: {exc}") from exc
        if r.returncode:
            raise Blocked(f"host control command failed: {r.stderr[-1500:]}")
        return r.stdout

    def docker(self, *args):
        return self.command([*self.cli, *args])

    def run(self, program, args, timeout, expect_timeout=False):
        name = "codraw-baseline-" + uuid.uuid4().hex
        cmd = ["create", "--name", name, "--pull", "never", "--network", "none",
               "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
               "--user", "65534:65534", "--pids-limit", str(PIDS),
               "--memory", str(MEMORY), "--memory-swap", str(MEMORY),
               "--tmpfs", "/tmp:rw,nosuid,nodev,size=128m", "--shm-size", "128m",
               "--no-healthcheck", "--env", "HOME=/tmp", "--env", "TMPDIR=/tmp",
               "--workdir", "/output",
               "--mount", f"type=bind,src={self.source},dst=/source,readonly",
               "--mount", f"type=bind,src={self.output},dst=/output",
               "--entrypoint", program, self.image, *args]
        started = time.monotonic()
        try:
            self.docker(*cmd)
            config = json.loads(self.docker("inspect", name))[0]
            h = config["HostConfig"]
            mounts = {m["Destination"]: (m["Type"], m["Source"], m["RW"])
                      for m in config["Mounts"] if m["Type"] != "tmpfs"}
            if (h["NetworkMode"] != "none" or not h["ReadonlyRootfs"] or h["Privileged"]
                    or "ALL" not in (h.get("CapDrop") or [])
                    or not any(x.startswith("no-new-privileges") for x in (h.get("SecurityOpt") or []))
                    or h["Memory"] != MEMORY or h["MemorySwap"] != MEMORY
                    or h["PidsLimit"] != PIDS or h.get("PidMode") == "host"
                    or config["Config"]["User"] != "65534:65534"
                    or mounts != {"/source": ("bind", str(self.source), False),
                                  "/output": ("bind", str(self.output), True)}):
                raise ContainmentError("container configuration does not meet baseline policy")
            try:
                p = subprocess.run([*self.cli, "start", "-a", name], capture_output=True,
                                   timeout=timeout)
            except subprocess.TimeoutExpired:
                if expect_timeout:
                    state = json.loads(self.docker("inspect", "--format", "{{json .State}}", name))
                    logs = self.docker("logs", name)
                    if not state["Running"] or "DESCENDANT_STARTED" not in logs:
                        raise ContainmentError("timeout fixture did not demonstrate a live child before removal")
                    return {"deadline_reached_with_live_container": True,
                            "descendant_start_reported": True,
                            "seconds_before_cleanup": time.monotonic() - started}
                raise Blocked(f"execution exceeded {timeout}s; container removed") from None
            if expect_timeout:
                raise Blocked("termination fixture exited before deadline")
            state = json.loads(self.docker("inspect", "--format", "{{json .State}}", name))
            if state["Running"] or p.returncode or state["ExitCode"]:
                raise Blocked("contained command failed: " + p.stderr.decode("utf-8", "replace")[-2000:])
            return {"seconds": time.monotonic() - started,
                    "stdout": p.stdout.decode("utf-8", "replace")[-12000:],
                    "stderr": p.stderr.decode("utf-8", "replace")[-12000:]}
        finally:
            # Killing the attached client alone does not kill Chrome or its children.
            # Removal is mandatory; inability to confirm it aborts the harness.
            try:
                self.docker("rm", "-f", name)
            except Blocked as exc:
                raise ContainmentError(f"mandatory container cleanup failed for {name}: {exc}") from exc

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True, help="reviewed local image ID sha256:<64 hex>")
    parser.add_argument("--out", type=Path, required=True, help="new evidence directory")
    args = parser.parse_args()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", args.image):
        parser.error("--image must be a local immutable image ID, not a tag")
    out = args.out.absolute()
    out.mkdir(mode=0o700, parents=False, exist_ok=False)
    outputs = out / "outputs"
    outputs.mkdir(mode=0o777)
    outputs.chmod(0o777)  # disposable child inside private evidence directory
    report = {"image": args.image, "status": "Blocked", "phase_1_passed": False,
              "checks": {}, "fixture_sha256": {}, "limits": {"memory_bytes": MEMORY, "pids": PIDS},
              "notes": ["Manual reviewed fixtures only; no approved CDN delivery in this harness.",
                        "Rendered output still requires decoded/content verification and review."]}
    try:
        with tempfile.TemporaryDirectory(prefix="codraw-baseline-") as temp:
            temp = Path(temp)
            source = temp / "source"
            source.mkdir()
            sentinel = temp / "host-only-sentinel"
            sentinel.write_text("host only", encoding="utf-8")
            for rel in FILES:
                original = KIT / rel
                if not original.is_file() or original.is_symlink() or not original.resolve().is_relative_to(KIT):
                    raise Blocked(f"missing or unsafe reviewed fixture: {rel}")
                dest = source / rel
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(original, dest)
                report["fixture_sha256"][rel] = digest(dest)
            sandbox = Sandbox(args.image, source.resolve(), outputs.resolve())
            report["checks"]["host_preflight"] = sandbox.run("python3", ["-c", PREFLIGHT, str(sentinel)], 15)
            report["checks"]["forced_termination"] = sandbox.run(
                "python3", ["-c", "import subprocess,time; subprocess.Popen(['sleep','60']); print('DESCENDANT_STARTED',flush=True); time.sleep(60)"],
                5, expect_timeout=True)
            # A controlled browser probe, not an agent-authored Source. Host checks
            # precede even this probe. Legacy capture remains unchanged.
            probe = source / "isolation-probe.html"
            probe.write_text("""<!doctype html><canvas id="c" width="16" height="16"></canvas><script>
async function denied(url) {
  try { await fetch(url, {signal: AbortSignal.timeout(2000)}); } catch(e) { return; }
  throw Error('forbidden resource became reachable');
}
window.READY = Promise.all([denied(%s), denied('http://192.0.2.1:80/')]).then(
  () => ({frames:1,fps:1,width:16,height:16,renderer:'isolation-probe'}));
window.captureFrame = () => document.getElementById('c').toDataURL();
</script>""" % json.dumps(sentinel.as_uri()), encoding="utf-8")
            report["checks"]["browser_probe"] = sandbox.run(
                "node", ["/source/scripts/capture.mjs", "--url", "/source/isolation-probe.html", "--probe"], 60)
            for name, rel in (("webgl2", FILES[1]), ("canvas2d", FILES[2])):
                try:
                    report["checks"][name] = sandbox.run(
                        "node", ["/source/scripts/capture.mjs", "--url", "/source/" + rel,
                                 "--out", "/output/" + name, "--frames", "0,24",
                                 "--params", "w=960&h=540&seed=7"], 240)
                except Blocked as exc:
                    report["checks"][name] = {"status": "Blocked or failed; investigate", "reason": str(exc)}
            report["status"] = "Evidence collected; review required"
    except (Blocked, ContainmentError, OSError, ValueError, KeyError) as exc:
        report["reason"] = str(exc)
    finally:
        # Keep logs separate from the container-writable output directory.
        (out / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
    return 0 if report["status"] == "Evidence collected; review required" and all(
        "reason" not in report["checks"].get(x, {"reason": "not run"}) for x in ("webgl2", "canvas2d")) else 2

if __name__ == "__main__":
    raise SystemExit(main())
