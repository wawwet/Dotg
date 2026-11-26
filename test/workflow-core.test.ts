import { test } from "vitest";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { editorTemplate, EDITOR_PRESETS, scriptBlocks, withPolicy, scriptJson } from "../src/workspace/workflow/core/page-safety.js";
import { createGraphQuery, workflowAskInstructions, workflowChangeInstructions, workflowFlowInstructions, type GraphProjection } from "../src/workspace/workflow/core/graph-query.js";

function policyOf(html: string): string[] {
  const content = /http-equiv="Content-Security-Policy"[^>]*content="([^"]*)"/.exec(html)?.[1];
  assert.ok(content);
  return content.split("; ").find(x => x.startsWith("script-src "))!.slice("script-src ".length).split(" ");
}

test('editor settings: named editors and link templates in an editor\'s scheme are taken, anything else is named', () => {
  assert.deepEqual(editorTemplate(undefined), { template: null });
  assert.deepEqual(editorTemplate(''), { template: null });
  assert.equal(editorTemplate('cursor').template, 'cursor://file/{path}:{line}');
  assert.equal(editorTemplate(' Zed ').template, EDITOR_PRESETS.zed);
  assert.equal(editorTemplate('idea').template, 'idea://open?file={path}&line={line}');
  for (const name of ['vscode', 'vscode-insiders', 'vscodium', 'windsurf', 'phpstorm']) assert.ok(editorTemplate(name).template, name);
  assert.equal(editorTemplate('zed://file/{path}:{line}:{column}').template, 'zed://file/{path}:{line}:{column}');
  assert.equal(editorTemplate('CURSOR://file/{path}').template, 'CURSOR://file/{path}');
  // near miss: "file://" inside an editor's own link is fine, it's the editor that reads it
  assert.equal(editorTemplate('subl://open?url=file://{path}&line={line}').template, 'subl://open?url=file://{path}&line={line}');

  const refused = {
    'javascript:alert(1)//{path}': /starts with "javascript:", which isn't an editor's link/,
    'JavaScript:alert(1)//{path}': /starts with "javascript:"/,
    'data:text/html,{path}': /"data:"/,
    'http://example.com/{path}': /"http:"/,
    'https://example.com/open?f={path}': /"https:"/,
    'file:///{path}': /"file:"/,
    'vbscript:{path}': /"vbscript:"/,
    'ms-msdt:/id {path}': /"ms-msdt:"/,
    'notepad': /isn't an editor's name/,
    '//{path}': /isn't an editor's name/,
    'vscode://file/a.js': /needs \{path\}/,
    'vscode://file/{path}:{lines}': /has \{lines\}/,
    'vscode://file/{path}" onclick="x': /space, quote/,
    'vscode://file/{path}<b>': /space, quote/,
    'vscode://file/{path}\tx': /control character/,
    [`vscode://file/${'a'.repeat(300)}{path}`]: /longer than 300/,
  };
  for (const [value, why] of Object.entries(refused)) assert.match(editorTemplate(value).error || '', why, value);
  assert.match(editorTemplate(42).error || '', /must be an editor's name/);
});

  test('scriptBlocks finds what a browser finds, including a script a stray "<!--<script>" would swallow', async () => {
    assert.deepEqual(scriptBlocks('<script>a="<\\/script>"</script><!-- <script>x</script> --><script>b</script>').map((x) => x.body), ['a="<\\/script>"', 'b']);
    assert.equal(scriptBlocks('<script>a="<!--<script>"</script><script>b</script>').length, 1);
    const page = withPolicy('<!doctype html><html><head>\n<meta charset="utf-8">\n<script>1</script></head></html>', 'export');
    assert.equal(withPolicy(page, 'export'), page, 'adding the policy again replaces it');
  });

  test('a letter that grows when lower-cased (the Turkish "İ") can\'t shift the scripts or their hashes', async () => {
    const I = String.fromCharCode(0x130); // its toLowerCase() is two characters: "i" and a combining dot
    const bodies = [`var a = "${I}${I}";`, 'var b = 2;', 'var c = 3;'];
    const html = `<!doctype html><html><head>\n<meta charset="utf-8">\n<title>${I}</title><script>${bodies[0]}</script>\n<SCRIPT>${bodies[1]}</SCRIPT></head><body>${I}<script>${bodies[2]}</script></body></html>`;
    assert.deepEqual(scriptBlocks(html).map((x) => x.body), bodies);
    const want = new Set(bodies.map((b) => `'sha256-${crypto.createHash('sha256').update(b).digest('base64')}'`));
    assert.deepEqual(new Set(policyOf(withPolicy(html, 'export'))), want, 'the policy allows exactly the page\'s scripts');
  });

test("script data preserves content while preventing markup injection", () => {
  const input = { name: "</script><!--<script>&", note: String.fromCharCode(0x2028, 0x2029) };
  const encoded = scriptJson(input);
  assert.doesNotMatch(encoded, /[<>&]/);
  assert.deepEqual(JSON.parse(encoded), input);
});

test("graph queries preserve hierarchy, ranked search, connections and shortest paths", () => {
  const g: GraphProjection = {
    project: { name: "Shop" },
    nodes: [
      { id: "web", label: "Website", kind: "ui", stats: { files: 1, loc: 12 } },
      { id: "api", label: "Server", kind: "service", stats: { files: 1, loc: 20 } },
      { id: "api.orders", parent: "api", label: "Orders", kind: "feature", stats: { files: 1, loc: 20 } },
    ],
    files: [
      { p: "web/app.ts", n: "web", name: "Checkout page", loc: 12 },
      { p: "api/orders.ts", n: "api.orders", name: "Refund order", loc: 20, s: [["refund","function",3,0,"Refund payment"]] },
    ],
    routes: [{ f: "api/orders.ts", m: "POST", p: "/refund", l: 3, h: "refund", name: "Refund payment" }],
    links: [{ a: "f:web/app.ts", b: "f:api/orders.ts", k: "http", w: 1, calls: [[0]] }],
    recent: { tasks: [{title:"Refunds"}], items:[{id:"f:api/orders.ts",task:0,note:"Added refund"}] },
  };
  const q = createGraphQuery(g);
  assert.equal(q.find("refund", "file")[0]?.id, "f:api/orders.ts");
  assert.equal(q.show("POST /refund").id, "r:0");
  assert.equal(q.show("api.orders").id, "n:api.orders");
  assert.deepEqual(q.show("api").children, [{id:"n:api.orders",name:"Orders",description:""}]);
  assert.deepEqual(q.show("api/orders.ts").recentWork, ["Refunds: Added refund"]);
  assert.equal(q.path("web", "api").found, true);
  assert.equal(q.path("api", "web").found, false);
  assert.equal(q.exists("s:api/orders.ts#0"), true);
  assert.deepEqual(q.overview().counts, {files:2,endpoints:1});
  assert.throws(() => q.show("missing"), /Unknown id/);
});

test("agent instructions use admitted source and existing owner rather than a parallel plan",()=>{
  const g:GraphProjection={project:{name:"Scene"},nodes:[],files:[],links:[]};
  const instructions=[workflowAskInstructions(g,"cli"),workflowFlowInstructions(g,"cli"),workflowChangeInstructions(g)].join("\n");
  assert.match(instructions,/Framer inspect/);
  assert.match(instructions,/expectedRevision/);
  assert.match(instructions,/not an execution trace/);
  assert.doesNotMatch(instructions,/query\.mjs|workflow\/plan\.json|workflow\/architecture\.json/);
});
