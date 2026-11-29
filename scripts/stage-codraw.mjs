#!/usr/bin/env node
// Stage the canonical Codraw kit as a runtime asset. Source files are never
// edited here; Node runtime builds use the staged dist assets.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "src", "codraw");
const dest = path.join(root, "dist", "codraw");
if (!fs.existsSync(path.join(source, "SKILL.md")) ||
    !fs.existsSync(path.join(source, "scripts", "capture.mjs"))) {
  throw new Error("Codraw: missing canonical kit");
}
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.cpSync(source, dest, { recursive: true });
console.log("Codraw kit staged in dist/codraw");
