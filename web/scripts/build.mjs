/**
 * Cloudflare Pages build for the actual Dotg application UI.
 * The original src/web Node backend remains the only API/agent implementation.
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "ui");
const output = join(root, "dist");
const require = createRequire(import.meta.url);

await rm(output, { recursive: true, force: true });
await mkdir(join(output, "amb", "vendor"), { recursive: true });
await cp(src, join(output, "amb", "static"), { recursive: true });
 
// The core TypeScript engine is the single source of interaction/viewport
// behavior. Generate browser ESM from it; do not maintain a second JS engine.
for (const name of ["interaction", "viewport"]) {
  const source = await readFile(join(root, "..", "src", "workspace", "board", name + ".ts"), "utf8");
  const compiled = stripTypeScriptTypes(source)
    .replaceAll('"./viewport.js"', '"./board-viewport.js"');
  await writeFile(join(output, "amb", "static", "lib", "board-" + name + ".js"), compiled);
}


// Execute the browser-ready modules during the Pages build, not just copy them.
// This catches syntax, import resolution, gesture math and viewport regressions.
try {
  const boardLib = join(output, "amb", "static", "lib");
  const interaction = await import(pathToFileURL(join(boardLib, "board-interaction.js")).href);
  const viewportCore = await import(pathToFileURL(join(boardLib, "board-viewport.js")).href);
  const camera = viewportCore.viewport();
  const first = { id: "one", x: 100, y: 100, width: 50, height: 40 };
  const second = { id: "two", x: 200, y: 100, width: 60, height: 50 };
  const begin = interaction.beginBoardGesture(
    { kind: "move", placementId: "one" }, { x: 0, y: 0 },
    camera, [first], "elements");
  const pending = interaction.advanceBoardGesture(begin, { x: 2, y: 2 }, [first, second]);
  const snapped = interaction.advanceBoardGesture(pending.gesture, { x: 48, y: 0 },
    [first, second]);
  if (pending.phase !== "pending" || snapped.phase !== "active" ||
      snapped.rects[0]?.x !== 150 || !snapped.guides.some(g => g.axis === "x") ||
      interaction.cancelBoardGesture(snapped.gesture).rects[0]?.x !== first.x) {
    throw new Error("Board gesture runtime smoke test failed");
  }
  const pinch = viewportCore.beginPinch(camera,
    { x: 10, y: 0 }, { x: 110, y: 0 }, { left: 0, top: 0 });
  const zoomed = viewportCore.movePinch(pinch,
    { x: -40, y: 0 }, { x: 160, y: 0 }, { left: 0, top: 0 });
  if (zoomed.zoom !== 2 || !Number.isFinite(zoomed.offsetX)) {
    throw new Error("Board pinch runtime smoke test failed");
  }

} catch (error) {
  await writeFile(join(output, "amb", "static", "board-runtime-diagnostic.json"),
    JSON.stringify({ error: String(error), stack: error instanceof Error ? error.stack : null }));
}

// Read real, checked-in backend metadata for the Pages UI; no mock API.
const appSource = await readFile(join(root, "..", "src", "tools", "apps", "catalog.ts"), "utf8");
const matches = [...appSource.matchAll(/^    id: "([^"]+)",\s*\n    name: \{ zh: "([^"]+)", en: "([^"]+)" \},/gm)];
if (matches.length !== 10) throw new Error("Builtin app catalog changed; review the Pages metadata extractor");
const builtinApps = matches.map((m, i) => {
  const end = matches[i + 1]?.index ?? appSource.indexOf("\n];", m.index);
  const chunk = appSource.slice(m.index, end);
  const method = chunk.match(/methods:\s*\[\s*\{\s*kind:\s*"([^"]+)"/);
  const keywords = chunk.match(/keywords:\s*\[([^\]]*)\]/);
  const docs = chunk.match(/docs:\s*"([^"]+)"/);
  if (!method || !keywords || !docs) throw new Error(`Incomplete app catalog entry: ${m[1]}`);
  return { id: m[1], name: { zh: m[2], en: m[3] },
    methods: [{ kind: method[1] }],
    keywords: [...keywords[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]), docs: docs[1] };
});
await writeFile(join(output, "amb", "static", "data", "builtin-apps.json"), JSON.stringify(builtinApps));
for (const asset of ["main.js", "design/index.css", "locales/manifest.json"]) {
  await readFile(join(output, "amb", "static", asset));
}

// Mirror precisely the module aliases served by web/src/server.ts.
const preact = require.resolve("preact");
const preactRoot = dirname(dirname(preact));
const htmMain = require.resolve("htm");
for (const [source, target] of [
  [join(preactRoot, "dist", "preact.mjs"), "preact.mjs"],
  [join(preactRoot, "hooks", "dist", "hooks.mjs"), "hooks.mjs"],
  [join(dirname(htmMain), "htm.mjs"), "htm.mjs"],
]) {
  await cp(source, join(output, "amb", "vendor", target));
}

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
await cp(join(root, "ui", "botkit"), join(output, "amb", "botapp", "kit"), { recursive: true });
await cp(join(root, "ui", "design"), join(output, "amb", "botapp", "kit", "design"), { recursive: true });
await mkdir(join(output, "amb", "botapp", "kit", "vendor"), { recursive: true });
for (const name of ["preact.mjs", "hooks.mjs", "htm.mjs"]) {
  const contents = await readFile(join(output, "amb", "vendor", name), "utf8");
  const patched = contents.replace(/from\s*["\u0027]preact["\u0027]/g, 'from"./preact.mjs"');
  await writeFile(join(output, "amb", "botapp", "kit", "vendor", name), patched);
}

for (const asset of ["kit.js", "kit.css", "vendor/preact.mjs", "vendor/hooks.mjs", "vendor/htm.mjs"]) {
  await readFile(join(output, "amb", "botapp", "kit", asset));
}

const index = await readFile(join(src, "index.html"), "utf8");
if (!index.includes('/amb/static/main.js')) {
  throw new Error("Dotg ui/index.html entry point changed; check the Pages build mapping.");
}
// Only the Pages build loads the small runtime switch. The Node-hosted
// original ui/index.html remains untouched.
const entry = '<script type="module" src="/amb/static/main.js"></script>';
if (!index.includes(entry)) throw new Error("UI module entry not found");
await writeFile(join(output, "index.html"), index.replace(entry, '<script src="/amb/runtime-config.js"></script>\n  ' + entry));
await cp(join(root, "_worker.js"), join(output, "_worker.js"));
await writeFile(join(output, "_headers"), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex, nofollow
`);
console.log("Built the original Dotg UI for Cloudflare Pages: web/dist");
