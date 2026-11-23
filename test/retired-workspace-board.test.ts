import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string): string => fs.readFileSync(path.join(root, file), "utf8");

describe("retired workspace board is absent", () => {
  it("removes the old engine, API routes, screen, styles and browser helpers", () => {
    const removed = [
      "src/workspace/board/board.ts", "src/workspace/board/viewport.ts",
      "src/workspace/board/interaction.ts",
      "web/src/routes/board.ts", "web/ui/screens/board.js",
      "web/ui/css/board.css", "web/ui/lib/board-grid.js",
      "web/ui/lib/board-pinch.js", "web/ui/components/codraw-preview.js",
    ];
    for (const name of removed) expect(fs.existsSync(path.join(root, name)), name).toBe(false);
    expect(fs.existsSync(path.join(root, "src/workspace/board"))).toBe(false);
  });

  it("has no surviving UI route or server build dependency", () => {
    for (const name of ["web/ui/main.js", "web/src/server.ts", "web/scripts/build.mjs",
      "src/app.ts", "src/workspace/frames.ts", "src/codraw/project.ts"]) {
      const content = read(name);
      expect(content, name).not.toContain("workspace/board/");
      expect(content, name).not.toContain("boardFormationOwner");
      expect(content, name).not.toContain("boardRoutes");
      expect(content, name).not.toContain("screens/board.js");
    }
    expect(read("web/ui/main.js")).not.toContain('view === "board"');
    expect(read("web/ui/index.html")).not.toContain('/amb/static/css/board.css');
    expect(read("web/ui/screens/chat.js")).not.toContain('Open session Board');
  });

  it("keeps the new typed Board and its independent public /boards route", () => {
    for (const file of ["board.ts", "viewport.ts", "cards.ts", "connections.ts",
      "interaction.ts", "layout.ts", "navigation.ts", "board.css"])
      expect(fs.existsSync(path.join(root, "src/board", file))).toBe(true);
    expect(fs.existsSync(path.join(root, "web/ui/boards/index.html"))).toBe(true);
    expect(read("web/_worker.js")).toContain('url.pathname === "/boards"');
  });

  it("preserves Codraw and Frames using Session-backed references", () => {
    expect(read("src/workspace/frames.ts")).toContain("this.session.resources(");
    expect(read("src/workspace/frames.ts")).not.toContain("this.board");
    expect(read("src/codraw/project.ts")).toContain("this.session.attach(");
    expect(read("src/codraw/project.ts")).not.toContain("this.board");
    expect(read("dsh-runtime/plugins/amb-codraw.mjs")).toContain("projectUnitId");
  });
});
