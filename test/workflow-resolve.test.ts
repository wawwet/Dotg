import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createResolver, applyGlobalUsings, csProjects, type ResolverFile } from '../src/workspace/workflow/core/resolve.js';

function fixture(files: ResolverFile[], configs: Record<string, string>, run: (resolve: ReturnType<typeof createResolver>) => void) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workflow-resolve-'));
  try {
    for (const [name, content] of Object.entries(configs)) {
      const dest = path.join(root, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, content);
    }
    run(createResolver(root, [...files, ...Object.keys(configs).map(path => ({ path }))]));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('JS resolves relative imports, emitted extensions, index files, builtins, and packages', () => {
  const from = { path: 'src/main.ts', lang: 'typescript' };
  fixture([from, { path: 'src/a.ts' }, { path: 'src/lib/index.ts' }], {}, resolve => {
    assert.deepEqual(resolve(from, { spec: './a.js' }), { file: 'src/a.ts' });
    assert.deepEqual(resolve(from, { spec: './lib' }), { file: 'src/lib/index.ts' });
    assert.deepEqual(resolve(from, { spec: './missing' }), { unresolved: true });
    assert.deepEqual(resolve(from, { spec: 'node:fs' }), { builtin: true });
    assert.deepEqual(resolve(from, { spec: '@scope/pkg/sub' }), { external: '@scope/pkg', eco: 'npm' });
  });
});

test('JS resolves inherited tsconfig aliases, package imports and workspace entrypoints', () => {
  const from = { path: 'apps/web/src/main.ts', lang: 'typescript' };
  fixture([from, { path: 'apps/web/src/a.ts' }, { path: 'apps/web/src/b.ts' }, { path: 'packages/lib/src/index.ts' }], {
    'tsconfig.base.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@web/*': ['apps/web/src/*'] } } }),
    'apps/web/tsconfig.json': JSON.stringify({ extends: '../../tsconfig.base.json' }),
    'apps/web/package.json': JSON.stringify({ imports: { '#local/*': { types: './src/*.ts', default: './dist/*.js' } } }),
    'packages/lib/package.json': JSON.stringify({ name: '@local/lib', exports: { '.': { import: './src/index.ts' } } }),
  }, resolve => {
    assert.deepEqual(resolve(from, { spec: '@web/a' }), { file: 'apps/web/src/a.ts' });
    assert.deepEqual(resolve(from, { spec: '#local/b' }), { file: 'apps/web/src/b.ts' });
    assert.deepEqual(resolve(from, { spec: '@local/lib' }), { file: 'packages/lib/src/index.ts' });
  });
});

test('cyclic tsconfig inheritance terminates', () => {
  const from = { path: 'src/main.ts', lang: 'typescript' };
  fixture([from], { 'tsconfig.json': '{"extends":"./base.json"}', 'base.json': '{"extends":"./tsconfig.json"}' }, resolve => {
    assert.deepEqual(resolve(from, { spec: 'react' }), { external: 'react', eco: 'npm' });
  });
});

test('Python resolves relative packages and submodules, standard libraries and externals', () => {
  const from = { path: 'app/main.py', lang: 'python', repo: '.' };
  fixture([from, { path: 'app/helpers.py' }, { path: 'app/pkg/__init__.py' }, { path: 'app/pkg/util.py' }], {}, resolve => {
    assert.deepEqual(resolve(from, { spec: '.helpers' }), { file: 'app/helpers.py' });
    assert.deepEqual(resolve(from, { spec: '.pkg', names: ['util'] }), { files: ['app/pkg/util.py'], names: ['util'], module: 'app/pkg/__init__.py' });
    assert.deepEqual(resolve(from, { spec: 'os' }), { builtin: true });
    assert.deepEqual(resolve(from, { spec: 'requests' }), { external: 'requests', eco: 'pypi' });
  });
});

test('Go resolves module directories, preferring matching filenames and excluding tests', () => {
  const from = { path: 'app/main.go', lang: 'go' };
  fixture([from, { path: 'app/orders/extra.go' }, { path: 'app/orders/orders.go' }, { path: 'app/orders/orders_test.go' }], { 'app/go.mod': 'module example.org/app\n' }, resolve => {
    assert.deepEqual(resolve(from, { spec: 'example.org/app/orders' }), { file: 'app/orders/orders.go' });
    assert.deepEqual(resolve(from, { spec: 'fmt' }), { builtin: true });
    assert.deepEqual(resolve(from, { spec: 'github.com/example/dep/sub' }), { external: 'github.com/example/dep', eco: 'go' });
  });
});

