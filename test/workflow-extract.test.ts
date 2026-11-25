import { test } from 'vitest';
import assert from 'node:assert/strict';
import { extractJs, callableCallsVia, extractLiquid, addDocs, cleanDoc, extractPy, extractGo, extractRust, extractSwift, extractJvm, extractSimple, nestRoutes, flattenTemplates } from '../src/workspace/workflow/core/extract.js';
import { createResolver } from '../src/workspace/workflow/core/resolve.js';

test('Python import aliases, router prefixes, methods and mounts are extracted', () => {
  const code = [
    'import os as system',
    'from .pkg import (',
    '    orders as service,',
    '    users,',
    ')',
    'router = APIRouter(prefix="/v1")',
    '@router.api_route("/orders", methods=["GET","POST"])',
    'def orders():',
    '    return requests.get("/upstream/orders")',
    'app.include_router(router, prefix="/api")',
  ].join('\n');
  const r = extractPy(code);
  assert.equal(r.imports[0].alias, 'system');
  assert.deepEqual(r.imports[1].names, ['orders', 'users']);
  assert.deepEqual(r.imports[1].aliases, { service: 'orders' });
  assert.equal(r.routers?.router, '/v1');
  assert.deepEqual(r.routes.map(x => x.method), ['GET', 'POST']);
  assert.equal(r.mounts[0].prefix, '/api');
  assert.ok(r.calls.some(x => x.path === '/upstream/orders'));
});

test('Go retains grouped imports and exported declarations', () => {
  const r = extractGo('package app\nimport (\n "fmt"\n x "example.org/pkg"\n)\nfunc Public() {}\nfunc private() {}\nrouter.GET("/orders", handler)\n');
  assert.deepEqual(r.imports.map(x => x.spec), ['fmt', 'example.org/pkg']);
  assert.deepEqual(r.symbols.map(x => x.name), ['Public']);
  assert.deepEqual(r.routes.map(x => x.path), ['/orders']);
});

test('Rust extraction feeds the resolver with mod and use imports', () => {
  const src = 'mod orders;\nuse crate::orders::Order;\npub fn list() {}\n#[get("/orders")]\n';
  const r = extractRust(src);
  assert.deepEqual(r.imports.map(x => x.kind), ['mod', 'use']);
  assert.equal(r.symbols[0].name, 'list');
  assert.equal(r.routes[0].method, 'GET');
  const from = { path: 'src/main.rs', lang: 'rust', ...r };
  const resolve = createResolver('.', [from, { path: 'src/orders.rs' }, { path: 'Cargo.toml' }]);
  assert.deepEqual(resolve(from, r.imports[0]), { file: 'src/orders.rs' });
  assert.deepEqual(resolve(from, r.imports[1]), { file: 'src/orders.rs' });
});

test('Swift extraction tracks visible top-level declarations and actual references', () => {
  const r = extractSwift('@testable import Domain\nstruct App {}\nprivate struct Hidden {}\nlet current = Order()\nlet label = "IgnoredName"\n');
  assert.ok(r.imports.some(x => x.spec === 'Domain'));
  assert.ok(r.imports.some(x => x.implicit && x.spec === '.'));
  assert.ok(r.decls?.includes('App'));
  assert.ok(!r.decls?.includes('Hidden'));
  assert.ok(r.mentions?.split(' ').includes('Order'));
  assert.ok(!r.mentions?.split(' ').includes('IgnoredName'));
});

test('JVM extraction and resolution link same-package declarations', () => {
  const a = extractJvm('package demo\nclass App { val value = Order() }\n');
  const b = extractJvm('package demo\nclass Order {}\n');
  const from = { path: 'src/main/App.kt', lang: 'kotlin', ...a };
  const to = { path: 'src/main/Models.kt', lang: 'kotlin', ...b };
  const resolve = createResolver('.', [from, to]);
  assert.deepEqual(resolve(from, a.imports.find(x => x.implicit) ?? { spec: 'demo.*', implicit: true }), { file: to.path });
});

