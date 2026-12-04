import { build } from "esbuild";
import { fileURLToPath } from "node:url";

let cached;
export function buildUi() {
  cached ??= build({
    absWorkingDir: fileURLToPath(new URL("../../ui/", import.meta.url)),
    entryPoints: ["runtime.ts"],
    bundle: true,
    jsx: "automatic",
    format: "esm",
    platform: "browser",
    target: "es2022",
    minify: true,
    write: false,
    legalComments: "inline",
    define: { "process.env.NODE_ENV": '"production"' },
  }).then(({ outputFiles }) => outputFiles[0].text).catch(error => {
    cached = undefined;
    throw error;
  });
  return cached;
}
