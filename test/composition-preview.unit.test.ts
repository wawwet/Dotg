import { expect, it } from "vitest";
import type { Asset } from "../src/library/Asset.js";
import type { Element } from "../src/composition/index.js";
import { projectComposition } from "../src/composition/preview.js";

const unit = (hex: string) => "r:" + hex.repeat(40);
const root = unit("1"), frame = unit("2"), privateFile = unit("3"), unauthorized = unit("4");
const definition = (elements: Element[]) => ({ version: 1 as const, elements, relations: [], bindings: [], inputs: [], outputs: [] });
const ref = (id: string, element: string, type: "resource" | "composition" = "resource"): Element =>
  ({ id: element, kind: type, source: { type, id } });

it("projects only shared canonical dependencies and bounds recursive compositions", () => {
  const rows: Record<string, Asset> = {
    [root]: { id: root, unitId: root, botId: "user", kind: "composition", name: "Root",
      composition: definition([ref(frame, "frame", "composition"), ref(privateFile, "private"), ref(unauthorized, "unauthorized")]),
      dependencyUnitIds: [frame, privateFile] } as Asset,
    [frame]: { id: frame, unitId: frame, botId: "user", kind: "composition", name: "Frame",
      composition: definition([ref(root, "back-edge", "composition"),
        { id: "code", kind: "tool", source: { type: "capability", id: "tool:internal" } },
        { id: "text", kind: "text", source: { type: "literal", value: "public" } }]),
      dependencyUnitIds: [root] } as Asset,
    [privateFile]: { id: privateFile, unitId: privateFile, botId: "other-bot", kind: "image", name: "private" } as Asset,
    [unauthorized]: { id: unauthorized, unitId: unauthorized, botId: "user", kind: "text", name: "not linked" } as Asset,
  };
  const called: string[] = [];
  const result = projectComposition(root, id => { called.push(id); return rows[id]; });
  expect(result).toEqual({ unitId: root, title: "Root", items: [{ kind: "frame", label: "Frame", items: [{ kind: "text", label: "public" }] }] });
  expect(called).not.toContain(unauthorized);
  expect(projectComposition("https://example.com", () => { throw Error("unexpected lookup"); })).toBeUndefined();
});
