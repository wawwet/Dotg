/** Web-only validation for Cloudflare Pages and local UI checks.
 * Backend, agent, graph and engine suites remain separate from deployment.
 * The web build itself still performs its required browser TypeScript checks.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const web = join(root, "web");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const env = {
  ...process.env,
  CI: "true",
  DOTG_PAGES_TEST_CHILD: "1",
  ELECTRON_SKIP_BINARY_DOWNLOAD: "1",
  AMB_CATALOG: "off",
};

// Explicit allowlist: never select backend tests by a broad name/glob.
const suites = [
  "test/account-login-ui.unit.test.ts",
  "test/bot-quota-ui.unit.test.ts",
  "test/guide-ui.unit.test.ts",
  "test/composer-next.unit.test.ts",
  "test/design-system.unit.test.ts",
  "test/mobile-navigation.unit.test.ts",
  "test/board-web-page.test.ts",
  "test/board-pages-routing.test.js",
  "test/workflow-pages-routing.test.js",
  "test/workflow-surface.test.js",
  "test/workflow-local-media.test.ts",
  "test/workflow-media-cards.test.ts",
  "test/workflow-controls.test.ts",
  "test/workflow-details.test.ts",
];

function run(label, command, args, cwd = root) {
  console.log("\n[pages-test] " + label);
  execFileSync(command, args, { cwd, env, stdio: "inherit" });
  console.log("[pages-test] PASS " + label);
}

console.log("[pages-test] Web UI only / Node " + process.version);
if (process.argv.includes("--install")) {
  // Root Vitest is already locked here; lifecycle scripts are not needed.
  run("UI test dependencies", npm,
    ["ci", "--ignore-scripts", "--include=dev", "--no-audit", "--no-fund"]);
  if (!existsSync(join(web, "node_modules", "typescript", "package.json"))) {
    run("Web dependencies", npm,
      ["install", "--ignore-scripts", "--no-audit", "--no-fund"], web);
  }
}

for (const suite of suites) {
  if (!existsSync(join(root, suite))) {
    throw Error("Missing Pages UI test: " + suite);
  }
}

for (const file of ["web/ui/main.js", "web/ui/screens/sidebar.js"]) {
  run("Browser syntax " + file, process.execPath, ["--check", file]);
}
run("Web UI and Pages routing tests", npm, ["test", "--", ...suites]);

console.log("[pages-test] Web UI validation passed. Backend and engine suites were not run.");
