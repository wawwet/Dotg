import { test } from "vitest";
import assert from "node:assert/strict";
import { compileGlob, classify, parseArgs, globProblem, stripJsonComments, blockComments, blankBlockComments, forwardIndexOf, importStatements, callArgs } from "../src/workspace/workflow/core/common.js";
import { regexRoutePaths, dataRoutes } from "../src/workspace/workflow/core/route-tables.js";
import { edgeFunctionRoutes, edgeFunctionOf, type EdgeRoute } from "../src/workspace/workflow/core/supabase-functions.js";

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

test('classify: code, docs, lock files, assets and generated files', () => {
  assert.deepEqual(classify('src/a.ts', 100), { category: 'code', lang: 'typescript' });
  assert.deepEqual(classify('app/main.py', 100), { category: 'code', lang: 'python' });
  assert.equal(classify('README.md', 10).category, 'docs');
  assert.equal(classify('package-lock.json', 10).category, 'lock');
  assert.equal(classify('logo.png', 10).category, 'asset');
  assert.equal(classify('dist/app.min.js', 10).category, 'generated');
});

test('parseArgs: positionals, --flag value, --flag=value and bare flags', () => {
  assert.deepEqual(parseArgs(['root', '--port', '9', '--no-open', '--x=1']), { _: ['root'], port: '9', 'no-open': true, x: '1' });
});


test('a regex path becomes route paths: captures are parameters, literal alternatives expand', () => {
  const cases: [string, string[]][] = [
    [String.raw`^\/api\/items\/([^/]+)\/content$`, ['/api/items/:p1/content']],
    [String.raw`^\/api\/rules\/(?!check$)([^/]+)$`, ['/api/rules/:p1']],
    [String.raw`^\/api\/(?:mails|inbox)\/([^/]+)\/files$`, ['/api/mails/:p1/files', '/api/inbox/:p1/files']],
    [String.raw`^\/api\/templates\/([^/]+)\/(?:reset-to-defaults|reset)$`, ['/api/templates/:p1/reset-to-defaults', '/api/templates/:p1/reset']],
    [String.raw`^\/files\/(.+)$`, ['/files/*']],
    [String.raw`^\/api\/orders\/(\d+)\/lines\/(\w+)\/?$`, ['/api/orders/:p1/lines/:p2']],
    [String.raw`^\/api\/report\.csv$`, ['/api/report.csv']],
    [String.raw`^\/api\/items(?:\/)?$`, ['/api/items']],
    [String.raw`^\/api\/items\/([^/]+)(?:\/edit)?$`, ['/api/items/:p1', '/api/items/:p1/edit']],
    [String.raw`^\/api\/a$|^\/shop\/b$`, ['/api/a', '/shop/b']],
  ];
  for (const [source, paths] of cases) assert.deepEqual(regexRoutePaths(source), paths, source);
});

test('up to eight combinations expand; a group that would pass eight becomes a wildcard segment', () => {
  assert.equal(regexRoutePaths(String.raw`^\/api\/(?:aa|bb)\/(?:cc|dd)\/(?:ee|ff)$`).length, 8);
  assert.deepEqual(regexRoutePaths(String.raw`^\/api\/(?:aa|bb|cc)\/(?:dd|ee|ff)$`), ['/api/aa/*', '/api/bb/*', '/api/cc/*']);
  // the eight are counted across the whole regex, not per alternative
  assert.deepEqual(
    regexRoutePaths(String.raw`^\/api\/(?:aa|bb|cc|dd|ee)$|^\/shop\/(?:ff|gg|hh|ii)$`),
    ['/api/aa', '/api/bb', '/api/cc', '/api/dd', '/api/ee', '/shop/*'],
  );
});

test('odd or unanchored regexes never throw and only yield paths with a real word in them', () => {
  for (const source of ['', '^$', '(', ')', '[', '\\', '^(?:', '^\\/(', '^\\/([^/]+)$', '^\\/\\d+$', 'a|b', '^.*$', '(?<=x', '[^/]+)', '^\\/(a|b']) {
    const paths = regexRoutePaths(source);
    assert.ok(Array.isArray(paths), source);
    for (const p of paths) assert.match(p, /^\/(?:.*\/)?[A-Za-z]{2,}/, `${source} -> ${p}`);
  }
  assert.deepEqual(regexRoutePaths('^\\/([^/]+)$'), []);
  // regex syntax left in a segment drops that path rather than widening it to match anything
  assert.deepEqual(regexRoutePaths(String.raw`^\/api\/report.csv$`), []);
  assert.deepEqual(regexRoutePaths(String.raw`^\/api\/(?:items|orders)+$`), []);
  assert.deepEqual(regexRoutePaths(String.raw`^\/api\/item-(\d+)$`), []);
  assert.deepEqual(regexRoutePaths('api\\/items'), []);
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

test("route tables preserve method, source line and handler without counting client requests", () => {
  const handlerOf = (value: string) => /^[A-Za-z_$][\w$]*$/.test(value) ? {handler:value} : null;
  const source = 'const routes = [\n{method:"GET",path:"/items",handle:list},\n{path:"/items",method:"POST",handler:create}];';
  const at = (index: number) => source.slice(0,index).split("\n").length;
  assert.deepEqual(dataRoutes(source,at,{handlerOf}), [
    {method:"GET",path:"/items",var:null,line:2,framework:"table",handler:"list"},
    {method:"POST",path:"/items",var:null,line:3,framework:"table",handler:"create"}
  ]);
  assert.deepEqual(dataRoutes('{method:"GET",path:"/items",fetch:load}',()=>1,{handlerOf}),[]);
  assert.deepEqual(dataRoutes('Bun.serve({routes:{"/items":{GET:list,POST:create}}})',()=>1,{handlerOf}).map(r=>r.method),["GET","POST"]);
});

test("edge functions retain framework entrypoint and router prefix rules", () => {
  const files = ["supabase/functions/send-invite/index.ts","supabase/functions/catalog/index.ts","supabase/functions/_shared/index.ts"].map(path=>({path}));
  const routes: EdgeRoute[] = [{file:files[1].path,method:"GET",path:"/catalog/items",line:3}];
  const result = edgeFunctionRoutes(files,routes,()=> "Deno.serve(() => new Response('ok'))");
  assert.deepEqual(result.functions.map(f=>f.name),["send-invite","catalog"]);
  assert.equal(routes[0].path,"/functions/v1/catalog/items");
  assert.equal(routes[1].path,"/functions/v1/send-invite");
  assert.equal(routes[1].method,"ANY");
  assert.equal(edgeFunctionOf(files[2].path),null);
});
