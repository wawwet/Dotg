// Rebuild the vendored Floorplan viewer without changing its runtime execution model.
// Seven sources are assembled into the original single IIFE; there are no new requests,
// module wrappers, asynchronous imports, or changes to pan/zoom/card behavior.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const viewerPath = resolve(root, "src/board/viewer.html");
const sourceDir = resolve(root, "src/board/runtime");
const order = ["connections.js", "cards.js", "layout.js", "viewport.js", "navigation.js", "interaction.js"];
const insertion = "/*__BOARD_MODULES__*/";
const begin = "<!-- DOTG_BOARD_RUNTIME_START -->";
const end = "<!-- DOTG_BOARD_RUNTIME_END -->";

export function assembleRuntime() {
  const source = readFileSync(resolve(sourceDir, "board.js"), "utf8");
  if (source.split(insertion).length !== 2) throw new Error("Board insertion marker missing or duplicated");
  return source.replace(insertion, order.map(file => readFileSync(resolve(sourceDir, file), "utf8")).join("\n"));
}

export function assembleViewer() {
  const existing = readFileSync(viewerPath, "utf8");
  const from = existing.indexOf(begin), to = existing.indexOf(end);
  if (from < 0 || to < from || existing.indexOf(begin, from + begin.length) !== -1
    || existing.indexOf(end, to + end.length) !== -1) throw new Error("Viewer runtime markers missing or duplicated");
  const block = begin + "\n<script>\n" + assembleRuntime() + "\n</script>\n" + end;
  return existing.slice(0, from) + block + existing.slice(to + end.length);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const current = readFileSync(viewerPath, "utf8"), next = assembleViewer();
  if (process.argv.includes("--check")) {
    if (next !== current) { console.error("src/board/viewer.html is stale; run npm run board:build"); process.exitCode = 1; }
    else console.log("Board runtime bundle matches its seven source files.");
  } else if (next !== current) {
    writeFileSync(viewerPath, next);
    console.log("Rebuilt src/board/viewer.html from the seven board source files.");
  } else console.log("Board bundle already up to date.");
}