test('Nest route extraction combines controller and method paths', () => {
  const code = "@Controller('api/orders')\nclass Orders {\n@Get(':id')\ngetOne() {}\n@Post()\ncreate() {}\n}";
  const routes = nestRoutes(code, offset => code.slice(0, offset).split('\n').length);
  assert.deepEqual(routes.map(x => [x.method, x.path, x.handler]), [['GET','/api/orders/:id','getOne'],['POST','/api/orders','create']]);
});

test('Simple language extraction keeps relative imports and template flattening', () => {
  assert.equal(extractSimple("require_relative 'models/order'", 'ruby').imports[0].spec, './models/order');
  assert.equal(extractSimple('#include "order.h"', 'c').imports[0].spec, 'order.h');
  assert.equal(extractSimple('@use "palette";', 'css').imports[0].spec, './palette');
  assert.equal(flattenTemplates('`/orders${q ? `?${q}` : ""}`'), '`/orders${x}`');
});

test('JS import bindings, reexports, dynamic and CommonJS imports are retained', () => {
  const r = extractJs([
    "import main, { a as b, type X } from './a';",
    "export { value as alias } from './b';",
    "const { read: readLocal } = require('./c');",
    "const late = import('./lazy');",
    "export default function render() {}",
  ].join('\n'), 'src/main.ts');
  assert.deepEqual(r.imports.find(i => i.spec === './a')?.locals, { main: 'default', b: 'a', X: 'X' });
  assert.deepEqual(r.imports.find(i => i.spec === './b')?.exported, { alias: 'value' });
  assert.deepEqual(r.imports.find(i => i.spec === './c')?.locals, { readLocal: 'read' });
  assert.equal(r.imports.find(i => i.spec === './lazy')?.dynamic, true);
  assert.ok(r.symbols.some(i => i.name === 'render' && i.default));
});

test('JS detects arbitrary router names, factories, mounts and middleware', () => {
  const r = extractJs([
    'const frentes = new Hono<Env>();',
    'const billingRoutes = createBillingRoutes();',
    "frentes.get('/list', handler);",
    "frentes.use('/api', auth, billingRoutes);",
    "fetch('/elsewhere');",
  ].join('\n'), 'src/server.ts');
  assert.deepEqual(r.routerVars, ['frentes']);
  assert.ok(r.routes.some(x => x.path === '/list'));
  assert.ok(r.mounts.some(x => x.prefix === '/api' && x.via === 'createBillingRoutes' && x.mw?.includes('auth')));
  assert.ok(!r.calls.some(x => x.path === '/list'));
  assert.ok(r.calls.some(x => x.path === '/elsewhere'));
});

test('Fastify route objects and Next.js app endpoints are extracted', () => {
  const r = extractJs("const api = Fastify();\napi.route({method:['GET','POST'],url:'/orders',preHandler:[auth],schema:{url:'/wrong'}});", 'server.ts');
  assert.deepEqual(r.routes.map(x => [x.method, x.path]), [['GET','/orders'],['POST','/orders']]);
  assert.ok(r.routes.every(x => x.guardOptions?.includes('[auth]')));
  const next = extractJs('export async function PATCH() {}', 'src/app/(internal)/api/orders/[id]/route.ts');
  assert.ok(next.routes.some(x => x.method === 'PATCH' && x.path === '/api/orders/[id]' && x.framework === 'next'));
});

test('JS extracts data-declared routes and Supabase calls', () => {
  const r = extractJs([
    "Bun.serve({ routes: { '/orders': { GET: listOrders } } });",
    "supabase.functions.invoke('send-invite', { method: 'PUT' });",
  ].join('\n'), 'src/server.ts');
  assert.ok(r.routes.some(x => x.path === '/orders' && x.method === 'GET'));
  assert.ok(r.calls.some(x => x.path === '/functions/v1/send-invite' && x.method === 'PUT'));
});

