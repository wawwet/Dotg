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
      "src/workspace/board/graph-query.js",
    ];
    for (const name of removed) expect(fs.existsSync(path.join(root, name)), name).toBe(false);
    expect(fs.existsSync(path.join(root, "src/board"))).toBe(false);
  });

  it("uses the relocated typed Board as the only workspace Board engine", () => {
    for (const file of ["board.ts", "viewport.ts", "connections.ts",
      "interaction.ts", "layout.ts", "navigation.ts", "board.css",
      "viewer.html", "README.md", "LICENSE"]) {
      expect(fs.existsSync(path.join(root, "src/workspace/board", file)), file).toBe(true);
    }
    expect(fs.existsSync(path.join(root, "web/ui/board/index.html"))).toBe(true);
    expect(fs.existsSync(path.join(root, "src/workspace/workflow/surface/index.html"))).toBe(true);
    expect(fs.existsSync(path.join(root, "web/ui/workflow/main.js"))).toBe(false);
    expect(read("web/ui/board/main.js").toLowerCase()).not.toContain("workflow");
    expect(fs.existsSync(path.join(root, "src/workspace/board/cards.ts"))).toBe(true);
    expect(fs.existsSync(path.join(root, "src/workspace/board/cards.css"))).toBe(true);
    // The new, isolated Workflow rebuild is permitted; retired Board routes and owners remain forbidden.
    expect(fs.existsSync(path.join(root, "src/workspace/workflow/readme.md"))).toBe(true);
    expect(read("src/app.ts")).not.toContain("workflowFormationOwner");
    expect(read("src/workspace/board/board.ts")).toContain("setPresentation(next): void");
    // Board projects supplied data; semantic graph traversal remains in Synapse/Meta.
    expect(read("web/ui/board/main.js")).toContain('from "./engine/board.js"');
    expect(read("src/synapse/Traversal.ts")).toContain("meta.graph.traverse(");
    expect(read("src/synapse/Synapse.ts")).toContain('from "./Traversal.js"');
    expect(read("web/scripts/build.mjs")).not.toContain("graph-query.js");
    expect(read("web/_worker.js")).toContain('url.pathname === "/board"');
    expect(read("web/_worker.js")).toContain('url.pathname === "/board/"');
    expect(read("web/scripts/build.mjs")).toContain('join(root, "..", "src", "workspace", "board")');
    expect(read("web/scripts/build.mjs")).toContain('join(output, "board", "index.html")');
  });

  it("does not resurrect the old Board API or couple Codraw and Frames to it", () => {
    for (const name of ["web/ui/main.js", "web/src/server.ts", "src/app.ts",
      "src/workspace/frames.ts", "src/codraw/core/index.ts"]) {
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
    expect(read("src/codraw/core/index.ts")).toContain("this.session.attach(");
    expect(read("src/codraw/core/index.ts")).not.toContain("this.board");
    expect(read("dsh-runtime/plugins/amb-codraw.mjs")).toContain("codraw_project");
    expect(fs.existsSync(path.join(root, "src/codraw/frames.ts"))).toBe(false);
    expect(read("src/app.ts")).not.toContain("codrawFrameTools");
    expect(read("src/agent/manager.ts")).not.toContain("codraw.media.list");
    expect(read("dsh-runtime/plugins/amb-codraw.mjs")).not.toContain("codraw_previews");
  });
});
