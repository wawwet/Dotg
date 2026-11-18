/**
 * Cloudflare Pages-only visual preview of the real Dotg UI.
 * No Node server, agent runtime, credentials or local data is bundled.
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, "../ui");
const dist = join(here, "dist");
const require = createRequire(import.meta.url);

await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, "amb", "vendor"), { recursive: true });
// Keep all relative imports and absolute /amb/static paths unchanged.
await cp(source, join(dist, "amb", "static"), { recursive: true });

const preactRoot = dirname(dirname(require.resolve("preact")));
const htmMain = require.resolve("htm");
const vendor = [
  [join(preactRoot, "dist", "preact.mjs"), "preact.mjs"],
  [join(preactRoot, "hooks", "dist", "hooks.mjs"), "hooks.mjs"],
  [join(dirname(htmMain), "htm.mjs"), "htm.mjs"],
];
for (const [from, name] of vendor) {
  await cp(from, join(dist, "amb", "vendor", name));
}

const original = await readFile(join(source, "index.html"), "utf8");
if (!original.includes("</body>")) throw new Error("UI index.html body closing tag not found");
const badge = `<div role="status" style="position:fixed;bottom:12px;right:12px;z-index:999999;pointer-events:none;padding:7px 11px;border-radius:999px;background:#171b20;color:#e8f1f5;border:1px solid #56606c;font:600 11px/1.25 system-ui,sans-serif;letter-spacing:.02em;box-shadow:0 2px 15px #0006">DOTG · WEB PREVIEW · NO LIVE AGENTS</div>`;
await writeFile(join(dist, "index.html"), original.replace("</body>", badge + "\n</body>"));
await writeFile(join(dist, "_headers"), `/*
  X-Robots-Tag: noindex, nofollow
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
`);
console.log("Dotg UI web preview built at cloudflare-preview/dist");