test('Rust resolves mod declarations and crate paths', () => {
  const from = { path: 'src/main.rs', lang: 'rust' };
  fixture([from, { path: 'src/orders.rs' }], { 'Cargo.toml': '[package]\nname="demo"\n' }, resolve => {
    assert.deepEqual(resolve(from, { spec: 'orders', kind: 'mod' }), { file: 'src/orders.rs' });
    assert.deepEqual(resolve(from, { spec: 'crate::orders::Order' }), { file: 'src/orders.rs' });
    assert.deepEqual(resolve(from, { spec: 'std::io' }), { builtin: true });
    assert.deepEqual(resolve(from, { spec: 'serde::Serialize' }), { external: 'serde', eco: 'cargo' });
  });
});

test('JVM resolves declarations, package mentions and builtin imports', () => {
  const from = { path: 'src/main/App.kt', lang: 'kotlin', pkg: 'demo', mentions: 'Order' };
  fixture([from, { path: 'src/main/Models.kt', lang: 'kotlin', pkg: 'demo', decls: ['Order'] }, { path: 'src/test/Fixtures.kt', lang: 'kotlin', pkg: 'demo', decls: ['Order'] }], {}, resolve => {
    assert.deepEqual(resolve(from, { spec: 'demo.*', implicit: true }), { file: 'src/main/Models.kt' });
    assert.deepEqual(resolve(from, { spec: 'java.util.List' }), { builtin: true });
  });
});

test('Swift resolves package targets through mentioned declarations', () => {
  const from = { path: 'Sources/App/Main.swift', lang: 'swift', mentions: 'Order' };
  fixture([from, { path: 'Sources/Domain/Models.swift', lang: 'swift', decls: ['Order'] }], { 'Package.swift': '.target(name: "App"), .target(name: "Domain")' }, resolve => {
    assert.deepEqual(resolve(from, { spec: 'Domain' }), { files: ['Sources/Domain/Models.swift'] });
    assert.deepEqual(resolve(from, { spec: 'Foundation' }), { builtin: true });
  });
});

test('C# global usings remain within their project and resolve used types', () => {
  const files: ResolverFile[] = [
    { path: 'one/one.csproj' }, { path: 'two/two.csproj' },
    { path: 'one/Globals.cs', lang: 'csharp', imports: [{ spec: 'Domain', global: true }] },
    { path: 'one/App.cs', lang: 'csharp', imports: [], typeRefs: new Set(['Order']) },
    { path: 'two/App.cs', lang: 'csharp', imports: [] },
    { path: 'one/Order.cs', lang: 'csharp', namespaces: ['Domain'], symbols: [{ name: 'Order' }] },
  ];
  applyGlobalUsings(files);
  assert.deepEqual(files[3].imports, [{ spec: 'Domain', names: [], line: 1, implicit: true }]);
  assert.deepEqual(files[4].imports, []);
  assert.equal(csProjects(files.map(f => f.path))('one/sub/X.cs'), 'one');
  fixture(files, {}, resolve => assert.deepEqual(resolve(files[3], { spec: 'Domain' }), { files: ['one/Order.cs'], names: ['Order'] }));
});

test('PHP resolves namespaces and Laravel generated route references', () => {
  const php = { path: 'app/Entry.php', lang: 'php' };
  const js = { path: 'resources/js/main.ts', lang: 'typescript' };
  fixture([php, js, { path: 'app/Models/Order.php', lang: 'php' }], {
    'composer.json': JSON.stringify({ autoload: { 'psr-4': { 'App\\': 'app/' } }, require: { 'laravel/framework': '*' } }),
  }, resolve => {
    assert.deepEqual(resolve(php, { spec: 'App\\Models\\Order', kind: 'class' }), { file: 'app/Models/Order.php' });
    assert.deepEqual(resolve(js, { spec: '@/routes/orders' }), { wayfinder: { kind: 'route', prefix: 'orders' } });
  });
});

test('generic and Liquid references resolve relative files and Shopify applications', () => {
  const css = { path: 'style/main.scss', lang: 'css' };
  const liquid = { path: 'sections/main.liquid', lang: 'liquid' };
  fixture([css, liquid, { path: 'style/_colors.scss' }, { path: 'snippets/card.liquid' }], {}, resolve => {
    assert.deepEqual(resolve(css, { spec: './colors' }), { file: 'style/_colors.scss' });
    assert.deepEqual(resolve(liquid, { spec: '../snippets/card' }), { file: 'snippets/card.liquid' });
    assert.deepEqual(resolve(liquid, { spec: 'shopify://apps/reviews' }), { external: 'reviews', eco: 'shopify-app' });
  });
});
