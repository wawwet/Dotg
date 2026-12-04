import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const require = createRequire(import.meta.url);

const uiArtifacts = new Map<string, Promise<{ vendor: Record<string, string>; modules: Record<string, string> }>>();
export function uiFiles(uiDir: string) {
  let files = uiArtifacts.get(uiDir);
  if (!files) {
    files = (async () => {
      const { prepareUi, writeUiModules } = await import(pathToFileURL(path.join(uiDir, "build.mjs")).href);
      const { runtime, modules } = await prepareUi(uiDir);
      const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "dotg-ui-"));
      const react = path.join(dir, "react-runtime.mjs");
      await fs.promises.writeFile(react, runtime);
      await writeUiModules(modules, dir);
      return {
        vendor: { "react-runtime.mjs": react, "htm.mjs": path.join(path.dirname(require.resolve("htm")), "htm.mjs") },
        modules: Object.fromEntries(Object.keys(modules).map(key => [key, path.join(dir, key)])),
      };
    })();
    uiArtifacts.set(uiDir, files);
    files.catch(() => uiArtifacts.delete(uiDir));
  }
  return files;
}
