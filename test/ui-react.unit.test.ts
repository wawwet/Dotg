import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { prepareUi } from "../ui/build.mjs";

const ui = path.resolve("ui");

it("compiles real TSX for the shared React browser runtime, with no framework server", async () => {
  const { runtime, modules } = await prepareUi(ui);
  for (const name of ["createRoot", "createPortal", "useState", "useEffect", "jsx"])
    expect(runtime).toMatch(new RegExp("as " + name + "[,}]"));
  expect(modules["entry.js"]).toContain("createRoot");
  expect(modules["components/hairline/home.js"]).toContain("./assembly.js");
  expect(modules["components/hairline/assembly.js"]).toContain("IntersectionObserver");
  const page = readFileSync(path.join(ui, "index.html"), "utf8");
  expect(page).toContain('"react/jsx-runtime": "/amb/vendor/react-runtime.mjs"');
  expect(page).not.toContain("/amb/vendor/preact");
  expect(readFileSync("package.json", "utf8")).not.toMatch(/"(?:next|preact)"\s*:/);
});
