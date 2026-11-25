/** Single test entry point for Cloudflare Pages builds and local verification.
 * No tests are served by Pages Functions and no new production dependency.
 * No browser download, Docker daemon, privileged sandbox or secret setup here.
 */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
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
console.log("[pages-test] Node "+process.version+" / "+process.platform);
if(install){
  const args=["ci","--ignore-scripts","--include=dev","--no-audit","--no-fund"];
  // Cloudflare's project root is web/; install the existing locked test
  // dependencies from their actual package roots. Never download Electron.
  run("root dependencies",npm,args);
  run("web dependencies",npm,["install","--ignore-scripts","--no-audit","--no-fund"],join(root,"web"));
  run("site dependencies",npm,args,site);
}
const codraw=join(root,"src","codraw","tests");
// Pages validates source contracts; never launches a headless browser.
delete env.FRAMER_REQUIRE_CHROME;
delete env.CODRAW_TEST_STATIC_BROWSER;
delete env.CINECODE_BROWSER_TESTS;
console.log("[pages-test] Browser rendering is client-side; legacy offline production checks are not a deployment prerequisite.");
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
  for(const name of ["test_context","test_tools"])
    run("Codraw Python "+name,"python3",["-B","-m","unittest","discover","-s",codraw,"-p",name+".py"],root,false);
  run("Site Vitest",npm,["test"],site,false);
  if(failed.length)throw Error("Pages validation failed: "+failed.join("; "));
  console.log("[pages-test] All executed suites passed. Optional/skipped cases are not certified.");
