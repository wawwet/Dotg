// Build six generic Board TS modules and an optional Workflow card renderer.
// The original
// Floorplan viewer.html is the source for its calculations and presentation.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const boardCssPath = resolve(root, "src/workspace/board/board.css");
const cardsCssPath = resolve(root, "src/workspace/workflow/ui/cards.css");
const viewerPath = resolve(root, "src/workspace/board/viewer.html");
const workflowCardsPath = resolve(root, "src/workspace/workflow/ui/cards.ts");
const outputPath = resolve(root, "src/workspace/board/viewer.generated.html");
const sourcePaths = [
  "src/workspace/board/viewport.ts",
  "src/workspace/board/connections.ts",
  "src/workspace/board/interaction.ts",
  "src/workspace/board/layout.ts",
  "src/workspace/board/navigation.ts",
  "src/workspace/board/board.ts",
];
const runtimeSourcePaths = [...sourcePaths, "src/workspace/workflow/ui/cards.ts"];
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
  const bundles = runtimeSourcePaths.map(path => {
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
  const css = readFileSync(boardCssPath, "utf8") + "\n" + readFileSync(cardsCssPath, "utf8");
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
const cards = load("src/workspace/workflow/ui/cards.js");
window.DotgBoard = Object.freeze({
  mountBoard: board.mountBoard,
  fromFloorplan: board.fromFloorplan,
});
if (window.FLOORPLAN) {
  if (typeof ELK === "undefined") {
    document.body.innerHTML = '<p style="padding:2rem">Could not load the ELK layout engine. Rebuild the map with build.mjs.</p>';
  } else {
    board.mountBoard(document.body, board.fromFloorplan(window.FLOORPLAN), {
      layout: new ELK(), presentation: cards.floorplanPresentation,
    });
  }
}
})();`;
}

/** Publish the SAME checked TypeScript and original styles for the Node web server. */
export function stageBrowserBoard() {
  validateBoardTypes();
  const staticBoard = resolve(root, "web/ui/board");
  const staticWorkflow = resolve(root, "web/ui/workflow");
  const engine = join(staticBoard, "engine");
  mkdirSync(engine, { recursive: true });
  mkdirSync(staticWorkflow, { recursive: true });
  for (const file of sourcePaths) {
    const source = readFileSync(resolve(root, file), "utf8");
    const esm = ts.transpileModule(source, {
      fileName: file,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText.replace(/^import\s+["']\.\/board\.css["'];?\s*$/m, "");
    writeFileSync(join(engine, basename(file).replace(/\.ts$/, ".js")), esm);
  }
  // Stage the Workflow-owned card renderer independently of the Board core.
  const workflowCardsSource = readFileSync(workflowCardsPath, "utf8");
  const workflowCardsEsm = ts.transpileModule(workflowCardsSource, {
    fileName: workflowCardsPath,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  writeFileSync(join(staticWorkflow, "cards.js"), workflowCardsEsm);
  copyFileSync(boardCssPath, join(staticBoard, "board.css"));
  copyFileSync(cardsCssPath, join(staticWorkflow, "cards.css"));
  // Explicitly clear all retired card paths from the generic Board page.
  rmSync(join(staticBoard, "workflow-cards.css"), { force: true });
  rmSync(join(engine, "workflow-cards.js"), { force: true });
  rmSync(join(staticBoard, "cards.css"), { force: true });
  rmSync(join(engine, "cards.js"), { force: true });
  copyFileSync(resolve(root, "src/workspace/board/vendor/elk.bundled.js"),
    join(staticBoard, "elk.bundled.js"));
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
