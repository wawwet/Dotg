import { prepareUi, writeUiModules } from "../../ui/build.mjs";
/**
 * Cloudflare Pages build for the actual Dotg application UI.
 * The original src/web Node backend remains the only API/agent implementation.
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "..", "ui");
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
await cp(src, join(output, "amb", "static"), { recursive: true, filter: (file) =>
  !file.endsWith(".tsx") && !file.endsWith("/build.mjs") && !file.endsWith("/runtime-entry.js") });
const { modules, runtime } = await prepareUi(src);
await writeUiModules(modules, join(output, "amb", "static"));

// Read real, checked-in backend metadata for the Pages UI; no mock API.
const appSource = await readFile(join(root, "..", "src", "composition", "apps", "catalog.ts"), "utf8");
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
for (const asset of ["entry.js", "design/index.css", "locales/manifest.json"]) {
  await readFile(join(output, "amb", "static", asset));
}

// Same runtime and browser module names as the local DotG web server.
const htmMain = require.resolve("htm");
await writeFile(join(output, "amb", "vendor", "react-runtime.mjs"), runtime);
await cp(join(dirname(htmMain), "htm.mjs"), join(output, "amb", "vendor", "htm.mjs"));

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
await cp(join(src, "botkit"), join(output, "amb", "botapp", "kit"), { recursive: true });
await cp(join(src, "design"), join(output, "amb", "botapp", "kit", "design"), { recursive: true });
await cp(join(src, "assets", "hairline"), join(output, "amb", "botapp", "kit", "assets", "hairline"), { recursive: true });
await mkdir(join(output, "amb", "botapp", "kit", "vendor"), { recursive: true });
for (const name of ["react-runtime.mjs", "htm.mjs"]) {
  await cp(join(output, "amb", "vendor", name), join(output, "amb", "botapp", "kit", "vendor", name));
}

for (const asset of ["kit.js", "kit.css", "vendor/react-runtime.mjs", "vendor/htm.mjs"]) {
  await readFile(join(output, "amb", "botapp", "kit", asset));
}

const index = await readFile(join(src, "index.html"), "utf8");
if (!index.includes('/amb/static/entry.js')) {
  throw new Error("Dotg ui/index.html entry point changed; check the Pages build mapping.");
}
// Only the Pages build loads the small runtime switch. The Node-hosted
// original ui/index.html remains untouched.
const entry = '<script type="module" src="/amb/static/entry.js"></script>';
if (!index.includes(entry)) throw new Error("UI module entry not found");
await writeFile(join(output, "index.html"), index.replace(entry, '<script src="/amb/runtime-config.js"></script>\n  ' + entry));
await cp(join(root, "_worker.js"), join(output, "_worker.js"));
await writeFile(join(output, "_headers"), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
`);
console.log("Built the original Dotg UI for Cloudflare Pages: web/dist");
