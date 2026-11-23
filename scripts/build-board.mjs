// Rebuild the vendored Floorplan viewer without changing its runtime execution model.
// Seven sources are assembled into the original single IIFE; there are no new requests,
// module wrappers, asynchronous imports, or changes to pan/zoom/card behavior.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const viewerPath = resolve(root, "src/board/viewer.html");
const sourceDir = resolve(root, "src/board");
const order = ["connections.ts", "cards.ts", "layout.ts", "viewport.ts", "navigation.ts", "interaction.ts"];
const insertion = "/*__BOARD_MODULES__*/";
// Vendored TypeScript source is a TS-compatible JS subset. Remove only the
// file-local compiler directive: never emit it into the original browser IIFE.
const readSource = (name) => readFileSync(resolve(sourceDir, name), "utf8")
  .replace(/^\/\/ @ts-nocheck\r?\n/, "");
const begin = "<!-- DOTG_BOARD_RUNTIME_START -->";
const end = "<!-- DOTG_BOARD_RUNTIME_END -->";

export function assembleRuntime() {
  const source = readSource("board.ts");
  if (source.split(insertion).length !== 2) throw new Error("Board insertion marker missing or duplicated");
  return source.replace(insertion, order.map(readSource).join("\n"));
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
