// Build six generic Board TS modules and an optional card-view renderer.
// The original
// Floorplan viewer.html is the source for its calculations and presentation.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { stageDock, stageWorkflow } from "./build-workflow.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// The Board compiler uses the same JS compiler API as the actual Pages build.
// Root TypeScript 7 provides the native CLI, not this legacy JS API.
const ts = createRequire(join(root, "web", "package.json"))("typescript");
if (!ts.ScriptTarget || typeof ts.createProgram !== "function")
  throw Error("Install the existing web dependencies before running board:check");
const boardCssPath = resolve(root, "src/workspace/board/board.css");
const cardsCssPath = resolve(root, "src/workspace/board/cards.css");
const viewerPath = resolve(root, "src/workspace/board/viewer.html");
const boardCardsPath = resolve(root, "src/workspace/board/cards.ts");
const outputPath = resolve(root, "src/workspace/board/viewer.generated.html");
const sourcePaths = [
  "src/workspace/board/viewport.ts",
  "src/workspace/board/connections.ts",
  "src/workspace/board/interaction.ts",
  "src/workspace/board/layout.ts",
  "src/workspace/board/navigation.ts",
  "src/workspace/board/board.ts",
];
const runtimeSourcePaths = [...sourcePaths, "src/workspace/board/cards.ts"];
const begin = "<!-- DOTG_BOARD_RUNTIME_START -->";
const end = "<!-- DOTG_BOARD_RUNTIME_END -->";

export function validateBoardTypes() {
  const program = ts.createProgram(runtimeSourcePaths.map(p => resolve(root, p)), {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
    lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length) {
    const text = ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: name => name,
      getCurrentDirectory: () => root,
      getNewLine: () => "\n",
    });
    throw new Error("Board TypeScript verification failed:\n" + text);
  }
}

export function assembleRuntime() {
  validateBoardTypes();
  const bundles = [...sourcePaths, "src/workspace/ui/dock.ts"].map(path => {
    const source = readFileSync(resolve(root, path), "utf8");
    if (/\/\/\s*@ts-(nocheck|ignore)/.test(source))
      throw new Error("TypeScript checks cannot be disabled: " + path);
    const js = ts.transpileModule(source, {
      fileName: path,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText;
    const id = path.replace(/\.ts$/, ".js");
    return JSON.stringify(id) + ":function(require,module,exports){\n" + js + "\n}";
  });
  const css = readFileSync(boardCssPath, "utf8") + "\n" +
    readFileSync(join(root, "src/workspace/ui/dock.css"), "utf8");
  return `(() => {
"use strict";
if (!document.querySelector("style[data-dotg-board-css]")) {
  const style = document.createElement("style");
  style.dataset.dotgBoardCss = "";
  style.textContent = ${JSON.stringify(css)};
  document.head.appendChild(style);
}
const factories = {${bundles.join(",\n")}};
const modules = Object.create(null);
function resolveImport(from, spec) {
  const parts = from.split("/"); parts.pop();
  for (const segment of spec.split("/")) {
    if (segment === "..") parts.pop();
    else if (segment && segment !== ".") parts.push(segment);
  }
  return parts.join("/");
}
function load(id) {
  if (id === "src/workspace/board/board.css") return {};
  if (modules[id]) return modules[id].exports;
  const factory = factories[id];
  if (!factory) throw new Error("Unknown board dependency: " + id);
  const module = { exports: {} };
  modules[id] = module;
  factory(spec => load(resolveImport(id, spec)), module, module.exports);
  return module.exports;
}
const board = load("src/workspace/board/board.js");
window.DotgBoard = Object.freeze({
  mountBoard: board.mountBoard,
  fromFloorplan: board.fromFloorplan,
});
// The preserved viewer.html is only a reference: no automatic graph is mounted.
})();`;
}

/** Publish the SAME checked TypeScript and original styles for the Node web server. */
export function stageBrowserBoard() {
  validateBoardTypes();
  const staticBoard = resolve(root, "web/ui/board");
  const retiredWorkflow = resolve(root, "web/ui/workflow");
  const engine = join(staticBoard, "engine");
  mkdirSync(engine, { recursive: true });
  // Old generated workflow bundles are no longer part of the standalone UI.
  rmSync(retiredWorkflow, { recursive: true, force: true });
  for (const file of sourcePaths) {
    const source = readFileSync(resolve(root, file), "utf8");
    const esm = ts.transpileModule(source, {
      fileName: file,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText.replace(/^import\s+["']\.\/board\.css["'];?\s*$/m, "");
    writeFileSync(join(engine, basename(file).replace(/\.ts$/, ".js")), esm);
  }
  // Stage optional card presentation into the SAME Board UI folder.
  const boardCardsSource = readFileSync(boardCardsPath, "utf8");
  const boardCardsEsm = ts.transpileModule(boardCardsSource, {
    fileName: boardCardsPath,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  writeFileSync(join(staticBoard, "cards.js"), boardCardsEsm);
  copyFileSync(boardCssPath, join(staticBoard, "board.css"));
  copyFileSync(cardsCssPath, join(staticBoard, "cards.css"));
  // Explicitly clear retired duplicate engine and workflow card paths.
  rmSync(join(staticBoard, "workflow-cards.css"), { force: true });
  rmSync(join(engine, "workflow-cards.js"), { force: true });
  // Keep the single optional Board card stylesheet.
  rmSync(join(engine, "cards.js"), { force: true });
  rmSync(join(staticBoard, "elk.bundled.js"), { force: true });
  stageDock(root, staticBoard, ts);
  stageWorkflow(root,retiredWorkflow,ts);
}

export function assembleViewer() {
  const source = readFileSync(viewerPath, "utf8");
  const from = source.indexOf(begin), to = source.indexOf(end);
  if (from < 0 || to < from || source.indexOf(begin, from + begin.length) !== -1 ||
    source.indexOf(end, to + end.length) !== -1)
    throw new Error("Viewer runtime markers missing or duplicated");
  const block = begin + "\n<script>\n" + assembleRuntime() + "\n</script>\n" + end;
  return source.slice(0, from) + block + source.slice(to + end.length);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const next = assembleViewer();
    if (!process.argv.includes("--check")) {
      writeFileSync(outputPath, next);
      stageBrowserBoard();
      console.log("Built src/workspace/board/viewer.generated.html from six Board modules and Workflow-owned cards.");
    } else {
      console.log("Board TypeScript is type-safe and compiles to a single browser script.");
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
