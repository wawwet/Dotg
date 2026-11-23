import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string): string => fs.readFileSync(path.join(root, file), "utf8");

describe("workspace Board relocation keeps the retired engine removed", () => {
  it("keeps the old engine, API routes, screens, styles and browser helpers absent", () => {
    const removed = [
      "web/src/routes/board.ts", "web/ui/screens/board.js",
      "web/ui/css/board.css", "web/ui/lib/board-grid.js",
      "web/ui/lib/board-pinch.js", "web/ui/components/codraw-preview.js",
      "src/board/board.ts", "web/ui/boards/index.html", "web/ui/boards/main.js",
    ];
    for (const name of removed) expect(fs.existsSync(path.join(root, name)), name).toBe(false);
    expect(fs.existsSync(path.join(root, "src/board"))).toBe(false);
  });

  it("uses the relocated typed Board as the only workspace Board engine", () => {
    for (const file of ["board.ts", "viewport.ts", "connections.ts",
      "interaction.ts", "layout.ts", "navigation.ts", "board.css",
      "viewer.html", "README.md", "LICENSE", "graph-query.js",
      "vendor/elk.bundled.js", "vendor/elkjs-LICENSE.md"]) {
      expect(fs.existsSync(path.join(root, "src/workspace/board", file)), file).toBe(true);
    }
    expect(fs.existsSync(path.join(root, "web/ui/board/index.html"))).toBe(true);
    expect(fs.existsSync(path.join(root, "web/ui/workflow/index.html"))).toBe(true);
    expect(fs.existsSync(path.join(root, "web/ui/workflow/main.js"))).toBe(true);
    expect(read("web/ui/board/main.js").toLowerCase()).not.toContain("workflow");
    expect(read("web/ui/workflow/main.js")).toContain("workflowPresentation");
    expect(fs.existsSync(path.join(root, "src/workspace/board/cards.ts"))).toBe(false);
    expect(fs.existsSync(path.join(root, "src/workspace/board/cards.css"))).toBe(false);
    expect(fs.existsSync(path.join(root, "src/workspace/workflow/ui/cards.ts"))).toBe(true);
    expect(fs.existsSync(path.join(root, "src/workspace/workflow/ui/cards.css"))).toBe(true);
    expect(read("web/_worker.js")).toContain('url.pathname === "/board"');
    expect(read("web/_worker.js")).toContain('url.pathname === "/board/"');
    expect(read("web/scripts/build.mjs")).toContain('join(root, "..", "src", "workspace", "board")');
    expect(read("web/scripts/build.mjs")).toContain('join(output, "board", "index.html")');
  });

  it("does not resurrect the old Board API or couple Codraw and Frames to it", () => {
    for (const name of ["web/ui/main.js", "web/src/server.ts", "src/app.ts",
      "src/workspace/frames.ts", "src/codraw/project.ts"]) {
      const value = read(name);
      expect(value, name).not.toContain("boardFormationOwner");
      expect(value, name).not.toContain("boardRoutes");
      expect(value, name).not.toContain("screens/board.js");
    }
    expect(read("web/ui/main.js")).not.toContain('view === "board"');
    expect(read("web/ui/index.html")).not.toContain('/amb/static/css/board.css');
    expect(read("web/ui/screens/chat.js")).not.toContain("Open session Board");
    expect(read("src/workspace/frames.ts")).toContain("this.session.resources(");
    expect(read("src/workspace/frames.ts")).not.toContain("this.board");
    expect(read("src/codraw/project.ts")).toContain("this.session.attach(");
    expect(read("src/codraw/project.ts")).not.toContain("this.board");
    expect(read("dsh-runtime/plugins/amb-codraw.mjs")).toContain("projectUnitId");
  });
});
