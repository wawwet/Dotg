import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (name: string): string => fs.readFileSync(path.join(root, name), "utf8");

describe("one Session package and canonical work identity", () => {
  it("keeps the seven Session owner files and no retired root duplicates", () => {
    const folder = path.join(root, "src/session");
    expect(fs.readdirSync(folder).sort()).toEqual([
      "continuation.ts", "execution.ts", "history.ts", "identity.ts",
      "projection.ts", "resources.ts", "session.ts",
    ].sort());
    for (const oldName of [
      "src/session.ts", "src/session-identity.ts", "src/session-execution.ts",
      "src/session-history.ts", "src/work-continuation.ts",
    ]) expect(fs.existsSync(path.join(root, oldName)), oldName).toBe(false);
  });

  it("coordinates history and continuation through the existing Store and Synapse", () => {
    const entry = read("src/session/session.ts");
    expect(entry).toContain("this.history = new SessionHistory(store);");
    expect(entry).toContain("return continueSavedWork(this.store, botId, conversationId, workId);");
    expect(entry).toContain("synapse.meta.store !== store || synapse.meta.graph !== store.graph");
    expect(read("src/session/identity.ts")).toContain("update(conversationId)");
    expect(read("src/session/execution.ts")).toContain("assertWork(store, execution)");
    const route = read("web/src/routes/session-history.ts");
    expect(route).toContain("const history = ctx.app.session.history;");
    expect(route).toContain("ctx.app.session.continue(botId, conversationId, id)");
    expect(route).not.toContain("new SessionHistory(");
  });

  it("routes application, runtime, codraw and tests to the canonical modules", () => {
    const paths = [
      "src/app.ts", "src/core/runtime.ts", "src/agent/host.ts",
      "src/agent/manager.ts", "src/codraw/core/index.ts", "src/codraw/core/source.ts", "src/codraw/core/runtime.ts", "src/codraw/core/output.ts", "src/workspace/frames.ts",
      "web/src/server.ts", "web/src/routes/session-history.ts",
      "test/session.unit.test.ts", "test/session-history.unit.test.ts",
      "test/session-execution.unit.test.ts", "test/work-continuation.unit.test.ts",
      "test/work-continuation-web.unit.test.ts", "test/mainsidnav.unit.test.ts",
      "test/board-typed-core.test.ts", "test/brush.test.ts",
      "test/codraw-project.test.ts",
      "test/formation.test.ts", "test/frames.test.ts",
    ];
    for (const file of paths) {
      const content = read(file);
      expect(content, file).not.toMatch(/(?:src\/|\.\/|\.\.\/)(?:session-identity|session-execution|session-history|work-continuation)(?:\.ts|\.js)/);
      expect(content, file).not.toMatch(/(?:\.\/|\.\.\/)session\.js/);
    }
  });
});
