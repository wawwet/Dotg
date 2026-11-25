import { test } from "vitest";
import assert from "node:assert/strict";
import { compileGlob, globProblem, stripJsonComments, blockComments, blankBlockComments, forwardIndexOf, importStatements, callArgs } from "../src/workspace/workflow/core/common.js";

test('globs: ** spans folders, * stays in one, braces and bare folders work', () => {
  const g = (glob: string, p: string) => compileGlob(glob).test(p);
  assert.ok(g('src/**/*.ts', 'src/a/b.ts'));
  assert.ok(g('src/**/*.ts', 'src/b.ts'));
  assert.ok(!g('src/*.ts', 'src/a/b.ts'));
  assert.ok(g('src/{a,b}', 'src/b/z.js'), 'a braced folder claims everything under it');
  assert.ok(g('src/components', 'src/components/x/y.tsx'), 'a plain folder claims everything under it');
  assert.ok(!g('src/components', 'src/components-old/y.tsx'));
  assert.ok(g('**/*.test.ts', 'x.test.ts'));
  assert.ok(g('./src/', 'src/a.ts'), 'leading ./ and trailing / are ignored');
});


test('globs: a bracketed folder name ([id], [...slug]) is a folder, not a character class', () => {
  const g = (glob: string, p: string) => compileGlob(glob).test(p);
  assert.ok(g('app/orders/[id]/**', 'app/orders/[id]/page.tsx'));
  assert.ok(!g('app/orders/[id]/**', 'app/orders/i/page.tsx'));
  assert.ok(g('app/[...slug]', 'app/[...slug]/page.tsx'));
  assert.ok(g('app/[[...slug]]/page.tsx', 'app/[[...slug]]/page.tsx'));
  assert.ok(g('src/file[12].ts', 'src/file2.ts'), 'inside a name, brackets still match one character');
});


test('globs: a more specific pattern scores higher', () => {
  assert.ok(compileGlob('api/routes/**').specificity > compileGlob('api/**').specificity);
});


test("literal scanner keeps source offsets and ignores nested delimiters", () => {
  const src = "/* one\n two */ abc /* tail";
  assert.deepEqual(blockComments(src), [[0,14],[19,26]]);
  const masked = blankBlockComments(src);
  assert.equal(masked.length,src.length);
  assert.equal(masked.indexOf("abc"),src.indexOf("abc"));
  assert.equal(masked.indexOf("\n"),src.indexOf("\n"));
  const text = 'import { first, second } from "./module";\nimport("./lazy");';
  assert.deepEqual(importStatements(text,/\bimport/g), [{index:0,clause:"{ first, second }",spec:"./module",end:text.indexOf(";")}]);
  const find = forwardIndexOf("a.b.c", ".");
  assert.deepEqual([find(0),find(1),find(2),find(4),find(0)],[1,1,3,-1,1]);
  const args = callArgs('a, {x:[1,2]}, "a,b")',0);
  assert.deepEqual(args && [...args],["a"," {x:[1,2]}",' "a,b"']);
  assert.equal(args?.end,19);
  assert.equal(callArgs("a, (b",0),null);
});


test("configuration JSON comments and trailing commas are removed without changing strings", () => {
  assert.deepEqual(JSON.parse(stripJsonComments('{ "a": "x // not a comment /* nor this */", /* c */ "b": [1, 2, /* d */ ], // e\n "c": "a,]", }')), { a: 'x // not a comment /* nor this */', b: [1, 2], c: 'a,]' });
  assert.match(globProblem("src/[z-a].js") || "", /backwards/);
  assert.ok(globProblem("*".repeat(301)));
});

