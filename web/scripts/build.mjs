/**
 * Cloudflare Pages build for the actual Dotg application UI.
 * The original src/web Node backend remains the only API/agent implementation.
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "ui");
const output = join(root, "dist");
const require = createRequire(import.meta.url);

await rm(output, { recursive: true, force: true });
await mkdir(join(output, "amb", "vendor"), { recursive: true });
await cp(src, join(output, "amb", "static"), { recursive: true });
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
