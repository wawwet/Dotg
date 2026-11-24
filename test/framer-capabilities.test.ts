import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import fs from "node:fs";
import { CAPS, UNINTEGRATED } from "../src/tools/framer/caps.js";
import { FramerCapabilities, capabilityRequest, isNetworkCapability } from "../src/tools/framer/index.js";
const kit = () => path.resolve("src/codraw");

describe("shared Framer creative capabilities", () => {
  it("keeps one pure catalog, with executable handlers only for direct caps", () => {
    const all = [...CAPS, ...UNINTEGRATED];
    expect(new Set(all.map(c => c.id)).size).toBe(all.length);
    expect(CAPS.every(c => c.mode !== "pending")).toBe(true);
    expect(UNINTEGRATED.every(c => c.mode === "pending" && !c.run)).toBe(true);
    expect(CAPS.every(c => (typeof c.run === "function") === (c.mode === "direct"))).toBe(true);
    for (const c of all) for (const source of c.source)
      expect(fs.statSync(path.join(kit(), source)).isFile()).toBe(true);
    for (const name of ["caps.ts", "index.ts"]) {
      const code = fs.readFileSync(path.resolve("src/tools/framer", name), "utf8");
      expect(code).not.toMatch(/from ["']node:(?:fs|child_process|os)["']/);
    }
  });

  it("returns independent descriptions instead of exposing the canonical definitions", () => {
    const c = new FramerCapabilities(kit);
    const first = c.discover("Effects").capabilities[0];
    const original = first.parameters;
    const snapshot = JSON.stringify(original);
    (original as Record<string, unknown>).injected = true;
    expect(JSON.stringify(c.discover("Effects").capabilities[0].parameters)).toBe(snapshot);
  });

  it("uses canonical Codraw catalogs rather than copied lists", async () => {
    const c = new FramerCapabilities(kit);
    const data = c.discover();
    expect(new Set(data.capabilities.map(x => x.id)).size).toBe(data.capabilities.length);
    expect(data.unintegrated.map(x => x.group)).toContain("Quality");
    expect(data.capabilities.every(x => x.mode !== "pending" && !Object.hasOwn(x, "run"))).toBe(true);
    expect(c.discover("Effects").capabilities.every(x => x.group === "Effects")).toBe(true);
    const styles = await c.invoke({ operation: "use", capabilityId: "style.list" }) as any;
    expect(styles.items).toHaveLength(58);
    const style = await c.invoke({ operation: "use", capabilityId: "style.read", parameters: { id: "woodcut" } }) as any;
    expect(style.recipe.length).toBeGreaterThan(100);
    const fonts = await c.invoke({ operation: "use", capabilityId: "typography.fonts" }) as any;
    expect(fonts.items).toHaveLength(74);
    const pairs = await c.invoke({ operation: "use", capabilityId: "typography.pairings" }) as any;
    expect(pairs.items).toHaveLength(80);
  });
  it("never advertises pending tools or authoring selections as directly executable", async () => {
    const c = new FramerCapabilities(kit);
    const effects = await c.invoke({ operation: "describe", capabilityId: "effects.bloom" }) as any;
    expect(effects).toMatchObject({ availability: "authoring", executable: false, selectable: true });
    const selection = await c.invoke({ operation: "use", capabilityId: "effects.bloom", parameters: { intensity: 0.7 } });
    expect(selection).toMatchObject({ kind: "authoring-selection", applied: false, parameters: { intensity: 0.7 } });
    await expect(c.invoke({ operation: "use", capabilityId: "effects.bloom", parameters: { threshold: 2 } })).rejects.toThrow("invalid");
    await expect(c.invoke({ operation: "use", capabilityId: "effects.bloom", parameters: { shell: "bad" } })).rejects.toThrow("unknown parameter");
    await expect(c.invoke({ operation: "use", capabilityId: "sound.instruments" })).rejects.toThrow("not-integrated");
    await expect(c.invoke({ operation: "use", capabilityId: "sound.mix", parameters: { duration: 2, layers: [{ unitId: "bad", file: "/etc/passwd" }] } })).rejects.toThrow("unknown parameter");
    await expect(c.invoke({ operation: "use", capabilityId: "style.read", parameters: { id: "../SKILL" } })).rejects.toThrow("unknown style");
  });
  it("routes audio query through a single bounded original-script adapter", async () => {
    const search = vi.fn(async () => ({ results: [], downloaded: false }));
    const c = new FramerCapabilities(kit, search);
    const request = { operation: "use" as const, capabilityId: "sound.search", parameters: { query: "door", limit: 4 } };
    expect(isNetworkCapability(request)).toBe(true);
    expect(isNetworkCapability({ operation: "use", capabilityId: "style.list" })).toBe(false);
    const status = c.discover().capabilities.find(x => x.id === "sound.search")!;
    if (status.executable) {
      await c.invoke(request);
      expect(search).toHaveBeenCalledWith("sound", "door", 4, path.join(kit(), "scripts/asset_search.py"), expect.any(String));
    } else {
      await expect(c.invoke(request)).rejects.toThrow("missing-python");
      expect(search).not.toHaveBeenCalled();
    }
    await expect(c.invoke({ ...request, parameters: { query: "door", limit: 99 } })).rejects.toThrow("invalid");
    expect(() => capabilityRequest({ operation: "discover", botId: "other" })).toThrow("unexpected");
  });
});
