import { build } from "esbuild";
import { fileURLToPath } from "node:url";

let cached;
function buildEntry(entry) {
  return build({
    absWorkingDir: fileURLToPath(new URL("./", import.meta.url)),
    entryPoints: [entry],
    bundle: true,
    jsx: "automatic",
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    write: false,
    legalComments: "inline",
    define: { "process.env.NODE_ENV": '"production"' },
  }).then(({ outputFiles }) => outputFiles[0].text);
}
export function prepareLiveUi() {
  return cached ??= buildEntry("runtime.ts").catch(error => { cached = undefined; throw error; });
}

let composition;
export function prepareCompositionView() {
  return composition ??= buildEntry("../components/composition/scene.ts")
    .catch(error => { composition = undefined; throw error; });
}