test('Firebase callable, request and background triggers retain their distinct roles', () => {
  const r = extractJs([
    "import { onCall, onRequest } from 'firebase-functions/v2/https';",
    "export const approve = onCall(handler);",
    "export const api = onRequest(app);",
    "export const nightly = onSchedule('every day', work);",
    "const call = httpsCallable(functions, 'orders-approve');",
  ].join('\n'), 'src/functions.ts');
  assert.ok(r.routes.some(x => x.path === '/approve' && x.method === 'CALL'));
  assert.ok(r.mounts.some(x => x.prefix === '/api' && x.var === 'app'));
  assert.ok(r.triggers?.some(x => x.name === 'nightly' && x.what === 'every day'));
  assert.ok(r.calls.some(x => x.path === '/orders/approve' && x.method === 'CALL'));
  assert.deepEqual(callableCallsVia("callFunction('orders-approve', data)", 'callFunction'), [{path:'/orders/approve',method:'CALL',line:1}]);
});

test('Liquid imports snippets, sections, assets and apps while ignoring raw and doc examples', () => {
  const src = [
    '{% comment %}A product component for the storefront.\nAccepts:\n- product: product object{% endcomment %}',
    "{% render 'price' %}",
    "{% section 'header' %}",
    "{% raw %}{% render 'ignored' %}{% endraw %}",
    "{{ 'theme.js' | asset_url }}",
    '{% schema %}{"name":"Product","blocks":[{"type":"item"}]}{% endschema %}',
  ].join('\n');
  const r = extractLiquid(src, 'theme/sections/product.liquid');
  addDocs(src, 'liquid', r);
  assert.ok(r.imports.some(x => x.spec === '../snippets/price.liquid'));
  assert.ok(r.imports.some(x => x.spec === './header.liquid'));
  assert.ok(r.imports.some(x => x.spec === '../assets/theme.js'));
  assert.ok(!r.imports.some(x => x.spec.includes('ignored')));
  assert.ok(r.symbols.some(x => x.kind === 'block' && x.name === 'item'));
  assert.equal(r.doc, 'A product component for the storefront.');
});

test('Liquid template JSON extracts nested blocks and application references', () => {
  const src = JSON.stringify({ sections: { main: { type: 'main', blocks: { b: { type: 'price', blocks: { c: { type: 'shopify://apps/reviews/blocks/stars' } } } } } } });
  const r = extractLiquid(src, 'theme/templates/product.json');
  assert.ok(r.imports.some(x => x.spec === '../sections/main.liquid'));
  assert.ok(r.imports.some(x => x.spec === '../blocks/price.liquid'));
  assert.ok(r.imports.some(x => x.spec === 'shopify://apps/reviews'));
});

test('documentation enrichment retains headers and symbol descriptions', () => {
  const src = '// Orders module for the application.\n\n/** Retrieves a single order. */\nexport function getOrder() {}';
  const r = extractJs(src, 'orders.ts');
  addDocs(src, 'typescript', r);
  assert.equal(r.doc, 'Orders module for the application.');
  assert.equal(r.symbols.find(x => x.name === 'getOrder')?.doc, 'Retrieves a single order.');
  assert.equal(cleanDoc('Copyright 2026 Example'), null);
});

test('documentation enrichment names Next.js and decorator handlers', () => {
  const src = 'export async function GET() {}';
  const r = extractJs(src, 'app/api/items/route.ts');
  addDocs(src, 'typescript', r);
  assert.equal(r.routes[0].handler, 'GET');
  const py = '@router.get("/items")\ndef list_items():\n    """Returns the list of items."""\n    return []';
  const p = extractPy(py);
  addDocs(py, 'python', p);
  assert.equal(p.routes[0].handler, 'list_items');
  assert.equal(p.routes[0].doc, 'Returns the list of items.');
});
