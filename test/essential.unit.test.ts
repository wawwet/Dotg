import { describe, expect, it } from "vitest";
import { Essential, EssentialInputError, ESSENTIAL_COMMANDS } from "../src/meta/Essential.js";

describe("Essential command catalog", () => {
  const essential = new Essential();

  it("lists the static commands with no query, in catalog order", () => {
    const items = essential.items();
    expect(items.length).toBe(ESSENTIAL_COMMANDS.length);
    expect(items[0].id).toBe("scheduled");
    expect(items.every((i) => i.kind === "command")).toBe(true);
    expect(items.every((i) => i.actionId && i.labelKey && i.label)).toBe(true);
  });

  it("matches label and keywords case- and language-insensitively", () => {
    expect(essential.items({ q: "DARK" }).map((i) => i.id)).toEqual(["theme-dark"]);
    expect(essential.items({ q: "暗色" })[0].id).toBe("theme-dark");
    expect(essential.items({ q: "新建" })[0].id).toBe("new-bot");
    expect(essential.items({ q: "settings" })[0].id).toBe("settings");
  });

  it("folds Turkish dotted and dotless I like the client", () => {
    expect(essential.items({ q: "LİGHT" })[0].id).toBe("theme-light");
    expect(essential.items({ q: "lıght" })[0].id).toBe("theme-light");
  });

  it("rejects unknown filters", () => {
    expect(() => essential.items({ filter: "models" })).toThrow(EssentialInputError);
  });

  it("respects limit and caps it", () => {
    expect(essential.items({ limit: 3 })).toHaveLength(3);
    expect(essential.items({ limit: 9999 }).length).toBe(ESSENTIAL_COMMANDS.length);
  });
});
