// Every relative import in web/ui must resolve to a real file that git can track.
// Catches a new module that is missing or silently ignored by .gitignore (e.g. a data/ directory).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "..");
const UI = path.join(ROOT, "web/ui");
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === "vendor" || e.name === "node_modules" ? [] : walk(path.join(d, e.name))) : e.name.endsWith(".js") ? [path.join(d, e.name)] : []);
const IMPORT = /(?:^|\n)\s*(?:import|export)\s[^;'"]*?from\s*["'](\.{1,2}\/[^"']+)["']|import\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)|(?:^|\n)\s*import\s*["'](\.{1,2}\/[^"']+)["']/g;

describe("界面相对导入", () => {
  it("没有相对导入指向被 .gitignore 忽略的路径（新模块被悄悄忽略就不会进 PR）", () => {
    const targets = new Set<string>();
    for (const file of walk(UI)) {
      const src = fs.readFileSync(file, "utf8");
      for (const m of src.matchAll(IMPORT)) {
        const spec = m[1] || m[2] || m[3];
        if (!/\.(js|mjs)$/.test(spec)) continue;
        const target = path.resolve(path.dirname(file), spec);
        targets.add(target); // 缺失的文件可能是构建产物（vendor/、engine/），只拦被忽略的
      }
    }
    // 构建产物（脚本生成、本来就不入库）不检查
    const BUILT = ["web/ui/board/engine/", "web/ui/botkit/vendor/"];
    const list = [...targets].map((p) => path.relative(ROOT, p)).filter((p) => !BUILT.some((b) => p.startsWith(b)));
    let ignored: string[] = [];
    try {
      ignored = execFileSync("git", ["check-ignore", ...list], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
    } catch (e) { if ((e as { status?: number }).status !== 1) throw e; }
    expect([...ignored.map((p) => `${p} 被 .gitignore 忽略`)]).toEqual([]);
  });
});
