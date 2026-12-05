import { expect, it } from "vitest";
// Browser modules are unbundled in the existing web shell.
// @ts-ignore JavaScript browser module
import { parseMarkdown } from "../web/ui/lib/markdown.js";
// @ts-ignore JavaScript browser module
import { compositionReference } from "../web/ui/lib/composition-reference.js";

it("accepts only a complete, exact Library composition reference", () => {
  const id = "r:" + "e".repeat(40);
  for (const [source, expected] of [
    ["```composition\n" + id + "\n```", id],
    ["```composition\n" + id, null],
    ["```js\n" + id + "\n```", null],
    ["```composition\nhttps://example.com/" + id + "\n```", null],
    ["```composition\n" + id + "\nother\n```", null],
  ]) expect(compositionReference(parseMarkdown(source)[0])).toBe(expected);
});
