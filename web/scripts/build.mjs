/**
 * Cloudflare Pages build for the actual Dotg application UI.
 * The original src/web Node backend remains the only API/agent implementation.
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "ui");
const output = join(root, "dist");
const require = createRequire(import.meta.url);

// Pages validates the published web UI only. Backend and engine logic tests
// remain available through their independent commands.
// Nested builds invoked by UI tests must not recursively run the suite.
if (process.env.CF_PAGES === "1" && process.env.DOTG_PAGES_TEST_CHILD !== "1") {
  execFileSync(process.execPath, [join(root, "..", "scripts", "test-pages.mjs"), "--install"], {
    cwd: join(root, ".."), stdio: "inherit",
  });
}

await rm(output, { recursive: true, force: true });
await mkdir(join(output, "amb", "vendor"), { recursive: true });
await cp(src, join(output, "amb", "static"), { recursive: true });

// Build the free Board core and its optional card-view UI as browser ESM.
// Board uses fixed world coordinates; no ELK or forced arranging.
// Neither the Floorplan HTML template nor its generated viewer is required.
const workspaceBoardRoot = join(root, "..", "src", "workspace", "board");
const boardDir = join(output, "amb", "static", "board");
const engineDir = join(boardDir, "engine");
await mkdir(engineDir, { recursive: true });
await rm(join(boardDir, "cards.css"), { force: true });
await rm(join(engineDir, "cards.js"), { force: true });
// Remove retired workflow assets emitted by earlier builds.
await rm(join(engineDir, "workflow-cards.js"), { force: true });
await rm(join(boardDir, "workflow-cards.css"), { force: true });
const boardTypeScript = require("typescript");
const boardModules = [
  "board", "viewport", "connections", "interaction", "layout", "navigation",
];
// Strictly verify the six Board TS modules and Workflow UI before emitting any JS.
// TranspileModule alone does not report cross-file type errors.
const boardCardsPath = join(workspaceBoardRoot, "cards.ts");
const boardProgram = boardTypeScript.createProgram(
  [...boardModules.map(name => join(workspaceBoardRoot, name + ".ts")), boardCardsPath],
  {
    target: boardTypeScript.ScriptTarget.ES2022,
    module: boardTypeScript.ModuleKind.ESNext,
    moduleResolution: boardTypeScript.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  },
);
const boardDiagnostics = boardTypeScript.getPreEmitDiagnostics(boardProgram);
if (boardDiagnostics.length) {
  const formatted = boardTypeScript.formatDiagnosticsWithColorAndContext(
    boardDiagnostics, {
      getCanonicalFileName: name => name,
      getCurrentDirectory: () => root,
      getNewLine: () => "\\n",
    },
  );
  throw new Error("Board TypeScript errors:\\n" + formatted);
}
for (const name of boardModules) {
  const input = await readFile(join(workspaceBoardRoot, name + ".ts"), "utf8");
  if (/\/\/\s*@ts-(?:ignore|nocheck)/.test(input))
    throw new Error("Board source must be checked TypeScript: " + name);
  // Use the project's TypeScript compiler for the browser output; this
  // supports the full TS syntax of the six Board modules rather than Node's
  // experimental type-stripper. The CSS file is linked separately.
  const script = boardTypeScript.transpileModule(input, {
    fileName: name + ".ts",
    compilerOptions: {
      target: boardTypeScript.ScriptTarget.ES2022,
      module: boardTypeScript.ModuleKind.ESNext,
    },
  }).outputText.replace(/^import\s+["']\.\/board\.css["'];?\s*$/m, "");
  const target = join(engineDir, name + ".js");
  await writeFile(target, script);
  execFileSync(process.execPath, ["--check", target], { stdio: "pipe" });
}
// Card view is optional UI for the SAME BoardGraph, not a workflow runtime.
const boardCardsSource = await readFile(boardCardsPath, "utf8");
if (/\/\/\s*@ts-(?:ignore|nocheck)/.test(boardCardsSource))
  throw new Error("Board card source must remain strictly checked TypeScript");
const boardCardsEsm = boardTypeScript.transpileModule(boardCardsSource, {
  fileName: boardCardsPath,
  compilerOptions: {
    target: boardTypeScript.ScriptTarget.ES2022,
    module: boardTypeScript.ModuleKind.ESNext,
  },
}).outputText;
const boardCardsOutput = join(boardDir, "cards.js");
await writeFile(boardCardsOutput, boardCardsEsm);
execFileSync(process.execPath, ["--check", boardCardsOutput], { stdio: "pipe" });
await cp(join(workspaceBoardRoot, "board.css"), join(boardDir, "board.css"));
await cp(join(workspaceBoardRoot, "cards.css"), join(boardDir, "cards.css"));
// Replace any stale workflow bundle with the current independent Surface.
await rm(join(output, "amb", "static", "workflow"), { recursive: true, force: true });
const { stageDock, stageWorkflow } = await import("../../scripts/build-workflow.mjs");
stageDock(resolve(root, ".."), boardDir, boardTypeScript);
stageWorkflow(resolve(root,".."),join(output,"amb","static","workflow"),boardTypeScript);
await mkdir(join(output,"workflow"),{recursive:true});
await cp(join(output,"amb","static","workflow","index.html"),join(output,"workflow","index.html"));
const { stageWorkflowDemo } = await import("../../scripts/build-workflow-demo.mjs");
await stageWorkflowDemo(
  resolve(root, ".."),
  join(output, "amb", "static", "workflow"),
  join(output, "workflow", "demo"),
  boardTypeScript
);
const workflowHtml=await readFile(join(output,"workflow","index.html"),"utf8");
if(!workflowHtml.includes('id="workflow-app"')||
   !workflowHtml.includes('/amb/static/workflow/surface/index.js')||
   !workflowHtml.includes('/amb/static/workflow/surface/surface.css')||
   workflowHtml.includes('/amb/static/board/main.js')||workflowHtml.includes('<iframe'))
  throw Error("Workflow must publish the independent reference Surface");
const workflowAssets=await readdir(join(output,"amb","static","workflow"));
if(workflowAssets.includes("starter-preview.json"))throw Error("Workflow must not publish engine source projections");
// ELK is retired. Even stale copied assets must not ship in Pages output.
await rm(join(boardDir, "elk.bundled.js"), { force: true });
await mkdir(join(output, "board"), { recursive: true });
await cp(join(src, "board", "index.html"), join(output, "board", "index.html"));
execFileSync(process.execPath, ["--check", join(boardDir, "main.js")], { stdio: "pipe" });
execFileSync(process.execPath, ["--check", join(boardDir, "assets.js")], { stdio: "pipe" });
const boardTransport = join(output, "amb", "static", "lib", "library-transport.js");
execFileSync(process.execPath, ["--check", boardTransport], { stdio: "pipe" });
const boardEntry = await readFile(join(boardDir, "main.js"), "utf8");
const boardTransportSource = await readFile(boardTransport, "utf8");
if (boardEntry.includes('from "../lib/api.js"') ||
    boardEntry.includes('from "../lib/library.js"') ||
    !boardEntry.includes('from "../lib/library-transport.js"') ||
    boardTransportSource.includes('from "./i18n.js"') ||
    boardTransportSource.includes("preact")) {
  throw new Error("Standalone Board must not load app-framework dependencies before mounting the toolbar");
}
const boardHtml = await readFile(join(output, "board", "index.html"), "utf8");
const boardCss = await readFile(join(boardDir, "board.css"), "utf8");
const cardsCss = await readFile(join(boardDir, "cards.css"), "utf8");
const boardMain = await readFile(join(boardDir, "main.js"), "utf8");
if (!boardHtml.includes('id="board-app"') ||
    !boardHtml.includes('/amb/static/board/main.js') ||
    boardMain.includes('workflowGraph') || boardMain.includes('workflowPresentation') ||
    boardMain.includes('preview=workflow') || boardHtml.includes('workflow-cards.css') ||
    !boardCss.includes('@scope (.dotg-board)') ||
    !cardsCss.includes('.node .card') ||
    !boardCss.includes('.edge .trace'))
  throw new Error("Incomplete free Board or original card styling");


 
// Expose exactly the canonical Brush implementation to the browser; no JS fork.
const brushSource = await readFile(join(root, "..", "src", "tools", "drawing", "brush.ts"), "utf8");
const brushCompiled = stripTypeScriptTypes(brushSource);
await writeFile(join(output, "amb", "static", "lib", "brush-core.js"), brushCompiled);
execFileSync(process.execPath,
  ["--check", join(output, "amb", "static", "lib", "brush-core.js")], { stdio: "pipe" });

// The trusted live WebGL test must also parse in the published UI. Keep its
// Three.js version aligned with Codraw's source starter; never inline scripts
// or parse arbitrary project HTML in the authenticated Board origin.
const threeDemo = join(output, "amb", "static", "components", "three-test-scene.js");
const testRuntime = await readFile(join(root, "..", "src", "codraw", "starter", "test-scene.mjs"), "utf8");
const runtimePath = join(output, "amb", "static", "lib", "codraw-three-test.js");
await writeFile(runtimePath, testRuntime);
const codrawStarter = await readFile(join(root, "..", "src", "codraw", "starter", "index.html"), "utf8");
const pinnedThree = "three@0.186.1/build/three.module.js";
if (!testRuntime.includes(pinnedThree) || !codrawStarter.includes(pinnedThree))
  throw new Error("Board Three.js test version is not aligned with Codraw starter");
for (const file of [threeDemo, runtimePath])
  execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });

// The page-wide Brush adapter is checked as part of the same Pages build.
execFileSync(process.execPath, ["--check",
  join(output, "amb", "static", "lib", "brush-overlay.js")], { stdio: "pipe" });

// Read real, checked-in backend metadata for the Pages UI; no mock API.
const appSource = await readFile(join(root, "..", "src", "tools", "apps", "catalog.ts"), "utf8");
const matches = [...appSource.matchAll(/^    id: "([^"]+)",\s*\n    name: \{ zh: "([^"]+)", en: "([^"]+)" \},/gm)];
if (matches.length !== 10) throw new Error("Builtin app catalog changed; review the Pages metadata extractor");
const builtinApps = matches.flatMap((m, i) => {
  const end = matches[i + 1]?.index ?? appSource.indexOf("\n];", m.index);
  const chunk = appSource.slice(m.index, end);
  if (/region:\s*"cn"/.test(chunk)) return []; // 国内应用不进界面（同 catalog.ts 的 VISIBLE_APPS）
  const method = chunk.match(/methods:\s*\[\s*\{\s*kind:\s*"([^"]+)"/);
  const keywords = chunk.match(/keywords:\s*\[([^\]]*)\]/);
  const docs = chunk.match(/docs:\s*"([^"]+)"/);
  if (!method || !keywords || !docs) throw new Error(`Incomplete app catalog entry: ${m[1]}`);
  return [{ id: m[1], name: { zh: m[2], en: m[3] },
    methods: [{ kind: method[1] }],
    keywords: [...keywords[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]), docs: docs[1] }];
});
await writeFile(join(output, "amb", "static", "data", "builtin-apps.json"), JSON.stringify(builtinApps));
for (const asset of ["main.js", "design/index.css", "locales/manifest.json"]) {
  await readFile(join(output, "amb", "static", asset));
}

// Mirror precisely the module aliases served by web/src/server.ts.
const preact = require.resolve("preact");
const preactRoot = dirname(dirname(preact));
const htmMain = require.resolve("htm");
for (const [source, target] of [
  [join(preactRoot, "dist", "preact.mjs"), "preact.mjs"],
  [join(preactRoot, "hooks", "dist", "hooks.mjs"), "hooks.mjs"],
  [join(dirname(htmMain), "htm.mjs"), "htm.mjs"],
]) {
  await cp(source, join(output, "amb", "vendor", target));
}

// Serve authentic built-in bot workspaces in Pages-only mode.
const botsRoot = join(root, "..", "bots");
const bundledBots = [];
for (const entry of await readdir(botsRoot, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dir = join(botsRoot, entry.name);
  let manifest;
  try { manifest = JSON.parse(await readFile(join(dir, "bot.json"), "utf8")); }
  catch { continue; }
  if (manifest.id !== entry.name || !manifest.name || !manifest.summary || !manifest.avatar) {
    throw new Error(`Invalid checked-in bot: ${entry.name}`);
  }
  bundledBots.push({ ...manifest, skills: manifest.skills || [], staticCover: true });
  await cp(join(dir, "ui"), join(output, "amb", "botapp", "b", entry.name), { recursive: true });
  await cp(join(dir, "cover"), join(output, "amb", "static", "bot-covers", entry.name), { recursive: true });
}
if (!bundledBots.length) throw new Error("No checked-in bot workspaces found");
await writeFile(join(output, "amb", "static", "data", "bot-catalog.json"), JSON.stringify({ bots: bundledBots }));
// Fail the Pages build if a published workspace would open with missing UI.
// This verifies the actual source bundles instead of rendering substitutes.
for (const { id } of bundledBots) {
  await readFile(join(output, "amb", "botapp", "b", id, "index.html"));
  await readFile(join(output, "amb", "static", "bot-covers", id, "light.png"));
  await readFile(join(output, "amb", "static", "bot-covers", id, "dark.png"));
}
await cp(join(root, "ui", "botkit"), join(output, "amb", "botapp", "kit"), { recursive: true });
await cp(join(root, "ui", "design"), join(output, "amb", "botapp", "kit", "design"), { recursive: true });
await mkdir(join(output, "amb", "botapp", "kit", "vendor"), { recursive: true });
for (const name of ["preact.mjs", "hooks.mjs", "htm.mjs"]) {
  const contents = await readFile(join(output, "amb", "vendor", name), "utf8");
  const patched = contents.replace(/from\s*["\u0027]preact["\u0027]/g, 'from"./preact.mjs"');
  await writeFile(join(output, "amb", "botapp", "kit", "vendor", name), patched);
}

for (const asset of ["kit.js", "kit.css", "vendor/preact.mjs", "vendor/hooks.mjs", "vendor/htm.mjs"]) {
  await readFile(join(output, "amb", "botapp", "kit", asset));
}

const index = await readFile(join(src, "index.html"), "utf8");
if (!index.includes('/amb/static/main.js')) {
  throw new Error("Dotg ui/index.html entry point changed; check the Pages build mapping.");
}
// Only the Pages build loads the small runtime switch. The Node-hosted
// original ui/index.html remains untouched.
const entry = '<script type="module" src="/amb/static/main.js"></script>';
if (!index.includes(entry)) throw new Error("UI module entry not found");
await writeFile(join(output, "index.html"), index.replace(entry, '<script src="/amb/runtime-config.js"></script>\n  ' + entry));
await cp(join(root, "_worker.js"), join(output, "_worker.js"));
await writeFile(join(output, "_headers"), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
`);
console.log("Built the original Dotg UI for Cloudflare Pages: web/dist");
