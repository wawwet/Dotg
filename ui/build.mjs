// One browser runtime for the local server, Pages, and the sandboxed bot kit.
import { build, transform } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

const sources = ["entry", "components/hairline/home", "components/hairline/assembly"];
const cache = new Map();
export function prepareUi(uiDir) {
  let prepared = cache.get(uiDir);
  if (!prepared) {
    prepared = Promise.all([
      build({ absWorkingDir: uiDir, entryPoints: ["runtime-entry.js"], bundle: true, write: false,
        format: "esm", platform: "browser", target: "es2022", minify: true,
        define: { "process.env.NODE_ENV": '"production"' }, legalComments: "inline" }),
      ...sources.map(async key => [key + ".js", (await transform(await readFile(join(uiDir, key + ".tsx"), "utf8"),
        { loader: "tsx", target: "es2022", jsx: "automatic", sourcefile: key + ".tsx" })).code])
    ]).then(([browser, ...tsx]) => ({ runtime: browser.outputFiles[0].text, modules: Object.fromEntries(tsx) }));
    cache.set(uiDir, prepared);
    prepared.catch(() => cache.delete(uiDir));
  }
  return prepared;
}
export async function writeUiModules(modules, dir) {
  for (const [name, code] of Object.entries(modules)) {
    const file = join(dir, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, code);
  }
}
