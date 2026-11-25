/** Single test entry point for Cloudflare Pages builds and local verification.
 * No tests are served by Pages Functions and no new production dependency.
 * No browser download, Docker daemon, privileged sandbox or secret setup here.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const site=join(root,"site");
const install=process.argv.includes("--install");
const env={...process.env,CI:"true",DOTG_PAGES_TEST_CHILD:"1",ELECTRON_SKIP_BINARY_DOWNLOAD:"1",
  CINECODE_NO_OPEN:"1",CINECODE_VIEWER_WAIT:"0",AMB_CATALOG:"off"};
const npm=process.platform==="win32"?"npm.cmd":"npm";
const failed=[];
function run(label,cmd,args,cwd=root,required=true) {
  console.log("\n[pages-test] "+label);
  try {
    execFileSync(cmd,args,{cwd,env,stdio:"inherit"});
    console.log("[pages-test] PASS "+label);
    return true;
  } catch(e) {
    console.error("[pages-test] FAIL "+label+" (exit "+(e.status??e.code??"unknown")+")");
    failed.push(label);
    if(required)throw Error("Pages validation stopped: "+label);
    return false;
  }
}
function available(cmd,args=["--version"]){
  return spawnSync(cmd,args,{env,stdio:"ignore",timeout:5000}).status===0;
}
console.log("[pages-test] Node "+process.version+" / "+process.platform);
if(install){
  const args=["ci","--ignore-scripts","--include=dev","--no-audit","--no-fund"];
  // Cloudflare's project root is web/; install the existing locked test
  // dependencies from their actual package roots. Never download Electron.
  run("root dependencies",npm,args);
  run("site dependencies",npm,args,site);
}
const codraw=join(root,"src","codraw","tests");
const browser=env.CHROME_PATH||["google-chrome","chromium","chromium-browser"].find(exe=>available(exe));
let temporary;
try{
  // Native browser tests are opt-in on a provisioned Pages build image.
  // Existing suite-specific skip rules remain visible in the test output.
  // Never disable Chrome sandbox to obtain a passing build.
  if(env.DOTG_PAGES_BROWSER_TESTS==="1"){
    if(!browser||!available(browser)||!available("python3")||!available("ffmpeg",["-version"])||!available("ffprobe",["-version"]))
      throw Error("Browser tests requested but Chrome/Python/FFmpeg prerequisites are unavailable");
    env.CHROME_PATH=browser;
    if(!env.FRAMER_P5_JS){
      temporary=mkdtempSync(join(tmpdir(),"dotg-pages-p5-"));
      run("pinned p5 test fixture",npm,["pack","p5@2.4.0","--pack-destination",temporary]);
      run("extract p5 fixture","tar",["-xzf",join(temporary,"p5-2.4.0.tgz"),"-C",temporary]);
      env.FRAMER_P5_JS=join(temporary,"package","lib","p5.js");
    }
    if(!existsSync(env.FRAMER_P5_JS))throw Error("Pinned p5 fixture missing");
    env.FRAMER_REQUIRE_CHROME="1";
    env.CODRAW_TEST_STATIC_BROWSER="1";
    env.CINECODE_BROWSER_TESTS="1";
  }else{
    console.log("[pages-test] Browser/FFmpeg-dependent cases follow their existing availability gates.");
    console.log("[pages-test] Full browser coverage NOT required; set DOTG_PAGES_BROWSER_TESTS=1 on a prepared build image.");
  }
  console.log("[pages-test] Privileged Bubblewrap/cgroup and OCI baseline acceptance: NOT RUN (dedicated host required).");
  // Execute all ordinary suites, even if another suite reports a failure.
  run("Board TypeScript",npm,["run","board:check"],root,false);
  run("TypeScript",npm,["run","typecheck"],root,false);
  for(const file of ["web/ui/main.js","web/ui/screens/sidebar.js","dsh-runtime/plugins/amb-codraw.mjs",
    "dsh-runtime/plugins/amb-media.mjs","src/codraw/scripts/capture.mjs"]){
    run("Syntax "+file,process.execPath,["--check",file],root,false);
  }
  run("Root Vitest (TS + JS, including Board, Meta, Synapse, Library and Framer)",npm,["test"],root,false);
  const js=readdirSync(codraw).filter(name=>/^test-.*\.mjs$/.test(name)).sort().map(name=>join(codraw,name));
  if(!js.length)throw Error("No Codraw JavaScript tests found");
  run("Codraw native Node tests",process.execPath,["--test","--test-concurrency=1",...js],root,false);
  run("Codraw Python regressions","python3",["-B","-m","unittest","discover","-s",codraw,"-p","test_*.py"],root,false);
  run("Site Vitest",npm,["test"],site,false);
  if(failed.length)throw Error("Pages validation failed: "+failed.join("; "));
  console.log("[pages-test] All executed suites passed. Optional/skipped cases are not certified.");
}finally{
  if(temporary)rmSync(temporary,{recursive:true,force:true});
}
