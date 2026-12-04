import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Scanner } from "@tailwindcss/oxide";
import { compile } from "tailwindcss";

const require = createRequire(import.meta.url);
const entry = fileURLToPath(new URL("./globals.css", import.meta.url));

let pending;
export function prepareGlobalCss() {
  pending ??= buildGlobalCss().catch(error => {
    pending = undefined;
    throw error;
  });
  return pending;
}

async function buildGlobalCss() {
  const stylesheet = await readFile(entry, "utf8");
  const compiler = await compile(stylesheet, {
    base: dirname(entry),
    from: entry,
    async loadStylesheet(id, base) {
      const file = require.resolve(id === "tailwindcss" ? "tailwindcss/index.css" : id, { paths: [base] });
      return { path: file, base: dirname(file), content: await readFile(file, "utf8") };
    },
  });

  return compiler.build(new Scanner({ sources: compiler.sources }).scan());
}
